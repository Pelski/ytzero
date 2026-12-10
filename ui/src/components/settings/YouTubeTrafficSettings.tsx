import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Activity, AlertTriangle, CheckCircle2, CircleAlert, Gauge, LoaderCircle, PauseCircle, RefreshCw, ShieldAlert, TrendingDown, TrendingUp } from "lucide-react";
import { api, type YouTubeTrafficKind, type YouTubeTrafficSnapshot } from "../../api";
import { formatTimeAgo, useI18n, type I18nKey } from "../../i18n";
import { Alert, Badge, Button, EmptyState, Inline, ListRow, RevealList, SectionHeader, SettingsSkeletonBar, Text } from "../ui";
import "./YouTubeTrafficSettings.css";

const REFRESH_MS = 15_000;
const HISTORY_MS = 24 * 60 * 60_000;
const CHART_HEIGHT = 120;

const KIND_LABELS: Record<YouTubeTrafficKind, I18nKey> = {
  rss: "youtubeTrafficKindRss",
  page: "youtubeTrafficKindPage",
  api: "youtubeTrafficKindApi",
  shorts: "youtubeTrafficKindShorts",
  oembed: "youtubeTrafficKindOembed",
  ytdlp: "youtubeTrafficKindYtdlp",
};

type Translate = ReturnType<typeof useI18n>["t"];

/** Adaptive YouTube request budget (Settings → System → YouTube traffic). */
export default function YouTubeTrafficSettings() {
  const { t, locale, language } = useI18n();
  const [snapshot, setSnapshot] = useState<YouTubeTrafficSnapshot | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      setSnapshot(await api.youtubeTraffic());
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setRefreshing(false);
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  const time = useMemo(() => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }), [locale]);
  const number = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }), [locale]);

  const refreshButton = <Button onClick={() => void load(true)} disabled={refreshing} leadingIcon={refreshing ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />}>
    {t("refresh")}
  </Button>;

  if (!snapshot) {
    if (!error) return <div className="yt-traffic" aria-busy="true">
      <div className="yt-traffic-stats">{[0, 1, 2, 3].map((index) => <SettingsSkeletonBar key={index} height={58} />)}</div>
      <SettingsSkeletonBar height={168} />
    </div>;
    return <div className="yt-traffic">
      <Inline justify="between" align="start" className="settings-advanced-head"><Alert variant="danger">{error}</Alert>{refreshButton}</Inline>
    </div>;
  }

  const perMinute = (value: number) => t("youtubeTrafficPerMinute", { count: number.format(value) });
  const status = snapshot.paused
    ? { variant: "danger" as const, icon: <PauseCircle size={14} />, label: t("youtubeTrafficStatusPaused", { time: time.format(snapshot.paused.retryAt) }) }
    : snapshot.ceiling
      ? { variant: "warning" as const, icon: <AlertTriangle size={14} />, label: t("youtubeTrafficStatusLimited") }
      : { variant: "success" as const, icon: <CheckCircle2 size={14} />, label: t("youtubeTrafficStatusRunning") };

  return <div className="yt-traffic">
      <Inline justify="between" align="center" className="settings-advanced-head">
        <div className="yt-traffic-overview__badges">
          <Badge
            variant={status.variant}
            className="yt-traffic-overview__status"
            title={snapshot.ceiling ? t("youtubeTrafficThresholdHint", { rate: number.format(snapshot.ceiling.perMinute), time: time.format(snapshot.ceiling.expiresAt) }) : undefined}
          >{status.icon}{status.label}</Badge>
          {snapshot.backgroundWaiting > 0 && <Badge variant="neutral">{t("youtubeTrafficWaiting")}: {number.format(snapshot.backgroundWaiting)}</Badge>}
        </div>
        {refreshButton}
      </Inline>
      {error && <Alert variant="warning">{error}</Alert>}
      <div className="yt-traffic-stats">
        <Stat tone="budget" icon={<Gauge />} value={perMinute(snapshot.ratePerMinute)} label={t("youtubeTrafficBudget")} hint={t("youtubeTrafficBudgetHint")} />
        <Stat tone="observed" icon={<Activity />} value={perMinute(snapshot.observedPerMinute)} label={t("youtubeTrafficObserved")} hint={t("youtubeTrafficObservedHint")} />
        <Stat tone={snapshot.lastDay.refused > 0 ? "refused" : "neutral"} icon={<ShieldAlert />} value={number.format(snapshot.lastDay.refused)} label={t("youtubeTrafficRefusedDay")} hint={t("youtubeTrafficRefusedHint")} />
        <Stat tone={snapshot.lastDay.errors > 0 ? "errors" : "neutral"} icon={<CircleAlert />} value={number.format(snapshot.lastDay.errors)} label={t("youtubeTrafficErrorsDay")} hint={t("youtubeTrafficErrorsHint")} />
      </div>

      <div className="yt-traffic-block">
        <SectionHeader level={3} variant="uppercase" title={t("youtubeTrafficChartTitle")} />
        {snapshot.lastDay.requests === 0
          ? <EmptyState compact icon={<Activity />} title={t("youtubeTrafficEmpty")} />
          : <TrafficChart snapshot={snapshot} t={t} time={time} />}
        <div className="yt-traffic-totals">
          <Total label={t("youtubeTrafficLastHour")} value={number.format(snapshot.lastHour.requests)} />
          <Total label={t("youtubeTrafficLastDay")} value={number.format(snapshot.lastDay.requests)} />
          <Total label={t("youtubeTrafficInteractive")} value={number.format(snapshot.lastDay.interactive)} />
          <Total label={t("youtubeTrafficBackground")} value={number.format(snapshot.lastDay.background)} />
        </div>
      </div>

      <div className="yt-traffic-block">
        <SectionHeader level={3} variant="uppercase" title={t("youtubeTrafficByKind")} />
        <KindTable snapshot={snapshot} t={t} number={number} />
      </div>

      <div className="yt-traffic-block">
        <SectionHeader level={3} variant="uppercase" title={t("youtubeTrafficEvents")} />
        {snapshot.events.length === 0
          ? <Text tone="muted" size="sm">{t("youtubeTrafficNoEvents")}</Text>
          : <RevealList
              listClassName="ui-list ui-list--divided"
              items={snapshot.events}
              previewCount={5}
              showMore={t("showMore")}
              showLess={t("showLess")}
              renderRow={(event) => {
                const lowered = event.type === "reduced";
                return <ListRow
                  key={`${event.at}-${event.type}`}
                  aria-label={lowered
                    ? t("youtubeTrafficEventLowered", { before: event.rateBefore, after: event.rateAfter })
                    : t("youtubeTrafficEventRaised", { before: event.rateBefore, after: event.rateAfter })}
                  media={<span className={`yt-traffic-event-icon yt-traffic-event-icon--${lowered ? "down" : "up"}`}>{lowered ? <TrendingDown /> : <TrendingUp />}</span>}
                  title={<span className="yt-traffic-event-rate">{event.rateBefore}<span aria-hidden="true">→</span>{perMinute(event.rateAfter)}</span>}
                  description={lowered && event.kind ? t(KIND_LABELS[event.kind]) : undefined}
                  meta={<time dateTime={new Date(event.at).toISOString()} title={new Date(event.at).toLocaleString(locale)}>{formatTimeAgo(new Date(event.at).toISOString(), language)}</time>}
                />;
              }}
            />}
      </div>
    </div>;
}

function Stat({ tone, icon, value, label, hint }: { tone: "budget" | "observed" | "refused" | "errors" | "neutral"; icon: ReactNode; value: string; label: string; hint?: string }) {
  return <div className={`yt-traffic-stat yt-traffic-stat--${tone}`} title={hint}>
    <div className="yt-traffic-stat__icon">{icon}</div>
    <strong>{value}</strong>
    <span>{label}</span>
  </div>;
}

function Total({ label, value }: { label: string; value: string }) {
  return <div><span>{label}</span><strong>{value}</strong></div>;
}

function KindTable({ snapshot, t, number }: { snapshot: YouTubeTrafficSnapshot; t: Translate; number: Intl.NumberFormat }) {
  const kinds = (Object.keys(KIND_LABELS) as YouTubeTrafficKind[]).sort((a, b) => snapshot.byKind[b].requests - snapshot.byKind[a].requests);
  const largest = Math.max(1, ...kinds.map((kind) => snapshot.byKind[kind].requests));
  return <div className="yt-traffic-kinds" role="table" aria-label={t("youtubeTrafficByKind")}>
    <div className="yt-traffic-kinds__row yt-traffic-kinds__head" role="row">
      <span role="columnheader">{t("youtubeTrafficKindColumn")}</span>
      <span role="columnheader">{t("youtubeTrafficRequests")}</span>
      <span role="columnheader" title={t("youtubeTrafficRefusedHint")}>{t("youtubeTrafficRefused")}</span>
      <span role="columnheader" title={t("youtubeTrafficErrorsHint")}>{t("youtubeTrafficErrors")}</span>
    </div>
    {kinds.map((kind) => {
      const totals = snapshot.byKind[kind];
      return <div key={kind} className={`yt-traffic-kinds__row${totals.requests === 0 ? " is-idle" : ""}`} role="row">
        <span role="cell" className="yt-traffic-kinds__name">
          {t(KIND_LABELS[kind])}
          {totals.requests > 0 && <i className="yt-traffic-kinds__share" style={{ inlineSize: `${(totals.requests / largest) * 100}%` }} aria-hidden="true" />}
        </span>
        <strong role="cell">{number.format(totals.requests)}</strong>
        <strong role="cell" className={totals.refused > 0 ? "is-refused" : undefined}>{number.format(totals.refused)}</strong>
        <strong role="cell" className={totals.errors > 0 ? "is-error" : undefined}>{number.format(totals.errors)}</strong>
      </div>;
    })}
  </div>;
}

function TrafficChart({ snapshot, t, time }: { snapshot: YouTubeTrafficSnapshot; t: Translate; time: Intl.DateTimeFormat }) {
  const slots = Math.round(HISTORY_MS / snapshot.bucketMs);
  const lastStart = snapshot.now - (snapshot.now % snapshot.bucketMs);
  const byStart = new Map(snapshot.buckets.map((bucket) => [bucket.start, bucket]));
  const minutesPerBucket = snapshot.bucketMs / 60_000;
  const columns = Array.from({ length: slots }, (_, index) => {
    const start = lastStart - (slots - 1 - index) * snapshot.bucketMs;
    return { start, bucket: byStart.get(start) ?? null };
  });
  const peakRequests = Math.max(0, ...columns.map(({ bucket }) => bucket ? bucket.ok + bucket.refused + bucket.errors : 0));
  const peak = Math.max(1, peakRequests, ...columns.map(({ bucket }) => bucket ? bucket.rate * minutesPerBucket : 0));
  const scale = (value: number) => (value / peak) * CHART_HEIGHT;
  let previousRate: number | null = null;
  const budget = columns.map(({ bucket }, index) => {
    const rate = bucket?.rate ?? previousRate;
    previousRate = rate;
    return rate === null ? null : `${index},${CHART_HEIGHT - scale(rate * minutesPerBucket)} ${index + 1},${CHART_HEIGHT - scale(rate * minutesPerBucket)}`;
  }).filter((point): point is string => point !== null).join(" ");
  const ticks = [0, Math.round(slots / 4), Math.round(slots / 2), Math.round((slots * 3) / 4), slots - 1];

  return <figure className="yt-traffic-chart">
    <div className="yt-traffic-chart__header">
      <div className="yt-traffic-legend">
        <span><i className="yt-traffic-swatch yt-traffic-swatch--ok" />{t("youtubeTrafficChartAnswered")}</span>
        <span><i className="yt-traffic-swatch yt-traffic-swatch--refused" />{t("youtubeTrafficRefused")}</span>
        <span><i className="yt-traffic-swatch yt-traffic-swatch--errors" />{t("youtubeTrafficErrors")}</span>
        <span><i className="yt-traffic-swatch yt-traffic-swatch--budget" />{t("youtubeTrafficChartBudget")}</span>
      </div>
      <span className="yt-traffic-chart__peak">{t("youtubeTrafficChartPeak", { count: peakRequests })}</span>
    </div>
    <svg viewBox={`0 0 ${slots} ${CHART_HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={t("youtubeTrafficChartTitle")}>
      {[0.25, 0.5, 0.75].map((fraction) => <line key={fraction} className="yt-traffic-grid" x1={0} x2={slots} y1={CHART_HEIGHT * fraction} y2={CHART_HEIGHT * fraction} vectorEffect="non-scaling-stroke" />)}
      {columns.map(({ start, bucket }, index) => {
        if (!bucket) return null;
        const ok = scale(bucket.ok);
        const errors = scale(bucket.errors);
        const refused = scale(bucket.refused);
        return <g key={start}>
          <title>{`${time.format(start)} · ${t("youtubeTrafficChartAnswered")} ${bucket.ok} · ${t("youtubeTrafficRefused")} ${bucket.refused} · ${t("youtubeTrafficErrors")} ${bucket.errors}`}</title>
          <rect className="yt-traffic-bar--ok" x={index + 0.15} width={0.7} y={CHART_HEIGHT - ok} height={ok} />
          <rect className="yt-traffic-bar--errors" x={index + 0.15} width={0.7} y={CHART_HEIGHT - ok - errors} height={errors} />
          <rect className="yt-traffic-bar--refused" x={index + 0.15} width={0.7} y={CHART_HEIGHT - ok - errors - refused} height={refused} />
        </g>;
      })}
      {budget && <polyline className="yt-traffic-budget" points={budget} vectorEffect="non-scaling-stroke" />}
    </svg>
    <div className="yt-traffic-axis" aria-hidden="true">
      {ticks.map((index) => <span key={index}>{time.format(columns[index].start)}</span>)}
    </div>
  </figure>;
}
