import { forwardRef, lazy, Suspense, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type RefObject } from "react";
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { ArrowDownToLine, Camera, Clapperboard, LoaderCircle, Maximize, Minimize, MonitorPlay, Pause, PictureInPicture2, Play, Settings, Volume2, VolumeX } from "lucide-react";
import type { AvailableSubtitle, SponsorSegment, TrickplayInfo, VideoChapter, VideoSubtitle } from "../api";
import { api, SB_CATEGORIES } from "../api";
import { preferredSubtitle, subtitleLanguageLabel } from "../subtitleLanguages";
import { useI18n } from "../i18n";
import SubtitlePicker from "./SubtitlePicker";
import { downloadScreenshotCanvas, type PlayerScreenshotFormat } from "../playerScreenshot";
import { enforceLocalPlayerVolume } from "../localPlayerVolume";
import { audioEnhanceActive, readAudioEnhanceMode, writeAudioEnhanceMode, type AudioEnhanceMode } from "../playerAudioEnhanceMode";
import type { AudioEnhancer } from "../playerAudioEnhance";
import { activeAudioTrack, activeQuality, defaultQuality, type StreamChoice } from "../playerQuality";
import { useSleepTimer } from "../playerSleepTimer";
import { shouldUseNativeVideoHls } from "../videoHlsPolicy";
import { isPlayerFullscreen, togglePlayerFullscreen } from "../playerFullscreen";
import { suppressPlayerTooltips } from "../playerTooltips";
import { stepPlaybackRate } from "../playbackSpeedStep";
import { resolveShortcutBindings, shortcutActionMatches } from "../keyboardShortcuts";
import { remoteNavigationOn } from "../remoteNavigationMode";
import {
  isMatchingLocalPlayerDoubleTap,
  LOCAL_PLAYER_DOUBLE_TAP_MS,
  localPlayerTapSide,
  resolveLocalPlayerDoubleActivation,
  type LocalPlayerTap,
} from "../localPlayerTapGesture";
import { useVideoHlsSource } from "./useVideoHlsSource";
import { useDirectStreamChoice } from "./useDirectStreamChoice";
import { useForcedAutoplayMute } from "./useForcedAutoplayMute";
import "./LocalPlayer.css";
import "./PlayerVolume.css";
import "./LocalPlayerTransportLock.css";

/** How often a player asks again for seek previews the server is still preparing (keeps them going while open). */
const TRICKPLAY_RETRY_MS = 10_000;

// The gear's menu stays out of the player chunk (public share pages load it too); until it arrives an inert gear holds its place.
const PlayerSettingsMenu = lazy(() => import("./PlayerSettingsMenu"));

const VOLUME_KEY = "localPlayerVolume";
const MUTED_KEY = "localPlayerMuted";
const CONTROLS_HIDE_MS = 2600;

/**
 * Imperative surface mirroring the parts of YT.Player that WatchPage uses, so
 * the same progress/SponsorBlock/chapter code drives both players.
 * States: 0 = ended, 1 = playing, 2 = paused, 3 = buffering.
 */
export interface LocalPlayerHandle {
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  getPlaybackRate: () => number;
  setPlaybackRate: (rate: number) => void;
  pauseVideo: () => void;
  playVideo: () => void;
  destroy: () => void;
}

export interface SubtitleStyle {
  size: number;
  color: string; // css color
  bg: number; // background opacity 0-100
}

export type LocalPlayerShortcut = "back" | "forward" | "volumeUp" | "volumeDown" | "mute" | "unmute" | "speed" | "captionsOn" | "captionsOff" | "screenshot" | "screenshotError";

function fmtTime(s: number): string {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return `${m}:${String(sec).padStart(2, "0")}`;
}


const LocalPlayer = forwardRef<LocalPlayerHandle, {
  src: string;
  /** Optional server-converted file, retried once after an unsupported codec. */
  compatibilitySrc?: string;
  poster?: string;
  startSeconds?: number;
  playbackRate?: number;
  autoplay?: boolean;
  /** Locks viewer-initiated play, pause, seek, and speed changes while still
   * allowing imperative room-sync commands through `LocalPlayerHandle`. */
  transportLocked?: boolean;
  title?: string;
  channelTitle?: string;
  artworkUrl?: string;
  chapters?: VideoChapter[];
  sbSegments?: SponsorSegment[];
  cinemaMode?: boolean;
  onToggleCinema?: () => void;
  onEnded?: () => void;
  onNext?: () => void;
  onPrevious?: () => void;
  keyboardSeekSeconds?: number;
  keyboardShortcuts?: string;
  frameRate?: number;
  onShortcut?: (kind: LocalPlayerShortcut, seconds?: number) => void;
  screenshotFormat?: PlayerScreenshotFormat;
  screenshotQuality?: number;
  screenshotFilenameTemplate?: string;
  videoId?: string;
  downloaded?: boolean;
  /** Pre-authorized tracks for contexts that must not call the authenticated
   * video API, such as a public bearer-link page. */
  subtitleCatalog?: { subtitles: VideoSubtitle[]; available: AvailableSubtitle[] };
  ccDefaultOn?: boolean;
  ccDefaultLang?: string;
  preferredSubtitleLanguages?: string[];
  subtitleStyle?: SubtitleStyle;
  onSubtitleSizeChange?: (size: number) => void;
  // Experimental play-while-downloading source. The known total length keeps
  // controls stable while the HLS master and its renditions are attaching.
  live?: boolean;
  /** HLS transport also supports direct playback without a background download. */
  hls?: boolean;
  liveLabel?: string;
  durationSeconds?: number;
  onError?: () => void;
  // Streaming mode only: leave the experimental stream for the viewer's own
  // configured player (rendered as a centred button in the control bar).
  onExitStreaming?: () => void;
  exitStreamingLabel?: string;
  onDownload?: () => void;
  downloadLabel?: string;
  /** Element to fullscreen instead of the player itself. A host that outlives the player lets
   * fullscreen carry over when the page swaps this player for the next video's. */
  fullscreenRef?: RefObject<HTMLElement | null>;
}>(function LocalPlayer({
  src,
  compatibilitySrc,
  poster,
  startSeconds = 0,
  playbackRate = 1,
  autoplay = true,
  transportLocked = false,
  title,
  channelTitle,
  artworkUrl,
  chapters = [],
  sbSegments = [],
  cinemaMode = false,
  onToggleCinema,
  onEnded, onNext, onPrevious,
  keyboardSeekSeconds = 5,
  keyboardShortcuts,
  frameRate = 30,
  onShortcut,
  screenshotFormat = "jpeg",
  screenshotQuality = 0.92,
  screenshotFilenameTemplate,
  videoId,
  downloaded = false,
  subtitleCatalog,
  ccDefaultOn = false,
  ccDefaultLang,
  preferredSubtitleLanguages = [],
  subtitleStyle,
  onSubtitleSizeChange,
  live = false,
  hls = live,
  liveLabel,
  durationSeconds,
  onError,
  onExitStreaming,
  exitStreamingLabel,
  onDownload,
  downloadLabel,
  fullscreenRef,
}, ref) {
  const { t } = useI18n();
  const [incompatibleSource, setIncompatibleSource] = useState<{ src: string; position: number; playing: boolean } | null>(null);
  const compatibility = incompatibleSource?.src === src && compatibilitySrc ? incompatibleSource : null;
  const playbackSrc = compatibility ? compatibilitySrc! : src;
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const touchTapTimerRef = useRef<number | null>(null);
  const mouseClickTimerRef = useRef<number | null>(null);
  const previousTouchTapRef = useRef<LocalPlayerTap | null>(null);
  const lastVideoPointerTypeRef = useRef("");
  const suppressTouchClickRef = useRef(false);
  const endedRef = useRef(false);
  const spaceHoldTimerRef = useRef<number | null>(null);
  const spaceHoldActiveRef = useRef(false);
  const menuOpenRef = useRef(false);
  const pointerOverControlsRef = useRef(false);
  // Browsers fire mousemove for a still pointer when the cursor or the layout under
  // it changes (for example when the controls hide); only real movement counts.
  const lastMouseRef = useRef<{ x: number; y: number } | null>(null);
  // True from a quality/audio switch until the new stream can play, so the time
  // display does not flash 0:00 while the stream reloads at the same position.
  const switchingRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [muted, setMuted] = useState(() => localStorage.getItem(MUTED_KEY) === "1");
  const [volume, setVolume] = useState(() => {
    const raw = Number(localStorage.getItem(VOLUME_KEY));
    return Number.isFinite(raw) && raw >= 0 && raw <= 1 && localStorage.getItem(VOLUME_KEY) !== null ? raw : 1;
  });
  const { forceMute, isViewerChoice } = useForcedAutoplayMute(videoRef, setMuted);
  // The gear's Quality and Audio track only exist for direct HLS streams.
  const directStream = hls && !live && Boolean(videoId);
  const streamChoice = useDirectStreamChoice({
    enabled: directStream,
    mediaRef: videoRef,
    src: playbackSrc,
    startSeconds,
    videoId,
    onSwitch: () => { switchingRef.current = true; setBuffering(true); },
  });
  const { endsAt: sleepEndsAt, atEnd: sleepAtEnd, set: setSleep } = useSleepTimer(() => videoRef.current?.pause());

  // Stable volume / Voice boost need the sound to be same-origin and not played by
  // the browser's native HLS pipeline, which Web Audio cannot tap.
  const audioEnhanceAvailable = useMemo(() => {
    if (typeof AudioContext === "undefined" && !Reflect.has(window, "webkitAudioContext")) return false;
    if (!playbackSrc.startsWith("/")) return false;
    const nativeHls = hls && shouldUseNativeVideoHls(document.createElement("video").canPlayType("application/vnd.apple.mpegurl"), navigator.vendor);
    return !nativeHls;
  }, [hls, playbackSrc]);
  const [enhanceMode, setEnhanceMode] = useState<AudioEnhanceMode>(() => readAudioEnhanceMode(localStorage));
  const enhancerRef = useRef<AudioEnhancer | null>(null);
  const [graphOwnsVolume, setGraphOwnsVolume] = useState(false);
  // Once Web Audio carries the sound its volume stage owns the viewer's volume and
  // the element stays at full level, so the two never fight over it.
  const mediaVolume = graphOwnsVolume ? 1 : volume;
  const changeEnhanceMode = useCallback((patch: Partial<AudioEnhanceMode>) => {
    setEnhanceMode((current) => {
      const next = { ...current, ...patch };
      writeAudioEnhanceMode(localStorage, next);
      return next;
    });
  }, []);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [scrubbing, setScrubbing] = useState(false);
  const [hoverX, setHoverX] = useState<number | null>(null);
  const [trickplay, setTrickplay] = useState<TrickplayInfo | null>(null);
  // A player mounted while its fullscreen host is already fullscreen starts out fullscreen.
  const [isFullscreen, setIsFullscreen] = useState(() => Boolean(fullscreenRef?.current && fullscreenRef.current.ownerDocument.fullscreenElement === fullscreenRef.current));

  // Seek-preview thumbnails exist only for downloaded files; the sheets are preloaded so hovering never waits.
  // While the server is still preparing them the player asks again now and then: the previews appear without
  // reopening the video, and the server stops preparing them soon after the player is gone.
  useEffect(() => {
    setTrickplay(null);
    if (!downloaded || !videoId) return;
    let cancelled = false;
    let retry: number | undefined;
    const load = () => {
      api.videoTrickplay(videoId).then((info) => {
        if (cancelled) return;
        if ("preparing" in info) {
          retry = window.setTimeout(load, TRICKPLAY_RETRY_MS);
          return;
        }
        for (const url of info.urls) new Image().src = url;
        setTrickplay(info);
      }).catch(() => {});
    };
    load();
    return () => {
      cancelled = true;
      window.clearTimeout(retry);
    };
  }, [downloaded, videoId]);

  // ---------- subtitles ----------
  const trackRef = useRef<HTMLTrackElement>(null);
  const [subs, setSubs] = useState<VideoSubtitle[]>([]);
  const [availableSubs, setAvailableSubs] = useState<AvailableSubtitle[]>([]);
  const [subLang, setSubLang] = useState<string | null>(null);
  const [subLoading, setSubLoading] = useState<string | null>(null);
  const [subError, setSubError] = useState<string | null>(null);
  const [subRefreshing, setSubRefreshing] = useState(false);
  const [subRefreshError, setSubRefreshError] = useState(false);
  const [subGeneration, setSubGeneration] = useState(0);
  const [cueLines, setCueLines] = useState<string[]>([]);

  // The server returns local, archive, or proxied WebVTT tracks ready for use.
  useEffect(() => {
    if (subtitleCatalog) {
      setSubs(subtitleCatalog.subtitles);
      setAvailableSubs(subtitleCatalog.available);
      setSubLang(null);
      setSubLoading(null);
      setSubError(null);
      const initial = ccDefaultOn ? preferredSubtitle(subtitleCatalog.subtitles, ccDefaultLang) : undefined;
      if (initial) {
        setSubLoading(initial.lang);
        setSubLang(initial.lang);
      }
      return;
    }
    if (!videoId) return;
    let cancelled = false;
    setSubs([]);
    setAvailableSubs([]);
    setSubLang(null);
    setSubLoading(null);
    setSubError(null);
    api.videoSubtitles(videoId).then((r) => {
      if (cancelled) return;
      setSubs(r.subtitles);
      setAvailableSubs(r.available);
      if (!ccDefaultOn || !ccDefaultLang) return;
      const initial = preferredSubtitle(r.subtitles, ccDefaultLang);
      if (initial) {
        setSubLoading(initial.lang);
        setSubLang(initial.lang);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ccDefaultLang, ccDefaultOn, subtitleCatalog, videoId]);
  const refreshSubtitles = useCallback(async () => {
    if (!videoId || subtitleCatalog || subRefreshing) return;
    setSubRefreshing(true);
    setSubRefreshError(false);
    try {
      if (downloaded) await api.downloadVideoSubtitles(videoId);
      const result = await api.videoSubtitles(videoId, true);
      setSubs(result.subtitles);
      setAvailableSubs(result.available);
      setSubGeneration((generation) => generation + 1);
      if (ccDefaultOn && !subLang) {
        const preferred = preferredSubtitle(result.subtitles, ccDefaultLang);
        if (preferred) {
          setSubLang(preferred.lang);
          setSubLoading(preferred.lang);
        }
      }
    } catch {
      setSubRefreshError(true);
    } finally {
      setSubRefreshing(false);
    }
  }, [ccDefaultLang, ccDefaultOn, downloaded, subLang, subRefreshing, subtitleCatalog, videoId]);

  // Each available language already has an internal WebVTT URL. Loading it
  // must not interrupt media playback.
  const pickSubLang = useCallback(async (lang: string | null) => {
    setSubError(null);
    if (!lang) { setSubLoading(null); setSubLang(null); return; }
    if (!subs.some((subtitle) => subtitle.lang === lang)) { setSubError(lang); return; }
    setSubLoading(lang);
    setSubLang(lang);
  }, [subs]);

  // The browser parses the WebVTT track (mode "hidden"); we render active cues
  // ourselves so the user's subtitle style applies reliably everywhere.
  useEffect(() => {
    const trackEl = trackRef.current;
    if (!trackEl || !subLang) { setCueLines([]); return; }
    const track = trackEl.track;
    track.mode = "hidden";
    const onCue = () => {
      const lines: string[] = [];
      for (const cue of Array.from(track.activeCues ?? []) as VTTCue[]) {
        const text = cue.getCueAsHTML?.().textContent ?? cue.text ?? "";
        for (const line of text.split("\n")) {
          const trimmed = line.trim();
          if (trimmed) lines.push(trimmed);
        }
      }
      // Auto-generated captions repeat the previous line in the next cue.
      setCueLines([...new Set(lines)]);
    };
    track.addEventListener("cuechange", onCue);
    onCue();
    return () => {
      track.removeEventListener("cuechange", onCue);
      track.mode = "disabled";
      setCueLines([]);
    };
  }, [subLang, subs]);

  const activeSub = subLang ? subs.find((s) => s.lang === subLang) ?? null : null;
  const subStyle: SubtitleStyle = subtitleStyle ?? { size: 19, color: "#ffffff", bg: 75 };
  const subBg = `rgba(0, 0, 0, ${Math.min(100, Math.max(0, subStyle.bg)) / 100})`;
  const toggleSubtitles = useCallback(() => {
    if (subLang) {
      void pickSubLang(null);
      return;
    }
    const preferred = preferredSubtitle(subs, ccDefaultLang)?.lang ?? subs[0]?.lang ?? availableSubs[0]?.lang ?? null;
    if (preferred) void pickSubLang(preferred);
  }, [availableSubs, ccDefaultLang, pickSubLang, subLang, subs]);
  const changeSubtitleSize = (direction: -1 | 1) => {
    const next = Math.min(48, Math.max(12, subStyle.size + direction * 2));
    if (next !== subStyle.size) onSubtitleSizeChange?.(next);
  };

  const showControls = useCallback(() => {
    setControlsVisible(true);
    const arm = () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = window.setTimeout(() => {
        hideTimerRef.current = null;
        const v = videoRef.current;
        if (!v || v.paused || v.ended) return;
        // An open menu, a hovered control bar, or a control focused with the keyboard
        // or a remote keeps the controls up; check again later instead of giving up.
        if (menuOpenRef.current || pointerOverControlsRef.current
          || (remoteNavigationOn() && document.activeElement?.closest(".lp-controls"))) {
          arm();
          return;
        }
        setControlsVisible(false);
      }, CONTROLS_HIDE_MS);
    };
    arm();
  }, []);
  const onRootMouseMove = (event: ReactMouseEvent<HTMLDivElement>) => {
    const last = lastMouseRef.current;
    if (last && last.x === event.screenX && last.y === event.screenY) return;
    lastMouseRef.current = { x: event.screenX, y: event.screenY };
    showControls();
  };

  useEffect(() => () => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (touchTapTimerRef.current) window.clearTimeout(touchTapTimerRef.current);
  }, []);

  useImperativeHandle(ref, () => ({
    seekTo: (seconds: number) => {
      const v = videoRef.current;
      if (!v) return;
      v.currentTime = Math.max(0, seconds);
      endedRef.current = false;
    },
    getCurrentTime: () => videoRef.current?.currentTime ?? 0,
    getDuration: () => {
      const d = videoRef.current?.duration;
      return Number.isFinite(d) ? (d as number) : 0;
    },
    getPlayerState: () => {
      const v = videoRef.current;
      if (!v) return 2;
      if (v.ended) return 0;
      if (v.paused) return 2;
      if (v.readyState < 3) return 3;
      return 1;
    },
    getPlaybackRate: () => videoRef.current?.playbackRate ?? 1,
    setPlaybackRate: (rate: number) => {
      const v = videoRef.current;
      if (v && Number.isFinite(rate) && rate > 0) v.playbackRate = rate;
    },
    pauseVideo: () => videoRef.current?.pause(),
    playVideo: () => {
      const video = videoRef.current;
      if (!video) return;
      video.play().catch(() => {
        forceMute(video);
        video.play().catch(() => {});
      });
    },
    destroy: () => videoRef.current?.pause(),
  }), [forceMute]);

  // Initial position, rate and volume once metadata is in.
  const onLoadedMetadata = () => {
    const v = videoRef.current;
    if (!v) return;
    setDuration(Number.isFinite(v.duration) ? v.duration : 0);
    const initialPosition = compatibility?.position ?? startSeconds;
    if (!hls && initialPosition > 0 && initialPosition < v.duration - 5) v.currentTime = initialPosition;
    v.playbackRate = playbackRate;
    enforceLocalPlayerVolume(v, mediaVolume);
    v.muted = muted;
    setBuffering(false);
  };

  // Kick off playback for a streaming source. hls.js swaps the media source
  // via MSE after the element's autoplay attribute is evaluated, so playback
  // must be started explicitly once the manifest is parsed. If the browser
  // blocks autoplay-with-sound, retry muted (always allowed) so the stream
  // actually plays; the first click or key press gives the sound back. After a
  // quality or audio switch the stream continues as it was: playing or paused.
  const tryStreamAutoplay = useCallback(() => {
    const resume = streamChoice.resumeRef.current;
    if (resume ? !resume.playing : !autoplay) return;
    const v = videoRef.current;
    if (!v) return;
    v.play().catch(() => {
      forceMute(v);
      v.play().catch(() => {});
    });
  }, [autoplay, forceMute, streamChoice.resumeRef]);

  useVideoHlsSource({
    active: hls,
    durationSeconds,
    mediaRef: videoRef,
    onFatalError: () => {
      // A quality or audio track that fails to play falls back to the default stream first.
      if (streamChoice.recoverFromFatal()) return;
      onError?.();
    },
    onReady: tryStreamAutoplay,
    src: streamChoice.playbackSrc,
    startSeconds: streamChoice.startSeconds,
  });


  useEffect(() => {
    const v = videoRef.current;
    if (v && Number.isFinite(playbackRate) && playbackRate > 0) v.playbackRate = playbackRate;
  }, [playbackRate]);

  useEffect(() => {
    const v = videoRef.current;
    if (v) { enforceLocalPlayerVolume(v, mediaVolume); v.muted = muted; }
    localStorage.setItem(VOLUME_KEY, String(volume));
    // A mute forced by the browser's autoplay rules is not the viewer's choice.
    if (isViewerChoice(muted)) localStorage.setItem(MUTED_KEY, muted ? "1" : "0");
  }, [volume, muted, mediaVolume, isViewerChoice]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !audioEnhanceAvailable) return;
    if (enhancerRef.current) {
      enhancerRef.current.update(enhanceMode, volume);
      return;
    }
    // The graph is only needed once a stage is on; until then its code stays unloaded.
    if (!audioEnhanceActive(enhanceMode)) return;
    let cancelled = false;
    void import("../playerAudioEnhance").then(({ createAudioEnhancer }) => {
      if (cancelled || videoRef.current !== video) return;
      enhancerRef.current ??= createAudioEnhancer(video, { onGraphReady: () => setGraphOwnsVolume(true) });
      enhancerRef.current.update(enhanceMode, volume);
    });
    return () => { cancelled = true; };
  }, [audioEnhanceAvailable, enhanceMode, volume]);
  // The enhancer lives as long as its <video>: StrictMode's simulated unmount keeps the element
  // in the document, and closing the context then would leave the element wired to a dead graph.
  useEffect(() => () => {
    window.setTimeout(() => {
      if (videoRef.current?.isConnected) return;
      enhancerRef.current?.destroy();
      enhancerRef.current = null;
    }, 0);
  }, []);

  const togglePlay = useCallback(() => {
    if (transportLocked) {
      showControls();
      return;
    }
    const v = videoRef.current;
    if (!v) return;
    if (v.paused || v.ended) v.play().catch(() => {});
    else v.pause();
    showControls();
  }, [showControls, transportLocked]);

  const seekBy = useCallback((delta: number) => {
    if (transportLocked) {
      showControls();
      return;
    }
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.min(Math.max(0, v.currentTime + delta), v.duration || Infinity);
    showControls();
  }, [showControls, transportLocked]);

  const toggleFullscreen = useCallback(() => {
    const el = fullscreenRef?.current ?? rootRef.current;
    if (!el) return;
    togglePlayerFullscreen(el);
  }, [fullscreenRef]);

  const clearPendingTouchTap = useCallback(() => {
    if (touchTapTimerRef.current !== null) window.clearTimeout(touchTapTimerRef.current);
    touchTapTimerRef.current = null;
  }, []);

  const onVideoPointerUp = useCallback((event: ReactPointerEvent<HTMLVideoElement>) => {
    lastVideoPointerTypeRef.current = event.pointerType;
    suppressTouchClickRef.current = event.pointerType === "touch";
    if (event.pointerType !== "touch") return;

    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const tap: LocalPlayerTap = {
      side: localPlayerTapSide(event.clientX, rect.left, rect.width),
      timestamp: event.timeStamp,
    };
    if (isMatchingLocalPlayerDoubleTap(previousTouchTapRef.current, tap)) {
      clearPendingTouchTap();
      previousTouchTapRef.current = null;
      if (!transportLocked) {
        const seconds = tap.side === "back" ? -keyboardSeekSeconds : keyboardSeekSeconds;
        seekBy(seconds);
        onShortcut?.(tap.side, keyboardSeekSeconds);
      } else {
        showControls();
      }
      return;
    }

    clearPendingTouchTap();
    previousTouchTapRef.current = tap;
    touchTapTimerRef.current = window.setTimeout(() => {
      touchTapTimerRef.current = null;
      previousTouchTapRef.current = null;
      togglePlay();
    }, LOCAL_PLAYER_DOUBLE_TAP_MS);
  }, [clearPendingTouchTap, keyboardSeekSeconds, onShortcut, seekBy, showControls, togglePlay, transportLocked]);

  const onVideoPointerCancel = useCallback(() => {
    clearPendingTouchTap();
    previousTouchTapRef.current = null;
  }, [clearPendingTouchTap]);

  const onVideoClick = useCallback((event: ReactMouseEvent<HTMLVideoElement>) => {
    if (suppressTouchClickRef.current) {
      suppressTouchClickRef.current = false;
      event.preventDefault();
      return;
    }
    if (mouseClickTimerRef.current !== null) window.clearTimeout(mouseClickTimerRef.current);
    mouseClickTimerRef.current = null;
    if (event.detail < 2) mouseClickTimerRef.current = window.setTimeout(() => {
      mouseClickTimerRef.current = null;
      togglePlay();
    }, LOCAL_PLAYER_DOUBLE_TAP_MS);
  }, [togglePlay]);

  const onVideoDoubleClick = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    if ((event.target as Element).closest("button,input,a,[role=slider],.lp-controls,.lp-bar")) return;
    if (mouseClickTimerRef.current !== null) window.clearTimeout(mouseClickTimerRef.current);
    mouseClickTimerRef.current = null;
    event.preventDefault();
    const rect = videoRef.current?.getBoundingClientRect() ?? event.currentTarget.getBoundingClientRect();
    const action = resolveLocalPlayerDoubleActivation(
      lastVideoPointerTypeRef.current,
      event.clientX,
      rect.left,
      rect.width,
    );
    if (action !== "fullscreen") {
      event.preventDefault();
      clearPendingTouchTap();
      return;
    }
    toggleFullscreen();
  }, [clearPendingTouchTap, toggleFullscreen]);

  const togglePip = useCallback(() => {
    const v = videoRef.current as any;
    if (!v) return;
    if ((document as any).pictureInPictureElement) (document as any).exitPictureInPicture?.();
    else v.requestPictureInPicture?.().catch(() => {});
  }, []);

  const takeScreenshot = useCallback(async () => {
    const video = videoRef.current;
    if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.videoWidth <= 0 || video.videoHeight <= 0) {
      onShortcut?.("screenshotError");
      return;
    }
    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("canvas unavailable");
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      await downloadScreenshotCanvas(canvas, {
        template: screenshotFilenameTemplate,
        channel: channelTitle,
        title,
        videoId,
        seconds: video.currentTime,
        format: screenshotFormat,
        quality: screenshotQuality,
      });
      onShortcut?.("screenshot");
      showControls();
    } catch (error) {
      console.error("Unable to capture video frame", error);
      onShortcut?.("screenshotError");
    }
  }, [channelTitle, onShortcut, screenshotFilenameTemplate, screenshotFormat, screenshotQuality, showControls, title, videoId]);

  useEffect(() => {
    const video = videoRef.current;
    const stopTooltips = rootRef.current ? suppressPlayerTooltips(rootRef.current) : () => {};
    const onFs = () => setIsFullscreen(rootRef.current ? isPlayerFullscreen(rootRef.current) : false);
    document.addEventListener("fullscreenchange", onFs);
    video?.addEventListener("webkitbeginfullscreen", onFs);
    video?.addEventListener("webkitendfullscreen", onFs);
    return () => {
      stopTooltips();
      if (mouseClickTimerRef.current !== null) window.clearTimeout(mouseClickTimerRef.current);
      document.removeEventListener("fullscreenchange", onFs);
      video?.removeEventListener("webkitbeginfullscreen", onFs);
      video?.removeEventListener("webkitendfullscreen", onFs);
    };
  }, []);

  // Keyboard: playback-local keys. Page navigation, theater and the app-level
  // page-owned modes stay in WatchPage so they behave identically for every source.
  useEffect(() => {
    const bindings = resolveShortcutBindings(keyboardShortcuts);
    const matches = (action: Parameters<typeof shortcutActionMatches>[0], event: KeyboardEvent) => shortcutActionMatches(action, event, bindings);
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as Element).closest("input,textarea,select,[contenteditable],.lp-settings-menu,.lp-settings-trigger")) return;
      const isTransportShortcut = (["temporaryBoost", "togglePlay", "seekBack10", "seekForward10", "previousFrame", "nextFrame", "speedDown", "speedUp", "seekPercent", "previousChapter", "nextChapter", "seekBack", "seekForward"] as const).some((action) => matches(action, e));
      if (transportLocked && isTransportShortcut) {
        e.preventDefault();
        showControls();
        return;
      }
      if (matches("temporaryBoost", e)) {
        e.preventDefault();
        if (e.repeat || spaceHoldTimerRef.current != null || spaceHoldActiveRef.current) return;
        spaceHoldTimerRef.current = window.setTimeout(() => {
          spaceHoldTimerRef.current = null;
          const v = videoRef.current;
          if (!v) return;
          spaceHoldActiveRef.current = true;
          v.playbackRate = 2;
          onShortcut?.("speed");
        }, 220);
        return;
      }
      const speedDirection = matches("speedDown", e) ? -1 : matches("speedUp", e) ? 1 : null;
      if (speedDirection !== null) {
        e.preventDefault();
        const video = videoRef.current;
        if (!video) return;
        const nextRate = stepPlaybackRate(video.playbackRate, speedDirection);
        video.playbackRate = nextRate;
        onShortcut?.("speed", nextRate);
        showControls();
        return;
      }
      if (matches("subtitleLarger", e)) { e.preventDefault(); changeSubtitleSize(1); }
      else if (matches("subtitleSmaller", e)) { e.preventDefault(); changeSubtitleSize(-1); }
      else if (matches("toggleCaptions", e)) {
        e.preventDefault(); if (!e.repeat) { const captionsWereOn = Boolean(subLang); const preferred = preferredSubtitle(subs, ccDefaultLang)?.lang ?? subs[0]?.lang ?? ccDefaultLang; toggleSubtitles(); if (captionsWereOn || preferred) onShortcut?.(captionsWereOn ? "captionsOff" : "captionsOn"); }
      } else if (matches("togglePlay", e)) { e.preventDefault(); togglePlay(); }
      else if (matches("seekBack10", e)) { e.preventDefault(); seekBy(-10); onShortcut?.("back", 10); }
      else if (matches("seekForward10", e)) { e.preventDefault(); seekBy(10); onShortcut?.("forward", 10); }
      else if (matches("seekBack", e)) { e.preventDefault(); seekBy(-keyboardSeekSeconds); onShortcut?.("back", keyboardSeekSeconds); }
      else if (matches("seekForward", e)) { e.preventDefault(); seekBy(keyboardSeekSeconds); onShortcut?.("forward", keyboardSeekSeconds); }
      else if (matches("previousFrame", e) || matches("nextFrame", e)) { const v = videoRef.current; if (v?.paused) { e.preventDefault(); v.currentTime = Math.max(0, v.currentTime + (matches("previousFrame", e) ? -1 : 1) / frameRate); showControls(); } }
      else if (matches("previousChapter", e) || matches("nextChapter", e)) { const v = videoRef.current; if (v && chapters.length) { e.preventDefault(); const starts = chapters.map((chapter) => chapter.start); const target = matches("previousChapter", e) ? [...starts].reverse().find((start) => start < v.currentTime - 1) ?? 0 : starts.find((start) => start > v.currentTime + 1); if (target != null) v.currentTime = target; showControls(); } }
      else if (matches("volumeUp", e) || matches("volumeDown", e)) { e.preventDefault(); const up = matches("volumeUp", e); setVolume((current) => { const next = Math.min(1, Math.max(0, current + (up ? .05 : -.05))); if (next > 0) setMuted(false); return next; }); onShortcut?.(up ? "volumeUp" : "volumeDown"); showControls(); }
      else if (matches("toggleMute", e)) { e.preventDefault(); if (!e.repeat) { const nextMuted = !muted; setMuted(nextMuted); onShortcut?.(nextMuted ? "mute" : "unmute"); showControls(); } }
      else if (matches("screenshot", e)) { e.preventDefault(); if (!e.repeat) void takeScreenshot(); }
      else if (matches("toggleFullscreen", e)) { e.preventDefault(); if (!e.repeat) toggleFullscreen(); }
      else if (matches("togglePictureInPicture", e)) { e.preventDefault(); if (!e.repeat) togglePip(); }
      else if (matches("seekPercent", e) && /^Digit[0-9]$/.test(e.code)) { e.preventDefault(); const v = videoRef.current; const dur = v && Number.isFinite(v.duration) && v.duration > 0 ? v.duration : (live && durationSeconds ? durationSeconds : 0); if (v && dur) v.currentTime = (Number(e.code.slice(-1)) / 10) * dur; showControls(); }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (!matches("temporaryBoost", e)) return;
      if ((e.target as Element).closest("input,textarea,select,[contenteditable],.lp-settings-menu,.lp-settings-trigger")) return;
      e.preventDefault();
      if (transportLocked) return;
      if (spaceHoldTimerRef.current != null) {
        window.clearTimeout(spaceHoldTimerRef.current);
        spaceHoldTimerRef.current = null;
        togglePlay();
      } else if (spaceHoldActiveRef.current) {
        spaceHoldActiveRef.current = false;
        const v = videoRef.current;
        if (v) v.playbackRate = playbackRate;
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("keyup", onKeyUp);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("keyup", onKeyUp);
      if (spaceHoldTimerRef.current != null) window.clearTimeout(spaceHoldTimerRef.current);
      spaceHoldTimerRef.current = null;
      if (spaceHoldActiveRef.current) {
        const v = videoRef.current;
        if (v) v.playbackRate = playbackRate;
      }
      spaceHoldActiveRef.current = false;
    };
  }, [togglePlay, seekBy, showControls, playbackRate, keyboardSeekSeconds, keyboardShortcuts, frameRate, subStyle.size, onSubtitleSizeChange, subLang, subs, ccDefaultLang, videoId, takeScreenshot, muted, onShortcut, transportLocked, chapters, live, durationSeconds, toggleFullscreen, togglePip]);

  // Media Session: system-level controls (keyboard media keys, lock screen).
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: title ?? "",
        artist: channelTitle ?? "",
        artwork: artworkUrl ? [{ src: artworkUrl, sizes: "480x360", type: "image/jpeg" }] : [],
      });
      navigator.mediaSession.setActionHandler("play", transportLocked ? () => {} : () => videoRef.current?.play().catch(() => {}));
      navigator.mediaSession.setActionHandler("pause", transportLocked ? () => {} : () => videoRef.current?.pause());
      navigator.mediaSession.setActionHandler("seekbackward", transportLocked ? () => {} : () => seekBy(-10));
      navigator.mediaSession.setActionHandler("seekforward", transportLocked ? () => {} : () => seekBy(10));
      navigator.mediaSession.setActionHandler("seekto", transportLocked ? () => {} : null);
      navigator.mediaSession.setActionHandler("nexttrack", transportLocked ? () => {} : onNext ?? null);
      navigator.mediaSession.setActionHandler("previoustrack", transportLocked ? () => {} : onPrevious ?? null);
      navigator.mediaSession.setActionHandler("stop", transportLocked ? () => {} : null);
    } catch {}
    return () => {
      try {
        navigator.mediaSession.metadata = null;
        for (const action of ["play", "pause", "seekbackward", "seekforward", "seekto", "nexttrack", "previoustrack", "stop"] as const) {
          navigator.mediaSession.setActionHandler(action, null);
        }
      } catch {}
    };
  }, [title, channelTitle, artworkUrl, seekBy, transportLocked, onNext, onPrevious]);

  const updateBuffered = () => {
    const v = videoRef.current;
    if (!v || v.buffered.length === 0) return;
    for (let i = v.buffered.length - 1; i >= 0; i--) {
      if (v.buffered.start(i) <= v.currentTime) {
        setBuffered(v.buffered.end(i));
        return;
      }
    }
  };

  const barFraction = (clientX: number) => {
    const bar = barRef.current;
    if (!bar) return 0;
    const rect = bar.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  };

  const scrubTo = (clientX: number) => {
    if (transportLocked) return;
    const v = videoRef.current;
    if (!v) return;
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : (live && durationSeconds ? durationSeconds : 0);
    if (!Number.isFinite(dur) || dur <= 0) return;
    const time = barFraction(clientX) * dur;
    v.currentTime = time;
    setCurrentTime(time);
  };

  const onBarPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (transportLocked) {
      showControls();
      return;
    }
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setScrubbing(true);
    scrubTo(e.clientX);
  };
  const onBarPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (transportLocked) return;
    setHoverX(barFraction(e.clientX));
    if (scrubbing) scrubTo(e.clientX);
  };
  const onBarPointerUp = () => setScrubbing(false);

  useEffect(() => {
    if (!transportLocked) return;
    setScrubbing(false);
    setHoverX(null);
  }, [transportLocked]);

  // The static VOD playlist gives hls.js the real duration; fall back to the
  // known length only until metadata arrives.
  const barDuration = duration > 0 ? duration : (live && durationSeconds ? durationSeconds : 0);
  const progress = barDuration > 0 ? currentTime / barDuration : 0;
  const bufferedFrac = barDuration > 0 ? buffered / barDuration : 0;

  const segments = useMemo(() => {
    if (barDuration <= 0) return [];
    return sbSegments.map((seg) => ({
      key: seg.UUID,
      left: (seg.segment[0] / barDuration) * 100,
      width: Math.max(0.3, ((seg.segment[1] - seg.segment[0]) / barDuration) * 100),
      color: SB_CATEGORIES.find((c) => c.id === seg.category)?.color ?? "#888",
    }));
  }, [sbSegments, barDuration]);

  const chapterTicks = useMemo(() => {
    if (barDuration <= 0) return [];
    return chapters.filter((ch) => ch.start > 0 && ch.start < barDuration).map((ch) => ({
      key: ch.start,
      left: (ch.start / barDuration) * 100,
    }));
  }, [chapters, barDuration]);

  const hoverTime = hoverX != null && barDuration > 0 ? hoverX * barDuration : null;
  const activeChapter = hoverTime != null
    ? [...chapters].reverse().find((ch) => ch.start <= hoverTime)
    : null;

  let previewStyle: CSSProperties | undefined;
  let tooltipLeft = `${(hoverX ?? 0) * 100}%`;
  if (trickplay && hoverTime != null) {
    const perSheet = trickplay.columns * trickplay.rows;
    const frame = Math.max(0, Math.min(trickplay.count - 1, Math.floor(hoverTime / trickplay.interval)));
    const slot = frame % perSheet;
    previewStyle = {
      width: trickplay.width,
      height: trickplay.height,
      backgroundImage: `url(${trickplay.urls[Math.floor(frame / perSheet)]})`,
      backgroundSize: `${trickplay.columns * trickplay.width}px ${trickplay.rows * trickplay.height}px`,
      backgroundPosition: `-${(slot % trickplay.columns) * trickplay.width}px -${Math.floor(slot / trickplay.columns) * trickplay.height}px`,
    };
    // Keep the whole preview inside the bar instead of letting it spill off the player edge.
    const barWidth = barRef.current?.clientWidth ?? 0;
    const half = trickplay.width / 2 + 8;
    if (barWidth > half * 2) tooltipLeft = `${Math.max(half, Math.min(barWidth - half, (hoverX ?? 0) * barWidth))}px`;
  }

  return (
    <div
      ref={rootRef}
      className={`lp-root${controlsVisible || !playing ? "" : " lp-hide-cursor"}${transportLocked ? " lp-transport-locked" : ""}`}
      tabIndex={-1}
      data-remote-player
      data-remote-focusable
      onFocusCapture={() => { if (remoteNavigationOn()) showControls(); }}
      onBlurCapture={(event) => { if (remoteNavigationOn() && !event.currentTarget.contains(event.relatedTarget as Node | null)) showControls(); }}
      onDoubleClick={onVideoDoubleClick}
      onMouseMove={onRootMouseMove}
      onMouseLeave={() => {
        lastMouseRef.current = null;
        pointerOverControlsRef.current = false;
        if (playing && !menuOpenRef.current) setControlsVisible(false);
      }}
    >
      <video
        ref={videoRef}
        tabIndex={-1}
        className="lp-video"
        aria-label={title}
        src={hls ? undefined : playbackSrc}
        poster={poster}
        autoPlay={autoplay || compatibility?.playing}
        playsInline
        aria-disabled={transportLocked || undefined}
        onPointerUp={onVideoPointerUp}
        onPointerCancel={onVideoPointerCancel}
        onClick={onVideoClick}
        onLoadedMetadata={onLoadedMetadata}
        onPlay={() => { setPlaying(true); endedRef.current = false; showControls(); }}
        onPause={() => { setPlaying(false); setControlsVisible(true); }}
        onWaiting={() => setBuffering(true)}
        onPlaying={() => setBuffering(false)}
        onCanPlay={() => { switchingRef.current = false; setBuffering(false); }}
        onTimeUpdate={(e) => {
          // The custom slider is the source of truth. In particular, preserve
          // it across Firefox seeks/media transitions near the end of a file.
          enforceLocalPlayerVolume(e.currentTarget, mediaVolume);
          if (switchingRef.current) return;
          setCurrentTime(e.currentTarget.currentTime);
          updateBuffered();
        }}
        onVolumeChange={(e) => enforceLocalPlayerVolume(e.currentTarget, mediaVolume)}
        onProgress={updateBuffered}
        onDurationChange={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onEnded={() => {
          if (endedRef.current) return;
          endedRef.current = true;
          setPlaying(false);
          setControlsVisible(true);
          onEnded?.();
        }}
        onError={(event) => {
          if (hls) return;
          const code = event.currentTarget.error?.code;
          if (compatibilitySrc && playbackSrc !== compatibilitySrc && (code === 3 || code === 4)) {
            setIncompatibleSource({ src, position: currentTime > 0 ? currentTime : startSeconds, playing });
            setBuffering(true);
          } else onError?.();
        }}
      >
        {activeSub && (
          <track
            key={`${activeSub.lang}-${subGeneration}`}
            ref={trackRef}
            kind="subtitles"
            src={activeSub.url}
            srcLang={activeSub.lang}
            label={activeSub.label ?? subtitleLanguageLabel(activeSub.lang)}
            default
            onLoad={() => { setSubLoading((loading) => loading === activeSub.lang ? null : loading); setSubError(null); }}
            onError={() => { setSubLoading((loading) => loading === activeSub.lang ? null : loading); setSubError(activeSub.lang); }}
          />
        )}
      </video>

      {subLang && cueLines.length > 0 && (
        <div
          className={`lp-subtitles${controlsVisible || !playing ? " raised" : ""}`}
          style={{ color: subStyle.color, fontSize: `${subStyle.size * (isFullscreen ? 1.5 : 1)}px`, "--lp-sub-bg": subBg } as CSSProperties}
          aria-live="off"
        >
          {cueLines.map((line, i) => <span key={i}>{line}</span>)}
        </div>
      )}

      {buffering && poster && (
        <div className="lp-loading-bg" style={{ backgroundImage: `url(${poster})` }} aria-hidden="true" />
      )}

      {buffering && (
        <div className="lp-spinner" aria-hidden="true"><LoaderCircle className="spin" size={42} /></div>
      )}

      {live && (
        <div className={`lp-live-corner${controlsVisible || !playing ? " visible" : ""}`}>
          <span className="lp-live-dot" /> {liveLabel ?? "STREAMING"}
        </div>
      )}
      {!transportLocked && !playing && !buffering && (
        <button className="lp-big-play" onClick={togglePlay} aria-label={t("playerPlay")}>
          <Play size={30} fill="currentColor" />
        </button>
      )}

      <div
        className={`lp-controls${controlsVisible || !playing ? " visible" : ""}`}
        onPointerEnter={(event) => { if (event.pointerType === "mouse") pointerOverControlsRef.current = true; }}
        onPointerLeave={() => { pointerOverControlsRef.current = false; }}
      >
        <div
          ref={barRef}
          className={`lp-bar${transportLocked ? " lp-bar--locked" : ""}`}
          aria-disabled={transportLocked || undefined}
          onPointerDown={onBarPointerDown}
          onPointerMove={onBarPointerMove}
          onPointerUp={onBarPointerUp}
          onPointerLeave={() => setHoverX(null)}
        >
          <div className="lp-bar-track">
            <div className="lp-bar-buffered" style={{ width: `${bufferedFrac * 100}%` }} />
            {segments.map((seg) => (
              <div key={seg.key} className="lp-bar-segment" style={{ left: `${seg.left}%`, width: `${seg.width}%`, background: seg.color }} />
            ))}
            <div className="lp-bar-played" style={{ width: `${progress * 100}%` }} />
            {chapterTicks.map((tick) => (
              <div key={tick.key} className="lp-bar-chapter" style={{ left: `${tick.left}%` }} />
            ))}
          </div>
          <div className="lp-bar-knob" style={{ left: `${progress * 100}%` }} />
          {hoverTime != null && (
            <div className="lp-bar-tooltip" style={{ left: tooltipLeft }}>
              {previewStyle && <div className="lp-bar-preview" style={previewStyle} />}
              {activeChapter && <span className="lp-tooltip-chapter">{activeChapter.title}</span>}
              {fmtTime(hoverTime)}
            </div>
          )}
        </div>

        <div className="lp-buttons">
          <button className="lp-btn" onClick={togglePlay} aria-label={playing ? t("playerPause") : t("playerPlay")} disabled={transportLocked}>
            {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
          </button>
          <div className="lp-volume">
            <button className="lp-btn" onClick={() => setMuted((m) => !m)} aria-label={muted ? t("playerUnmute") : t("playerMute")}>
              {muted || volume === 0 ? <VolumeX size={20} /> : <Volume2 size={20} />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              style={{ "--player-volume": `${(muted ? 0 : volume) * 100}%` } as CSSProperties}
              aria-label={t("playerVolume")}
              onChange={(e) => { setVolume(Number(e.target.value)); setMuted(Number(e.target.value) === 0); }}
            />
          </div>
          <span className="lp-time">{fmtTime(currentTime)} / {fmtTime(barDuration)}</span>
          <span className="lp-spacer" />
          {live && onExitStreaming && (
            <>
              <button className="lp-exit-stream" onClick={onExitStreaming} aria-label={exitStreamingLabel} disabled={transportLocked}>
                <MonitorPlay size={17} />
                {exitStreamingLabel && <span>{exitStreamingLabel}</span>}
              </button>
              <span className="lp-spacer" />
            </>
          )}
          {!live && onDownload && (
            <button className="lp-btn" onClick={() => onDownload()} aria-label={downloadLabel} disabled={transportLocked}>
              <ArrowDownToLine size={19} />
            </button>
          )}
          <SubtitlePicker
            videoId={videoId}
            available={availableSubs}
            selectedLanguage={subLang}
            preferredLanguages={preferredSubtitleLanguages}
            loadingLanguage={subLoading}
            errorLanguage={subError}
            downloaded={downloaded}
            refreshing={subRefreshing}
            refreshError={subRefreshError}
            onRefresh={subtitleCatalog ? undefined : refreshSubtitles}
            onSelect={pickSubLang}
            onToggle={toggleSubtitles}
          />
          <Suspense fallback={<div className="lp-sub-menu-wrap"><button type="button" className="lp-btn lp-settings-trigger" aria-label={t("playerSettings")} aria-disabled="true"><Settings size={19} /></button></div>}>
          <PlayerSettingsMenu
            quality={directStream ? {
              loading: streamChoice.loading,
              rows: streamChoice.rows,
              active: activeQuality(streamChoice.options, streamChoice.choice),
              auto: streamChoice.choice.quality === null,
              autoQuality: defaultQuality(streamChoice.options),
              preferAv1: streamChoice.preferAv1,
              canChooseCodec: streamChoice.canChooseCodec,
              onSelect: (quality) => streamChoice.choose({ quality: quality?.id ?? null }),
              onPreferAv1: streamChoice.setPreferAv1,
            } : undefined}
            audio={directStream && streamChoice.options && streamChoice.options.audioTracks.length > 1 ? {
              tracks: streamChoice.options.audioTracks,
              selected: activeAudioTrack(streamChoice.options, streamChoice.choice),
              onSelect: (track) => streamChoice.choose({ audio: track.default ? null : track.id }),
            } : undefined}
            enhance={audioEnhanceAvailable ? { mode: enhanceMode, onChange: changeEnhanceMode } : undefined}
            sleep={{ endsAt: sleepEndsAt, atEnd: sleepAtEnd, onSet: setSleep }}
            onOpenChange={(open) => { menuOpenRef.current = open; showControls(); }}
          />
          </Suspense>
          <button className="lp-btn" onClick={() => void takeScreenshot()} aria-label={`${t("playerScreenshot")} (S)`} disabled={buffering}>
            <Camera size={19} />
          </button>
          {onToggleCinema && (
            <button
              className={`lp-btn${cinemaMode ? " active" : ""}`}
              onClick={onToggleCinema}
              aria-label={t("cinemaMode")}
              aria-pressed={cinemaMode}
            >
              <Clapperboard size={19} />
            </button>
          )}
          <button className="lp-btn" onClick={togglePip} aria-label={t("playerPip")}>
            <PictureInPicture2 size={19} />
          </button>
          <button className="lp-btn" onClick={toggleFullscreen} aria-label={t("playerFullscreen")}>
            {isFullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
          </button>
        </div>
      </div>
    </div>
  );
});

export default LocalPlayer;
