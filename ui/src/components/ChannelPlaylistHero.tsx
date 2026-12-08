import type { ReactNode } from "react";
import { ChevronRight, ListVideo } from "lucide-react";
import { Link } from "react-router-dom";
import type { FollowedPlaylist } from "../api";
import { img } from "../img";
import { formatPlaylistVideoCount, useI18n } from "../i18n";
import { useDelayedVisibility } from "./LoadingState";
import "./ChannelPlaylistHero.css";

export function ChannelPlaylistHeroSkeleton({ compact = false, delay = 200, decorative = false }: { compact?: boolean; delay?: number; decorative?: boolean }) {
  const { t } = useI18n();
  const visible = useDelayedVisibility(delay);
  if (!visible) return null;
  return (
    <header className={`channel-playlist-hero channel-playlist-hero--skeleton${compact ? " channel-playlist-hero--compact" : ""}`} {...(decorative ? { "aria-hidden": true } : { role: "status", "aria-label": t("loading") })}>
      <div className="channel-playlist-hero__media skeleton" aria-hidden="true" />
      <div className="channel-playlist-hero__content" aria-hidden="true">
        <div className="skeleton channel-playlist-hero-skeleton__eyebrow" />
        <div className="skeleton channel-playlist-hero-skeleton__title" />
        <div className="channel-playlist-hero__channel">
          <span className="skeleton channel-playlist-hero__avatar-fallback" />
          <span className="channel-playlist-hero__channel-copy">
            <span className="skeleton channel-playlist-hero-skeleton__channel-label" />
            <span className="skeleton channel-playlist-hero-skeleton__channel-name" />
          </span>
        </div>
        {!compact && <div className="channel-playlist-hero__actions">
          <span className="skeleton channel-playlist-hero-skeleton__action" />
          <span className="skeleton channel-playlist-hero-skeleton__action channel-playlist-hero-skeleton__action--icon" />
        </div>}
      </div>
    </header>
  );
}

export default function ChannelPlaylistHero({ playlist, compact = false, status, actions }: {
  playlist: FollowedPlaylist;
  compact?: boolean;
  status?: ReactNode;
  actions?: ReactNode;
}) {
  const { t, language } = useI18n();
  const media = <>
    {playlist.thumbnail ? <img src={img(playlist.thumbnail)} alt="" /> : <div className="channel-playlist-hero__placeholder"><ListVideo /></div>}
    <span className="channel-playlist-hero__count"><ListVideo /> {formatPlaylistVideoCount(playlist.video_count, language)}</span>
  </>;

  return (
    <header className={`channel-playlist-hero${compact ? " channel-playlist-hero--compact" : ""}`}>
      {compact
        ? <Link className="channel-playlist-hero__media" to={`/playlist/${playlist.playlist_id}`}>{media}</Link>
        : <div className="channel-playlist-hero__media">{media}</div>}
      <div className="channel-playlist-hero__content">
        <div className="channel-playlist-hero__eyebrow">{t("publicPlaylist")}</div>
        {compact
          ? <Link className="followed-playlist-title-link" to={`/playlist/${playlist.playlist_id}`}><h2>{playlist.title}</h2><ChevronRight /></Link>
          : <h1>{playlist.title}</h1>}
        <Link className="channel-playlist-hero__channel" to={`/channel/${playlist.channel_id}`}>
          {playlist.channel_thumbnail ? <img src={img(playlist.channel_thumbnail)} alt="" /> : <span className="channel-playlist-hero__avatar-fallback">{playlist.channel_title.charAt(0).toUpperCase()}</span>}
          <span className="channel-playlist-hero__channel-copy"><small>{t("playlistChannel")}</small><strong>{playlist.channel_title}</strong></span>
          {!compact && <ChevronRight />}
        </Link>
        {status}
        {actions && <div className="channel-playlist-hero__actions">{actions}</div>}
      </div>
    </header>
  );
}
