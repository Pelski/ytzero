import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import "./FeedPage.css";
import { emit, subscribe } from "../events";
import { Link } from "react-router-dom";
import { ArrowRight, Clock, Eye, Inbox, Plus, RefreshCw, Upload } from "lucide-react";
import { api, type Bucket, type Channel, type Tag, type Video } from "../api";
import { useI18n } from "../i18n";
import { useDocumentTitle } from "../useDocumentTitle";
import { img } from "../img";
import ChildTimeRequestBanner from "../components/ChildTimeRequestBanner";
import ChildDownloadRequestBanner from "../components/ChildDownloadRequestBanner";
import EmptyArt from "../components/illustrations/EmptyArt";
import TagFilterBar from "../components/TagFilterBar";
import VideoCard from "../components/VideoCard";
import { keepsCard, videoAfterFeedback, WATCHED_FEEDBACK, type CardFeedback } from "../videoCardKeep";
import { VideoGridSkeleton } from "../components/LoadingState";
import { GRID_SIZES, persistGridSize, readGridSize, type GridSize } from "../gridSize";
import { Button, ButtonLink, Divider, EmptyState, IconButton, RevealRegion } from "../components/ui";
import { parseAppTimestamp } from "../dateTime";
import type { PlaybackQueueContext, PlayVideo } from "../playbackQueue";
import { filterChannelsByTags } from "./feedChannelFilter";
import { feedVideosAfterFeedback, shelfVideosAfterFeedback } from "./feedCardFeedback";
import { groupFeedByDay } from "./feedDayGroups";
import type { ScheduledProgressPlacement } from "../../../shared/scheduledProgressPlacement";

type AvatarChannel = Channel & { watch_count?: number; is_live?: number };

/**
 * Last Scheduled and Continue watching shelves seen in this app session. Returning to the feed
 * shows them at once while a fresh request runs in the background. Switching profiles reloads
 * the app, so the cache never carries one profile's shelves into another.
 */
const shelfCache: { queued: Video[] | null; inProgress: Video[] | null } = { queued: null, inProgress: null };
type FeedSort = "published" | "arrival";

const FEED_WEEKDAY_KEYS = [
  "feedDayWeekday0", "feedDayWeekday1", "feedDayWeekday2", "feedDayWeekday3",
  "feedDayWeekday4", "feedDayWeekday5", "feedDayWeekday6",
] as const;
const FEED_DAY_KEYS = { today: "feedDayToday", yesterday: "feedDayYesterday", beforeYesterday: "feedDayBeforeYesterday", earlier: "feedDayEarlier" } as const;

function FeedOnboarding() {
  const { t } = useI18n();
  return (
    <section className="feed-onboarding">
      <div className="feed-onboarding-icon"><Inbox /></div>
      <div className="feed-onboarding-copy">
        <span className="feed-onboarding-eyebrow">YT Zero</span>
        <h1>{t("feedOnboardingTitle")}</h1>
        <p>{t("feedOnboardingDescription")}</p>
      </div>
      <div className="feed-onboarding-actions">
        <ButtonLink variant="primary" to="/subscriptions" leadingIcon={<Plus size={16} />}>{t("feedOnboardingAddChannels")}</ButtonLink>
        <ButtonLink to="/import" leadingIcon={<Upload size={16} />}>{t("feedOnboardingImportTakeout")}</ButtonLink>
      </div>
      <div className="feed-onboarding-steps" aria-label={t("feedOnboardingHowItWorks")}>
        <div><span className="feed-onboarding-step-number">1</span><p>{t("feedOnboardingStepOne")}</p></div>
        <ArrowRight aria-hidden="true" />
        <div><span className="feed-onboarding-step-number">2</span><p>{t("feedOnboardingStepTwo")}</p></div>
        <ArrowRight aria-hidden="true" />
        <div><span className="feed-onboarding-step-number">3</span><p>{t("feedOnboardingStepThree")}</p></div>
      </div>
    </section>
  );
}

function ChannelAvatarRow({ selectedTags }: { selectedTags: number[] }) {
  const { t } = useI18n();
  const [channels, setChannels] = useState<AvatarChannel[]>([]);
  const scroll = useHScroll();

  useEffect(() => {
    let active = true;
    const loadChannels = async () => {
      const next = selectedTags.length === 0
        ? (await api.topChannels()).channels
        : filterChannelsByTags((await api.channels()).channels, selectedTags);
      if (active) setChannels(next);
    };
    void loadChannels().catch(() => {});
    const unsubscribe = subscribe("channels-changed", () => { void loadChannels().catch(() => {}); });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [selectedTags]);

  if (channels.length === 0) return null;

  return (
    <div className={`h-scroll-wrap channel-avatar-section${scroll.shadowLeft ? " shadow-left" : ""}${scroll.shadowRight ? " shadow-right" : ""}`}>
      <div className="channel-avatar-row" ref={scroll.ref}>
        {channels.map((ch) => (
          <Link key={ch.channel_id} to={`/channel/${ch.channel_id}`} className="channel-avatar-item">
            <div className="channel-avatar-wrap">
              {ch.thumbnail ? (
                <img className="channel-avatar-img" src={img(ch.thumbnail)} alt="" />
              ) : (
                <div className="channel-avatar-img channel-avatar-placeholder" />
              )}
              {ch.is_live === 1 && <span className="channel-avatar-live">{t("liveBadge")}</span>}
            </div>
            <span className="channel-avatar-name">{ch.title}</span>
            {ch.subscriber_count && (
              <span className="channel-avatar-subs">{ch.subscriber_count}</span>
            )}
          </Link>
        ))}
      </div>
    </div>
  );
}

const BUCKET_ORDER: Bucket[] = ["today", "tonight", "tomorrow", "tomorrow_evening", "weekend"];

function useHScroll() {
  const [shadowLeft, setShadowLeft] = useState(false);
  const [shadowRight, setShadowRight] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  const ref = useCallback((el: HTMLDivElement | null) => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    if (!el) return;
    const update = () => {
      setShadowLeft(el.scrollLeft > 4);
      setShadowRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 4);
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    const mo = new MutationObserver(update);
    mo.observe(el, { childList: true, subtree: false });
    cleanupRef.current = () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
      mo.disconnect();
    };
  }, []);

  return { ref, shadowLeft, shadowRight };
}

export default function FeedPage({
  onPlay,
  showToast,
  feedSort,
  keepWatchedInFeed,
  feedDayDividers,
  scheduledProgressPlacement,
  showTopChannels,
}: {
  onPlay: PlayVideo;
  showToast: (m: string) => void;
  feedSort: FeedSort;
  keepWatchedInFeed: boolean;
  feedDayDividers: boolean;
  scheduledProgressPlacement: ScheduledProgressPlacement;
  showTopChannels: boolean;
}) {
  const { t, timeZone } = useI18n();
  useDocumentTitle();
  const [videos, setVideos] = useState<Video[]>([]);
  const [queued, setQueued] = useState<Video[]>(() => shelfCache.queued ?? []);
  const [inProgress, setInProgress] = useState<Video[]>(() => shelfCache.inProgress ?? []);
  useEffect(() => { shelfCache.queued = queued; }, [queued]);
  useEffect(() => { shelfCache.inProgress = inProgress; }, [inProgress]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [selectedTags, setSelectedTags] = useState<number[]>(() => {
    try { return JSON.parse(sessionStorage.getItem("feedTags") ?? "[]"); } catch { return []; }
  });
  const [showAll, setShowAll] = useState(() => sessionStorage.getItem("feedShowAll") === "1");
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const refreshingRef = useRef(false);
  const [gridSize, setGridSize] = useState<GridSize>(readGridSize);
  const [inProgressExpanded, setInProgressExpanded] = useState(false);
  const [queuedExpanded, setQueuedExpanded] = useState(false);
  const [hasSubscriptions, setHasSubscriptions] = useState<boolean | null>(null);
  const [subscriptionStateLoading, setSubscriptionStateLoading] = useState(true);
  // Gates the full "start from scratch" walkthrough — separate from
  // hasSubscriptions so a profile with nothing followed yet, on an instance
  // that already has channels/videos (another profile, an import), gets a
  // lighter nudge instead of being told to start from zero.
  const [instanceHasData, setInstanceHasData] = useState<boolean | null>(null);
  const [enteringFeedVideoId, setEnteringFeedVideoId] = useState<string | null>(null);
  // Order of each card in the batch the last infinite-scroll page appended; those cards fade in.
  const [appearingOrder, setAppearingOrder] = useState<ReadonlyMap<string, number>>(() => new Map());
  const loadMoreRef = useRef<HTMLButtonElement>(null);
  const enteringFeedTimerRef = useRef<number | null>(null);
  const inProgressScroll = useHScroll();
  const queuedScroll = useHScroll();

  // Only the plain chronological feed grid gets a feed-context marker — the
  // queued/in-progress rows are different lists, so "next" there wouldn't
  // match what /feed/adjacent (and thus the autoplay setting) expects.
  const handleFeedPlay = useCallback((v: Video) => onPlay(v, {
    version: 1,
    kind: "feed",
    tags: selectedTags,
    showAll,
    sort: feedSort,
  }), [onPlay, selectedTags, showAll, feedSort]);
  const hScrollWrapRef = useRef<HTMLDivElement>(null);
  const [hCardWidth, setHCardWidth] = useState(220);
  const [hCardMin, setHCardMin] = useState(248);

  useEffect(() => {
    const read = () => setHCardMin(Number.parseInt(getComputedStyle(document.documentElement).getPropertyValue("--video-card-min"), 10) || 248);
    read();
    const unsubscribeChanged = subscribe("video-card-size-changed", read);
    const unsubscribeApplied = subscribe("video-card-size-applied", read);
    return () => { unsubscribeChanged(); unsubscribeApplied(); };
  }, []);

  useEffect(() => {
    const el = hScrollWrapRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      const min = hCardMin;
      const gap = 12;
      // Match CSS Grid's auto-fill calculation: gaps consume width too.
      // Without them, a 220 px preference could squeeze in one extra card.
      const cols = Math.max(1, Math.floor((w + gap) / (min + gap)));
      setHCardWidth(Math.max(min, Math.floor((w - (cols - 1) * gap) / cols)));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hCardMin]);

  useEffect(() => () => {
    if (enteringFeedTimerRef.current !== null) window.clearTimeout(enteringFeedTimerRef.current);
  }, []);

  const cardFeedbackRef = useRef(new Map<string, CardFeedback>());

  // A slow answer for an earlier tag selection, sort or "show all" must never
  // replace or extend the list for the current one.
  const feedQueryRef = useRef("");
  const load = useCallback(async (requestedPage = page) => {
    const query = JSON.stringify([selectedTags, showAll, feedSort]);
    feedQueryRef.current = query;
    if (requestedPage === 0) setLoading(true);
    else setLoadingMore(true);
    try {
      const feed = await api.feed({ tags: selectedTags, page: requestedPage, show_all: showAll, sort: feedSort });
      if (feedQueryRef.current !== query) return;
      const rows = feedVideosAfterFeedback(feed.videos, cardFeedbackRef.current, keepWatchedInFeed);
      setVideos((prev) => (requestedPage === 0 ? rows : [...prev, ...rows]));
      setAppearingOrder(requestedPage === 0 ? new Map() : new Map(rows.map((video, index) => [video.video_id, index])));
      setHasMore(feed.videos.length === 40);
      setLoading(false);
    } catch (error) {
      // A failed request must not leave the cleared list loading forever.
      if (feedQueryRef.current === query) setLoading(false);
      throw error;
    } finally {
      if (feedQueryRef.current === query) setLoadingMore(false);
    }
  }, [selectedTags, page, showAll, feedSort, keepWatchedInFeed]);

  useEffect(() => {
    load().catch(console.error);
  }, [load]);

  const loadTags = useCallback(() =>
    api.tags().then((r) => setTags(r.tags)).catch(console.error), []);

  const loadQueued = useCallback(() =>
    api.watchlist().then((r) => setQueued(shelfVideosAfterFeedback(r.videos, cardFeedbackRef.current))).catch(console.error), []);

  const loadInProgress = useCallback(() =>
    api.inProgress().then((r) => setInProgress(shelfVideosAfterFeedback(r.videos, cardFeedbackRef.current).filter((video) => video.is_short !== 1))).catch(console.error), []);

  useEffect(() => {
    loadTags();
    loadQueued();
    loadInProgress();
  }, [loadTags, loadQueued, loadInProgress]);

  const loadSubscriptionState = useCallback(() => {
    setSubscriptionStateLoading(true);
    return api.subscriptionState().then((r) => {
      setHasSubscriptions(r.has_subscriptions);
      setInstanceHasData(r.instance_has_data);
      setSubscriptionStateLoading(false);
    }).catch(console.error);
  }, []);

  useEffect(() => {
    loadSubscriptionState();
    return subscribe("channels-changed", loadSubscriptionState);
  }, [loadSubscriptionState]);

  useEffect(() => subscribe("tags-changed", loadTags), [loadTags]);
  useEffect(() => subscribe("queue-changed", loadQueued), [loadQueued]);

  // Infinite scroll
  useEffect(() => {
    const el = loadMoreRef.current;
    // Wait for the first page of a new selection before asking for the next one.
    if (!el || !hasMore || loading) return;
    const obs = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) setPage((p) => p + 1); },
      { rootMargin: "200px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, videos, loading]);

  const changeGridSize = (size: GridSize) => {
    setGridSize(size);
    persistGridSize(size);
  };

  // A new selection starts from an empty list: the cards of the previous one
  // must not stay on screen while the filtered feed is still loading.
  const startNewSelection = () => {
    setLoading(true);
    setPage(0);
    setVideos([]);
    setHasMore(false);
  };

  const toggleTag = (id: number) => {
    startNewSelection();
    setSelectedTags((s) => {
      const next = s.includes(id) ? s.filter((t) => t !== id) : [...s, id];
      sessionStorage.setItem("feedTags", JSON.stringify(next));
      return next;
    });
  };

  const toggleShowAll = () => {
    startNewSelection();
    const next = !showAll;
    setShowAll(next);
    if (next) sessionStorage.setItem("feedShowAll", "1");
    else {
      sessionStorage.removeItem("feedShowAll");
      // Hidden tags are only offered while everything is shown; a selection left on one would filter invisibly.
      const hiddenIds = new Set(tags.filter((tag) => tag.hidden_from_filters).map((tag) => tag.id));
      const visibleSelection = selectedTags.filter((id) => !hiddenIds.has(id));
      if (visibleSelection.length !== selectedTags.length) {
        setSelectedTags(visibleSelection);
        sessionStorage.setItem("feedTags", JSON.stringify(visibleSelection));
      }
    }
  };

  const clearTags = () => {
    startNewSelection();
    setSelectedTags([]);
    sessionStorage.removeItem("feedTags");
  };

  const refresh = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    emit("feed-refresh-started");
    setRefreshing(true);
    try {
      const r = await api.refresh();
      showToast(t("refreshed", { channels: r.channels, added: r.added }));
      setLoading(true);
      setPage(0);
      await load(0);
    } catch (e) {
      showToast(`${t("refreshError")} ${e instanceof Error ? e.message : e}`);
    } finally {
      refreshingRef.current = false;
      emit("feed-refresh-finished");
      setRefreshing(false);
    }
  }, [load, showToast, t]);

  const reloadView = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    emit("feed-refresh-started");
    setLoading(true);
    setPage(0);
    try {
      await Promise.all([
        load(0),
        loadTags(),
        loadQueued(),
        loadInProgress(),
        loadSubscriptionState(),
      ]);
    } catch (error) {
      console.error(error);
    } finally {
      refreshingRef.current = false;
      emit("feed-refresh-finished");
    }
  }, [load, loadTags, loadQueued, loadInProgress, loadSubscriptionState]);

  useEffect(() => subscribe("feed-view-reload-requested", () => { void reloadView(); }), [reloadView]);

  // A profile that keeps watched videos in the feed sees the card stay in place, marked watched,
  // with the full progress bar the watched appearance setting already draws.
  const handleFeedCardChanged = (videoId?: string, feedback?: CardFeedback) => {
    if (videoId && feedback) {
      cardFeedbackRef.current.set(videoId, feedback);
      setQueued((current) => current.filter((video) => video.video_id !== videoId));
      setInProgress((current) => current.filter((video) => video.video_id !== videoId));
    }
    if (videoId && feedback && keepWatchedInFeed && keepsCard(WATCHED_FEEDBACK, feedback)) {
      setVideos((current) => current.map((video) => video.video_id === videoId
        ? videoAfterFeedback(video, feedback)
        : video));
    } else if (videoId) {
      setVideos((current) => current.filter((video) => video.video_id !== videoId));
    }
    loadQueued();
    loadInProgress();
  };

  const handleInProgressChanged = (videoId?: string, feedback?: CardFeedback) => {
    if (!videoId) return;
    if (feedback) cardFeedbackRef.current.set(videoId, feedback);
    setInProgress((current) => current.filter((video) => video.video_id !== videoId));
    setQueued((current) => current.filter((video) => video.video_id !== videoId));
    loadQueued();

    // Both finishing and un-finishing a video take it out of Continue watching. It returns to the
    // chronological grid below either as unwatched again, or — for a profile that keeps watched
    // videos — marked watched.
    const returningFeedback = feedback === "unwatched" || (keepWatchedInFeed && feedback === "watched") ? feedback : null;
    if (!returningFeedback) {
      setVideos((current) => current.filter((video) => video.video_id !== videoId));
      loadInProgress();
      return;
    }

    api.inProgress().then((result) => {
      setVideos((current) => current.map((video) => video.video_id === videoId
        ? videoAfterFeedback(video, returningFeedback)
        : video));
      setEnteringFeedVideoId(videoId);
      setInProgress(shelfVideosAfterFeedback(result.videos, cardFeedbackRef.current).filter((video) => video.is_short !== 1));
      if (enteringFeedTimerRef.current !== null) window.clearTimeout(enteringFeedTimerRef.current);
      enteringFeedTimerRef.current = window.setTimeout(() => setEnteringFeedVideoId(null), 800);
    }).catch(console.error);
  };

  // Time-based queued sections — only show videos that have unlocked. A started one moves to
  // Continue watching instead when the profile lists it there only.
  const now = new Date();
  const startedIds = scheduledProgressPlacement === "continue" ? new Set(inProgress.map((video) => video.video_id)) : null;
  const dueQueuedVideos = queued
    .filter((v) => v.bucket && (!v.show_from || parseAppTimestamp(v.show_from) <= now) && !startedIds?.has(v.video_id))
    .sort((a, b) => {
      const bucketDiff = BUCKET_ORDER.indexOf(a.bucket!) - BUCKET_ORDER.indexOf(b.bucket!);
      if (bucketDiff !== 0) return bucketDiff;
      return parseAppTimestamp(a.show_from ?? 0).getTime() - parseAppTimestamp(b.show_from ?? 0).getTime();
    });
  // A profile requesting a chronological feed keeps partially watched videos
  // in their original position too. The Continue shelf still shows anything
  // outside the loaded feed (for example an external video or a later page).
  const feedIds = new Set(videos.map((video) => video.video_id));
  const continueVideos = keepWatchedInFeed
    ? inProgress.filter((video) => !feedIds.has(video.video_id))
    : inProgress;
  const inProgressIds = new Set(continueVideos.map((video) => video.video_id));
  const feedVideos = videos.filter((video) => !inProgressIds.has(video.video_id));
  const showQueuedSection = dueQueuedVideos.length > 0 && selectedTags.length === 0;
  const feedDayGroups = feedDayDividers
    ? groupFeedByDay(feedVideos, (video) => feedSort === "arrival" ? video.found_at : video.published_at, new Date(), timeZone)
    : null;
  // A labelled day divider already separates the prelude shelves from the feed.
  const showFeedPreludeDivider = (continueVideos.length > 0 || showQueuedSection) && !feedDayGroups?.length;
  const inProgressQueue: PlaybackQueueContext = { version: 1, kind: "in-progress" };
  const dueQueuedQueue: PlaybackQueueContext = { version: 1, kind: "watchlist", sort: "schedule", dueOnly: true };
  const renderFeedCard = (v: Video) => (
    <VideoCard
      key={v.video_id}
      video={v}
      onPlay={handleFeedPlay}
      onChanged={handleFeedCardChanged}
      keepAfter={keepWatchedInFeed ? WATCHED_FEEDBACK : undefined}
      entering={v.video_id === enteringFeedVideoId}
      appearOrder={appearingOrder.get(v.video_id)}
      showFoundTime={feedSort === "arrival"}
    />
  );

  if (!loading && !subscriptionStateLoading && instanceHasData === false) {
    return (
      <>
        <ChildTimeRequestBanner />
        <ChildDownloadRequestBanner />
        <FeedOnboarding />
      </>
    );
  }

  return (
    <>
      <ChildTimeRequestBanner />
      <ChildDownloadRequestBanner />
      <div className="toolbar" ref={hScrollWrapRef}>
        <TagFilterBar
          tags={showAll ? tags : tags.filter((t) => !t.hidden_from_filters)}
          selected={selectedTags}
          onToggle={toggleTag}
          onClearAll={clearTags}
          suffix={
            <button
              className={`chip${showAll ? " active" : ""}`}
              onClick={toggleShowAll}
              title={t("showAll")}
            >
              <Eye size={13} />
              {t("showAll")}
            </button>
          }
        />
        <div className="toolbar-right" style={{ display: "flex", gap: 4, alignItems: "center" }}>
          <IconButton label={t("refresh")} icon={<RefreshCw className={refreshing ? "spin" : undefined} />} onClick={refresh} disabled={refreshing} />
        </div>
      </div>

      {showTopChannels && <ChannelAvatarRow selectedTags={selectedTags} />}

      <RevealRegion open={continueVideos.length > 0}>
        <div className="continue-watching-section">
          <div className="time-section-header">
            <Clock size={16} />
            <span>{t("continueWatching")}</span>
          </div>
          <div className={`h-scroll-wrap${inProgressScroll.shadowLeft ? " shadow-left" : ""}${inProgressScroll.shadowRight ? " shadow-right" : ""}`}>
            <div
              id="continue-watching-list"
              className={`h-scroll-row h-scroll-row--${gridSize} mobile-preview-row${inProgressExpanded ? " is-expanded" : ""}`}
              ref={inProgressScroll.ref}
            >
              {continueVideos.map((v) => (
                <div key={v.video_id} className="h-scroll-card" style={{ width: hCardWidth }}>
                  <VideoCard video={v} onPlay={(video) => onPlay(video, video.playback_context ?? inProgressQueue)} onChanged={handleInProgressChanged} />
                </div>
              ))}
            </div>
          </div>
          {continueVideos.length > 3 && (
            <div className="mobile-preview-toggle">
              <Button
                size="sm"
                aria-expanded={inProgressExpanded}
                aria-controls="continue-watching-list"
                onClick={() => setInProgressExpanded((expanded) => !expanded)}
              >
                {t(inProgressExpanded ? "showLess" : "showMore")}
              </Button>
            </div>
          )}
        </div>
      </RevealRegion>

      <RevealRegion open={showQueuedSection}>
        <div className="time-section">
          <div className="time-section-header">
            <Clock size={16} />
            <span>{t("navWatchlist")}</span>
          </div>
          <div className={`h-scroll-wrap${queuedScroll.shadowLeft ? " shadow-left" : ""}${queuedScroll.shadowRight ? " shadow-right" : ""}`}>
            <div
              id="scheduled-feed-list"
              className={`h-scroll-row h-scroll-row--${gridSize} mobile-preview-row${queuedExpanded ? " is-expanded" : ""}`}
              ref={queuedScroll.ref}
            >
              {dueQueuedVideos.map((v) => (
                <div key={v.video_id} className="h-scroll-card" style={{ width: hCardWidth }}>
                  <VideoCard video={v} onPlay={(video) => onPlay(video, dueQueuedQueue)} onChanged={handleFeedCardChanged} />
                </div>
              ))}
            </div>
          </div>
          {dueQueuedVideos.length > 3 && (
            <div className="mobile-preview-toggle">
              <Button
                size="sm"
                aria-expanded={queuedExpanded}
                aria-controls="scheduled-feed-list"
                onClick={() => setQueuedExpanded((expanded) => !expanded)}
              >
                {t(queuedExpanded ? "showLess" : "showMore")}
              </Button>
            </div>
          )}
        </div>
      </RevealRegion>

      <RevealRegion open={showFeedPreludeDivider}><Divider /></RevealRegion>

      {videos.length === 0 && (loading || (selectedTags.length === 0 && subscriptionStateLoading)) ? (
        <VideoGridSkeleton gridSize={gridSize} />
      ) : videos.length === 0 ? (
        hasSubscriptions === false ? (
          <EmptyState
            art={<EmptyArt scene="noSubscriptions" />}
            title={t("feedEmptyNotFollowingTitle")}
            description={t("feedEmptyNotFollowingDescription")}
            action={<ButtonLink variant="primary" to="/subscriptions" leadingIcon={<Plus size={16} />}>{t("feedOnboardingAddChannels")}</ButtonLink>}
          />
        ) : selectedTags.length > 0 ? (
          <EmptyState
            icon={<Inbox />}
            title={t("feedEmptyNoTagMatchTitle")}
            description={t("feedEmptyNoTagMatchDescription")}
            action={<Button onClick={clearTags}>{t("feedEmptyNoTagMatchAction")}</Button>}
          />
        ) : (
          <EmptyState
            art={<EmptyArt scene="inboxZero" />}
            eyebrow={t("feedEmptyCaughtUpEyebrow")}
            title={t("feedEmptyCaughtUpTitle")}
            description={t("feedEmptyCaughtUpDescription")}
          />
        )
      ) : (
        <>
          {feedDayGroups ? feedDayGroups.map((group) => (
            <Fragment key={group.key}>
              <Divider label={t(group.label.kind === "weekday" ? FEED_WEEKDAY_KEYS[group.label.weekday] : FEED_DAY_KEYS[group.label.kind])} />
              <div className={`video-grid video-grid--${gridSize}`}>{group.items.map(renderFeedCard)}</div>
            </Fragment>
          )) : (
            <div className={`video-grid video-grid--${gridSize}`}>{feedVideos.map(renderFeedCard)}</div>
          )}
          {loadingMore && <VideoGridSkeleton count={4} gridSize={gridSize} />}
          {hasMore && !loadingMore && (
            <div className="load-more">
              <Button ref={loadMoreRef} onClick={() => setPage((p) => p + 1)}>{t("loadMore")}</Button>
            </div>
          )}
        </>
      )}

    </>
  );
}
