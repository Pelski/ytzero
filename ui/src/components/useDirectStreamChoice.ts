import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { http } from "../apiHttp";
import {
  browserCanPlay,
  DEFAULT_STREAM_CHOICE,
  hasCodecChoice,
  isDefaultChoice,
  qualityRows,
  withStreamChoice,
  type DirectQuality,
  type DirectStreamOptions,
  type StreamChoice,
} from "../playerQuality";
import { shouldUseNativeVideoHls } from "../videoHlsPolicy";

/** Browser-stored codec preference: machine-bound player convenience, never synced. */
export const PREFER_AV1_KEY = "ytzero.player.preferAv1";

interface Resume {
  position: number;
  playing: boolean;
}

interface ChoiceState {
  /** The stream address this choice belongs to; a new video starts from the default. */
  src: string;
  choice: StreamChoice;
  /** Where to continue after a switch; null until the viewer switches. */
  resume: Resume | null;
}

/**
 * The quality and audio track of a direct HLS stream. The default stream starts
 * at once; the menu data comes from the same cached server lookup. Picking a row
 * reloads the stream at the same position and keeps playing or staying paused.
 * A choice that fails to play falls back to the default stream before giving up.
 */
export function useDirectStreamChoice({
  enabled,
  mediaRef,
  src,
  startSeconds,
  videoId,
  onSwitch,
}: {
  enabled: boolean;
  mediaRef: RefObject<HTMLVideoElement | null>;
  src: string;
  startSeconds: number;
  videoId: string | undefined;
  /** Called whenever the stream starts reloading for a new choice, however it was triggered. */
  onSwitch?: () => void;
}) {
  const onSwitchRef = useRef(onSwitch);
  onSwitchRef.current = onSwitch;
  const [state, setState] = useState<ChoiceState>({ src, choice: DEFAULT_STREAM_CHOICE, resume: null });
  const current = state.src === src ? state : { src, choice: DEFAULT_STREAM_CHOICE, resume: null };
  const [options, setOptions] = useState<DirectStreamOptions | null>(null);
  const [loading, setLoading] = useState(false);
  const [preferAv1, setPreferAv1State] = useState(() => localStorage.getItem(PREFER_AV1_KEY) === "1");

  useEffect(() => {
    setOptions(null);
    if (!enabled || !videoId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    http<DirectStreamOptions>(`/videos/${encodeURIComponent(videoId)}/direct-hls/options.json`, undefined, { suppressAuthenticationNavigation: true })
      .then((result) => { if (!cancelled) setOptions(result); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [enabled, videoId]);

  const canPlay = useMemo(() => {
    const probe = document.createElement("video");
    const managedMediaSource: typeof MediaSource | undefined = Reflect.get(window, "ManagedMediaSource");
    const environment = {
      nativeHls: shouldUseNativeVideoHls(probe.canPlayType("application/vnd.apple.mpegurl"), navigator.vendor),
      // iOS Safari exposes only the managed variant.
      mediaSource: managedMediaSource ?? (typeof MediaSource === "undefined" ? null : MediaSource),
      canPlayType: (type: string) => probe.canPlayType(type),
    };
    return (quality: DirectQuality) => browserCanPlay(quality, environment);
  }, []);
  const rows = useMemo(
    () => qualityRows(options?.qualities ?? [], { preferAv1, canPlay }),
    [canPlay, options, preferAv1],
  );
  const canChooseCodec = useMemo(() => hasCodecChoice(options?.qualities ?? [], canPlay), [canPlay, options]);

  const resumeRef = useRef<Resume | null>(current.resume);
  resumeRef.current = current.resume;
  const stateRef = useRef(current);
  stateRef.current = current;

  // The element reads paused at 0:00 once a stream has been torn down, so the
  // last position and play state seen while it was healthy are kept for a switch
  // that happens mid-reload or after a fatal error.
  const lastGoodRef = useRef<Resume | null>(null);
  useEffect(() => {
    lastGoodRef.current = null;
    const remember = (event: Event) => {
      const media = mediaRef.current;
      if (!media || event.target !== media || media.readyState === 0 || !(media.currentTime > 0)) return;
      lastGoodRef.current = { position: media.currentTime, playing: !media.paused && !media.ended };
    };
    const events = ["timeupdate", "play", "playing", "pause", "seeked"];
    for (const name of events) document.addEventListener(name, remember, true);
    return () => { for (const name of events) document.removeEventListener(name, remember, true); };
  }, [mediaRef, src]);

  const switchTo = useCallback((choice: StreamChoice, fallbackPosition: number) => {
    const media = mediaRef.current;
    const live = media !== null && media.readyState > 0 && media.currentTime > 0;
    const position = live ? media.currentTime : lastGoodRef.current?.position ?? fallbackPosition;
    const playing = live ? !media.paused && !media.ended : lastGoodRef.current?.playing ?? stateRef.current.resume?.playing ?? true;
    lastGoodRef.current = { position, playing };
    setState({ src, choice, resume: { position, playing } });
    onSwitchRef.current?.();
  }, [mediaRef, src]);

  /** True when the choice differed from the current one and the stream is reloading. */
  const choose = useCallback((patch: Partial<StreamChoice>): boolean => {
    const next = { ...stateRef.current.choice, ...patch };
    if (next.quality === stateRef.current.choice.quality && next.audio === stateRef.current.choice.audio) return false;
    switchTo(next, stateRef.current.resume?.position ?? startSeconds);
    return true;
  }, [startSeconds, switchTo]);

  /** True when a failed choice was replaced by the default stream, so the player keeps going. */
  const recoverFromFatal = useCallback((): boolean => {
    if (isDefaultChoice(stateRef.current.choice)) return false;
    switchTo(DEFAULT_STREAM_CHOICE, stateRef.current.resume?.position ?? startSeconds);
    return true;
  }, [startSeconds, switchTo]);

  // Changing the codec preference moves a picked resolution to the codec now preferred.
  const setPreferAv1 = useCallback((on: boolean) => {
    setPreferAv1State(on);
    localStorage.setItem(PREFER_AV1_KEY, on ? "1" : "0");
    const picked = options?.qualities.find((quality) => quality.id === stateRef.current.choice.quality);
    if (!picked) return;
    const row = qualityRows(options?.qualities ?? [], { preferAv1: on, canPlay }).find((candidate) => candidate.resolution === picked.resolution);
    if (row && row.id !== picked.id) choose({ quality: row.id });
  }, [canPlay, choose, options]);

  return {
    canChooseCodec,
    choice: current.choice,
    choose,
    loading,
    options,
    playbackSrc: withStreamChoice(src, current.choice),
    preferAv1,
    recoverFromFatal,
    resumeRef,
    rows,
    setPreferAv1,
    startSeconds: current.resume?.position ?? startSeconds,
  };
}
