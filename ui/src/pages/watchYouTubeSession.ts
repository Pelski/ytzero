import type { WatchPlayerHandle } from "../playerHandle";

export interface WatchYouTubePlayer extends WatchPlayerHandle {
  loadVideoById: (target: { videoId: string; startSeconds: number }) => void;
  cueVideoById: (target: { videoId: string; startSeconds: number }) => void;
  getVideoData?: () => { video_id?: string };
}

export interface WatchYouTubeTarget {
  videoId: string;
  startSeconds: number;
  /** An explicit `?t=` timestamp; a new one restarts the same video there. */
  sharedStartSeconds: number;
  autoplay: boolean;
}

/**
 * Owns one YouTube iframe across route changes. Destroying the iframe on every
 * playlist or queue advance would also drop fullscreen, which the browser ties
 * to that element, so the next video is loaded into the same player instead.
 */
export class WatchYouTubeSession {
  player: WatchYouTubePlayer | null = null;
  target: WatchYouTubeTarget | null = null;
  private loaded: WatchYouTubeTarget | null = null;
  private ready = false;

  /** `onVideoLoaded` runs whenever a video is loaded into (or initially attached to) the iframe. */
  constructor(private readonly onVideoLoaded?: (videoId: string) => void) {}

  /** `null` means the route has no video to play yet, for example while its metadata loads. */
  update(target: WatchYouTubeTarget | null): void {
    const waiting = this.target !== null && target === null;
    const resume = this.target === null && target !== null && this.ready
      && this.loaded?.videoId === target.videoId && this.loaded.sharedStartSeconds === target.sharedStartSeconds;
    this.target = target;
    if (waiting && this.ready) this.player?.pauseVideo();
    this.loadTarget();
    if (resume && target?.autoplay) this.player?.playVideo();
  }

  attach(player: WatchYouTubePlayer, initial: WatchYouTubeTarget): void {
    this.player = player;
    this.loaded = initial;
    this.onVideoLoaded?.(initial.videoId);
  }

  /** The video most recently loaded into the iframe, whether or not it has started playing yet. */
  get loadedVideoId(): string | null {
    return this.loaded?.videoId ?? null;
  }

  onReady(): void {
    this.ready = true;
    if (!this.target) this.player?.pauseVideo();
    this.loadTarget();
  }

  /**
   * Whether the iframe is playing the current route's video. After a route
   * change it still reports the previous video until the new one starts, and
   * that video's position must never be saved against the new route.
   */
  ownsPlayback(): boolean {
    if (!this.ready || !this.target || this.loaded?.videoId !== this.target.videoId) return false;
    const actualId = this.player?.getVideoData?.().video_id;
    return !actualId || actualId === this.target.videoId;
  }

  private loadTarget(): void {
    const target = this.target;
    if (!this.ready || !this.player || !target) return;
    if (this.loaded?.videoId === target.videoId && this.loaded.sharedStartSeconds === target.sharedStartSeconds
      && this.loaded.autoplay === target.autoplay) return;
    this.loaded = target;
    const source = { videoId: target.videoId, startSeconds: target.startSeconds };
    if (target.autoplay) this.player.loadVideoById(source);
    else this.player.cueVideoById(source);
    this.onVideoLoaded?.(target.videoId);
  }

  dispose(): void {
    this.ready = false;
    this.target = null;
    try { this.player?.destroy(); } catch {}
    this.player = null;
    this.loaded = null;
  }
}
