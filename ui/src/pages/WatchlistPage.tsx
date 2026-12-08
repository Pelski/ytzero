import { useCallback, useEffect, useState } from "react";
import "./WatchlistPage.css";
import { Coffee, Sun, X } from "lucide-react";
import { Link } from "react-router-dom";
import { api, type Bucket, type Video } from "../api";
import { emit } from "../events";
import { useI18n, type I18nKey } from "../i18n";
import { useDocumentTitle } from "../useDocumentTitle";
import { SchedulePicker } from "../components/VideoScheduleActions";
import { formatVideoDuration, parseVideoDurationSeconds } from "../components/VideoCard";
import { DelayedSkeleton, SectionHeaderSkeleton } from "../components/LoadingState";
import { VideoThumbnail, watchProgress } from "../components/VideoThumbnail";
import { EmptyState, IconButton, LocalToast, PageHeader, SectionHeader, SelectMenu } from "../components/ui";
import EmptyArt from "../components/illustrations/EmptyArt";
import { img } from "../img";
import { addCalendarDays, appDayKey, formatAppDate, formatAppTime, parseAppTimestamp } from "../dateTime";
import type { PlaybackQueueContext, WatchlistSort } from "../playbackQueue";

const BUCKET_ORDER: Bucket[] = ["today", "tonight", "tomorrow", "tomorrow_evening", "weekend"];
const BUCKET_SECTIONS: { id: string; labelKey: I18nKey; Icon: typeof Sun; buckets: Bucket[] }[] = [
  { id: "today", labelKey: "groupToday", Icon: Sun, buckets: ["today", "tonight"] },
  { id: "tomorrow", labelKey: "groupTomorrow", Icon: Sun, buckets: ["tomorrow", "tomorrow_evening"] },
  { id: "weekend", labelKey: "groupWeekend", Icon: Coffee, buckets: ["weekend"] },
];

type TranslateFn = ReturnType<typeof useI18n>["t"];

const WATCHLIST_SORTS = ["schedule", "duration-asc", "duration-desc", "title-asc", "channel-asc"] as const;

function formatShowFrom(showFrom: string, t: TranslateFn, locale: string, timeZone: string): string {
  const targetDay = appDayKey(showFrom, timeZone);
  const today = appDayKey(new Date(), timeZone);
  const time = formatAppTime(showFrom, locale, timeZone);

  if (targetDay === today) return t("todayAtTime", { time });
  if (targetDay === addCalendarDays(today, 1)) return t("tomorrowAtTime", { time });

  const weekday = formatAppDate(showFrom, locale, timeZone, { weekday: "long" });
  const date = formatAppDate(showFrom, locale, timeZone, { day: "numeric", month: "short" });
  return t("scheduledAt", { weekday, date, time });
}

function WatchlistSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <DelayedSkeleton>
      <section className="bucket-section">
        <SectionHeaderSkeleton />
        <div className="scheduled-list" aria-hidden="true">
          {Array.from({ length: rows }, (_, index) => (
            <div className="scheduled-item" key={index}>
              <div className="skeleton watchlist-skeleton-thumb" />
              <div className="scheduled-info">
                <div className="skeleton skeleton-line skeleton-line-title" />
                <div className="skeleton skeleton-line skeleton-line-channel watchlist-skeleton-channel" />
              </div>
              <div className="scheduled-date"><div className="skeleton skeleton-line watchlist-skeleton-date" /></div>
              <div className="scheduled-actions">
                <div className="skeleton watchlist-skeleton-schedule" />
                <div className="skeleton watchlist-skeleton-remove" />
              </div>
            </div>
          ))}
        </div>
      </section>
    </DelayedSkeleton>
  );
}

export default function WatchlistPage() {
  const { t, bucketLabel, locale, timeZone } = useI18n();
  useDocumentTitle(t("navWatchlist"));
  const [videos, setVideos] = useState<Video[]>([]);
  const [loading, setLoading] = useState(true);
  const [scheduleToast, setScheduleToast] = useState<{ videoId: string; id: number } | null>(null);
  const [sort, setSort] = useState<WatchlistSort>(() => {
    const stored = sessionStorage.getItem("watchlistSort") as WatchlistSort | null;
    return stored && WATCHLIST_SORTS.includes(stored) ? stored : "schedule";
  });

  const load = useCallback(() => {
    api
      .watchlist()
      .then((r) => {
        setVideos(r.videos);
        setLoading(false);
      })
      .catch(console.error);
  }, []);

  useEffect(load, [load]);

  const bySchedule = (a: Video, b: Video) => {
    const bucketDiff = BUCKET_ORDER.indexOf(a.bucket!) - BUCKET_ORDER.indexOf(b.bucket!);
    if (bucketDiff !== 0) return bucketDiff;
    return parseAppTimestamp(a.show_from ?? 0).getTime() - parseAppTimestamp(b.show_from ?? 0).getTime();
  };
  // Videos without a known duration sort to the end in both directions.
  const byDuration = (direction: 1 | -1) => (a: Video, b: Video) => {
    const da = parseVideoDurationSeconds(a.duration);
    const db = parseVideoDurationSeconds(b.duration);
    if (da == null && db == null) return bySchedule(a, b);
    if (da == null) return 1;
    if (db == null) return -1;
    return (da - db) * direction;
  };
  const COMPARATORS: Record<WatchlistSort, (a: Video, b: Video) => number> = {
    schedule: bySchedule,
    "duration-asc": byDuration(1),
    "duration-desc": byDuration(-1),
    "title-asc": (a, b) => a.title.localeCompare(b.title, locale),
    "channel-asc": (a, b) => (a.channel_title ?? "").localeCompare(b.channel_title ?? "", locale),
  };
  const sortScheduled = (items: Video[]) => [...items].sort(COMPARATORS[sort]);

  const sections = BUCKET_SECTIONS.map((section) => ({
    ...section,
    items: sortScheduled(videos.filter((v) => v.bucket && section.buckets.includes(v.bucket))),
  })).filter((section) => section.items.length > 0);
  const playbackQueue: PlaybackQueueContext = { version: 1, kind: "watchlist", sort, dueOnly: false };

  return (
    <>
      <PageHeader
        title={t("navWatchlist")}
        actions={videos.length > 0 ? (
          <SelectMenu
            value={sort}
            label={t("watchlistSort")}
            options={[
              { value: "schedule", label: t("watchlistSortSchedule") },
              { value: "duration-asc", label: t("watchlistSortShortest") },
              { value: "duration-desc", label: t("watchlistSortLongest") },
              { value: "title-asc", label: t("watchlistSortTitle") },
              { value: "channel-asc", label: t("watchlistSortChannel") },
            ] as const}
            onChange={(next: WatchlistSort) => {
              setSort(next);
              sessionStorage.setItem("watchlistSort", next);
            }}
          />
        ) : loading ? <div className="skeleton watchlist-skeleton-sort" aria-hidden="true" /> : null}
      />
      {loading && videos.length === 0 ? (
        <WatchlistSkeleton />
      ) : videos.length === 0 ? (
        <EmptyState art={<EmptyArt scene="scheduleClear" />} title={t("watchlistEmpty")} description={t("watchlistEmptyHint")} />
      ) : (
        <>
          {sections.map(({ id, labelKey, Icon, items }) => {
            return (
              <section key={id} className="bucket-section">
                <SectionHeader icon={<Icon />} title={t(labelKey)} />
                <div className="scheduled-list">
                  {items.map((v) => (
                    <article key={v.video_id} className="scheduled-item">
                      <Link to={`/watch/${v.video_id}`} state={{ playbackQueue }} className="scheduled-thumb-link" aria-label={v.title} title={v.title}>
                        <VideoThumbnail src={img(v.thumbnail)} watched={v.watched === 1} progress={watchProgress(v.watch_position, v.watch_duration)} variant="scheduled">
                          {v.duration && v.is_short !== 1 && <span className="duration-badge">{formatVideoDuration(v.duration)}</span>}
                        </VideoThumbnail>
                      </Link>
                      <div className="scheduled-info">
                        <Link to={`/watch/${v.video_id}`} state={{ playbackQueue }} className="scheduled-title" title={v.title}>{v.title}</Link>
                        <div className="muted scheduled-channel">{v.channel_title}</div>
                      </div>
                      <div className="muted scheduled-date">
                        {v.show_from ? formatShowFrom(v.show_from, t, locale, timeZone) : ""}
                      </div>
                      <div className="scheduled-actions">
                        <SchedulePicker
                          layout="inline"
                          activeBucket={v.bucket}
                          onSelect={(bucket) => api.queue(v.video_id, bucket)
                            .then(() => { emit("queue-changed"); setScheduleToast({ videoId: v.video_id, id: Date.now() }); load(); })
                            .catch(console.error)}
                        />
                        <IconButton label={t("removeFromQueue")} onClick={() => api.dequeue(v.video_id).then(() => { emit("queue-changed"); load(); }).catch(console.error)}><X size={15} /></IconButton>
                        {scheduleToast?.videoId === v.video_id && <LocalToast key={scheduleToast.id}>{t("scheduledFeedback")}</LocalToast>}
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </>
      )}
    </>
  );
}
