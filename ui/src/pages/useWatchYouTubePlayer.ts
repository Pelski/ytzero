import { useEffect, useMemo, useRef, type MutableRefObject, type RefObject } from "react";
import { BRIDGE_REVISION_EMBED_FRAME_REUSE, enhanceExtensionRevision } from "../enhanceBridge";
import { applyPendingIframeCaptions, clearPendingIframeCaptions, setIframeCaptions } from "../iframeCaptions";
import type { WatchPlayerHandle } from "../playerHandle";
import { suppressPlayerTooltips } from "../playerTooltips";
import { captionPlayerVars } from "./watchCaptions";
import { loadYouTubeApi } from "./watchRuntime";
import { WatchYouTubeSession, type WatchYouTubePlayer, type WatchYouTubeTarget } from "./watchYouTubeSession";

export interface WatchYouTubePlayerOptions {
  /** Whether the iframe may exist at all; leaving it destroys the player. */
  enabled: boolean;
  /** The video to play now, or null while the route has none yet; the iframe stays alive. */
  target: WatchYouTubeTarget | null;
  wrapRef: RefObject<HTMLDivElement | null>;
  playerRef: MutableRefObject<WatchPlayerHandle | null>;
  title: string;
  /** `hl` embed parameter. */
  language?: string;
  quality?: string;
  getSpeed: () => number;
  captionsOn: boolean;
  captionsLanguage: string;
  captionsOff: boolean;
  transportLockedRef: RefObject<boolean>;
  requestPlayback: () => void;
  onEnded: () => void;
  onError: (code: number | null) => void;
  onAutoplayBlocked: () => void;
}

/**
 * Creates the YouTube embed once and keeps it for as long as the watch page is
 * showing YouTube, loading each new route's video into the same iframe. The
 * browser ties fullscreen to the iframe element, so recreating it per video
 * would leave fullscreen whenever a playlist or queue advances.
 */
export function useWatchYouTubePlayer(options: WatchYouTubePlayerOptions): { ownsPlayback: () => boolean } {
  const latest = useRef(options);
  latest.current = options;
  const sessionRef = useRef<WatchYouTubeSession | null>(null);
  const ensurePlayerRef = useRef<() => void>(() => {});
  const applyCaptionsRef = useRef<() => void>(() => {});
  const ownsPlayback = useRef(() => sessionRef.current?.ownsPlayback() ?? false).current;
  // An extension below bridge revision 2 cannot follow a video loaded into the same iframe,
  // so with one active each video gets a fresh iframe (fullscreen then ends per video,
  // as it always did). Checked only when the video changes, never mid-playback.
  const frameKey = useMemo(() => {
    const revision = enhanceExtensionRevision();
    return revision > 0 && revision < BRIDGE_REVISION_EMBED_FRAME_REUSE ? options.target?.videoId ?? "" : "";
  }, [options.target?.videoId]);

  useEffect(() => {
    const wrap = options.wrapRef.current;
    if (!options.enabled || !wrap) return;
    // The iframe's `src` keeps the first video, so the current one is published for the browser
    // extension (see docs/browser-extension-integration.md, "Embedded frame reuse").
    const markIframeVideo = (videoId: string | null) => {
      const iframe = session.player?.getIframe?.();
      if (iframe && videoId) iframe.setAttribute("data-ytzero-video-id", videoId);
    };
    const session: WatchYouTubeSession = new WatchYouTubeSession(markIframeVideo);
    sessionRef.current = session;
    const stopTooltips = suppressPlayerTooltips(wrap);
    let creating = false;
    let disposed = false;
    // YouTube resets the rate and the caption track for every video it loads.
    let speedAppliedFor = "";
    let captionsAppliedFor = "";

    const currentVideoId = () => session.target?.videoId ?? "";
    const applySpeed = (player: WatchPlayerHandle) => {
      try { player.setPlaybackRate(latest.current.getSpeed()); } catch {}
    };
    const applyCaptions = () => {
      const player = session.player;
      if (!player || !session.ownsPlayback()) return;
      const current = latest.current;
      if (setIframeCaptions(player, current.captionsOn && !current.captionsOff, current.captionsLanguage)) captionsAppliedFor = currentVideoId();
    };
    applyCaptionsRef.current = applyCaptions;

    ensurePlayerRef.current = () => {
      if (creating || session.player || !session.target) return;
      creating = true;
      loadYouTubeApi().then(() => {
        if (disposed || !session.target) { creating = false; return; }
        const initial = session.target;
        const current = latest.current;
        const inner = document.createElement("div");
        wrap.appendChild(inner);
        const playerVars: Record<string, unknown> = {
          autoplay: initial.autoplay ? 1 : 0,
          rel: 0,
          iv_load_policy: 3,
          playsinline: 1,
          origin: window.location.origin,
          ...captionPlayerVars(current.captionsOn && !current.captionsOff, current.captionsLanguage),
        };
        if (initial.startSeconds > 0) playerVars.start = initial.startSeconds;
        if (current.language) playerVars.hl = current.language;
        if (current.quality && current.quality !== "auto") playerVars.vq = current.quality;
        const w = window as unknown as { YT: { Player: new (element: HTMLElement, config: unknown) => WatchYouTubePlayer } };
        const player = new w.YT.Player(inner, {
          host: "https://www.youtube-nocookie.com",
          videoId: initial.videoId,
          width: "100%",
          height: "100%",
          playerVars,
          events: {
            onReady: () => {
              if (disposed) return;
              session.onReady();
              const iframe = player.getIframe?.();
              markIframeVideo(session.loadedVideoId);
              if (iframe) {
                iframe.setAttribute("aria-label", latest.current.title);
                iframe.removeAttribute("title");
                if (latest.current.transportLockedRef.current) iframe.tabIndex = -1;
              }
              applySpeed(player);
              applyCaptions();
              if (session.target?.autoplay) latest.current.requestPlayback();
            },
            onAutoplayBlocked: () => { if (!disposed && session.target) latest.current.onAutoplayBlocked(); },
            onApiChange: () => {
              if (disposed || !session.ownsPlayback()) return;
              const applied = applyPendingIframeCaptions(player);
              if (applied === true) captionsAppliedFor = currentVideoId();
              else if (applied === null && captionsAppliedFor !== currentVideoId()) applyCaptions();
            },
            onStateChange: (event: { data: number }) => {
              if (disposed || !session.ownsPlayback()) return;
              const mediaState = event.data === 1 ? "playing" : event.data === 2 ? "paused" : event.data === 0 ? "none" : null;
              try { if (mediaState && "mediaSession" in navigator) navigator.mediaSession.playbackState = mediaState; } catch {}
              if (event.data === 1) {
                if (speedAppliedFor !== currentVideoId()) {
                  speedAppliedFor = currentVideoId();
                  applySpeed(player);
                }
                if (captionsAppliedFor !== currentVideoId()) applyCaptions();
              }
              if (event.data === 0 && !latest.current.transportLockedRef.current) latest.current.onEnded();
            },
            onError: (event: { data: number }) => {
              if (!disposed && session.target) latest.current.onError(Number(event.data) || null);
            },
          },
        });
        session.attach(player, initial);
        options.playerRef.current = player;
      }).catch(() => {
        creating = false;
        if (!disposed) latest.current.onError(null);
      });
    };
    return () => {
      disposed = true;
      stopTooltips();
      const player = session.player;
      session.dispose();
      if (options.playerRef.current === player) options.playerRef.current = null;
      wrap.replaceChildren();
      if (sessionRef.current === session) sessionRef.current = null;
      ensurePlayerRef.current = () => {};
      applyCaptionsRef.current = () => {};
    };
  }, [options.enabled, options.playerRef, options.wrapRef, frameKey]);

  const lastVideoIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    // The reused iframe must not carry the previous video's unmet caption request into this one.
    const player = sessionRef.current?.player;
    if (player && lastVideoIdRef.current !== undefined && lastVideoIdRef.current !== options.target?.videoId) clearPendingIframeCaptions(player);
    lastVideoIdRef.current = options.target?.videoId;
    sessionRef.current?.update(options.target);
    ensurePlayerRef.current();
    const iframe = sessionRef.current?.player?.getIframe?.();
    if (iframe) {
      iframe.setAttribute("aria-label", options.title);
      if (options.transportLockedRef.current) iframe.tabIndex = -1;
      else iframe.removeAttribute("tabindex");
    }
  }, [options.enabled, options.target?.videoId, options.target?.sharedStartSeconds, options.target?.autoplay, options.title]);

  useEffect(() => {
    if (sessionRef.current?.ownsPlayback()) applyCaptionsRef.current();
  }, [options.captionsOn, options.captionsLanguage, options.captionsOff]);

  return { ownsPlayback };
}
