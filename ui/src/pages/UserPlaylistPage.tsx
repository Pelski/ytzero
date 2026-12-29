import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import "./UserPlaylistPage.css";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ChevronDown, ChevronUp, Download, Edit3, Gauge, GripVertical, ListFilter, MoreHorizontal, Save, Trash2, X } from "lucide-react";
import { api, type DownloadQuality, type UserPlaylist, type Video } from "../api";
import VideoCard from "../components/VideoCard";
import { STATE_ONLY_FEEDBACK } from "../videoCardKeep";
import { VideoGridSkeleton, useDelayedVisibility } from "../components/LoadingState";
import { PlaylistIcon, PlaylistIconPicker } from "../components/PlaylistIcon";
import Popconfirm from "../components/Popconfirm";
import { emit } from "../events";
import { formatVideoCount, useI18n } from "../i18n";
import { useDocumentTitle } from "../useDocumentTitle";
import { Button, EmptyState, IconButton, Input, LocalToast, Menu, MenuItem, MenuSeparator, PageHeader, Popover } from "../components/ui";
import EmptyArt from "../components/illustrations/EmptyArt";
import PlaylistPlaybackActions from "../components/PlaylistPlaybackActions";
import type { PlayVideo, PlaybackQueueContext } from "../playbackQueue";
import { normalizeUserPlaylistSort, type UserPlaylistSort } from "../playlistSort";
import { HeaderSettingsHeader, HeaderSettingsItem, HeaderSettingsOption, HeaderSettingsPopover } from "../components/HeaderSettingsMenu";
import PublicShareControl from "../components/PublicShareControl";

function UserPlaylistHeaderSkeleton({ delay = 200 }: { delay?: number }) {
  const visible = useDelayedVisibility(delay);
  if (!visible) return null;
  return (
    <div aria-hidden="true">
      <PageHeader
        icon={<div className="playlist-icon skeleton" />}
        title={<span className="skeleton user-playlist-skeleton__title" />}
        description={<span className="skeleton user-playlist-skeleton__description" />}
        actions={<>
          <span className="skeleton user-playlist-skeleton__action" />
          <span className="skeleton user-playlist-skeleton__action user-playlist-skeleton__action--icon" />
          <span className="skeleton user-playlist-skeleton__action user-playlist-skeleton__action--icon" />
        </>}
      />
    </div>
  );
}

export default function UserPlaylistPage({ onPlay }: { onPlay: PlayVideo }) {
  const { t, language } = useI18n();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedSort = searchParams.has("sort") ? normalizeUserPlaylistSort(searchParams.get("sort")) : undefined;
  const [sort, setSort] = useState<UserPlaylistSort>("added-newest");
  const playlistId = Number(id);
  const [playlist, setPlaylist] = useState<UserPlaylist | null>(null);
  useDocumentTitle(playlist?.name);
  const [videos, setVideos] = useState<Video[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("ListMusic");
  const [downloadPending, setDownloadPending] = useState(false);
  const [downloadFeedback, setDownloadFeedback] = useState("");
  const [actionsOpen, setActionsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsView, setSettingsView] = useState<"root" | "sort" | "downloads" | "download-quality">("root");
  const [offlinePolicyPending, setOfflinePolicyPending] = useState(false);
  const [downloadQualityPending, setDownloadQualityPending] = useState(false);
  const [sortSaving, setSortSaving] = useState(false);
  const [sortFeedback, setSortFeedback] = useState("");
  const dragCleanup = useRef<(() => void) | null>(null);
  const generation = useRef(0);

  useEffect(() => () => dragCleanup.current?.(), [playlistId]);

  const load = useCallback(async () => {
    if (!playlistId) return;
    const request = ++generation.current;
    setLoading(true);
    try {
      const r = await api.userPlaylist(playlistId, requestedSort);
      if (request !== generation.current) return;
      setSort(r.sort);
      setPlaylist(r.playlist);
      setVideos(r.videos);
      setName(r.playlist.name);
      setIcon(r.playlist.icon);
    } catch (error) {
      console.error(error);
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [playlistId, requestedSort]);

  useEffect(() => {
    void load();
    return () => { generation.current++; };
  }, [load]);

  const changeSort = async (next: UserPlaylistSort) => {
    if (!playlist || sortSaving) return;
    setSortSaving(true);
    setSortFeedback("");
    try {
      await api.updateUserPlaylist(playlist.id, { video_sort: next });
      emit("playlists-changed");
      // A linked ?sort= only overrides one visit; a new choice belongs to the playlist.
      if (requestedSort !== undefined) setSearchParams((params) => { const updated = new URLSearchParams(params); updated.delete("sort"); return updated; }, { replace: true });
      else await load();
    } catch {
      setSortFeedback(t("playlistSortSaveFailed"));
    } finally {
      setSortSaving(false);
    }
  };

  const persistOrder = async (ordered: Video[]) => {
    setSortSaving(true);
    setSortFeedback("");
    try {
      await api.reorderUserPlaylist(playlistId, ordered.map((video) => video.video_id));
      await load();
    } catch {
      await load();
      setSortFeedback(t("playlistSortSaveFailed"));
    } finally {
      setSortSaving(false);
    }
  };

  const moveVideo = (index: number, direction: -1 | 1) => {
    const destination = index + direction;
    if (destination < 0 || destination >= videos.length || sortSaving) return;
    const reordered = [...videos];
    [reordered[index], reordered[destination]] = [reordered[destination], reordered[index]];
    setVideos(reordered);
    void persistOrder(reordered);
  };

  const beginDrag = (event: ReactPointerEvent<HTMLButtonElement>, videoId: string) => {
    if (event.button !== 0 || loading || sortSaving || dragCleanup.current) return;
    event.preventDefault();
    event.stopPropagation();
    const pointerId = event.pointerId;
    const original = videos;
    let ordered = videos;
    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      dragCleanup.current = null;
    };
    const move = (pointer: PointerEvent) => {
      if (pointer.pointerId !== pointerId) return;
      const target = document.elementFromPoint(pointer.clientX, pointer.clientY)?.closest<HTMLElement>("[data-playlist-video-id]");
      const targetId = target?.dataset.playlistVideoId;
      const from = ordered.findIndex((video) => video.video_id === videoId);
      const to = ordered.findIndex((video) => video.video_id === targetId);
      if (from < 0 || to < 0 || from === to) return;
      ordered = [...ordered];
      const [dragged] = ordered.splice(from, 1);
      ordered.splice(to, 0, dragged);
      setVideos(ordered);
    };
    const finish = (pointer: PointerEvent) => {
      if (pointer.pointerId !== pointerId) return;
      cleanup();
      if (ordered !== original) void persistOrder(ordered);
    };
    const cancel = (pointer: PointerEvent) => {
      if (pointer.pointerId !== pointerId) return;
      cleanup();
      setVideos(original);
    };
    dragCleanup.current = cleanup;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
  };

  const save = async () => {
    if (!playlist || !name.trim()) return;
    const r = await api.updateUserPlaylist(playlist.id, { name: name.trim(), icon });
    setPlaylist(r.playlist);
    setEditing(false);
  };

  const removePlaylist = async () => {
    if (!playlist) return;
    await api.deleteUserPlaylist(playlist.id);
    emit("playlists-changed");
    navigate("/");
  };

  const downloadAll = async () => {
    if (!playlist) return;
    if (!videos.some((video) => video.downloads_enabled)) { navigate("/downloads?view=configuration"); return; }
    setDownloadPending(true); setDownloadFeedback("");
    try {
      const result = await api.downloadUserPlaylist(playlist.id, sort);
      setDownloadFeedback(result.queued > 0 ? t("playlistDownloadQueued", { count: result.queued }) : t("playlistDownloadNone"));
      await load();
    } catch { setDownloadFeedback(t("playlistDownloadFailed")); }
    finally { setDownloadPending(false); }
  };

  const changeOfflinePolicy = async (offline_policy: UserPlaylist["offline_policy"]) => {
    if (!playlist || offlinePolicyPending) return;
    setOfflinePolicyPending(true);
    setDownloadFeedback("");
    try {
      const result = await api.updateUserPlaylist(playlist.id, { offline_policy });
      setPlaylist(result.playlist);
      setDownloadFeedback(t(offline_policy === "none" ? "playlistOfflineDisabled" : offline_policy === "download" ? "playlistOfflineEnabled" : "playlistKeepOfflineEnabled"));
      await load();
    } catch {
      setDownloadFeedback(t("playlistOfflineFailed"));
    } finally {
      setOfflinePolicyPending(false);
    }
  };

  const downloadQualityOptions: Array<{ value: DownloadQuality | "default"; label: string }> = [
    { value: "default", label: t("playlistDownloadQualityDefault") },
    { value: "best", label: t("playlistDownloadQualityBest") },
    ...(["1440", "1080", "720", "480"] as const).map((quality) => ({ value: quality, label: `${quality}p` })),
  ];
  const downloadQualityLabel = (quality: DownloadQuality | null) => quality === null
    ? t("playlistDownloadQualityDefault")
    : quality === "best" ? t("playlistDownloadQualityBest") : `${quality}p`;
  const changeDownloadQuality = async (value: DownloadQuality | "default") => {
    if (!playlist || downloadQualityPending) return;
    const download_quality = value === "default" ? null : value;
    setDownloadQualityPending(true);
    setDownloadFeedback("");
    try {
      const result = await api.updateUserPlaylist(playlist.id, { download_quality });
      setPlaylist(result.playlist);
      setDownloadFeedback(t("playlistDownloadQualityUpdated", { quality: downloadQualityLabel(result.playlist.download_quality) }));
    } catch {
      setDownloadFeedback(t("playlistDownloadQualityFailed"));
    } finally {
      setDownloadQualityPending(false);
    }
  };

  const canDownloadPlaylist = videos.length > 0 && videos.some((video) => video.downloads_allowed);
  const sortOptions: Array<{ value: UserPlaylistSort; label: string }> = [
    { value: "playlist-order", label: t("playlistSortOrder") },
    { value: "added-newest", label: t("playlistSortAddedNewest") },
    { value: "added-oldest", label: t("playlistSortAddedOldest") },
    { value: "newest", label: t("playlistSortNewest") },
    { value: "oldest", label: t("playlistSortOldest") },
    { value: "title-asc", label: t("playlistSortTitleAsc") },
    { value: "title-desc", label: t("playlistSortTitleDesc") },
  ];
  const sortLabel = sortOptions.find((option) => option.value === sort)?.label ?? t("playlistSortAddedNewest");
  if (!playlist && loading) return <><UserPlaylistHeaderSkeleton /><VideoGridSkeleton gridSize="sm" /></>;
  if (!playlist) return null;
  const playlistSettingsAction = <HeaderSettingsPopover
    open={settingsOpen}
    onOpenChange={(open) => { setSettingsOpen(open); if (!open) setSettingsView("root"); }}
    label={t("playlistSettings")}
  >
    {settingsView === "root" && <>
      <HeaderSettingsItem icon={<ListFilter />} label={t("playlistSort")} status={sortLabel} onClick={() => setSettingsView("sort")} />
      <HeaderSettingsItem
        icon={<Download />}
        label={t("playlistOfflinePolicy")}
        status={t(playlist.offline_policy === "none" ? "playlistOfflineNone" : playlist.offline_policy === "download" ? "playlistOfflineDownload" : "playlistOfflineKeep")}
        onClick={() => setSettingsView("downloads")}
      />
      <HeaderSettingsItem
        icon={<Gauge />}
        label={t("playlistDownloadQuality")}
        status={downloadQualityLabel(playlist.download_quality)}
        onClick={() => setSettingsView("download-quality")}
      />
    </>}
    {settingsView === "sort" && <>
      <HeaderSettingsHeader onBack={() => setSettingsView("root")} backLabel={t("back")}>{t("playlistSort")}</HeaderSettingsHeader>
      {sortOptions.map((option) => <HeaderSettingsOption
        key={option.value}
        selected={sort === option.value}
        disabled={sortSaving}
        onClick={() => void changeSort(option.value)}
      >
        {option.label}
      </HeaderSettingsOption>)}
    </>}
    {settingsView === "downloads" && <>
      <HeaderSettingsHeader onBack={() => setSettingsView("root")} backLabel={t("back")}>{t("playlistOfflinePolicy")}</HeaderSettingsHeader>
      {(["none", "download", "keep"] as const).map((option) => <HeaderSettingsOption
        key={option}
        selected={playlist.offline_policy === option}
        disabled={offlinePolicyPending}
        onClick={() => void changeOfflinePolicy(option)}
      >
        {t(option === "none" ? "playlistOfflineNone" : option === "download" ? "playlistOfflineDownload" : "playlistOfflineKeep")}
      </HeaderSettingsOption>)}
    </>}
    {settingsView === "download-quality" && <>
      <HeaderSettingsHeader onBack={() => setSettingsView("root")} backLabel={t("back")}>{t("playlistDownloadQuality")}</HeaderSettingsHeader>
      {downloadQualityOptions.map((option) => <HeaderSettingsOption
        key={option.value}
        selected={(playlist.download_quality ?? "default") === option.value}
        disabled={downloadQualityPending}
        onClick={() => void changeDownloadQuality(option.value)}
      >
        {option.label}
      </HeaderSettingsOption>)}
    </>}
  </HeaderSettingsPopover>;
  const playbackQueue: PlaybackQueueContext = { version: 1, kind: "user-playlist", playlistUuid: playlist.portable_uuid, sort };
  const playPlaylistVideo = (video: Video) => onPlay(video, playbackQueue);
  const downloadMenuItem = !canDownloadPlaylist ? null : videos.some((video) => video.downloads_enabled)
    ? <Popconfirm
        triggerClassName="ui-menu__popover-trigger"
        message={t("playlistDownloadConfirm", { count: videos.length })}
        onConfirm={() => { setActionsOpen(false); void downloadAll(); }}
      >
        <MenuItem disabled={downloadPending} icon={<Download />}>{t("playlistDownloadAll")}</MenuItem>
      </Popconfirm>
    : <MenuItem icon={<Download />} onClick={() => { setActionsOpen(false); void downloadAll(); }}>{t("playlistDownloadAll")}</MenuItem>;
  const moreActions = <Popover
    align="end"
    surface="menu"
    open={actionsOpen}
    onOpenChange={setActionsOpen}
    trigger={<IconButton variant={actionsOpen ? "secondary" : "ghost"} label={t("moreActions")} icon={<MoreHorizontal />} />}
  >
    <Menu>
      {downloadMenuItem}
      {!editing && <MenuItem icon={<Edit3 />} onClick={() => {
        setActionsOpen(false);
        if (sort !== "playlist-order") {
          setLoading(true);
          setSearchParams((params) => { const next = new URLSearchParams(params); next.set("sort", "playlist-order"); return next; }, { replace: true });
        }
        setEditing(true);
      }}>{t("edit")}</MenuItem>}
      {(downloadMenuItem !== null || !editing) && <MenuSeparator />}
      <Popconfirm
        triggerClassName="ui-menu__popover-trigger"
        message={t("confirmDelete", { name: playlist.name })}
        onConfirm={() => { setActionsOpen(false); void removePlaylist(); }}
      >
        <MenuItem icon={<Trash2 />}>{t("deletePlaylist")}</MenuItem>
      </Popconfirm>
    </Menu>
  </Popover>;

  return (
    <>
      {editing ? (
        <div className="playlist-header">
          <div className="playlist-title-wrap">
            <div className="playlist-edit-row">
              <PlaylistIconPicker value={icon} onChange={setIcon} />
              <Input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
              <Button variant="primary" leadingIcon={<Save />} disabled={sortSaving} onClick={save}>{t("save")}</Button>
              <IconButton label={t("cancel")} icon={<X />} disabled={sortSaving} onClick={() => setEditing(false)} />
            </div>
          </div>
          <div className="playlist-actions">
            <PlaylistPlaybackActions videos={videos} disabled={loading} onPlay={playPlaylistVideo} />
            <PublicShareControl resourceType="user_playlist" resourceId={playlist.id} />
            {playlistSettingsAction}
            {downloadFeedback && <LocalToast>{downloadFeedback}</LocalToast>}
            {sortFeedback && <LocalToast variant="danger">{sortFeedback}</LocalToast>}
            {moreActions}
          </div>
        </div>
      ) : (
        <PageHeader
          icon={<div className="playlist-icon"><PlaylistIcon icon={playlist.icon} /></div>}
          title={playlist.name}
          description={formatVideoCount(playlist.video_count, language)}
          actions={<>
            <PlaylistPlaybackActions videos={videos} disabled={loading} onPlay={playPlaylistVideo} />
            <PublicShareControl resourceType="user_playlist" resourceId={playlist.id} />
            {playlistSettingsAction}
            {downloadFeedback && <LocalToast>{downloadFeedback}</LocalToast>}
            {sortFeedback && <LocalToast variant="danger">{sortFeedback}</LocalToast>}
            {moreActions}
          </>}
        />
      )}

      {loading && videos.length === 0 ? (
        <VideoGridSkeleton gridSize="sm" />
      ) : videos.length === 0 ? (
        <EmptyState art={<EmptyArt scene="playlistEmpty" />} title={t("playlistIsEmpty")} description={t("playlistIsEmptyHint")} />
      ) : (
        <div className="video-grid video-grid--sm">
          {videos.map((v, index) => (
            <div key={v.video_id} className="playlist-order-card" data-playlist-video-id={v.video_id}>
              {editing && <div className="playlist-order-controls">
                <IconButton size="sm" variant="ghost" icon={<ChevronUp />} label={t("moveUp")} disabled={loading || sortSaving || index === 0} onClick={() => moveVideo(index, -1)} />
                <IconButton size="sm" variant="ghost" icon={<GripVertical />} label={t("playlistSortOrder")} disabled={loading || sortSaving} onPointerDown={(event) => beginDrag(event, v.video_id)} />
                <IconButton size="sm" variant="ghost" icon={<ChevronDown />} label={t("moveDown")} disabled={loading || sortSaving || index === videos.length - 1} onClick={() => moveVideo(index, 1)} />
              </div>}
              <VideoCard
                video={v}
                onPlay={playPlaylistVideo}
                onChanged={load}
                keepAfter={STATE_ONLY_FEEDBACK}
                onRemoveFromPlaylist={async (videoId) => {
                  await api.removeVideoFromUserPlaylist(playlist.id, videoId);
                  emit("playlists-changed");
                }}
              />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
