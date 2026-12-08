import {
  Archive,
  ArrowDownToLine,
  CalendarCheck,
  CalendarX,
  Check,
  Eye,
  EyeOff,
  Heart,
  Headphones,
  Lock,
  MonitorPlay,
  ScanEye,
  Star,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import type { CSSProperties, MouseEvent, PointerEvent, ReactNode } from "react";
import { lazy, memo, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDrag } from "@use-gesture/react";
import { api, type Video } from "../api";
import { emit } from "../events";
import { formatTimeAgo, useI18n } from "../i18n";
import { img } from "../img";
import Tooltip from "./Tooltip";
import { VideoThumbnail, watchProgress } from "./VideoThumbnail";
import { BUCKET_ICONS, VideoScheduleActions } from "./VideoScheduleActions";
import { VideoCardPlaylistAction } from "./VideoCardPlaylistAction";
import { SessionPlayQueueAction } from "./SessionPlayQueueAction";
import { Badge } from "./ui";
import { useDeArrowBranding } from "../dearrow";
import { readAppliedVideoCardActionsMode, type VideoCardActionsMode } from "../videoCardActions";
import { videoCardSwipeEnabled } from "../videoCardSwipeRuntime";
import { keepsCard as listKeepsCard, videoAfterFeedback, type CardFeedback } from "../videoCardKeep";
import { useAppliedVideoCardActionConfig, type VideoCardActionConfig, type VideoCardActionId } from "../videoCardActionConfig";
import { otherPlaybackModeIsAudioOnly, playVideoInOtherPlaybackMode } from "../videoCardPlaybackMode";
import { claimVideoCardPreview, readVideoCardPreviewMode, releaseVideoCardPreview } from "../videoCardPreview";
import "./VideoGrid.css";
import "./VideoCard.css";
import "./VideoCardActionsBar.css";
import "./VideoCardMetadata.css";

const VideoCardHoverPreview = lazy(() => import("./VideoCardHoverPreview").then((module) => ({ default: module.VideoCardHoverPreview })));

export { BUCKET_ICONS } from "./VideoScheduleActions";
const SWIPE_THRESHOLD = 90;
const SWIPE_EXIT_GUTTER = 24;
const SWIPE_MAX_DRAG = 160;
const SWIPE_FEEDBACK_MS = 720;
const FINAL_EXIT_MS = 280;
const ACTION_HOVER_DELAY_MS = 3_000;
const VIDEO_PREVIEW_HOVER_DELAY_MS = 700;
export type { CardFeedback } from "../videoCardKeep";

/** Duration in seconds for sorting/comparing; null when the string is unparseable. */
export function parseVideoDurationSeconds(duration: string | null): number | null {
  if (!duration) return null;
  const raw = duration.trim();
  if (!raw) return null;
  const colonParts = raw.split(":").map((part) => part.trim());
  if (colonParts.length >= 2 && colonParts.every((part) => /^\d+$/.test(part))) {
    let seconds = 0;
    for (const part of colonParts) seconds = seconds * 60 + Number(part);
    return seconds;
  }
  const hourMatch = raw.match(/(\d+)\s*(?:h|hr|hrs|hour|hours|godz\.?|godzin|godziny)/i);
  const minuteMatch = raw.match(/(\d+)\s*(?:m|min|mins|minute|minutes|minut|minuty)/i);
  const secondMatch = raw.match(/(\d+)\s*(?:s|sec|secs|second|seconds|sek|sekund|sekundy)/i);
  if (hourMatch || minuteMatch || secondMatch) {
    return Number(hourMatch?.[1] ?? 0) * 3600 + Number(minuteMatch?.[1] ?? 0) * 60 + Number(secondMatch?.[1] ?? 0);
  }
  return /^\d+$/.test(raw) ? Number(raw) : null;
}

export function formatVideoDuration(duration: string | null): string {
  if (!duration) return "";
  const raw = duration.trim();
  if (!raw) return "";

  const colonParts = raw.split(":").map((part) => part.trim());
  if (colonParts.length >= 2 && colonParts.every((part) => /^\d+$/.test(part))) {
    let seconds = 0;
    for (const part of colonParts) seconds = seconds * 60 + Number(part);
    return formatDurationSeconds(seconds);
  }

  const hourMatch = raw.match(/(\d+)\s*(?:h|hr|hrs|hour|hours|godz\.?|godzin|godziny)/i);
  const minuteMatch = raw.match(/(\d+)\s*(?:m|min|mins|minute|minutes|minut|minuty)/i);
  const secondMatch = raw.match(/(\d+)\s*(?:s|sec|secs|second|seconds|sek|sekund|sekundy)/i);
  if (hourMatch || minuteMatch || secondMatch) {
    const seconds =
      Number(hourMatch?.[1] ?? 0) * 3600 +
      Number(minuteMatch?.[1] ?? 0) * 60 +
      Number(secondMatch?.[1] ?? 0);
    return formatDurationSeconds(seconds);
  }

  return raw;
}

function formatDurationSeconds(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;
}

function thumbnailColorStyle(videoId: string): CSSProperties {
  let hash = 2166136261;
  for (let index = 0; index < videoId.length; index++) {
    hash ^= videoId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  const firstHue = 194 + (Math.abs(hash) % 35);
  const secondHue = 218 + (Math.abs(hash >>> 8) % 34);
  return {
    "--thumbnail-color-a": `hsl(${firstHue} 68% 38%)`,
    "--thumbnail-color-b": `hsl(${secondHue} 66% 30%)`,
  } as CSSProperties;
}

export function VideoCard({
  video,
  onPlay,
  onChanged,
  showRestore,
  showChannelAvatar = true,
  searchResultLayout = false,
  onRemoveFromPlaylist,
  onRemoveFromHistory,
  isWatched,
  isLiked,
  showWatchProgress,
  selectable = false,
  selected = false,
  onSelectToggle,
  readOnly = false,
  allowReject = true,
  allowMarkWatched = true,
  keepAfter,
  entering = false,
  appearOrder,
  showFoundTime = false,
  processing = video.published_at == null || video.published_at === "",
  actionPreview,
}: {
  video: Video;
  onPlay: (v: Video) => void;
  onChanged: (videoId?: string, feedback?: CardFeedback) => void;
  showRestore?: boolean;
  showChannelAvatar?: boolean;
  searchResultLayout?: boolean;
  onRemoveFromPlaylist?: (videoId: string) => Promise<unknown>;
  onRemoveFromHistory?: (historyId: number) => Promise<unknown>;
  isWatched?: boolean;
  isLiked?: boolean;
  showWatchProgress?: boolean;
  /** Selection mode: clicking the card toggles it instead of playing; swipe and hover actions are disabled. */
  selectable?: boolean;
  selected?: boolean;
  onSelectToggle?: (videoId: string) => void;
  /** Preview mode (e.g. cleanup's "what stays" column): no swipe, no hover actions, still clickable to open. */
  readOnly?: boolean;
  /** Keep the archive/reject action and its left-swipe gesture available. */
  allowReject?: boolean;
  /** Keep watched/unwatched actions and the right-swipe gesture available. */
  allowMarkWatched?: boolean;
  /** Feedback kinds after which this list keeps the card. The card shows the usual confirmation,
   *  then returns in place carrying the new state instead of animating out. */
  keepAfter?: readonly CardFeedback[];
  /** Briefly animate a card that has just moved into this grid. */
  entering?: boolean;
  /** Position within a batch appended by infinite scroll: the card fades in, staggered by this order. */
  appearOrder?: number;
  /** Main-feed arrival view: show both YouTube publication and first-seen times. */
  showFoundTime?: boolean;
  /** Metadata is still being enriched; blur the thumbnail and show progress. */
  processing?: boolean;
  /** Settings-only mode: preserve the real card markup while replacing mutations with configurable drag handles. */
  actionPreview?: {
    config: VideoCardActionConfig;
    mode: VideoCardActionsMode;
    renderAction: (id: Exclude<VideoCardActionId, "schedule">) => ReactNode;
  };
}) {
  const deArrowBranding = useDeArrowBranding(video.video_id);
  const [showOriginalBranding, setShowOriginalBranding] = useState(false);
  const hasDeArrowBranding = Boolean(deArrowBranding?.title || deArrowBranding?.thumbnail);
  const displayTitle = showOriginalBranding ? video.title : deArrowBranding?.title || video.title;
  const displayThumbnail = showOriginalBranding ? video.thumbnail : deArrowBranding?.thumbnail || video.thumbnail;
  const { t, language, locale } = useI18n();
  const navigate = useNavigate();
  const [fading, setFading] = useState(false);
  const [removed, setRemoved] = useState(false);
  // Set the moment a kept action succeeds so the card already reads as watched or archived while
  // the parent list is still refetching; cleared once the incoming video carries the change.
  const [keptFeedback, setKeptFeedback] = useState<CardFeedback | null>(null);
  const [actionProximity, setActionProximity] = useState(0);
  const [actionsPinned, setActionsPinned] = useState(false);
  const [actionsHovered, setActionsHovered] = useState(false);
  const [downloadStatus, setDownloadStatus] = useState(video.download_status ?? null);
  const [swipeX, setSwipeX] = useState(0);
  const [swiping, setSwiping] = useState(false);
  const [committedDir, setCommittedDir] = useState<"left" | "right" | null>(null);
  const [committedFeedback, setCommittedFeedback] = useState<CardFeedback | null>(null);
  const [loadedThumbnailSrc, setLoadedThumbnailSrc] = useState<string | null>(null);
  const [previewActive, setPreviewActive] = useState(false);
  const canDownloadLocally = video.local_source !== 1 && video.live_status !== "live" && video.live_status !== "upcoming";
  const publishedTime = formatTimeAgo(video.published_at, language);
  const foundTime = formatTimeAgo(video.found_at ? `${video.found_at.replace(" ", "T")}Z` : null, language);
  const cardRef = useRef<HTMLDivElement>(null);
  const lastProximityRef = useRef(0);
  const delayedActionsTimerRef = useRef<number | null>(null);
  const previewTimerRef = useRef<number | null>(null);
  const blockNextThumbClickRef = useRef(false);
  const blockClickAfterDragRef = useRef(false);
  const dismissalStateRef = useRef(`${video.status}:${isWatched ?? video.watched === 1}`);
  const keptHoldRef = useRef(false);
  const shownVideo = keptFeedback ? videoAfterFeedback(video, keptFeedback) : video;
  const status = shownVideo.status;
  // A kept action already knows what it did to this card; otherwise the list decides.
  const watched = keptFeedback ? shownVideo.watched === 1 : isWatched ?? video.watched === 1;
  const appliedActionsMode = readAppliedVideoCardActionsMode();
  const swipeEnabledForDevice = videoCardSwipeEnabled();
  const appliedActionConfig = useAppliedVideoCardActionConfig();
  const actionConfig = actionPreview?.config ?? appliedActionConfig;
  const actionsInBar = (actionPreview?.mode ?? appliedActionsMode) === "bar_always";
  const actionsOpen = Boolean(actionPreview) || actionsPinned || actionsHovered || actionProximity > 0.52;
  const previewStartSeconds = video.watch_position && video.watch_duration && video.watch_position / video.watch_duration < 0.9
    ? Math.max(0, video.watch_position)
    : 0;

  const stopPreview = useCallback(() => {
    if (previewTimerRef.current != null) window.clearTimeout(previewTimerRef.current);
    previewTimerRef.current = null;
    releaseVideoCardPreview(stopPreview);
    setPreviewActive(false);
  }, []);

  useEffect(() => {
    const next = `${video.status}:${isWatched ?? video.watched === 1}`;
    if (dismissalStateRef.current === next) return;
    dismissalStateRef.current = next;
    // The incoming video now carries what a kept action applied ahead of the list.
    setKeptFeedback(null);
    // That action is still showing its confirmation and settles the card itself.
    if (keptHoldRef.current) return;
    // A parent list may keep the same video after refreshing its watched or
    // archive state. Reset the transient swipe dismissal so the updated card
    // can return without requiring a full page remount.
    setRemoved(false);
    setFading(false);
    setSwipeX(0);
    setSwiping(false);
    setCommittedDir(null);
    setCommittedFeedback(null);
  }, [isWatched, video.status, video.watched]);

  const schedulePreview = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || previewTimerRef.current != null || previewActive) return;
    const mode = readVideoCardPreviewMode();
    const downloaded = downloadStatus === "done";
    if (mode === "off" || (mode === "downloaded" && !downloaded) || selectable || readOnly || actionPreview
      || processing || video.local_source === 1 || video.is_private === 1 || video.live_status === "live" || video.live_status === "upcoming") return;
    previewTimerRef.current = window.setTimeout(() => {
      previewTimerRef.current = null;
      claimVideoCardPreview(stopPreview);
      setPreviewActive(true);
    }, VIDEO_PREVIEW_HOVER_DELAY_MS);
  };

  const exitLeft = () => {
    const cardWidth = cardRef.current?.getBoundingClientRect().width ?? SWIPE_MAX_DRAG;
    setSwipeX(-(cardWidth + SWIPE_EXIT_GUTTER));
  };

  const removeWithLayoutAnimation = (feedback?: CardFeedback) => {
    exitLeft();
    setFading(true);
    window.setTimeout(() => {
      setRemoved(true);
      onChanged(video.video_id, feedback);
    }, FINAL_EXIT_MS);
  };

  const keepsCard = (feedback?: CardFeedback) => listKeepsCard(keepAfter, feedback);

  /** Apply a kept action in place: mark the video, tell the list, then settle the card back. */
  const keepAfterAction = (feedback: CardFeedback) => {
    setKeptFeedback(feedback);
    keptHoldRef.current = true;
    onChanged(video.video_id, feedback);
    window.setTimeout(() => {
      keptHoldRef.current = false;
      setSwipeX(0);
      setFading(false);
      setCommittedDir(null);
      setCommittedFeedback(null);
    }, SWIPE_FEEDBACK_MS);
  };

  const fade = (fn: () => Promise<unknown>, feedback: CardFeedback) => {
    fn().then(() => {
      // A kept card needs no exit: the new watched or archived state is the confirmation.
      if (keepsCard(feedback)) {
        keepAfterAction(feedback);
        return;
      }
      setCommittedFeedback(feedback);
      setCommittedDir(feedback === "watched" ? "right" : "left");
      setFading(true);
      setTimeout(() => removeWithLayoutAnimation(feedback), 180);
    });
  };

  const act = (e: MouseEvent, fn: () => Promise<unknown>, feedback: CardFeedback) => {
    e.stopPropagation();
    fade(fn, feedback);
  };

  const queueAct = (fn: () => Promise<unknown>) =>
    fn().then((result) => {
      emit("queue-changed");
      return result;
    });

  const markWatched = () => api.complete(video.video_id);

  const markUnwatched = () => api.markUnwatched(video.video_id);

  const requestLocalDownload = (e: MouseEvent) => {
    e.stopPropagation();
    // Downloads off: send the user to the dedicated configuration instead of failing.
    if (!video.downloads_enabled) {
      navigate("/downloads?view=configuration");
      return;
    }
    setDownloadStatus("queued");
    api.requestDownload(video.video_id)
      .then((result) => setDownloadStatus(result.download?.status ?? "queued"))
      .catch(() => setDownloadStatus(video.download_status ?? null));
  };

  const cancelLocalDownload = (e: MouseEvent) => {
    e.stopPropagation();
    setDownloadStatus(null);
    api.removeDownload(video.video_id)
      .then(() => emit("queue-changed"))
      .catch(() => setDownloadStatus(video.download_status ?? null));
  };

  const bind = useDrag(
    ({ active, movement: [mx], tap, cancel, last }) => {
      if (tap || status === "archived") return;
      const allowedMovement = (mx < 0 && !allowReject) || (mx > 0 && !allowMarkWatched) ? 0 : mx;

      if (active) {
        setSwiping(true);
        if (Math.abs(allowedMovement) > 8) blockClickAfterDragRef.current = true;
        const clamped = Math.sign(allowedMovement) * Math.min(Math.abs(allowedMovement), SWIPE_MAX_DRAG);
        setSwipeX(clamped);
        // trigger early when well past threshold
        if (Math.abs(allowedMovement) > SWIPE_THRESHOLD * 1.8) {
          cancel();
          commitSwipe(allowedMovement);
        }
      }

      if (last) {
        setSwiping(false);
        commitSwipe(allowedMovement);
      }
    },
    {
      axis: "x",
      filterTaps: true,
      from: [0, 0],
      pointer: { capture: true },
      enabled: swipeEnabledForDevice && appliedActionsMode !== "off" && !selectable && !readOnly && (allowReject || allowMarkWatched),
    }
  );

  const commitSwipe = (mx: number) => {
    if (Math.abs(mx) >= SWIPE_THRESHOLD) {
      const dir = mx < 0 ? "left" : "right";
      if ((dir === "left" && !allowReject) || (dir === "right" && !allowMarkWatched)) {
        setCommittedDir(null);
        setCommittedFeedback(null);
        setSwipeX(0);
        return;
      }
      const cardWidth = cardRef.current?.getBoundingClientRect().width ?? SWIPE_MAX_DRAG;
      const exitX = (dir === "left" ? -1 : 1) * (cardWidth + SWIPE_EXIT_GUTTER);
      setSwiping(false);
      // The right swipe mirrors this card's own watched button: on an already watched video it
      // takes the mark back instead of completing it a second time.
      const feedback: CardFeedback = dir === "left" ? "rejected" : watched ? "unwatched" : "watched";
      setCommittedDir(dir);
      setCommittedFeedback(feedback);
      setSwipeX(exitX);
      setFading(true);
      const action = dir === "left"
        ? api.archiveVideo(video.video_id)
        : feedback === "unwatched" ? markUnwatched() : markWatched();
      action.then(() => {
        // The swipe reveal reads the same either way; a kept card then slides back marked.
        if (keepsCard(feedback)) {
          keepAfterAction(feedback);
          return;
        }
        setTimeout(() => removeWithLayoutAnimation(feedback), SWIPE_FEEDBACK_MS);
      });
    } else {
      setCommittedDir(null);
      setCommittedFeedback(null);
      setSwipeX(0);
    }
  };

  const getActionProximity = (rect: DOMRect, clientX: number, clientY: number) => {
    const targetX = rect.right - 24;
    const targetY = rect.top + 20;
    const distance = Math.hypot(clientX - targetX, clientY - targetY);
    const radius = Math.min(150, rect.width * 0.58);
    return Math.max(0, Math.min(1, 1 - distance / radius));
  };

  const updateActionProximity = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    const mode = readAppliedVideoCardActionsMode();
    if (mode === "off" || mode === "always" || mode === "bar_always" || mode === "on_demand") return;
    if ((e.target as HTMLElement).closest(".thumb-actions")) {
      setActionsHovered(true);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const next = getActionProximity(rect, e.clientX, e.clientY);
    if (Math.abs(next - lastProximityRef.current) < 0.025) return;
    lastProximityRef.current = next;
    if (mode === "delay") {
      if (next > 0.52) {
        if (delayedActionsTimerRef.current == null && actionProximity <= 0.52) {
          delayedActionsTimerRef.current = window.setTimeout(() => {
            delayedActionsTimerRef.current = null;
            setActionProximity(1);
          }, ACTION_HOVER_DELAY_MS);
        }
      } else {
        if (delayedActionsTimerRef.current != null) window.clearTimeout(delayedActionsTimerRef.current);
        delayedActionsTimerRef.current = null;
        setActionProximity(0);
      }
      return;
    }
    setActionProximity(next);
  };

  const toggleActions = (e: MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setActionsPinned((pinned) => {
      const next = !pinned;
      lastProximityRef.current = next ? 1 : 0;
      setActionProximity(next ? 1 : 0);
      return next;
    });
  };

  const resetActionProximity = (e: PointerEvent<HTMLDivElement>) => {
    // Touch pointers leave the element as soon as the finger is lifted. Keep
    // the menu open until an action or an explicit outside tap instead.
    if (e.pointerType !== "mouse") return;
    if (delayedActionsTimerRef.current != null) window.clearTimeout(delayedActionsTimerRef.current);
    delayedActionsTimerRef.current = null;
    lastProximityRef.current = 0;
    setActionProximity(0);
    setActionsHovered(false);
  };

  useEffect(() => () => {
    if (delayedActionsTimerRef.current != null) window.clearTimeout(delayedActionsTimerRef.current);
    stopPreview();
  }, [stopPreview]);

  useEffect(() => {
    if (!actionsOpen) return;
    const closeOnOutsideTap = (event: Event) => {
      if (cardRef.current?.contains(event.target as Node)) return;
      lastProximityRef.current = 0;
      setActionProximity(0);
      setActionsPinned(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideTap);
    return () => document.removeEventListener("pointerdown", closeOnOutsideTap);
  }, [actionsOpen]);

  const videoHref = `/watch/${video.video_id}`;

  const playFromLink = (e: MouseEvent<HTMLAnchorElement>) => {
    if (actionPreview) { e.preventDefault(); return; }
    if (selectable) {
      e.preventDefault();
      e.stopPropagation();
      onSelectToggle?.(video.video_id);
      return;
    }
    if (blockNextThumbClickRef.current || blockClickAfterDragRef.current) {
      blockNextThumbClickRef.current = false;
      blockClickAfterDragRef.current = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onPlay(video);
  };

  const absX = Math.abs(swipeX);
  const revealProgress = Math.min(1, absX / SWIPE_THRESHOLD);
  const swipeDir = swipeX < -4 ? "left" : swipeX > 4 ? "right" : null;
  const activeSwipeDir = committedDir ?? swipeDir;
  const revealFeedback: CardFeedback | null = committedFeedback
    ?? (activeSwipeDir === "right" ? (watched ? "unwatched" : "watched") : activeSwipeDir === "left" ? "rejected" : null);
  const RevealIcon = revealFeedback === "watched"
    ? Eye
    : revealFeedback === "unwatched"
      ? EyeOff
      : revealFeedback === "restored"
        ? Undo2
        : revealFeedback === "removed"
          ? Trash2
          : revealFeedback === "scheduled"
            ? CalendarCheck
            : revealFeedback === "unscheduled"
              ? CalendarX
              : Archive;
  const revealLabel = revealFeedback === "watched"
    ? t("watched")
    : revealFeedback === "unwatched"
      ? t("markUnwatched")
      : revealFeedback === "restored"
        ? t("restore")
        : revealFeedback === "removed"
          ? t("remove")
          : revealFeedback === "scheduled"
            ? t("scheduledFeedback")
            : revealFeedback === "unscheduled"
              ? t("scheduleRemovedFeedback")
              : t("reject");
  const revealClass = revealFeedback === "watched"
    ? "swipe-reveal--left"
    : revealFeedback === "unwatched"
      ? "swipe-reveal--unscheduled"
      : revealFeedback === "restored"
        ? "swipe-reveal--restored"
        : revealFeedback === "scheduled"
          ? "swipe-reveal--scheduled"
          : revealFeedback === "unscheduled"
            ? "swipe-reveal--unscheduled"
            : "swipe-reveal--right";
  const visibleActionIds = actionConfig.actions.filter((action) => !action.hidden).map((action) => action.id);
  const otherPlaybackModeIsAudio = otherPlaybackModeIsAudioOnly();
  const scheduleIndex = visibleActionIds.indexOf("schedule");
  const actionsBeforeSchedule = scheduleIndex < 0 ? visibleActionIds : visibleActionIds.slice(0, scheduleIndex);
  const actionsAfterSchedule = scheduleIndex < 0 ? [] : visibleActionIds.slice(scheduleIndex + 1);

  const renderSecondaryAction = (id: VideoCardActionId): ReactNode => {
    if (actionPreview && id !== "schedule") return actionPreview.renderAction(id);
    switch (id) {
      case "sessionQueue":
        return <SessionPlayQueueAction key={id} video={video} />;
      case "playlist":
        return <VideoCardPlaylistAction
          key={id}
          videoId={video.video_id}
          onOpenChange={(open) => {
            setActionsPinned(open);
            if (open) {
              lastProximityRef.current = 1;
              setActionProximity(1);
            }
          }}
        />;
      case "download":
        if (video.is_private === 1 || !canDownloadLocally) return null;
        if (video.downloads_enabled && (downloadStatus === "queued" || downloadStatus === "downloading")) {
          return <button key={id} className="action-btn" aria-label={t("cancelDownload")} onClick={cancelLocalDownload}><X /></button>;
        }
        if (!(video.downloads_enabled || video.downloads_allowed) || downloadStatus === "done") return null;
        return <Tooltip key={id} text={video.downloads_enabled ? t("downloadLocally") : t("enableDownloadsFeature")} portal={actionsInBar}>
          <button className="action-btn" aria-label={video.downloads_enabled ? t("downloadLocally") : t("enableDownloadsFeature")} onClick={requestLocalDownload}><ArrowDownToLine /></button>
        </Tooltip>;
      case "archive":
        return allowReject && status !== "archived" ? <Tooltip key={id} text={t("reject")} portal={actionsInBar}>
          <button className="action-btn" aria-label={t("reject")} onClick={(e) => act(e, () => api.archiveVideo(video.video_id), "rejected")}><Archive /></button>
        </Tooltip> : null;
      case "watched":
        return allowMarkWatched && watched ? <Tooltip key={id} text={t("markUnwatched")} portal={actionsInBar}>
          <button className="action-btn" aria-label={t("markUnwatched")} onClick={(e) => act(e, markUnwatched, "unwatched")}><EyeOff /></button>
        </Tooltip> : allowMarkWatched && status !== "archived" ? <Tooltip key={id} text={t("markWatched")} portal={actionsInBar}>
          <button className="action-btn" aria-label={t("markWatched")} onClick={(e) => act(e, markWatched, "watched")}><Eye /></button>
        </Tooltip> : null;
      case "restore":
        // A list that keeps rejected cards also has to offer the way back out of the archive.
        return showRestore || (status === "archived" && keepsCard("restored")) ? <button key={id} className="action-btn" aria-label={t("restore")} onClick={(e) => act(e, () => api.restore(video.video_id), "restored")}><Undo2 /></button> : null;
      case "remove":
        if (onRemoveFromPlaylist) return <button key={id} className="action-btn" aria-label={t("removeFromPlaylist")} onClick={(e) => act(e, () => onRemoveFromPlaylist(video.video_id), "removed")}><Trash2 /></button>;
        return onRemoveFromHistory && video.history_id != null ? <button key={id} className="action-btn" aria-label={t("removeFromHistory")} onClick={(e) => act(e, () => onRemoveFromHistory(video.history_id!), "removed")}><Trash2 /></button> : null;
      case "otherPlaybackMode": {
        if (otherPlaybackModeIsAudio && (video.is_private === 1 || video.members_only === 1 || video.live_status === "upcoming")) return null;
        const label = t(otherPlaybackModeIsAudio ? "playerAudioMode" : "playerAudioModeExit");
        const ModeIcon = otherPlaybackModeIsAudio ? Headphones : MonitorPlay;
        return <Tooltip key={id} text={label} portal={actionsInBar}>
          <button
            className="action-btn"
            aria-label={label}
            onClick={(event) => {
              event.stopPropagation();
              playVideoInOtherPlaybackMode(video, onPlay);
            }}
          ><ModeIcon /></button>
        </Tooltip>;
      }
      default:
        return null;
    }
  };

  const renderSecondaryRow = (ids: VideoCardActionId[], afterSchedule = false) => {
    const actions = ids.map(renderSecondaryAction).filter((action) => action != null);
    return actions.length > 0 ? <div className={`thumb-actions-row secondary${afterSchedule ? " secondary--after-schedule" : ""}`}>{actions}</div> : null;
  };

  const contentOpacity = Math.min(1, revealProgress * 2.5);
  const revealGap = swiping ? 10 : 0;
  const revealWidth = fading ? "100%" : Math.max(0, Math.min(absX, 160) - revealGap);

  const cardTransition = swiping
    ? "none"
    : fading
      ? "opacity 0.56s ease, transform 0.56s cubic-bezier(0.22, 1, 0.36, 1)"
      : "transform 0.5s cubic-bezier(0.34, 1.4, 0.64, 1)";

  const cardTilt = swiping || fading ? `rotateZ(${Math.sign(swipeX) * Math.min(1.2, absX / 120)}deg)` : "";
  const cardFadeScale = fading ? "scale(0.97)" : "";

  if (removed) return null;

  return (
    <div
      className={`swipe-wrap${fading ? " card-fading" : ""}${entering ? " video-card-entering" : appearOrder !== undefined ? " video-card-appearing" : ""}`}
      style={appearOrder !== undefined ? { "--video-card-appear-order": Math.min(appearOrder, 8) } as CSSProperties : undefined}
    >
      {revealFeedback && (
        <div className={`swipe-reveal ${revealClass}`} style={{ width: revealWidth, opacity: fading ? undefined : contentOpacity }}>
          <span className="swipe-reveal-icon">
            <RevealIcon size={22} />
          </span>
          <span className="swipe-reveal-label">{revealLabel}</span>
        </div>
      )}

      <div
        ref={cardRef}
        {...bind()}
        data-remote-group
        className={`video-card${watched ? " video-card--watched" : ""}${searchResultLayout ? " video-card--search-result" : ""}${actionPreview ? ` video-card-action-preview${actionPreview.mode === "bar_always" ? " is-bar" : ""}` : ""}`}
        style={{
          transform: `translateX(${swipeX}px) ${cardTilt} ${cardFadeScale}`,
          transition: cardTransition,
          touchAction: "pan-y",
          userSelect: "none",
          willChange: swiping ? "transform" : "auto",
        }}
      >
        {video.members_only === 1 && (
          <span className={`members-only-marker${isLiked && video.is_short === 1 ? " members-only-marker--stacked" : ""}`}>
            <span className="members-only-marker__icon" aria-label={t("membersOnly")}>
              <Star size={15} fill="currentColor" />
            </span>
          </span>
        )}
        <div
          className={`thumb-wrap${actionsOpen ? " controls-near" : ""}${processing ? " thumb-wrap--processing" : ""}`}
          style={{ "--actions-proximity": actionProximity } as CSSProperties}
          onPointerEnter={selectable || readOnly ? undefined : schedulePreview}
          onPointerMove={selectable || readOnly ? undefined : updateActionProximity}
          onPointerLeave={selectable || readOnly ? undefined : (event) => { resetActionProximity(event); stopPreview(); }}
        >
          {selectable && (
            <button
              type="button"
              className={`video-card-select-badge${selected ? " video-card-select-badge--checked" : ""}`}
              aria-pressed={selected}
              aria-label={t("selectVideo")}
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); onSelectToggle?.(video.video_id); }}
            >
              {selected && <Check size={14} />}
            </button>
          )}
          <Link
            to={videoHref}
            className="thumb-link"
            data-remote-primary
            onClick={playFromLink}
            onDragStart={(e) => e.preventDefault()}
            aria-label={displayTitle}
          >
              <span
                className={`video-card-thumbnail-color${loadedThumbnailSrc !== null ? " video-card-thumbnail-color--loaded" : ""}`}
                style={thumbnailColorStyle(video.video_id)}
                onLoadCapture={(event) => {
                  if ((event.target as HTMLElement).classList.contains("video-thumbnail-image")) setLoadedThumbnailSrc(displayThumbnail);
                }}
              >
                <VideoThumbnail
                  src={displayThumbnail}
                  fallbackSrc={deArrowBranding?.thumbnail && !showOriginalBranding ? video.thumbnail : undefined}
                  watched={watched}
                  progress={status !== "archived" || showWatchProgress
                    ? watchProgress(shownVideo.watch_position, shownVideo.watch_duration)
                    : null}
                  variant="card"
                  loading="lazy"
                  draggable={false}
                >
                  {video.is_private !== 1 && video.duration && video.is_short !== 1 && (
                    <span className="duration-badge">{formatVideoDuration(video.duration)}</span>
                  )}
                </VideoThumbnail>
              </span>
          </Link>
          {previewActive && <Suspense fallback={null}><VideoCardHoverPreview
            downloaded={downloadStatus === "done"}
            durationSeconds={parseVideoDurationSeconds(video.duration) ?? 0}
            muteLabel={t("playerMute")}
            onUnavailable={stopPreview}
            progressLabel={t("watchedStyleProgress")}
            startSeconds={previewStartSeconds}
            unmuteLabel={t("playerUnmute")}
            videoId={video.video_id}
          /></Suspense>}
          {previewActive && downloadStatus !== "done" && (
            <Link
              to={videoHref}
              className="video-card-hover-preview__open-video"
              onClick={playFromLink}
              onDragStart={(event) => event.preventDefault()}
              aria-hidden="true"
              tabIndex={-1}
            />
          )}
          {processing && <span className="video-card-processing" role="status" aria-label={t("processing")}><span className="video-card-processing__spinner" /></span>}
          {isLiked && video.is_short === 1 && (
            <span className="thumb-liked-badge"><Heart size={12} fill="currentColor" /></span>
          )}
          {(hasDeArrowBranding || downloadStatus === "done" || video.tubearchivist_available === 1) && (
            <div className="thumb-card-status-badges">
              {hasDeArrowBranding && (
                <span className="dearrow-preview-toggle-wrap">
                  <button
                    type="button"
                    className={`dearrow-preview-toggle${showOriginalBranding ? " active" : ""}`}
                    aria-pressed={showOriginalBranding}
                    aria-label={showOriginalBranding ? t("showDeArrowVersion") : t("showOriginalVersion")}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      setShowOriginalBranding((current) => !current);
                    }}
                  >
                    <ScanEye aria-hidden="true" />
                  </button>
                </span>
              )}
              {downloadStatus === "done" && (
                <span className="thumb-dl-badge" role="img" aria-label={t("downloaded")}><ArrowDownToLine size={11} aria-hidden="true" /></span>
              )}
              {video.tubearchivist_available === 1 && (
                <span className="thumb-ta-badge" role="img" aria-label={t("Available in TubeArchivist")}><Archive size={11} aria-hidden="true" /></span>
              )}
            </div>
          )}
          {video.live_status === "live" && (
            <span className="live-badge">
              <span className="pulse" /> {t("liveBadge")}
            </span>
          )}
          {video.live_status === "upcoming" && <span className="live-badge upcoming">{t("upcomingBadge")}</span>}
          {video.is_private === 1 && (
            <Badge variant="warning" size="sm" className="private-video-badge">
              <Lock size={11} /> {t("privateVideoBadge")}
            </Badge>
          )}
          {video.is_private !== 1 && video.is_short === 1 && video.live_status === "none" && <span className="short-badge">{t("shortBadge")}</span>}
          {(downloadStatus === "downloading" || downloadStatus === "queued") && (
            <div className="dl-progress-top" role="status" aria-label={downloadStatus === "queued" ? t("downloadQueued") : t("downloading")}>
              <div
                className={`dl-progress-top-fill${downloadStatus === "queued" ? " queued" : ""}`}
                style={downloadStatus === "downloading"
                  ? { width: `${Math.min(100, Math.max(3, video.download_progress ?? 0))}%` }
                  : undefined}
              />
            </div>
          )}
          {!selectable && (!readOnly || actionPreview) && (
          <div className="thumb-actions-zone">
            <button
              type="button"
              className="thumb-actions-peek"
              aria-label={t("moreActions")}
              aria-expanded={actionsOpen}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={toggleActions}
            >
              <span /><span /><span /><span />
            </button>
            <div
              className="thumb-actions"
              onPointerEnter={(e) => { if (e.pointerType === "mouse") setActionsHovered(true); }}
              onPointerLeave={(e) => { if (e.pointerType === "mouse") setActionsHovered(false); }}
            >
              {renderSecondaryRow(actionsBeforeSchedule)}
              {scheduleIndex >= 0 && <VideoScheduleActions
                video={video}
                variant={actionsInBar ? "bar" : "overlay"}
                onToggle={actionPreview
                  ? (event) => { event.preventDefault(); event.stopPropagation(); }
                  : (e, bucket, active) => act(
                    e,
                    () => queueAct(() => active ? api.dequeue(video.video_id) : api.queue(video.video_id, bucket)),
                    active ? "unscheduled" : "scheduled",
                  )}
              />}
              {renderSecondaryRow(actionsAfterSchedule, true)}
            </div>
          </div>
          )}
        </div>

        {searchResultLayout ? (
          <div className="card-body">
            <Tooltip text={displayTitle} pos="top" delay={450} className="tooltip-wrap--block tooltip-wrap--title tooltip-wrap--card-title">
              <Link to={videoHref} className="v-title" data-remote-skip onClick={playFromLink}>{displayTitle}</Link>
            </Tooltip>
            {(video.views != null || publishedTime) && (
              <div className="v-search-meta">
                {video.views != null && `${video.views.toLocaleString(locale)} ${t("views")}`}
                {video.views != null && publishedTime && " · "}
                {publishedTime}
              </div>
            )}
            <div className="v-search-channel">
              {showChannelAvatar && (
                <Link to={`/channel/${video.channel_id}`} className="card-avatar-link">
                  {video.channel_thumbnail ? (
                    <img className="card-ch-avatar" src={img(video.channel_thumbnail)} alt="" draggable={false} />
                  ) : (
                    <div className="card-ch-avatar card-ch-avatar-fallback">{video.channel_title.charAt(0).toUpperCase()}</div>
                  )}
                </Link>
              )}
              <Link to={`/channel/${video.channel_id}`} className="v-channel">{video.channel_title}</Link>
            </div>
          </div>
        ) : (
          <div className="card-body">
            {showChannelAvatar && (
              <Link to={`/channel/${video.channel_id}`} className="card-avatar-link">
                {video.channel_thumbnail ? (
                  <img className="card-ch-avatar" src={img(video.channel_thumbnail)} alt="" draggable={false} />
                ) : (
                  <div className="card-ch-avatar card-ch-avatar-fallback">
                    {video.channel_title.charAt(0).toUpperCase()}
                  </div>
                )}
              </Link>
            )}
            <div className="card-info">
              <Tooltip text={displayTitle} pos="top" delay={450} className="tooltip-wrap--block tooltip-wrap--title tooltip-wrap--card-title">
                <Link to={videoHref} className="v-title" data-remote-skip onClick={playFromLink}>
                  {displayTitle}
                </Link>
              </Tooltip>
              <div className="v-channel-meta">
                <Link to={`/channel/${video.channel_id}`} className={`v-channel${publishedTime ? "" : " no-date"}`}>
                  {video.channel_title}
                </Link>
                {publishedTime && !showFoundTime && <span className="v-time">{publishedTime}</span>}
                {showFoundTime && foundTime && (
                  <span className="v-time v-time--arrival">
                    {publishedTime && (
                      <span className="v-time-item" aria-label={t("uploadedTime", { time: publishedTime })}>
                        <Upload size={13} aria-hidden="true" />
                        <span>{publishedTime}</span>
                      </span>
                    )}
                    <span className="v-time-item" aria-label={t("foundTime", { time: foundTime })}>
                      <Eye size={13} aria-hidden="true" />
                      <span>{foundTime}</span>
                    </span>
                  </span>
                )}
              </div>
              {video.source_playlist_id && video.source_playlist_title && (
                <Link className="v-source-playlist" to={`/playlist/${video.source_playlist_id}`}>{video.source_playlist_title}</Link>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default memo(VideoCard);
