import { useCallback, useEffect, useRef, useState } from "react";
import "./ShortsPage.css";
import { Heart, Play, Shuffle, Zap } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { emitToast, subscribe } from "../events";
import { api, type Tag, type Video } from "../api";
import { useI18n } from "../i18n";
import { useDocumentTitle } from "../useDocumentTitle";
import { useLoadMoreOnScroll, usePagedList } from "../usePagedList";
import TagFilterBar from "../components/TagFilterBar";
import ShortCard from "../components/ShortCard";
import { Button, Chip, EmptyState } from "../components/ui";
import EmptyArt from "../components/illustrations/EmptyArt";
import ShortsPlayer from "../components/ShortsPlayer";
import { ShortsGridSkeleton } from "../components/LoadingState";
import SocialShareDialog from "../components/social/SocialShareDialog";

export default function ShortsPage() {
  const { t } = useI18n();
  useDocumentTitle(t("navShorts"));
  const { videoId } = useParams<{ videoId?: string }>();
  const navigate = useNavigate();
  const [videos, setVideos] = useState<Video[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [selectedTags, setSelectedTags] = useState<number[]>(() => {
    try { return JSON.parse(sessionStorage.getItem("shortsTags") ?? "[]"); } catch { return []; }
  });
  const [likedOnly, setLikedOnly] = useState(() =>
    sessionStorage.getItem("shortsLikedOnly") === "1"
  );
  const [playerIdx, setPlayerIdx] = useState<number | null>(null);
  const [watchedIds, setWatchedIds] = useState<Set<string>>(new Set());
  const [likedIds, setLikedIds] = useState<Map<string, boolean>>(new Map());
  const [socialEnabled, setSocialEnabled] = useState(false);
  const [socialShareVideo, setSocialShareVideo] = useState<Video | null>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const deepLinkRequestRef = useRef<string | null>(null);

  // Tags and "liked only" form one query; changing either starts a new list.
  const fetchPage = useCallback(async (page: number) => {
    const feed = await api.feed({ shorts: true, only_shorts: true, tags: selectedTags, liked: likedOnly || undefined, page });
    return { items: feed.videos, hasMore: feed.videos.length === 40 };
  }, [selectedTags, likedOnly]);
  const shortsList = usePagedList(fetchPage, (rows: Video[], first) => setVideos((prev) => {
    if (first) return rows;
    const shown = new Set(prev.map((video) => video.video_id));
    return [...prev, ...rows.filter((video) => !shown.has(video.video_id))];
  }));
  const { loading, loadingMore, hasMore, loadMore } = shortsList;
  useLoadMoreOnScroll(loadMoreRef, shortsList, "300px");

  const loadTags = useCallback(() => {
    api.tags().then((r) => setTags(r.tags)).catch(console.error);
  }, []);

  useEffect(loadTags, [loadTags]);
  useEffect(() => subscribe("tags-changed", loadTags), [loadTags]);
  useEffect(() => {
    const loadSocial = (fresh = false) => api.plugins({ fresh }).then(({ plugins }) => setSocialEnabled(Boolean(plugins.find((plugin) => plugin.id === "social")?.enabled))).catch(() => setSocialEnabled(false));
    void loadSocial();
    return subscribe("plugins-changed", () => { void loadSocial(true); });
  }, []);

  // Each handler empties the list first: the cards of the previous selection
  // must not stay on screen while the filtered list is still loading.
  const toggleTag = (id: number) => {
    setVideos([]);
    setSelectedTags((s) => {
      const next = s.includes(id) ? s.filter((t) => t !== id) : [...s, id];
      sessionStorage.setItem("shortsTags", JSON.stringify(next));
      return next;
    });
  };

  const clearTags = () => {
    setVideos([]);
    setSelectedTags([]);
    sessionStorage.removeItem("shortsTags");
  };

  const toggleLikedOnly = () => {
    setVideos([]);
    setLikedOnly((prev) => {
      const next = !prev;
      sessionStorage.setItem("shortsLikedOnly", next ? "1" : "0");
      return next;
    });
  };

  const playerPath = useCallback((id: string) => `/shorts/${encodeURIComponent(id)}`, []);

  const openPlayer = useCallback((v: Video) => {
    const idx = videos.findIndex((x) => x.video_id === v.video_id);
    setPlayerIdx(idx >= 0 ? idx : 0);
    navigate(playerPath(v.video_id));
  }, [navigate, playerPath, videos]);

  // Resolve direct links after the feed loads. If the target isn't in the
  // current page (or is filtered out), fetch that exact video and prepend it.
  useEffect(() => {
    if (!videoId) {
      deepLinkRequestRef.current = null;
      setPlayerIdx(null);
      return;
    }
    const idx = videos.findIndex((v) => v.video_id === videoId);
    if (idx >= 0) {
      setPlayerIdx(idx);
      return;
    }
    if (loading || deepLinkRequestRef.current === videoId) return;
    deepLinkRequestRef.current = videoId;
    api.video(videoId)
      .then(({ video }) => {
        if (video.is_short !== 1) throw new Error("not a Short");
        setVideos((current) => current.some((v) => v.video_id === video.video_id) ? current : [video, ...current]);
        setPlayerIdx(0);
      })
      .catch(() => navigate("/shorts", { replace: true }));
  }, [loading, navigate, videoId, videos]);

  const isWatched = useCallback(
    (v: Video) => v.watched === 1 || watchedIds.has(v.video_id),
    [watchedIds]
  );

  const playFromStart = () => {
    if (videos.length === 0) return;
    const firstUnwatched = videos.findIndex((v) => !isWatched(v));
    const idx = firstUnwatched >= 0 ? firstUnwatched : 0;
    setPlayerIdx(idx);
    navigate(playerPath(videos[idx].video_id));
  };

  const playRandom = () => {
    if (videos.length === 0) return;
    const pool = videos
      .map((v, i) => ({ v, i }))
      .filter(({ v }) => !isWatched(v));
    const candidates = pool.length > 0 ? pool : videos.map((v, i) => ({ v, i }));
    const idx = candidates[Math.floor(Math.random() * candidates.length)].i;
    setPlayerIdx(idx);
    navigate(playerPath(videos[idx].video_id));
  };

  const handlePlayerVideoChange = useCallback((nextVideoId: string) => {
    const idx = videos.findIndex((v) => v.video_id === nextVideoId);
    if (idx >= 0) setPlayerIdx(idx);
    navigate(playerPath(nextVideoId), { replace: true });
  }, [navigate, playerPath, videos]);

  const closePlayer = useCallback(() => {
    setPlayerIdx(null);
    navigate("/shorts", { replace: true });
  }, [navigate]);

  const handleWatched = useCallback((videoId: string, watched = true) => {
    setWatchedIds((prev) => {
      const next = new Set(prev);
      if (watched) next.add(videoId);
      else next.delete(videoId);
      return next;
    });
    setVideos((prev) => prev.map((video) =>
      video.video_id === videoId
        ? {
            ...video,
            watched: watched ? 1 : null,
            status: watched ? video.status : "inbox",
            watch_position: watched ? video.watch_position : null,
            watch_duration: watched ? video.watch_duration : null,
          }
        : video
    ));
  }, []);

  const handleLiked = useCallback((videoId: string, liked: boolean) => {
    setLikedIds((prev) => {
      const next = new Map(prev);
      next.set(videoId, liked);
      return next;
    });
    if (likedOnly && !liked) {
      setVideos((prev) => prev.filter((v) => v.video_id !== videoId));
    }
  }, [likedOnly]);

  const handleRemoved = useCallback((videoId: string) => {
    setVideos((prev) => prev.filter((v) => v.video_id !== videoId));
  }, []);

  return (
    <>
      {playerIdx !== null && (
        <ShortsPlayer
          videos={videos}
          initialIndex={playerIdx}
          onClose={closePlayer}
          onVideoChange={handlePlayerVideoChange}
          onLoadMore={loadMore}
          onWatched={handleWatched}
          onLiked={handleLiked}
          socialEnabled={socialEnabled}
          sharing={Boolean(socialShareVideo)}
          onShare={setSocialShareVideo}
        />
      )}

      {socialShareVideo && <SocialShareDialog
        open
        video={socialShareVideo}
        onOpenChange={(open) => { if (!open) setSocialShareVideo(null); }}
        onResult={(success) => emitToast(t(success ? "socialShareSuccess" : "socialActionError"), success ? "success" : "danger")}
      />}

      <div className="shorts-hero">
        <Button variant="primary" leadingIcon={<Play size={15} />} onClick={playFromStart} disabled={videos.length === 0}>{t("shortsPlayAll")}</Button>
        <Button leadingIcon={<Shuffle size={15} />} onClick={playRandom} disabled={videos.length === 0}>{t("shortsShuffle")}</Button>
      </div>

      <TagFilterBar
        tags={tags.filter((t) => !t.hidden_from_filters)}
        selected={selectedTags}
        onToggle={toggleTag}
        onClearAll={clearTags}
        suffix={
          <Chip
            active={likedOnly}
            onClick={toggleLikedOnly}
          >
            <Heart size={12} fill={likedOnly ? "currentColor" : "none"} />
            {t("likedOnly")}
          </Chip>
        }
      />

      {loading && videos.length === 0 ? (
        <ShortsGridSkeleton />
      ) : videos.length === 0 ? (
        <EmptyState art={<EmptyArt scene="noShorts" />} title={t("shortsEmpty")} description={t("shortsEmptyHint")} />
      ) : (
        <>
          <div className="shorts-grid">
            {videos.map((v) => {
              const liked = likedIds.has(v.video_id) ? likedIds.get(v.video_id)! : v.liked === 1;
              return (
                <ShortCard
                  key={v.video_id}
                  video={v}
                  onPlay={openPlayer}
                  onRemoved={handleRemoved}
                  onWatched={handleWatched}
                  onLiked={handleLiked}
                  isWatched={isWatched(v)}
                  isLiked={liked}
                />
              );
            })}
          </div>
          {loadingMore && <ShortsGridSkeleton count={6} />}
          {hasMore && !loadingMore && (
            <div className="load-more" ref={loadMoreRef}>
              <Button onClick={loadMore}>{t("loadMore")}</Button>
            </div>
          )}
        </>
      )}
    </>
  );
}
