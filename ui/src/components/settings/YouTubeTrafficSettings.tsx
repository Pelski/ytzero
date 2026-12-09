import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, LoaderCircle, RefreshCw } from "lucide-react";
import { api, type YouTubeTrafficKind, type YouTubeTrafficSnapshot } from "../../api";
import { useI18n, type I18nKey } from "../../i18n";
import { Alert, Badge, Button, EmptyState, List, ListRow, SettingRow, SettingsSection, SettingsSectionSkeleton } from "../ui";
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

/** Live view of the adaptive YouTube request budget (Settings → System → YouTube traffic). */
export default function YouTubeTrafficSettings() {
  const { t, locale } = useI18n();
  const [snapshot, setSnapshot] = useState<YouTubeTrafficSnapshot | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    api.youtubeTraffic()
      .then((next) => { setSnapshot(next); setError(""); })
      .catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const time = useMemo(() => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }), [locale]);
  const perMinute = (count: number) => t("youtubeTrafficPerMinute", { count: Math.round(count * 10) / 10 });
  const summary = (totals: { requests: number; refused: number; errors: number }) => t("youtubeTrafficKindSummary", { requests: totals.requests, refused: totals.refused, errors: totals.errors });

  const refresh = <Button size="sm" onClick={load} disabled={loading} leadingIcon={loading ? <LoaderCircle className="spin" /> : <RefreshCw />}>{t("refresh")}</Button>;
  if (!snapshot) {
    return error ? <Alert variant="danger">{error}</Alert> : <SettingsSectionSkeleton rows={4} />;
  }

  return <div className="yt-traffic">
    {error && <Alert variant="danger">{error}</Alert>}
    <SettingsSection title={t("youtubeTrafficNav")} description={t("youtubeTrafficIntro")}>
      <SettingRow label={snapshot.paused ? t("youtubeTrafficStatusPaused", { time: time.format(snapshot.paused.retryAt) }) : t("youtubeTrafficStatusRunning")}>
        <div className="yt-traffic-actions">
          {snapshot.backgroundWaiting > 0 && <Badge variant="neutral">{t("youtubeTrafficWaiting", { count: snapshot.backgroundWaiting })}</Badge>}
          <Badge variant={snapshot.paused ? "danger" : "success"}><Activity size={12} /></Badge>
          {refresh}
        </div>
      </SettingRow>
      <SettingRow label={t("youtubeTrafficBudget")} description={t("youtubeTrafficBudgetHint")}>
        <Badge variant="accent">{perMinute(snapshot.ratePerMinute)}</Badge>
      </SettingRow>
      <SettingRow label={t("youtubeTrafficObserved")} description={t("youtubeTrafficObservedHint")}>
        <Badge>{perMinute(snapshot.observedPerMinute)}</Badge>
      </SettingRow>
      <SettingRow
        label={t("youtubeTrafficThreshold")}
        description={snapshot.ceiling
          ? t("youtubeTrafficThresholdHint", { rate: Math.round(snapshot.ceiling.perMinute * 10) / 10, time: time.format(snapshot.ceiling.expiresAt) })
          : t("youtubeTrafficNoThreshold")}
      >
        {snapshot.ceiling ? <Badge variant="warning">{perMinute(snapshot.ceiling.perMinute)}</Badge> : <Badge variant="success">—</Badge>}
      </SettingRow>
      <SettingRow label={t("youtubeTrafficLastHour")} description={`${t("youtubeTrafficInteractive")}: ${snapshot.lastHour.interactive} · ${t("youtubeTrafficBackground")}: ${snapshot.lastHour.background}`}>
        <span className="yt-traffic-summary">{summary(snapshot.lastHour)}</span>
      </SettingRow>
      <SettingRow label={t("youtubeTrafficLastDay")} description={`${t("youtubeTrafficInteractive")}: ${snapshot.lastDay.interactive} · ${t("youtubeTrafficBackground")}: ${snapshot.lastDay.background}`}>
        <span className="yt-traffic-summary">{summary(snapshot.lastDay)}</span>
      </SettingRow>
    </SettingsSection>

    <SettingsSection title={t("youtubeTrafficChartTitle")} description={t("youtubeTrafficChartDescription")}>
      {snapshot.lastDay.requests === 0
        ? <EmptyState compact icon={<Activity />} title={t("youtubeTrafficEmpty")} />
        : <TrafficChart snapshot={snapshot} label={t("youtubeTrafficChartTitle")} time={time} />}
      <div className="yt-traffic-legend">
        <span><i className="yt-traffic-swatch yt-traffic-swatch--ok" />{t("youtubeTrafficChartAnswered")}</span>
        <span><i className="yt-traffic-swatch yt-traffic-swatch--refused" />{t("youtubeTrafficRefused")}</span>
        <span><i className="yt-traffic-swatch yt-traffic-swatch--errors" />{t("youtubeTrafficErrors")}</span>
        <span><i className="yt-traffic-swatch yt-traffic-swatch--budget" />{t("youtubeTrafficChartBudget")}</span>
      </div>
    </SettingsSection>

    <SettingsSection title={t("youtubeTrafficByKind")}>
      <List>
        {(Object.keys(KIND_LABELS) as YouTubeTrafficKind[]).map((kind) => {
          const totals = snapshot.byKind[kind];
          return <ListRow key={kind} title={t(KIND_LABELS[kind])} meta={summary(totals)}>
            {totals.refused > 0 && <Badge size="sm" variant="danger">{t("youtubeTrafficRefused")}: {totals.refused}</Badge>}
          </ListRow>;
        })}
      </List>
    </SettingsSection>

    <SettingsSection title={t("youtubeTrafficEvents")}>
      {snapshot.events.length === 0
        ? <EmptyState compact icon={<Activity />} title={t("youtubeTrafficNoEvents")} />
        : <List>
          {snapshot.events.map((event) => <ListRow
            key={`${event.at}-${event.type}`}
            title={event.type === "reduced"
              ? t("youtubeTrafficEventReduced", { kind: event.kind ? t(KIND_LABELS[event.kind]) : "", before: event.rateBefore, after: event.rateAfter, observed: event.observedPerMinute })
              : t("youtubeTrafficEventRaised", { before: event.rateBefore, after: event.rateAfter })}
            meta={new Date(event.at).toLocaleString(locale)}
            media={<Badge size="sm" variant={event.type === "reduced" ? "danger" : "success"}>{event.type === "reduced" ? "↓" : "↑"}</Badge>}
          />)}
        </List>}
    </SettingsSection>
  </div>;
}

function TrafficChart({ snapshot, label, time }: { snapshot: YouTubeTrafficSnapshot; label: string; time: Intl.DateTimeFormat }) {
  const slots = Math.round(HISTORY_MS / snapshot.bucketMs);
  const lastStart = snapshot.now - (snapshot.now % snapshot.bucketMs);
  const byStart = new Map(snapshot.buckets.map((bucket) => [bucket.start, bucket]));
  const minutesPerBucket = snapshot.bucketMs / 60_000;
  const columns = Array.from({ length: slots }, (_, index) => {
    const start = lastStart - (slots - 1 - index) * snapshot.bucketMs;
    return { start, bucket: byStart.get(start) ?? null };
  });
  const peak = Math.max(1, ...columns.map(({ bucket }) => bucket ? Math.max(bucket.ok + bucket.refused + bucket.errors, bucket.rate * minutesPerBucket) : 0));
  const scale = (value: number) => (value / peak) * CHART_HEIGHT;
  let previousRate: number | null = null;
  const budget = columns.map(({ bucket }, index) => {
    const rate = bucket?.rate ?? previousRate;
    previousRate = rate;
    return rate === null ? null : `${index},${CHART_HEIGHT - scale(rate * minutesPerBucket)}`;
  }).filter((point): point is string => point !== null).join(" ");
  const ticks = [0, Math.round(slots / 4), Math.round(slots / 2), Math.round((slots * 3) / 4), slots - 1];

  return <figure className="yt-traffic-chart">
    <svg viewBox={`0 0 ${slots} ${CHART_HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={label}>
      {columns.map(({ start, bucket }, index) => {
        if (!bucket) return null;
        const ok = scale(bucket.ok);
        const refused = scale(bucket.refused);
        const errors = scale(bucket.errors);
        return <g key={start}>
          <title>{`${time.format(start)} · ${bucket.ok} / ${bucket.refused} / ${bucket.errors}`}</title>
          <rect className="yt-traffic-bar--ok" x={index + 0.1} width={0.8} y={CHART_HEIGHT - ok} height={ok} />
          <rect className="yt-traffic-bar--errors" x={index + 0.1} width={0.8} y={CHART_HEIGHT - ok - errors} height={errors} />
          <rect className="yt-traffic-bar--refused" x={index + 0.1} width={0.8} y={CHART_HEIGHT - ok - errors - refused} height={refused} />
        </g>;
      })}
      {budget && <polyline className="yt-traffic-budget" points={budget} vectorEffect="non-scaling-stroke" />}
    </svg>
    <div className="yt-traffic-axis">
      {ticks.map((index) => <span key={index}>{time.format(columns[index].start)}</span>)}
    </div>
  </figure>;
}
