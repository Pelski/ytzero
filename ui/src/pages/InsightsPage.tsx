import { useEffect, useMemo, useState } from "react";
import "./InsightsPage.css";
import { Activity, CalendarCheck, CalendarDays, CheckCircle2, Clock3, Compass, FastForward, Rss, Tags, TrendingDown, TrendingUp, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { api, SB_CATEGORIES, type HouseholdInsights, type InsightProfileRef } from "../api";
import { img } from "../img";
import { formatAgeUnit, formatVideoCount, useI18n } from "../i18n";
import { useDocumentTitle } from "../useDocumentTitle";
import { EmptyState, SelectMenu } from "../components/ui";
import EmptyArt from "../components/illustrations/EmptyArt";
import { formatCalendarDay } from "../dateTime";
import { DelayedSkeleton } from "../components/LoadingState";
import { trendBars } from "../insightsTrend";

const RANGES = [7, 30, 90, 365];

function formatDuration(seconds: number, locale: string) {
  if (seconds < 60) return `${Math.round(seconds)} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(seconds / 3600)} h`;
}

const percent = (part: number, whole: number) => whole > 0 ? Math.round(part / whole * 100) : 0;
const hourLabel = (hour: number) => String(hour).padStart(2, "0");

function TimeAxis({ max, locale }: { max: number; locale: string }) {
  return <div className="insights-chart-y-axis" aria-hidden="true">
    {[1, .75, .5, .25, 0].map((part) => <span key={part}>{formatDuration(max * part, locale)}</span>)}
  </div>;
}

function ProfileAvatar({ profile }: { profile: InsightProfileRef }) {
  return profile.avatar ? (
    <img className="insights-avatar" src={profile.avatar} alt="" decoding="async" />
  ) : (
    <span className="insights-avatar insights-avatar-fallback" style={{ background: profile.avatar_color }}>
      {profile.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

type InsightMiniItem = {
  key: string;
  title: string;
  meta: string;
  value: string;
  href?: string;
  thumbnail?: string;
};

function InsightMiniList({ title, items, empty }: { title?: string; items: InsightMiniItem[]; empty: string }) {
  const content = (item: InsightMiniItem) => <>
    {item.thumbnail ? <img src={img(item.thumbnail)} alt="" loading="lazy" decoding="async" /> : <i />}
    <span><strong>{item.title}</strong><small>{item.meta}</small></span>
    <b>{item.value}</b>
  </>;
  return <div className="insights-mini-group">
    {title && <h3>{title}</h3>}
    {items.length === 0 ? <p>{empty}</p> : <div className="insights-mini-list">{items.map((item) => item.href
      ? <Link className="insights-mini-row" to={item.href} key={item.key}>{content(item)}</Link>
      : <div className="insights-mini-row" key={item.key}>{content(item)}</div>)}</div>}
  </div>;
}

const SKELETON_BAR_HEIGHTS = [38, 54, 30, 66, 48, 82, 44, 58, 36, 72, 50, 28, 62, 46, 78, 40, 56, 34, 68, 52, 42, 74, 32, 60, 46, 54, 38, 70, 44, 58];

function InsightsCardHeadSkeleton() {
  return (
    <div className="insights-card-head">
      <div className="insights-skeleton-head">
        <div className="skeleton skeleton-line insights-skeleton-title" />
        <div className="skeleton skeleton-line insights-skeleton-hint" />
      </div>
    </div>
  );
}

function InsightsRankingsSkeleton() {
  return (
    <article className="insights-card">
      <InsightsCardHeadSkeleton />
      <div className="insights-ranking-list">
        {Array.from({ length: 5 }, (_, index) => (
          <div className="insights-ranking" key={index}>
            <div className="skeleton skeleton-line insights-skeleton-rank" />
            <div className="skeleton insights-skeleton-avatar" />
            <div className="insights-ranking-main">
              <div className="skeleton skeleton-line insights-skeleton-ranking-title" />
              <i />
            </div>
            <div className="skeleton skeleton-line insights-skeleton-time" />
          </div>
        ))}
      </div>
    </article>
  );
}

function InsightsSkeleton() {
  const { t } = useI18n();
  return (
    <div className="insights-page" role="status" aria-label={t("loading")}>
      <header className="insights-hero" aria-hidden="true">
        <div>
          <span className="insights-eyebrow"><Activity size={15} /> {t("insightsEyebrow")}</span>
          <h1>{t("insightsTitle")}</h1>
        </div>
        <div className="insights-filters">
          <div className="skeleton insights-skeleton-select" />
          <div className="skeleton insights-skeleton-range" />
        </div>
      </header>

      <DelayedSkeleton>
        <section className="insights-summary" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => (
            <article key={index}>
              <div className="skeleton skeleton-line insights-skeleton-label" />
              <div className="skeleton insights-skeleton-value" />
              <div className="skeleton skeleton-line insights-skeleton-detail" />
            </article>
          ))}
        </section>

        <section className="insights-grid insights-grid-top" aria-hidden="true">
          <article className="insights-card insights-trend-card">
            <InsightsCardHeadSkeleton />
            <div className="insights-daily-chart">
              <div className="insights-daily-bars">
                {SKELETON_BAR_HEIGHTS.map((height, index) => (
                  <div className="insights-daily-column" key={index}>
                    <div className="skeleton insights-skeleton-bar" style={{ height: `${height}%` }} />
                  </div>
                ))}
              </div>
            </div>
          </article>
          <article className="insights-card">
            <InsightsCardHeadSkeleton />
            <div className="skeleton insights-skeleton-stack" />
            <div className="insights-legend">
              {[0, 1, 2].map((index) => <div key={index}><div className="skeleton skeleton-line insights-skeleton-legend" /></div>)}
            </div>
            <div className="insights-lengths">
              {[0, 1, 2, 3].map((index) => (
                <div key={index}>
                  <span>
                    <div className="skeleton skeleton-line insights-skeleton-length-title" />
                    <div className="skeleton skeleton-line insights-skeleton-length-meta" />
                  </span>
                  <div className="skeleton skeleton-line insights-skeleton-time" />
                  <i />
                </div>
              ))}
            </div>
            <div className="skeleton insights-skeleton-stack" />
          </article>
        </section>

        <section className="insights-card insights-rhythm" aria-hidden="true">
          <InsightsCardHeadSkeleton />
          <div className="insights-heatmap-wrap">
            <div className="insights-heatmap">
              {Array.from({ length: 7 }, (_, row) => (
                <div className="insights-heat-row insights-heat-row--skeleton" key={row}>
                  <strong />
                  {Array.from({ length: 24 }, (_, cell) => <span key={cell} />)}
                </div>
              ))}
              <div className="insights-heat-row insights-heat-axis"><span /></div>
            </div>
          </div>
        </section>

        <section className="insights-grid insights-rankings" aria-hidden="true">
          <InsightsRankingsSkeleton />
          <InsightsRankingsSkeleton />
        </section>
      </DelayedSkeleton>
    </div>
  );
}

export default function InsightsPage({ shortsEnabled }: { shortsEnabled: boolean }) {
  const { t, locale, language } = useI18n();
  useDocumentTitle(t("insightsTitle"));
  const [days, setDays] = useState(30);
  const [profileId, setProfileId] = useState<number | null>(null);
  const [data, setData] = useState<HouseholdInsights | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    api.insights(days, profileId)
      .then((result) => { if (alive) setData(result); })
      .catch((err) => { if (alive) setError(err instanceof Error ? err.message : String(err)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [days, profileId]);

  const weekdayLabels = useMemo(() => Array.from({ length: 7 }, (_, index) => {
    return formatCalendarDay(`2024-01-0${index + 1}`, locale, { weekday: "short" });
  }), [locale]);
  const weekdayNames = useMemo(() => Array.from({ length: 7 }, (_, index) => {
    return formatCalendarDay(`2024-01-0${index + 1}`, locale, { weekday: "long" });
  }), [locale]);

  if (!data && loading) return <InsightsSkeleton />;
  // An error is a failure, not a milestone — only the genuine no-data case gets art.
  if (!data) return error
    ? <EmptyState title={error} />
    : <EmptyState art={<EmptyArt scene="noInsights" />} title={t("insightsNoData")} description={t("insightsNoDataHint")} />;

  const { summary, subscriptions, planning } = data;
  const bars = trendBars(data.daily);
  const weekly = bars.some((bar) => bar.days > 1);
  const maxDay = Math.max(...bars.map((bar) => bar.perDay), 1);
  const maxHeat = Math.max(...data.heatmap.flatMap((day) => day.hours.map((hour) => hour.seconds)), 1);
  const maxChannel = Math.max(data.channels[0]?.seconds ?? 0, 1);
  const maxTag = Math.max(data.tags[0]?.seconds ?? 0, 1);
  const visibleContent = data.content.filter((item) => item.seconds > 0 && (shortsEnabled || item.key !== "shorts"));
  const contentTotal = visibleContent.reduce((sum, item) => sum + item.seconds, 0);
  const visibleLengths = data.lengths.filter((item) => item.videos > 0);
  const maxLength = Math.max(...visibleLengths.map((item) => item.seconds), 1);
  const change = summary.change_percent;
  const formatDay = (day: string) => formatCalendarDay(day, locale, { day: "numeric", month: "short" });
  const dayCount = (count: number) => `${count} ${formatAgeUnit(count, "days", language)}`;
  const rangeLabels: Record<number, string> = { 7: t("insightsRange7"), 30: t("insightsRange30"), 90: t("insightsRange90"), 365: t("insightsRange365") };
  const periodLabels: Record<string, string> = {
    night: t("insightsNight"), morning: t("insightsMorning"), afternoon: t("insightsAfternoon"), evening: t("insightsEvening"),
  };
  const contentLabels: Record<string, string> = { regular: t("insightsRegular"), shorts: "Shorts", live: "Live" };
  const lengthLabels: Record<string, string> = {
    short: t("insightsLengthShort"), medium: t("insightsLengthMedium"), long: t("insightsLengthLong"), marathon: t("insightsLengthMarathon"),
  };
  const completionTotal = Math.max(data.completion.total, 1);
  const completionParts = [
    { key: "completed", label: t("insightsCompleted"), value: data.completion.completed },
    { key: "progress", label: t("insightsInProgress"), value: data.completion.in_progress },
    { key: "brief", label: t("insightsBrief"), value: data.completion.brief },
  ];
  const sponsorCategory = (id: string) => SB_CATEGORIES.find((category) => category.id === id);
  const averageLine = summary.daily_average_seconds / maxDay * 100;

  return (
    <div className="insights-page">
      <header className="insights-hero">
        <div>
          <span className="insights-eyebrow"><Activity size={15} /> {t("insightsEyebrow")}</span>
          <h1>{t("insightsTitle")}</h1>
        </div>
        <div className="insights-filters">
          <div className="settings-select-row insights-profile-filter">
            <SelectMenu floating label={t("insightsView")} value={profileId ?? "all"} options={[{ value: "all" as const, label: t("insightsHousehold") }, ...data.available_profiles.map((profile) => ({ value: profile.id, label: profile.name }))]} onChange={(next) => setProfileId(next === "all" ? null : next)} />
          </div>
          <div className="insights-range" aria-label={t("insightsPeriod")}>{RANGES.map((value) => (
            <button className={days === value ? "active" : ""} key={value} onClick={() => setDays(value)}>{rangeLabels[value]}</button>
          ))}</div>
        </div>
      </header>

      {summary.total_seconds === 0 ? (
        <EmptyState art={<EmptyArt scene="noInsights" />} title={t("insightsNoData")} description={t("insightsNoDataHint")} />
      ) : <>
        <section className="insights-summary">
          <article><Clock3 /><span>{t("insightsTotalTime")}</span><strong>{formatDuration(summary.total_seconds, locale)}</strong>
            {change != null && <small className={change > 0 ? "up" : change < 0 ? "down" : ""}>{change > 0 ? <TrendingUp /> : change < 0 ? <TrendingDown /> : null}{change > 0 ? "+" : ""}{change}% {t("insightsVsPrevious")}</small>}
          </article>
          <article><Activity /><span>{t("insightsDailyAverage")}</span><strong>{formatDuration(summary.daily_average_seconds, locale)}</strong>
            <small>{t("insightsActiveDayAverage", { time: formatDuration(summary.active_day_average_seconds, locale) })}</small>
          </article>
          <article><CalendarDays /><span>{t("insightsActiveDays")}</span><strong>{summary.active_days}<small> / {data.range.days}</small></strong>
            <small>{t("insightsStreakSummary", { current: summary.streak_days, longest: summary.longest_streak_days })}</small>
          </article>
          <article><CheckCircle2 /><span>{t("insightsFinishedVideos")}</span><strong>{summary.videos_completed}</strong>
            <small>{t("insightsFinishedSummary", { started: summary.videos_started, percent: summary.average_completion_percent })}</small>
          </article>
          <article><Rss /><span>{t("insightsNewUploads")}</span><strong>{percent(subscriptions.watched_published_videos, subscriptions.published_videos)}%</strong>
            <small>{t("insightsNewUploadsSummary", { watched: subscriptions.watched_published_videos, published: subscriptions.published_videos })}</small>
          </article>
          <article><FastForward /><span>{t("insightsSponsorSaved")}</span><strong>{formatDuration(summary.sponsorblock_saved_seconds, locale)}</strong>
            <small>{t("insightsSkipsCount", { count: summary.sponsorblock_skips })}</small>
          </article>
        </section>

        <section className="insights-grid insights-grid-top">
          <article className="insights-card insights-trend-card">
            <div className="insights-card-head"><div><h2>{t("insightsDailyTrend")}</h2><p>{t(weekly ? "insightsWeeklyTrendHint" : "insightsDailyTrendHint")}</p></div><strong>{t("insightsAverageLine", { time: formatDuration(summary.daily_average_seconds, locale) })}</strong></div>
            <div className="insights-daily-chart">
              <TimeAxis max={maxDay} locale={locale} />
              <div className={`insights-daily-bars${bars.length > 60 ? " insights-daily-bars--tight" : ""}`}>
                <i className="insights-average-line" style={{ bottom: `${averageLine}%` }} aria-hidden="true" />
                {bars.map((bar, index) => <div
                  className="insights-daily-column"
                  key={bar.from}
                  title={bar.days > 1
                    ? t("insightsWeekTooltip", { range: `${formatDay(bar.from)} – ${formatDay(bar.to)}`, average: formatDuration(bar.perDay, locale), total: formatDuration(bar.seconds, locale) })
                    : `${formatDay(bar.from)}: ${formatDuration(bar.seconds, locale)}`}
                >
                  <span style={{ height: `${Math.max(bar.perDay / maxDay * 100, bar.seconds ? 4 : 0)}%` }} />
                  {index === 0 && <em>{formatDay(bar.from)}</em>}
                  {index === bars.length - 1 && <em>{formatDay(bar.to)}</em>}
                </div>)}
              </div>
            </div>
          </article>

          <article className="insights-card">
            <div className="insights-card-head"><div><h2>{t("insightsWhatYouWatch")}</h2><p>{t("insightsWhatYouWatchHint")}</p></div></div>
            <div className="insights-stack" aria-hidden="true">{visibleContent.map((item) => <i className={`is-${item.key}`} key={item.key} style={{ width: `${item.seconds / Math.max(contentTotal, 1) * 100}%` }} />)}</div>
            <div className="insights-legend">{visibleContent.map((item) => <div key={item.key}><i className={`is-${item.key}`} /><span>{contentLabels[item.key]}</span><strong>{percent(item.seconds, contentTotal)}%</strong></div>)}</div>
            <div className="insights-lengths">{visibleLengths.map((item) => <div key={item.key}>
              <span><strong>{lengthLabels[item.key]}</strong><small>{formatVideoCount(item.videos, language)}{item.completion_percent != null ? ` · ${t("insightsWatchedPercent", { percent: item.completion_percent })}` : ""}</small></span>
              <b>{formatDuration(item.seconds, locale)}</b>
              <i><b style={{ width: `${item.seconds / maxLength * 100}%` }} /></i>
            </div>)}</div>
            <div className="insights-completion-bar" aria-hidden="true">{completionParts.map((part) => <i className={`is-${part.key}`} key={part.key} style={{ width: `${part.value / completionTotal * 100}%` }} />)}</div>
            <div className="insights-completion-legend">{completionParts.map((part) => <div className={`is-${part.key}`} key={part.key}><i /><span>{part.label}</span><strong>{part.value}</strong></div>)}</div>
          </article>
        </section>

        <section className="insights-card insights-rhythm">
          <div className="insights-card-head"><div><h2>{t("insightsRhythm")}</h2><p>{t("insightsRhythmHint")}</p></div>
            {data.peak.hour != null && data.peak.weekday != null && <strong>{t("insightsPeakSummary", { weekday: weekdayNames[data.peak.weekday], hour: hourLabel(data.peak.hour) })}</strong>}
          </div>
          <div className="insights-heatmap-wrap">
            <div className="insights-heatmap">
              {data.heatmap.map((day) => <div className="insights-heat-row" key={day.weekday}><strong>{weekdayLabels[day.weekday]}</strong>{day.hours.map((hour) => {
                const ratio = hour.seconds / maxHeat;
                return <span key={hour.hour} title={`${weekdayLabels[day.weekday]} ${hourLabel(hour.hour)}:00 · ${formatDuration(hour.seconds, locale)}`} style={{ background: `rgba(124, 92, 255, ${hour.seconds ? .14 + ratio * .86 : .045})` }} />;
              })}</div>)}
              <div className="insights-heat-row insights-heat-axis" aria-hidden="true"><span />{Array.from({ length: 24 }, (_, hour) => <em key={hour}>{hour % 3 === 0 ? hourLabel(hour) : ""}</em>)}</div>
            </div>
          </div>
          <div className="insights-dayparts">{data.time_of_day.map((item) => <div key={item.key}><span>{periodLabels[item.key]}</span><strong>{formatDuration(item.seconds, locale)}</strong><i><b style={{ width: `${item.seconds / summary.total_seconds * 100}%` }} /></i></div>)}</div>
        </section>

        <section className="insights-grid insights-rankings">
          <article className="insights-card">
            <div className="insights-card-head"><div><h2>{t("insightsTopChannels")}</h2><p>{t("insightsTopChannelsHint")}</p></div></div>
            <div className="insights-ranking-list">{data.channels.map((channel, index) => <div className="insights-ranking" key={channel.channel_id}>
              <span className="insights-rank">{index + 1}</span>{channel.thumbnail ? <img src={img(channel.thumbnail)} alt="" loading="lazy" decoding="async" /> : <span className="insights-channel-placeholder" />}
              <div className="insights-ranking-main">
                <div><Link to={`/channel/${channel.channel_id}`}>{channel.title}</Link><span>{percent(channel.seconds, summary.total_seconds)}%</span></div>
                <small>{[formatVideoCount(channel.videos, language), t("insightsFinishedShort", { count: channel.completed }), dayCount(channel.active_days), channel.followed ? "" : t("insightsNotFollowed")].filter(Boolean).join(" · ")}</small>
                <i><b style={{ width: `${channel.seconds / maxChannel * 100}%` }} /></i>
              </div>
              <strong>{formatDuration(channel.seconds, locale)}</strong>
            </div>)}</div>
          </article>

          <article className="insights-card">
            <div className="insights-card-head"><div><h2>{t("insightsTopTags")}</h2><p>{t("insightsTopTagsHint")}</p></div><Tags /></div>
            <div className="insights-ranking-list">{data.tags.map((tag, index) => <div className="insights-ranking insights-tag-ranking" key={tag.name}>
              <span className="insights-rank">{index + 1}</span><span className="insights-tag-dot" style={{ backgroundColor: tag.color }} />
              <div className="insights-ranking-main">
                <div><b>{tag.name}</b><span>{Math.round(tag.share * 100)}%</span></div>
                {tag.peak_hour != null && <small>{t("insightsTagPeak", { hour: hourLabel(tag.peak_hour) })}</small>}
                <i><b style={{ width: `${tag.seconds / maxTag * 100}%` }} /></i>
              </div>
              <strong>{formatDuration(tag.seconds, locale)}</strong>
            </div>)}</div>
            <p className="insights-footnote">{t("insightsTagOverlapHint")}</p>
          </article>
        </section>

        <section className="insights-grid insights-rankings">
          <article className="insights-card">
            <div className="insights-card-head"><div><h2>{t("insightsSubscriptions")}</h2><p>{t("insightsSubscriptionsHint")}</p></div><Rss /></div>
            <div className="insights-coverage">
              <strong>{t("insightsSubscriptionsCoverage", { watched: subscriptions.watched_channels, followed: subscriptions.followed_channels })}</strong>
              <i><b style={{ width: `${percent(subscriptions.watched_channels, subscriptions.followed_channels)}%` }} /></i>
            </div>
            <InsightMiniList title={t("insightsUnwatchedChannels")} empty={t("insightsNoUnwatchedChannels")} items={subscriptions.unwatched_channels.map((channel) => ({
              key: channel.channel_id, title: channel.title, thumbnail: channel.thumbnail, href: `/channel/${channel.channel_id}`,
              meta: channel.last_watched_day ? t("insightsLastWatched", { date: formatDay(channel.last_watched_day) }) : t("insightsNeverWatched"),
              value: t("insightsUnwatchedPublished", { count: channel.published }),
            }))} />
          </article>

          <div className="insights-stacked-cards">
            <article className="insights-card">
              <div className="insights-card-head"><div><h2>{t("insightsPlanning")}</h2><p>{t("insightsPlanningHint")}</p></div><CalendarCheck /></div>
              {planning.scheduled === 0 ? <p className="insights-muted">{t("insightsNoPlanning")}</p> : <div className="insights-planning">
                <div><span>{t("insightsPlanned")}</span><strong>{planning.scheduled}</strong></div>
                <div className="is-watched"><span>{t("insightsPlannedWatched")}</span><strong>{planning.watched}<small> · {percent(planning.watched, planning.scheduled)}%</small></strong></div>
                <div><span>{t("insightsPlannedWaiting")}</span><strong>{planning.still_planned}</strong></div>
              </div>}
            </article>
            <article className="insights-card">
              <div className="insights-card-head"><div><h2>{t("insightsDiscoveries")}</h2><p>{t("insightsNewChannelsHint")}</p></div><Compass /></div>
              <InsightMiniList empty={t("insightsNoNewChannels")} items={data.discoveries.map((channel) => ({
                key: channel.channel_id, title: channel.title, thumbnail: channel.thumbnail, href: `/channel/${channel.channel_id}`,
                meta: [t("insightsFirstSeen", { date: formatDay(channel.first_day) }), channel.followed ? "" : t("insightsNotFollowed")].filter(Boolean).join(" · "),
                value: formatDuration(channel.seconds, locale),
              }))} />
            </article>
          </div>
        </section>

        {data.profiles.length > 1 && <section className="insights-card">
          <div className="insights-card-head"><div><h2>{t("insightsProfiles")}</h2><p>{t("insightsProfilesHint")}</p></div><Users /></div>
          <div className="insights-profiles">{data.profiles.map((profile) => <article key={profile.id}>
            <div className="insights-profile-title"><ProfileAvatar profile={profile} /><div><h3>{profile.name}</h3><span>{Math.round(profile.share * 100)}% {t("insightsHouseholdShare")} · {formatVideoCount(profile.videos, language)}</span></div><strong>{formatDuration(profile.seconds, locale)}</strong></div>
            <div className="insights-profile-favorites"><span>{t("insightsFavoriteChannel")}<b>{profile.top_channel?.title || "—"}</b></span><span>{t("insightsFavoriteTag")}<b>{profile.top_tag?.name || "—"}</b></span></div>
          </article>)}</div>
        </section>}

        {data.sponsorblock_categories.length > 0 && <section className="insights-card">
          <div className="insights-card-head"><div><h2>{t("insightsSponsorblockDetails")}</h2><p>{t("insightsSponsorblockDetailsHint")}</p></div><FastForward /></div>
          <div className="insights-sponsor-categories">{data.sponsorblock_categories.map((item) => {
            const category = sponsorCategory(item.category);
            return <div key={item.category}><i style={{ backgroundColor: category?.color ?? "var(--text-2)" }} /><span><strong>{category ? t(category.labelKey) : item.category}</strong><small>{t("insightsSkipsCount", { count: item.skip_count })}</small></span><b>{formatDuration(item.seconds, locale)}</b></div>;
          })}</div>
        </section>}
      </>}
    </div>
  );
}
