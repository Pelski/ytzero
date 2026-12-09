/**
 * Minimal surface of the Google Cast Web Sender SDK used by YT Zero. The SDK
 * only exists in Chromium browsers on secure origins, so it is loaded lazily
 * and every caller treats a null API as "casting unavailable".
 */

export interface CastMediaInfo {
  contentId: string;
  contentType: string;
  streamType: string;
  metadata: unknown;
  customData: unknown;
  hlsSegmentFormat?: string;
  hlsVideoSegmentFormat?: string;
}

export interface CastSession {
  getCastDevice(): { friendlyName: string };
  loadMedia(request: unknown): Promise<unknown>;
  endSession(stopCasting: boolean): void;
}

export interface CastContext {
  setOptions(options: { receiverApplicationId: string; autoJoinPolicy: string }): void;
  getCastState(): string;
  getCurrentSession(): CastSession | null;
  requestSession(): Promise<unknown>;
  addEventListener(type: string, handler: () => void): void;
  removeEventListener(type: string, handler: () => void): void;
}

export interface RemotePlayer {
  isConnected: boolean;
  isPaused: boolean;
  isMediaLoaded: boolean;
  currentTime: number;
  duration: number;
  mediaInfo: { customData?: unknown } | null;
}

export interface RemotePlayerController {
  addEventListener(type: string, handler: () => void): void;
  removeEventListener(type: string, handler: () => void): void;
  playOrPause(): void;
}

export interface GoogleCastApi {
  context: CastContext;
  castState: { NO_DEVICES_AVAILABLE: string; CONNECTED: string };
  contextEvent: { CAST_STATE_CHANGED: string };
  remotePlayer: RemotePlayer;
  remoteController: RemotePlayerController;
  remoteEvent: { ANY_CHANGE: string };
  createMediaInfo(url: string, contentType: string): CastMediaInfo;
  createMetadata(title: string, subtitle: string, image: string | null): unknown;
  createLoadRequest(media: CastMediaInfo, currentTime: number): unknown;
  hlsFmp4: string;
  streamType: { BUFFERED: string; LIVE: string };
}

interface CastWindow {
  __onGCastApiAvailable?: (available: boolean) => void;
  cast?: {
    framework: {
      CastContext: { getInstance(): CastContext };
      CastContextEventType: { CAST_STATE_CHANGED: string };
      CastState: { NO_DEVICES_AVAILABLE: string; CONNECTED: string };
      RemotePlayer: new () => RemotePlayer;
      RemotePlayerController: new (player: RemotePlayer) => RemotePlayerController;
      RemotePlayerEventType: { ANY_CHANGE: string };
    };
  };
  chrome?: {
    cast?: {
      AutoJoinPolicy: { ORIGIN_SCOPED: string };
      Image: new (url: string) => unknown;
      media: {
        DEFAULT_MEDIA_RECEIVER_APP_ID: string;
        MediaInfo: new (contentId: string, contentType: string) => CastMediaInfo;
        GenericMediaMetadata: new () => { title?: string; subtitle?: string; images?: unknown[] };
        LoadRequest: new (media: CastMediaInfo) => { currentTime: number; autoplay: boolean };
        HlsSegmentFormat: { FMP4: string };
        StreamType: { BUFFERED: string; LIVE: string };
      };
    };
  };
}

const SENDER_SDK = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1";
let loading: Promise<GoogleCastApi | null> | null = null;

/** Resolve the Cast API once per page; null outside Chromium or HTTPS. */
export function loadGoogleCast(): Promise<GoogleCastApi | null> {
  if (loading) return loading;
  const target = window as unknown as CastWindow;
  if (!window.isSecureContext || !("chrome" in window)) return loading = Promise.resolve(null);
  loading = new Promise((resolve) => {
    target.__onGCastApiAvailable = (available) => {
      const framework = target.cast?.framework;
      const chromeCast = target.chrome?.cast;
      if (!available || !framework || !chromeCast) return resolve(null);
      const context = framework.CastContext.getInstance();
      context.setOptions({ receiverApplicationId: chromeCast.media.DEFAULT_MEDIA_RECEIVER_APP_ID, autoJoinPolicy: chromeCast.AutoJoinPolicy.ORIGIN_SCOPED });
      const remotePlayer = new framework.RemotePlayer();
      resolve({
        context,
        castState: framework.CastState,
        contextEvent: framework.CastContextEventType,
        remotePlayer,
        remoteController: new framework.RemotePlayerController(remotePlayer),
        remoteEvent: framework.RemotePlayerEventType,
        createMediaInfo: (url, contentType) => new chromeCast.media.MediaInfo(url, contentType),
        createMetadata: (title, subtitle, image) => {
          const metadata = new chromeCast.media.GenericMediaMetadata();
          metadata.title = title;
          metadata.subtitle = subtitle;
          if (image) metadata.images = [new chromeCast.Image(image)];
          return metadata;
        },
        createLoadRequest: (media, currentTime) => {
          const request = new chromeCast.media.LoadRequest(media);
          request.currentTime = currentTime;
          request.autoplay = true;
          return request;
        },
        hlsFmp4: chromeCast.media.HlsSegmentFormat.FMP4,
        streamType: chromeCast.media.StreamType,
      });
    };
    const script = document.createElement("script");
    script.src = SENDER_SDK;
    script.async = true;
    script.onerror = () => resolve(null);
    document.head.append(script);
  });
  return loading;
}

/** A Cast device fetches media itself, so loopback addresses never reach it. */
export function castableOrigin(hostname = window.location.hostname): boolean {
  return !["localhost", "127.0.0.1", "[::1]", "::1"].includes(hostname) && !hostname.endsWith(".localhost");
}
