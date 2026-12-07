import { Check } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { img, NO_VIDEO_THUMBNAIL, videoThumbnail, youtubeThumbnailFallback } from "../img";
import "./VideoThumbnail.css";

export type VideoThumbnailVariant =
  | "card"
  | "search"
  | "related"
  | "playlist"
  | "scheduled"
  | "external"
  | "sidebar"
  | "childWatching";

const VARIANT_CLASSES: Record<VideoThumbnailVariant, { frame: string; image: string }> = {
  card: { frame: "video-card-thumbnail", image: "thumb" },
  search: { frame: "yt-result-thumb", image: "" },
  related: { frame: "thumb-wrap related-thumb", image: "" },
  playlist: { frame: "playlist-item-thumb", image: "" },
  scheduled: { frame: "scheduled-thumb-frame", image: "scheduled-thumb" },
  external: { frame: "external-thumb-frame", image: "external-thumb" },
  sidebar: { frame: "sidebar-sub-thumb-frame", image: "sidebar-sub-thumb" },
  childWatching: { frame: "child-watching-thumb", image: "" },
};

export function watchProgress(position: number | null | undefined, duration: number | null | undefined): number | null {
  if (position == null || duration == null || duration <= 0 || position <= 0) return null;
  return Math.min(1, Math.max(0, position / duration));
}

function PlaybackIndicator({ watched, progress }: { watched: boolean; progress?: number | null }) {
  const normalizedProgress = watched ? 1 : progress == null ? null : Math.min(1, Math.max(0, progress));
  if (normalizedProgress == null || normalizedProgress <= 0) return null;
  return (
    <>
      {watched && (
        <span className="watched-check-badge" aria-hidden="true">
          <Check size={13} strokeWidth={3} />
        </span>
      )}
      <span className="watched-progress-bar" aria-hidden="true">
        <span className="progress-bar-fill" style={{ width: `${normalizedProgress * 100}%` }} />
      </span>
    </>
  );
}

export function VideoThumbnail({
  src,
  fallbackSrc,
  watched,
  progress,
  variant,
  alt = "",
  loading,
  draggable,
  children,
}: {
  src: string;
  /** Original artwork when a replacement frame is unavailable. */
  fallbackSrc?: string;
  watched: boolean;
  progress?: number | null;
  variant: VideoThumbnailVariant;
  alt?: string;
  loading?: "eager" | "lazy";
  draggable?: boolean;
  children?: ReactNode;
}) {
  const [image, setImage] = useState(() => ({ source: fallbackSrc ? "" : src, displayedSource: videoThumbnail(src, fallbackSrc ? { onMiss: "error" } : undefined), fallbackAttempted: false }));

  useEffect(() => {
    if (image.source === src) return;
    let cancelled = false;
    let retry: number | undefined;
    const replacement = videoThumbnail(src, fallbackSrc ? { onMiss: "error" } : undefined);
    const load = () => {
      const preloaded = new Image();
      preloaded.onload = () => {
        if (!cancelled) setImage({ source: src, displayedSource: replacement, fallbackAttempted: false });
      };
      preloaded.onerror = () => {
        if (cancelled) return;
        if (fallbackSrc && src.includes("dearrow-thumb.ajay.app/")) {
          retry = setTimeout(() => {
            // Bypass the browser's cached 204 while the proxy retries the origin.
            const second = new Image();
            const retried = `${replacement}${replacement.includes("?") ? "&" : "?"}retry=1`;
            second.onload = () => {
              if (!cancelled) setImage({ source: src, displayedSource: retried, fallbackAttempted: false });
            };
            second.src = retried;
          }, 12_000);
        }
      };
      preloaded.src = replacement;
    };
    load();
    return () => { cancelled = true; clearTimeout(retry); };
  }, [src, fallbackSrc, image.source]);

  const handleImageError = () => {
    setImage((current) => {
      if (current.displayedSource === NO_VIDEO_THUMBNAIL) return current;
      const fallback = !current.fallbackAttempted && (fallbackSrc || youtubeThumbnailFallback(src));
      return fallback
        ? { ...current, displayedSource: img(fallback), fallbackAttempted: true }
        : { ...current, displayedSource: NO_VIDEO_THUMBNAIL, fallbackAttempted: true };
    });
  };

  const classes = VARIANT_CLASSES[variant];
  const watchedClass = watched ? " watched-thumbnail--watched" : "";
  const progressClass = watched || (progress != null && progress > 0) ? " watched-thumbnail--has-progress" : "";
  return (
    <span className={`video-thumbnail watched-thumbnail ${classes.frame}${watchedClass}${progressClass}`}>
      <img
        className={`video-thumbnail-image watched-thumbnail-image ${classes.image}`.trim()}
        src={image.displayedSource}
        alt={alt}
        loading={loading}
        draggable={draggable}
        onError={handleImageError}
      />
      {children}
      <PlaybackIndicator watched={watched} progress={progress} />
    </span>
  );
}
