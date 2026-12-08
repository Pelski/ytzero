import { useEffect, useState, type ReactNode } from "react";
import { useI18n } from "../i18n";
import { PageHeader, SectionHeader } from "./ui";
import "./ui/Skeleton.css";
import "./LoadingState.css";
import "./VideoGrid.css";

export function useDelayedVisibility(delay: number) {
  const [visible, setVisible] = useState(delay <= 0);

  useEffect(() => {
    if (delay <= 0) {
      setVisible(true);
      return;
    }
    setVisible(false);
    const timer = window.setTimeout(() => setVisible(true), delay);
    return () => window.clearTimeout(timer);
  }, [delay]);

  return visible;
}

export function DelayedSkeleton({ delay = 200, children }: { delay?: number; children: ReactNode }) {
  const visible = useDelayedVisibility(delay);
  return visible ? <>{children}</> : null;
}

/** Route-level fallback while a lazy page chunk loads; page shape is unknown, so stay generic. */
export function DelayedPageSkeleton({ delay = 200 }: { delay?: number }) {
  const { t } = useI18n();
  return (
    <DelayedSkeleton delay={delay}>
      <div role="status" aria-label={t("loading")}>
        <PageHeaderSkeleton />
        <div className="skeleton-page-body" aria-hidden="true">
          <div className="skeleton skeleton-line skeleton-line-title" />
          <div className="skeleton skeleton-line skeleton-line-title short" />
          <div className="skeleton skeleton-page-block" />
        </div>
      </div>
    </DelayedSkeleton>
  );
}

/** Real page header with a skeleton title; the title's line box matches the loaded heading. */
export function PageHeaderSkeleton({ actions }: { actions?: ReactNode }) {
  return (
    <div aria-hidden="true">
      <PageHeader title={<span className="skeleton skeleton-title" />} actions={actions} />
    </div>
  );
}

/** Real section header with a skeleton title; matches the loaded heading's line box. */
export function SectionHeaderSkeleton({ variant = "default" }: { variant?: "default" | "subtle" | "uppercase" }) {
  return (
    <div aria-hidden="true">
      <SectionHeader variant={variant} title={<span className="skeleton skeleton-title skeleton-title-section" />} />
    </div>
  );
}

export function VideoGridSkeleton({
  count = 8,
  gridSize,
  delay = 200,
  showAvatar = true,
  showMeta = true,
}: {
  count?: number;
  gridSize?: "sm" | "md" | "lg";
  delay?: number;
  showAvatar?: boolean;
  showMeta?: boolean;
}) {
  const { t } = useI18n();
  const visible = useDelayedVisibility(delay);
  if (!visible) return null;
  return (
    <div
      className={`video-grid${gridSize ? ` video-grid--${gridSize}` : ""}`}
      aria-label={t("loading")}
    >
      {Array.from({ length: count }, (_, i) => (
        <article className="skeleton-video-card" aria-hidden="true" key={i}>
          <div className="skeleton skeleton-thumb">
            <span className="skeleton-duration" />
          </div>
          <div className="skeleton-video-card-body">
            {showAvatar && <div className="skeleton skeleton-avatar" />}
            <div className="skeleton-video-card-info">
              <div className="skeleton skeleton-line skeleton-line-title" />
              <div className="skeleton skeleton-line skeleton-line-title short" />
              {showMeta && (
                <div className="skeleton-video-card-meta">
                  <div className="skeleton skeleton-line skeleton-line-channel" />
                  <span className="skeleton-meta-dot" />
                  <div className="skeleton skeleton-line skeleton-line-time" />
                </div>
              )}
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

export function ShortsGridSkeleton({ count = 12 }: { count?: number }) {
  const { t } = useI18n();
  return (
    <div className="shorts-grid" aria-label={t("loading")}>
      {Array.from({ length: count }, (_, i) => (
        <div className="short-card skeleton skeleton-short" aria-hidden="true" key={i} />
      ))}
    </div>
  );
}

export function PlaylistItemsSkeleton({ count = 8 }: { count?: number }) {
  const { t } = useI18n();
  return (
    <div className="playlist-items skeleton-playlist" aria-label={t("loading")}>
      {Array.from({ length: count }, (_, i) => (
        <div className="playlist-item skeleton-playlist-item" aria-hidden="true" key={i}>
          <div className="skeleton skeleton-playlist-num" />
          <div className="skeleton skeleton-playlist-thumb" />
          <div className="playlist-item-info">
            <div className="skeleton skeleton-line skeleton-line-title" />
            <div className="skeleton skeleton-line skeleton-line-meta" />
          </div>
        </div>
      ))}
    </div>
  );
}
