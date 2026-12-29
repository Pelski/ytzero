import { lazy, Suspense, useEffect, useState, type CSSProperties } from "react";
import "./WatchPage.css";
import { emitToast } from "../events";
import { Link } from "react-router-dom";
import {
  Archive,
  AlertTriangle,
  ArrowDownToLine,
  Bookmark,
  BookmarkPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Clapperboard,
  Copy,
  Captions,
  EllipsisVertical,
  ExternalLink,
  Gauge,
  HardDrive,
  LoaderCircle,
  MonitorPlay,
  Pause,
  Pin,
  PinOff,
  Play,
  Share2,
  SkipForward,
  ThumbsUp,
  Trash2,
  Undo2,
  UsersRound,
} from "lucide-react";
import { api, SB_CATEGORIES } from "../api";
import { resolvePlaybackSpeeds } from "../../../shared/playbackSpeeds";
import { formatPlaylistVideoCount, formatTimeAgo, formatViewsCount } from "../i18n";
import TagChip from "../components/TagChip";
import LocalPlayer from "../components/LocalPlayer";
import Popconfirm from "../components/Popconfirm";
import PlaylistPicker from "../components/PlaylistPicker";
import { formatVideoDuration, parseVideoDurationSeconds } from "../components/VideoCard";
import { VideoThumbnail, watchProgress } from "../components/VideoThumbnail";
import { SchedulePicker, VideoScheduleActions } from "../components/VideoScheduleActions";
import UpNextOverlay from "../components/UpNextOverlay";
import { img, videoThumbnail } from "../img";
import { Alert, Button, ButtonAnchor, Checkbox, IconButton, Input, LocalToast, Menu, MenuItem, MenuSeparator, MenuStatus, Popover, ScrollArea, Switch } from "../components/ui";
import { WatchPanel } from "../components/WatchPanel";
import VideoCreators from "../components/VideoCreators";
import { SessionPlayQueueAction } from "../components/SessionPlayQueueAction";
import Tooltip from "../components/Tooltip";
import { markYouTubeUrl } from "../youtubeUrl";
import VideoComments from "../components/VideoComments";
import BookmarkEditor from "../components/BookmarkEditor";
import PublicShareControl from "../components/PublicShareControl";
import SocialShareDialog from "../components/social/SocialShareDialog";
import { getWatchTogetherLabels, WatchTogetherJoinStatus, WatchTogetherPanelSlot } from "../components/social/WatchTogetherWatchUi";
import YoutubeReferrerAlert from "../components/watch/YoutubeReferrerAlert";
import WatchChapterPanel from "../components/watch/WatchChapterPanel";
import WatchVideoDescription from "../components/watch/WatchVideoDescription";
import WatchPlaylistPanel from "../components/watch/WatchPlaylistPanel";
import WatchPlayerModeToggle from "../components/watch/WatchPlayerModeToggle";
import WatchRestrictedPlayer from "../components/watch/WatchRestrictedPlayer";
import WatchLiveChat, { type WatchLiveChatPlacement } from "../components/watch/WatchLiveChat";
import { useMediaQuery } from "../useMediaQuery";
import { colonDurationToSeconds, formatWatchTime } from "./watchRuntime";
import { resolveWatchAudioSources } from "./watchAudioMode";
import { useWatchPageController } from "./useWatchPageController";
import WatchPlayerFeedback from "./WatchPlayerFeedback";
import { useProfileAudioMode } from "../audioModePreference";
import { useAppliedVideoCardActionConfig } from "../videoCardActionConfig";
const TranscriptDialog = lazy(() => import("../components/TranscriptDialog"));
const AudioModePlayer = lazy(() => import("../components/AudioModePlayer"));
// TV playback controls load only where the browser can use them: Google Cast
// in Chromium on secure pages, AirPlay in Safari. Hidden until device testing
// is finished; the server-side media tickets stay available.
const TV_PLAYBACK_ENABLED = false;
const WatchCastControl = lazy(() => import("../components/watch/WatchCastControl"));
const WatchAirPlayControl = lazy(() => import("../components/watch/WatchAirPlayControl"));
const castSupported = TV_PLAYBACK_ENABLED && window.isSecureContext && "chrome" in window;
const airPlaySupported = TV_PLAYBACK_ENABLED && "WebKitPlaybackTargetAvailabilityEvent" in window;

export default function WatchPage() {
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [audioMode, setAudioMode] = useProfileAudioMode();
  const videoCardActionConfig = useAppliedVideoCardActionConfig();
  const showSchedulingRow = videoCardActionConfig.actions.some((action) => action.id === "schedule" && !action.hidden);
  const showSessionQueueAction = videoCardActionConfig.actions.some((action) => action.id === "sessionQueue" && !action.hidden);
  // The controller derives the effective active state from video/profile/room
  // eligibility before it decides whether to mount the iframe.
  const controller = useWatchPageController(audioMode);
  const activeVideoId = controller?.id;
  const focusPlayerKind = controller?.playerKind;
  const focusAudioActive = controller?.audioActive;
  const focusPlayerWrapRef = controller?.playerWrapRef;
  const playerReady = Boolean(controller);
  useEffect(() => {
    const wrap = focusPlayerWrapRef?.current;
    if (!activeVideoId || !wrap || (!focusAudioActive && !["local", "stream", "direct", "youtube"].includes(focusPlayerKind ?? ""))) return;
    // The top bar survives route changes. Focus the player surface, keeping
    // YouTube keys in this document: iframe key events cannot reach F here.
    const focusPlayer = () => {
      const target = wrap.querySelector<HTMLElement>(focusAudioActive ? ".audio-mode-player" : focusPlayerKind === "youtube" ? ".watch-player-yt" : ".lp-video");
      if (!target) return false;
      target.focus({ preventScroll: true });
      return true;
    };
    if (focusPlayer()) return;
    const observer = new MutationObserver(() => {
      if (focusPlayer()) observer.disconnect();
    });
    observer.observe(wrap, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [activeVideoId, focusAudioActive, focusPlayerKind, focusPlayerWrapRef, playerReady]);
  // Matches WatchPage.css: at this width the side column drops below the main one.
  const singleColumn = useMediaQuery("(max-width: 1280px)");
  if (!controller) return null;
  const {
    activePlaylistItemRef,
    audioActive,
    audioModeAvailable,
    appUrl,
    backgroundDownload,
    cancelOrRemoveDownload,
    canPlayNextVideo,
    canPlayPreviousVideo,
    captionsDefaultLang,
    captionsDefaultOn,
    capturePlaybackPosition,
    changeSpeed,
    changeSubtitleSize,
    chapters,
    childCanRequestDownload,
    childDownloadRequest,
    childDownloadsOnly,
    childRequestError,
    childRequesting,
    chooseYouTube,
    cinemaMode,
    cinemaVisible,
    commentsMode,
    copyKey,
    copyShareLink,
    currentPlaybackSeconds,
    createPlaylist,
    creatorHandles,
    disabledSegs,
    downloadFeedbackKind,
    downloadFeedbackVisible,
    downloadRequestError,
    downloadStatus,
    downloadSubtitleLanguages,
    downloadsEnabled,
    dismissUpNextVideo,
    exitStreaming,
    exitDirectStream,
    directProgressive,
    goToUpNextVideo,
    handleEnded,
    id,
    isChildProfile,
    keyboardSeekSeconds,
    language,
    likeButtonRef,
    membersOnlyNotice,
    moreOpen,
    moreView,
    newPlaylistIcon,
    newPlaylistName,
    openPlaylistMenu,
    playerKind,
    playerRef,
    playerWrapRef,
    playNextVideo,
    playPreviousVideo,
    playlistId,
    playlistIndex,
    playlistItemsRef,
    playlistOpen,
    playbackStartSeconds,
    playlistSort,
    playlistVideos,
    playlists,
    playlistsLoading,
    privateVideoNotice,
    queue,
    related,
    reload,
    reloadDownloadedPlayer,
    requestChildDownload,
    requestDownload,
    requestYouTubePlayback,
    sbPaused,
    sbSegments,
    scheduleOpen,
    scheduleToast,
    screenshotFilenameTemplate,
    screenshotFormat,
    screenshotQuality,
    setCinemaMode,
    setDesktopPlaylistOpen,
    setDisabledSegs,
    setMoreOpen,
    setMoreView,
    setNewPlaylistIcon,
    setNewPlaylistName,
    setSbPaused,
    setScheduleOpen,
    setShareOpen,
    setShareWithTimestamp,
    setSocialShareOpen,
    setSourceChoice,
    setSpeedOpen,
    shouldAutoplayOnLoad,
    settings,
    shareLink,
    shareOpen,
    shareWithTimestamp,
    sharedStartSeconds,
    shortcutFeedback,
    showComments,
    showRelated,
    showShortcutFeedback,
    skipUpNextVideo,
    socialEnabled,
    socialShareOpen,
    speed,
    speedOpen,
    subtitleSize,
    t,
    toggleFeedAutoplay,
    toggleDownloadPinned,
    toggleLiked,
    togglePlaylist,
    toggleRelatedSchedule,
    upNextVideo,
    upNextLoadingNext,
    usingLocal,
    video,
    videoCreators,
    videoInfo,
    routePreview,
    videoMissing,
    videoPlaylists,
    waitError,
    waitProgress,
    watchTogether,
    watchTogetherEnabled,
    watchTogetherRoomId,
    watchTogetherTransportLocked,
    youtubeAutoplayBlocked,
    youtubeError,
    youtubeMounted,
    ytWrapRef,
  } = controller;
  const playbackSpeeds = resolvePlaybackSpeeds(settings?.player_speed_options, speed, video?.channel_playback_speed);
  const pendingVideoInfo = videoInfo ?? routePreview;

  const { errorText: watchTogetherError, transportLockLabel: watchTogetherTransportLockLabel } = getWatchTogetherLabels(watchTogether, t);
  const liveChatShown = video != null && video.local_source !== 1 && !isChildProfile;
  // Single column: right under the player. Theater on a wide screen: a column beside the
  // player. Watch together already holds those spots, so with a room the chat stays aside.
  const liveChatPlacement: WatchLiveChatPlacement = watchTogether.room ? "aside" : singleColumn ? "below" : cinemaMode ? "side" : "aside";
  return (
    <div className={`watch-layout${cinemaMode ? " theater" : ""}${watchTogether.room ? " together" : ""}${settings && !showRelated ? " watch-layout--no-related" : ""}`}>
      <div>
        <div className={`watch-player-stage${watchTogether.room ? " watch-player-stage--together" : ""}`}>
          <div className="cinema-player-wrap">
          {video && (
            <div
              className="player-glow"
              style={{ backgroundImage: `url(${videoThumbnail(video.thumbnail)})`, opacity: cinemaVisible ? 0.6 : 0 }}
            />
          )}
          <div className="watch-player-shell">
            <WatchPlayerModeToggle
              active={audioActive}
              available={audioModeAvailable}
              audioLabel={t("playerAudioMode")}
              videoLabel={t("playerAudioModeExit")}
              onToggle={(active) => { capturePlaybackPosition(); setAudioMode(active); }}
            />
            <div
              ref={playerWrapRef}
              className={`watch-player${audioActive ? " watch-player--audio" : ""}${usingLocal ? " watch-player--local" : ""}${watchTogetherTransportLocked ? " watch-player--transport-locked" : ""}`}
            >
              {/* Stays in the tree between videos: the iframe inside is reused, so
                  neither it nor fullscreen is lost when a playlist or queue advances. */}
              <div ref={ytWrapRef} className="watch-player-yt" hidden={!youtubeMounted} tabIndex={-1} data-remote-player data-remote-focusable aria-label={video?.title} />
              {audioActive && video ? (
                <Suspense fallback={null}>
                  <AudioModePlayer {...resolveWatchAudioSources({
                    videoId: video.video_id,
                    liveStatus: video.live_status,
                    downloadStatus: video.download_status,
                    localMediaSource: video.local_media_source,
                  })}
                    key={`${video.video_id}-${video.live_status}-audio-${sharedStartSeconds}`}
                    ref={playerRef}
                    live={video.live_status === "live"} videoId={video.video_id}
                    title={video.title} channelTitle={video.channel_title}
                    artworkUrl={videoThumbnail(video.thumbnail)}
                    startSeconds={video.live_status === "live" ? 0 : playbackStartSeconds}
                    playbackRate={video.live_status === "live" ? 1 : Number(speed)}
                    autoplay={shouldAutoplayOnLoad}
                    keyboardSeekSeconds={keyboardSeekSeconds}
                    onEnded={video.live_status === "live" ? undefined : handleEnded} onReload={reload}
                    onNext={canPlayNextVideo ? playNextVideo : undefined} onPrevious={canPlayPreviousVideo ? playPreviousVideo : undefined}
                  />
                </Suspense>
              ) : (membersOnlyNotice || (privateVideoNotice && playerKind !== "direct")) && video ? (
                <WatchRestrictedPlayer
                  kind={privateVideoNotice ? "private" : "members"}
                  thumbnailUrl={videoThumbnail(video.thumbnail)}
                  title={t(privateVideoNotice ? "privateVideoWatchTitle" : "membersOnlyWatchTitle")}
                  description={t(privateVideoNotice ? "privateVideoWatchDescription" : "membersOnlyWatchDescription")}
                  actionHref={membersOnlyNotice ? markYouTubeUrl(`https://www.youtube.com/watch?v=${video.video_id}`) : undefined}
                  actionLabel={membersOnlyNotice ? t("membersOnlyWatchAction") : undefined}
                />
              ) : playerKind === "stream" && video ? (
                <LocalPlayer
                  key={`${video.video_id}-native-${sharedStartSeconds}`}
                  ref={playerRef}
                  fullscreenRef={playerWrapRef}
                  live
                  liveLabel={t("watchStreamingBadge")}
                  durationSeconds={colonDurationToSeconds(video.duration)}
                  onError={exitStreaming} onExitStreaming={watchTogetherTransportLocked ? undefined : exitStreaming}
                  exitStreamingLabel={t("watchExitStreaming")}
                  src={api.hlsUrl(video.video_id)}
                  poster={videoThumbnail(video.thumbnail)}
                  autoplay={shouldAutoplayOnLoad}
                  transportLocked={watchTogetherTransportLocked}
                  startSeconds={playbackStartSeconds}
                  playbackRate={Number(speed)}
                  title={video.title}
                  channelTitle={video.channel_title}
                  artworkUrl={videoThumbnail(video.thumbnail)}
                  cinemaMode={cinemaMode}
                  onToggleCinema={() => setCinemaMode((mode) => !mode)}
                  onEnded={watchTogetherTransportLocked ? undefined : handleEnded}
                  onNext={canPlayNextVideo ? playNextVideo : undefined} onPrevious={canPlayPreviousVideo ? playPreviousVideo : undefined}
                  keyboardSeekSeconds={keyboardSeekSeconds} keyboardShortcuts={settings?.keyboard_shortcuts} frameRate={Number(settings?.enhance_frame_fps) || 30}
                  onShortcut={showShortcutFeedback}
                  screenshotFormat={screenshotFormat}
                  screenshotQuality={screenshotQuality}
                  screenshotFilenameTemplate={screenshotFilenameTemplate}
                  videoId={video.video_id}
                  downloaded={false}
                  ccDefaultOn={captionsDefaultOn}
                  ccDefaultLang={captionsDefaultLang}
                  preferredSubtitleLanguages={[captionsDefaultLang, ...downloadSubtitleLanguages]}
                  subtitleStyle={{
                    size: subtitleSize,
                    color: settings?.player_sub_color || "#ffffff",
                    bg: Number(settings?.player_sub_bg ?? 75),
                  }}
                  onSubtitleSizeChange={changeSubtitleSize}
                />
              ) : (playerKind === "local" || playerKind === "direct") && video ? (
                <LocalPlayer
                  key={`${video.video_id}-native-${sharedStartSeconds}`}
                  ref={playerRef}
                  fullscreenRef={playerWrapRef}
                  hls={video.local_source !== 1 && playerKind === "direct" && !directProgressive}
                  durationSeconds={parseVideoDurationSeconds(video.duration) ?? undefined}
                  src={video.local_source === 1 ? `/api/local-videos/${encodeURIComponent(video.video_id)}/media` : playerKind === "direct" ? (directProgressive ? api.directStreamUrl(video.video_id) : api.directHlsUrl(video.video_id)) : api.streamUrl(video.video_id)}
                  compatibilitySrc={playerKind === "local" && video.local_source !== 1 ? `${api.streamUrl(video.video_id)}?compat=1` : undefined}
                  poster={videoThumbnail(video.thumbnail)}
                  autoplay={shouldAutoplayOnLoad}
                  transportLocked={watchTogetherTransportLocked}
                  startSeconds={playbackStartSeconds}
                  playbackRate={Number(speed)}
                  title={video.title}
                  channelTitle={video.channel_title}
                  artworkUrl={videoThumbnail(video.thumbnail)}
                  chapters={chapters}
                  sbSegments={sbSegments}
                  cinemaMode={cinemaMode}
                  onToggleCinema={() => setCinemaMode((mode) => !mode)}
                  onEnded={watchTogetherTransportLocked ? undefined : handleEnded}
                  onNext={canPlayNextVideo ? playNextVideo : undefined} onPrevious={canPlayPreviousVideo ? playPreviousVideo : undefined}
                  keyboardSeekSeconds={keyboardSeekSeconds} keyboardShortcuts={settings?.keyboard_shortcuts} frameRate={Number(settings?.enhance_frame_fps) || 30}
                  onShortcut={showShortcutFeedback}
                  screenshotFormat={screenshotFormat}
                  screenshotQuality={screenshotQuality}
                  screenshotFilenameTemplate={screenshotFilenameTemplate}
                  videoId={video.local_source === 1 ? undefined : video.video_id}
                  downloaded={downloadStatus === "done"}
                  ccDefaultOn={captionsDefaultOn}
                  ccDefaultLang={captionsDefaultLang}
                  preferredSubtitleLanguages={[captionsDefaultLang, ...downloadSubtitleLanguages]}
                  subtitleStyle={{
                    size: subtitleSize,
                    color: settings?.player_sub_color || "#ffffff",
                    bg: Number(settings?.player_sub_bg ?? 75),
                  }}
                  onSubtitleSizeChange={changeSubtitleSize}
                  onError={video.local_source === 1 ? undefined : playerKind === "direct" ? exitDirectStream : undefined}
                  onDownload={video.local_source !== 1 && playerKind === "direct" && downloadsEnabled && downloadStatus !== "queued" && downloadStatus !== "downloading" ? requestDownload : undefined}
                  downloadLabel={t("downloadLocally")}
                />
              ) : playerKind === "youtube" ? null : playerKind === "loading" ? (
                <div className="wp-panel" style={video ? { backgroundImage: `url(${videoThumbnail(video.thumbnail)})` } : undefined}>
                  <div className="wp-panel-scrim" />
                  <div className="wp-panel-content" aria-busy="true">
                    <LoaderCircle className="spin" size={30} />
                  </div>
                </div>
              ) : video && (
                <div className="wp-panel" style={{ backgroundImage: `url(${videoThumbnail(video.thumbnail)})` }}>
                  <div className="wp-panel-scrim" />
                  {playerKind === "blocked" && (
                    <div className="wp-panel-content">
                      <ArrowDownToLine size={34} />
                      <h3>{t("watchChildDownloadsOnly")}</h3>
                      {downloadStatus === "queued" || downloadStatus === "downloading" ? (
                        <p className="wp-panel-sub">
                          <LoaderCircle className="spin" size={14} />{" "}
                          {downloadStatus === "queued" ? t("downloadQueued") : t("downloading")}
                        </p>
                      ) : childDownloadRequest?.status === "pending" ? (
                        <p className="wp-panel-sub">{t("childDownloadRequestWaiting")}</p>
                      ) : childDownloadRequest?.status === "approved" ? (
                        <p className="wp-panel-sub">{t("childDownloadRequestGranted")}</p>
                      ) : childDownloadRequest?.status === "denied" ? (
                        <p className="wp-panel-sub">{t("childDownloadRequestRefused")}</p>
                      ) : childCanRequestDownload ? (
                        <Button
                          variant="primary"
                          disabled={childRequesting}
                          onClick={requestChildDownload}
                        >
                          <ArrowDownToLine size={15} /> {t("childDownloadRequestAsk")}
                        </Button>
                      ) : null}
                      {childRequestError && <p className="wp-panel-sub wp-panel-error">{t("childDownloadRequestFailed")}</p>}
                    </div>
                  )}
                  {playerKind === "choice" && (
                    <div className="wp-panel-content">
                      <h3>{t("watchChoiceTitle")}</h3>
                      <div className="wp-choice-buttons">
                        <Button variant="primary" onClick={() => setSourceChoice("wait")}>
                          <ArrowDownToLine size={15} /> {t("watchChoiceWait")}
                        </Button>
                        <Button onClick={chooseYouTube}>
                          <MonitorPlay size={15} /> {t("watchChoiceYouTube")}
                        </Button>
                      </div>
                    </div>
                  )}
                  {playerKind === "waiting" && (
                    <div className="wp-panel-content">
                      {waitError ? (
                        <>
                          <h3>{t("downloadError")}</h3>
                          <p className="wp-panel-sub wp-panel-error">{waitError}</p>
                        </>
                      ) : (
                        <>
                          <LoaderCircle className="spin" size={30} />
                          <h3>{t("watchWaitingTitle")}</h3>
                          <div className="wp-wait-bar">
                            <div className="wp-wait-fill" style={{ width: `${waitProgress?.percent ?? 0}%` }} />
                          </div>
                          <p className="wp-panel-sub">
                            {waitProgress
                              ? `${Math.floor(waitProgress.percent)}%${waitProgress.speed ? ` · ${waitProgress.speed}` : ""}`
                              : t("downloadQueued")}
                          </p>
                          <p className="wp-panel-hint">{t("watchWaitingHint")}</p>
                        </>
                      )}
                      <Button onClick={chooseYouTube}>
                        <MonitorPlay size={15} /> {t("watchChoiceYouTube")}
                      </Button>
                    </div>
                  )}
                </div>
              )}
              {shortcutFeedback && <WatchPlayerFeedback key={shortcutFeedback.id} feedback={shortcutFeedback} keyboardSeekSeconds={keyboardSeekSeconds} />}
              {playerKind === "youtube" && !audioActive && youtubeAutoplayBlocked && (
                <button className="wp-autoplay-blocked" onClick={requestYouTubePlayback} aria-label={t("playerPlay")}>
                  <span className="wp-autoplay-blocked-cue" aria-hidden="true">
                    <Play size={16} /> {t("playerPlay")}
                  </span>
                </button>
              )}
              {upNextVideo && (
                <UpNextOverlay
                  video={upNextVideo}
                  autoplayEnabled={settings?.feed_autoplay_behavior !== "prompt"}
                  loadingNext={upNextLoadingNext}
                  onToggleAutoplay={toggleFeedAutoplay}
                  onPlayNow={goToUpNextVideo}
                  onSkip={skipUpNextVideo}
                  onDismiss={dismissUpNextVideo}
                />
              )}
            </div>
          </div>
          </div>
          <WatchTogetherPanelSlot controller={watchTogether} errorText={watchTogetherError} />
          {liveChatShown && liveChatPlacement !== "aside" && <WatchLiveChat key={liveChatPlacement} videoId={video.video_id} liveStatus={video.live_status} placement={liveChatPlacement} />}
        </div>
        <WatchTogetherJoinStatus controller={watchTogether} errorText={watchTogetherError} roomId={watchTogetherRoomId} />
        {playerKind === "youtube" && !audioActive && youtubeError === 153 && <YoutubeReferrerAlert />}
        {(video ?? pendingVideoInfo) && (
          <div className="watch-title-row">
            <h1 className="watch-title">{video?.title ?? pendingVideoInfo?.title}</h1>
            {playerKind === "local" && !audioActive && (
              <Tooltip text={t("watchLocalPlaybackTooltip")} pos="top" className="watch-local-source-tooltip">
                <span className="watch-local-source-icon" aria-label={t("watchLocalPlaybackTooltip")} tabIndex={0}>
                  <HardDrive size={15} aria-hidden="true" />
                </span>
              </Tooltip>
            )}
            {canPlayNextVideo && !upNextVideo && (
              <Tooltip text={t("nextVideo")} pos="top">
                <IconButton
                  variant="ghost"
                  size="sm"
                  className="watch-next-video"
                  label={t("nextVideo")}
                  icon={<SkipForward />}
                  onClick={playNextVideo}
                />
              </Tooltip>
            )}
          </div>
        )}
        {videoMissing && pendingVideoInfo && (
          <div className="watch-row watch-row--pending">
            <div className="watch-channel">
              <div className="watch-channel-top">
                <div>
                  <Link to={`/channel/${pendingVideoInfo.channelId}`} className="name channel-link">
                    {pendingVideoInfo.channelTitle}
                  </Link>
                </div>
              </div>
            </div>
            {!isChildProfile && (
              <ButtonAnchor
                href={markYouTubeUrl(`https://www.youtube.com/watch?v=${pendingVideoInfo.videoId}`)}
                target="_blank"
                rel="noreferrer"
                leadingIcon={<ExternalLink size={15} />}
              >YouTube</ButtonAnchor>
            )}
            <div className="watch-actions-placeholder" aria-hidden="true" />
          </div>
        )}
        {videoMissing && videoInfo && <WatchVideoDescription
          baseUrl={appUrl}
          channelHandles={creatorHandles}
          description={videoInfo.description}
          publishedAt={videoInfo.publishedAt}
          showYouTube={false}
          videoId={videoInfo.videoId}
          views={videoInfo.viewCount}
        />}
        {video && <div className="watch-row">
          <div className="watch-channel">
            <VideoCreators creators={videoCreators.length > 0 ? videoCreators : [{
              channelId: video.channel_id,
              title: video.channel_title,
              avatar: video.channel_thumbnail ?? "",
              subscriberCount: video.channel_subscriber_count ?? "",
              handle: "",
              isOwner: true,
            }]} />
          </div>
          <div className="watch-actions">
            <Button
              ref={likeButtonRef}
              className={`like-btn${video.liked === 1 ? " like-active" : ""}`}
              title={video.liked === 1 ? t("unlike") : t("like")}
              aria-pressed={video.liked === 1}
              onClick={toggleLiked}
            >
              <ThumbsUp fill={video.liked === 1 ? "currentColor" : "none"} />
              <span className="btn-label">{t("like")}</span>
            </Button>
            <WatchPlayerModeToggle placement="actions" active={audioActive} available={audioModeAvailable} audioLabel={t("playerAudioMode")} videoLabel={t("playerAudioModeExit")} onToggle={(active) => { capturePlaybackPosition(); setAudioMode(active); }} />
            {castSupported && <Suspense fallback={null}>
              <WatchCastControl
                videoId={video.video_id}
                title={video.title}
                channelTitle={video.channel_title}
                live={video.live_status === "live"}
                playerRef={playerRef}
                disabled={watchTogetherTransportLocked}
              />
            </Suspense>}
            {airPlaySupported && <Suspense fallback={null}>
              <WatchAirPlayControl videoId={video.video_id} live={video.live_status === "live"} playerRef={playerRef} disabled={watchTogetherTransportLocked} />
            </Suspense>}
            <div className="watch-action-group watch-action-group--playback">
            <IconButton
              className="watch-action-desktop watch-action-medium"
              variant={cinemaMode ? "secondary" : "default"}
              label={t("cinemaMode")}
              onClick={() => setCinemaMode((m) => !m)}
              aria-pressed={cinemaMode}
            >
              <Clapperboard size={15} />
            </IconButton>
            <Popover
              rootClassName="watch-action-desktop watch-action-medium"
              align="end"
              placement="auto"
              surface="menu"
              open={speedOpen}
              onOpenChange={(open) => { if (!watchTogetherTransportLocked) setSpeedOpen(open); }}
              className="watch-speed-popover"
              trigger={<Button disabled={watchTogetherTransportLocked} variant={speed !== "1" ? "secondary" : "default"} title={watchTogetherTransportLocked ? watchTogetherTransportLockLabel : t("playbackSpeed")}>
                <Gauge size={15} /> {speed}×
              </Button>}
            >
                <Menu className="watch-speed-menu">
                  {playbackSpeeds.map((s) => (
                    <MenuItem key={s} selected={speed === s} onClick={() => changeSpeed(s)}>
                      {s === "1" ? "1×" : `${s}×`}
                    </MenuItem>
                  ))}
                  {video.channel_playback_speed != null && (
                    <MenuItem onClick={() => changeSpeed(null)}>{t("speedDefault")}</MenuItem>
                  )}
                </Menu>
            </Popover>
            </div>
            <div className="watch-action-group watch-action-group--organize watch-action-desktop">
            <div className="watch-action-desktop watch-action-medium watch-schedule-anchor">
              <Popover
                align="start"
                placement="auto"
                surface="menu"
                open={scheduleOpen}
                onOpenChange={setScheduleOpen}
                className="watch-schedule-popover"
                trigger={<Button>
                <Clock /> {t("watchLater")}
                </Button>}
              >
                  <SchedulePicker onSelect={(bucket) => void queue(bucket, "desktop")} activeBucket={video.bucket} />
              </Popover>
              {scheduleToast?.anchor === "desktop" && <LocalToast key={scheduleToast.id} variant={scheduleToast.variant}>{scheduleToast.message}</LocalToast>}
            </div>
            <Popover
              rootClassName="watch-action-desktop watch-action-wide"
              align="end"
              placement="auto"
              surface="menu"
              open={playlistOpen}
              onOpenChange={(open) => void setDesktopPlaylistOpen(open)}
              trigger={<Button title={t("addToPlaylist")}>
                <BookmarkPlus /> {t("addToPlaylist")}
              </Button>}
            >
              <PlaylistPicker playlists={playlists} loading={playlistsLoading} name={newPlaylistName} icon={newPlaylistIcon} onNameChange={setNewPlaylistName} onIconChange={setNewPlaylistIcon} onToggle={togglePlaylist} onCreate={createPlaylist} />
            </Popover>
            </div>
            <div className="watch-action-group watch-action-group--utility">
            {watchTogetherEnabled && video.local_source !== 1 && video.is_private !== 1 && video.members_only !== 1 && video.live_status !== "live" && video.live_status !== "upcoming" && <IconButton
              variant={watchTogether.room ? "secondary" : "default"}
              label={t("watchTogetherAction")}
              aria-pressed={Boolean(watchTogether.room)}
              disabled={watchTogether.starting}
              onClick={() => void (watchTogether.room ? watchTogether.copyInvite() : watchTogether.start())}
            >
              {watchTogether.starting ? <LoaderCircle className="spin" /> : <UsersRound />}
            </IconButton>}
            <div className="share-btn-wrap">
              <Popover
                align="end"
                placement="auto"
                surface="menu"
                open={shareOpen}
                onOpenChange={setShareOpen}
                className="watch-share-popover"
                trigger={<IconButton variant={shareOpen ? "secondary" : "default"} label={t("share")}>
                <Share2 />
                </IconButton>}
              >
                <div className="share-menu">
                  <div className="share-menu-title">{t("share")}</div>
                  {socialEnabled && video && <Menu className="watch-share-destinations">
                    <MenuItem
                      className="watch-share-social"
                      icon={<UsersRound />}
                      suffix={<ChevronRight aria-hidden="true" />}
                      onClick={() => { setShareOpen(false); setSocialShareOpen(true); }}
                    >{t("socialShareInSocial")}</MenuItem>
                  </Menu>}
                  <label className="share-link-label">{settings?.app_name || "YT Zero"}</label>
                  <div className="share-link-field">
                    <Input readOnly value={shareLink("webpage") ?? ""} aria-label={settings?.app_name || "YT Zero"} />
                    <IconButton variant="ghost" label={t("copyLink")} onClick={() => copyShareLink("webpage")}><Copy /></IconButton>
                  </div>
                  {video.local_source !== 1 && <>
                    <label className="share-link-label">YouTube</label>
                    <div className="share-link-field">
                      <Input readOnly value={shareLink("youtube") ?? ""} aria-label="YouTube" />
                      <IconButton variant="ghost" label={t("copyLink")} onClick={() => copyShareLink("youtube")}><Copy /></IconButton>
                    </div>
                  </>}
                  <Checkbox className="share-timestamp-option" label={t("includeCurrentTime")} checked={shareWithTimestamp} onChange={(event) => setShareWithTimestamp(event.target.checked)} />
                  {video.local_source !== 1 && video.is_private !== 1 && video.members_only !== 1 && video.is_unavailable !== 1 && <PublicShareControl resourceType="video" resourceId={video.video_id} embedded currentTimeSeconds={shareWithTimestamp ? currentPlaybackSeconds : undefined} />}
                </div>
              </Popover>
              {copyKey > 0 && <LocalToast key={copyKey}>{t("copied")}</LocalToast>}
            </div>
            <Popover
              rootClassName="watch-action-overflow"
              align="end"
              placement="auto"
              surface="menu"
              open={moreOpen}
              onOpenChange={setMoreOpen}
              className="watch-more-popover"
              trigger={<IconButton variant={moreOpen ? "secondary" : "default"} label={t("moreActions")}>
                <EllipsisVertical />
              </IconButton>}
            >
              <ScrollArea viewportClassName="watch-more-scroll">
                <div className={`watch-more-menu more-menu--${moreView}`}>
                  {moreView === "root" && (
                    <>
                      <button className="more-item-medium" onClick={() => { setCinemaMode((m) => !m); setMoreOpen(false); }}>
                        <Clapperboard /> {t("cinemaMode")}
                        {cinemaMode && <MenuStatus><Check size={14} /></MenuStatus>}
                      </button>
                      <button className="more-item-medium" disabled={watchTogetherTransportLocked} onClick={() => setMoreView("speed")}>
                        <Gauge /> {t("channelSpeed")}
                        <MenuStatus>{speed}×</MenuStatus>
                      </button>
                      <button className="more-item-medium" onClick={() => setMoreView("watchlater")}>
                        <Clock /> {t("watchLater")}
                      </button>
                      <button className="more-item-wide" onClick={openPlaylistMenu}>
                        <BookmarkPlus /> {t("addToPlaylist")}
                      </button>
                      {video.status !== "archived" ? (
                        <button className="more-item-always" onClick={() => { api.archiveVideo(video.video_id).then(reload); setMoreOpen(false); }}>
                          <Archive /> {t("rejectVideo")}
                        </button>
                      ) : (
                        <button className="more-item-always" onClick={() => { api.restore(video.video_id).then(reload); setMoreOpen(false); }}>
                          <Undo2 /> {t("restoreRejectedVideo")}
                        </button>
                      )}
                      <div className="more-menu-section">
                        <MenuSeparator />
                        <button className="more-item-always" onClick={() => { setTranscriptOpen(true); setMoreOpen(false); }}>
                          <Captions /> {t("transcript")}
                        </button>
                        <BookmarkEditor
                          videoId={video.video_id}
                          currentPlaybackSeconds={currentPlaybackSeconds}
                          trigger={<button className="more-item-always"><Bookmark /> {t("bookmarkAction")}</button>}
                        />
                      </div>
                      {downloadsEnabled && !isChildProfile && video.local_source !== 1 && video.is_private !== 1 && video.live_status !== "live" && video.live_status !== "upcoming" && downloadStatus !== "done" && downloadStatus !== "queued" && downloadStatus !== "downloading" && (
                        <div className="more-menu-section">
                          <MenuSeparator />
                          <div className="more-menu-section-label">{t("localDownload")}</div>
                          <button className="more-item-always" onClick={() => { requestDownload(); setMoreOpen(false); }}>
                            <ArrowDownToLine /> {t("downloadLocally")}
                          </button>
                          <MenuItem icon={<Pin />} onClick={() => { requestDownload(true); setMoreOpen(false); }}>
                            {t("downloadAndKeep")}
                          </MenuItem>
                        </div>
                      )}
                      {downloadsEnabled && !isChildProfile && video.local_source !== 1 && downloadStatus === "done" && (
                        <div className="more-menu-section">
                          <MenuSeparator />
                          <div className="more-menu-section-label">{t("downloadedVideo")}</div>
                          <a className="more-item-always" href={api.downloadFileUrl(video.video_id)} onClick={() => setMoreOpen(false)}>
                            <ArrowDownToLine /> {t("downloadFileToDevice")}
                          </a>
                          <MenuItem icon={video.download_pinned === 1 ? <PinOff /> : <Pin />} onClick={() => { toggleDownloadPinned(); setMoreOpen(false); }}>
                            {t(video.download_pinned === 1 ? "downloadUnpin" : "downloadPin")}
                          </MenuItem>
                          <Popconfirm message={t("removeLocalCopyConfirm")} onConfirm={cancelOrRemoveDownload}>
                            <button className="more-item-always">
                              <Trash2 /> {t("removeLocalCopy")}
                            </button>
                          </Popconfirm>
                        </div>
                      )}
                    </>
                  )}
                  {moreView === "speed" && (
                    <>
                      <div className="more-menu-header">
                        <button className="more-menu-back" title={t("back")} onClick={() => setMoreView("root")}>
                          <ChevronLeft />
                        </button>
                        {t("channelSpeed")}
                      </div>
                      {playbackSpeeds.map((s) => (
                        <button
                          key={s}
                          className={speed === s ? "is-selected" : undefined}
                          onClick={() => changeSpeed(s)}
                        >
                          {s === "1" ? "1×" : `${s}×`}
                          {speed === s && <MenuStatus><Check size={14} /></MenuStatus>}
                        </button>
                      ))}
                      {video?.channel_playback_speed != null && (
                        <button onClick={() => changeSpeed(null)}>{t("speedDefault")}</button>
                      )}
                    </>
                  )}
                  {moreView === "watchlater" && (
                    <>
                      <div className="more-menu-header">
                        <button className="more-menu-back" title={t("back")} onClick={() => setMoreView("root")}>
                          <ChevronLeft />
                        </button>
                        {t("watchLater")}
                      </div>
                      <SchedulePicker onSelect={(bucket) => void queue(bucket, "overflow")} activeBucket={video?.bucket} />
                    </>
                  )}
                  {moreView === "playlist" && (
                    <>
                      <div className="more-menu-header">
                        <button className="more-menu-back" title={t("back")} onClick={() => setMoreView("root")}>
                          <ChevronLeft />
                        </button>
                        {t("addToPlaylist")}
                      </div>
                      <PlaylistPicker playlists={playlists} loading={playlistsLoading} name={newPlaylistName} icon={newPlaylistIcon} onNameChange={setNewPlaylistName} onIconChange={setNewPlaylistIcon} onToggle={togglePlaylist} onCreate={createPlaylist} />
                    </>
                  )}
                </div>
              </ScrollArea>
            </Popover>
              {scheduleToast?.anchor === "overflow" && <LocalToast key={scheduleToast.id} variant={scheduleToast.variant}>{scheduleToast.message}</LocalToast>}
            </div>
            </div>
          </div>
        }
        {video && (video.live_status === "live" || video.tags.length > 0) && (
          <div className="watch-tags">
            {video.live_status === "live" && (
              <span className="watch-queue-tag live">{t("liveStream")}</span>
            )}
            {video.tags.map((t) => (
              <TagChip key={`${t.id}-${t.source}`} tag={t} />
            ))}
          </div>
        )}
        {video && transcriptOpen && <Suspense fallback={null}><TranscriptDialog
          videoId={video.video_id}
          title={video.title}
          languages={[...new Set([captionsDefaultLang, ...downloadSubtitleLanguages])]}
          onClose={() => setTranscriptOpen(false)}
        /></Suspense>}
        {video && <div className={`watch-download-feedback-region${downloadFeedbackVisible ? " is-open" : ""}`} aria-hidden={!downloadFeedbackVisible}>
          <div className="watch-download-feedback-region-inner">
            <div className={`watch-download-feedback watch-download-feedback--${downloadFeedbackKind}`} role={downloadFeedbackVisible ? "status" : undefined} aria-live={downloadFeedbackVisible ? "polite" : undefined}>
              <div className="watch-download-feedback-icon">
                {downloadFeedbackKind === "ready" ? <Check /> : downloadFeedbackKind === "downloading" ? <LoaderCircle className="spin" /> : downloadFeedbackKind === "queued" ? <ArrowDownToLine /> : <AlertTriangle />}
              </div>
              <div className="watch-download-feedback-copy">
                <strong>{downloadFeedbackKind === "ready" ? t("watchDownloadReady") : downloadFeedbackKind === "error" ? t("downloadError") : downloadFeedbackKind === "downloading" ? t("downloading") : t("downloadQueued")}</strong>
                {downloadFeedbackKind !== "downloading" && <span>{downloadFeedbackKind === "ready" ? t("watchDownloadReadyHint") : downloadRequestError ? t("watchDownloadRequestFailed") : downloadFeedbackKind === "error" ? (backgroundDownload.error || t("downloadFailedNotificationDescription")) : t("watchDownloadQueuedHint")}</span>}
                {downloadFeedbackKind === "downloading" && <div className="watch-download-feedback-progress"><div style={{ width: `${backgroundDownload.percent ?? 0}%` }} /></div>}
              </div>
              <div className="watch-download-feedback-meta">
                {downloadFeedbackKind === "downloading" && backgroundDownload.percent != null && <span>{Math.floor(backgroundDownload.percent)}%{backgroundDownload.speed ? ` · ${backgroundDownload.speed}` : ""}</span>}
                {downloadFeedbackVisible && (downloadFeedbackKind === "ready"
                  ? <Button size="sm" onClick={reloadDownloadedPlayer}>{t("watchReloadPlayer")}</Button>
                  : downloadFeedbackKind === "error"
                    ? <Button size="sm" onClick={() => requestDownload()}>{t("downloadRetry")}</Button>
                    : <Button size="sm" onClick={cancelOrRemoveDownload}>{t("cancelDownload")}</Button>)}
              </div>
            </div>
          </div>
        </div>}
        {video && <WatchVideoDescription
          baseUrl={appUrl}
          channelHandles={creatorHandles}
          description={video.description}
          likes={video.likes}
          publishedAt={video.published_at}
          showYouTube={!isChildProfile && video.local_source !== 1}
          videoId={video.video_id}
          views={video.views}
        />}
        {(chapters.length > 0 || sbSegments.length > 0 || videoPlaylists.length > 0) && (
          <div className="watch-panels">
            <WatchChapterPanel chapters={chapters} disabled={watchTogetherTransportLocked} onSeek={(seconds) => playerRef.current?.seekTo(seconds, true)} />
            {sbSegments.length > 0 && (
              <WatchPanel
                title={t("sbSegmentsTitle").replace(/:$/, "")}
                className={`sb-segments--sponsor${sbPaused ? " sb-paused" : ""}`}
                ariaLabel={t("sbSegmentsTitle")}
                action={
                  <Button
                    size="sm"
                    variant={sbPaused ? "secondary" : "ghost"}
                    className="sb-pause-btn"
                    leadingIcon={sbPaused ? <Play /> : <Pause />}
                    onClick={() => setSbPaused((p) => !p)}
                    title={sbPaused ? t("sbResume") : t("sbPause")}
                  >
                    {sbPaused ? t("sbResume") : t("sbPause")}
                  </Button>
                }
              >
                {[...sbSegments].sort((a, b) => a.segment[0] - b.segment[0]).map((seg) => {
                  const cat = SB_CATEGORIES.find((c) => c.id === seg.category);
                  const off = disabledSegs.has(seg.UUID);
                  return (
                    <div
                      key={seg.UUID}
                      className={`sb-segment-row${off ? " disabled" : ""}`}
                      style={{ "--sb-color": cat?.color ?? "#888" } as CSSProperties}
                    >
                      <button type="button" className="sb-segment-seek" disabled={watchTogetherTransportLocked} onClick={() => playerRef.current?.seekTo(seg.segment[0], true)}>
                        <span className="sb-dot" aria-hidden="true" />
                        <span className="sb-segment-name">{cat ? t(cat.labelKey) : seg.category}</span>
                        <span className="sb-time">{formatWatchTime(seg.segment[0])} → {formatWatchTime(seg.segment[1])}</span>
                      </button>
                      <span className="sb-seg-toggle">
                        <Switch
                          checked={!sbPaused && !off}
                          disabled={sbPaused}
                          ariaLabel={off ? t("sbSegEnable") : t("sbSegDisable")}
                          onCheckedChange={() => {
                            setDisabledSegs((prev) => {
                              const next = new Set(prev);
                              if (next.has(seg.UUID)) next.delete(seg.UUID);
                              else next.add(seg.UUID);
                              return next;
                            });
                          }}
                        />
                      </span>
                    </div>
                  );
                })}
              </WatchPanel>
            )}
            {videoPlaylists.length > 0 && (
              <WatchPanel title={t("videoPlaylistsTitle")} className="sb-segments--playlists" ariaLabel={t("videoPlaylistsTitle")}>
                {videoPlaylists.map((playlist) => (
                  <Link
                    key={playlist.playlistId}
                    className="watch-playlist-membership-row"
                    to={`/watch/${id}/playlist/${playlist.playlistId}`}
                  >
                    <VideoThumbnail
                      src={img(playlist.thumbnail)}
                      watched={video?.watched === 1}
                      progress={watchProgress(video?.watch_position, video?.watch_duration)}
                      variant="playlist"
                      loading="lazy"
                    />
                    <span className="watch-playlist-membership-copy">
                      <span className="sb-segment-name">{playlist.title}</span>
                      <span className="watch-playlist-membership-channel">{playlist.channelTitle}</span>
                    </span>
                    {playlist.videoCount && (
                      <span className="sb-time">{formatPlaylistVideoCount(playlist.videoCount, language)}</span>
                    )}
                  </Link>
                ))}
              </WatchPanel>
            )}
          </div>
        )}
        {showComments && video && video.local_source !== 1 && !(isChildProfile && childDownloadsOnly) && (
          <VideoComments
            key={video.video_id}
            videoId={video.video_id}
            creatorAvatar={video.channel_thumbnail}
            cinemaMode={cinemaMode}
            loadMode={commentsMode === "auto" ? "auto" : "scroll"}
            seekDisabled={watchTogetherTransportLocked}
            onSeek={(seconds) => {
              if (watchTogetherTransportLocked) return;
              playerRef.current?.seekTo(seconds, true);
              playerRef.current?.playVideo?.();
            }}
          />
        )}
      </div>
      <aside>
        {liveChatShown && liveChatPlacement === "aside" && <WatchLiveChat key="aside" videoId={video.video_id} liveStatus={video.live_status} placement="aside" />}
        {playlistId && playlistVideos.length > 0 && (
          <WatchPlaylistPanel
            activeItemRef={activePlaylistItemRef}
            currentVideoId={id}
            itemsRef={playlistItemsRef}
            playlistId={playlistId}
            playlistIndex={playlistIndex}
            sort={playlistSort}
            videos={playlistVideos}
          />
        )}
        {showRelated && <>
        <h2 className="related-title">{t("moreLikeThis")}</h2>
        {related.filter((v) => v.is_short !== 1 && v.watched !== 1).map((v) => (
          <div key={v.video_id} className="related-item">
            <div className="related-thumb-shell">
              <Link className="related-thumb-link" to={`/watch/${v.video_id}`} aria-label={v.title} title={v.title}>
                <VideoThumbnail src={img(v.thumbnail)} watched={v.watched === 1} progress={watchProgress(v.watch_position, v.watch_duration)} variant="related" loading="lazy">
                  {v.live_status === "live" && (
                    <span className="live-badge">
                      <span className="pulse" /> {t("liveBadge")}
                    </span>
                  )}
                  {v.duration && v.is_short !== 1 && (
                    <span className="duration-badge">{formatVideoDuration(v.duration)}</span>
                  )}
                </VideoThumbnail>
              </Link>
              {(showSchedulingRow || showSessionQueueAction) && <div className="related-card-actions">
                {showSchedulingRow && <VideoScheduleActions
                  video={v}
                  variant="compact"
                  onToggle={(event, bucket, active) => {
                    event.preventDefault();
                    event.stopPropagation();
                    toggleRelatedSchedule(v, bucket, active).catch(console.error);
                  }}
                />}
                {showSessionQueueAction && <div className="related-card-actions__secondary">
                  <SessionPlayQueueAction video={v} compact />
                </div>}
              </div>}
            </div>
            <div className="related-item-info">
              <Link className="r-title" to={`/watch/${v.video_id}`} title={v.title}>{v.title}</Link>
              <div className="r-meta">
                {v.channel_title}
                <br />
                {v.views != null && `${formatViewsCount(v.views, language)} · `}
                {formatTimeAgo(v.published_at, language)}
              </div>
            </div>
          </div>
        ))}
        </>}
      </aside>
      {video && <SocialShareDialog
        open={socialShareOpen}
        video={video}
        onOpenChange={setSocialShareOpen}
        onResult={(success) => emitToast(t(success ? "socialShareSuccess" : "socialActionError"), success ? "success" : "danger")}
      />}
    </div>
  );
}
