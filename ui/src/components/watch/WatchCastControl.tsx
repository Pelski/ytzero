import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Cast, Pause, Play, Square } from "lucide-react";
import { api } from "../../api";
import { emitToast } from "../../events";
import { castableOrigin, loadGoogleCast, type GoogleCastApi } from "../../googleCast";
import { useI18n } from "../../i18n";
import type { WatchPlayerHandle } from "../../playerHandle";
import { flushProgressWrite, queueProgressWrite } from "../../progressWriteQueue";
import { IconButton, Menu, MenuHeader, MenuItem, Popover } from "../ui";

const PREPARE_TIMEOUT_MS = 90_000;
const YOUTUBE_ID = /^[\w-]{11}$/;

function castVideoId(customData: unknown): string | null {
  return customData && typeof customData === "object" && "videoId" in customData && typeof customData.videoId === "string" ? customData.videoId : null;
}

/**
 * Plays the current video on a Google Cast device. The receiver fetches the
 * media from YT Zero itself through a session-bound media ticket, so this works
 * for downloaded files and server-side streams, never for the YouTube embed.
 */
export default function WatchCastControl({ videoId, title, channelTitle, live, playerRef, disabled }: {
  videoId: string;
  title: string;
  channelTitle: string;
  live: boolean;
  playerRef: RefObject<WatchPlayerHandle | null>;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const [cast, setCast] = useState<GoogleCastApi | null>(null);
  const [castState, setCastState] = useState("");
  const [remote, setRemote] = useState<{ videoId: string | null; paused: boolean }>({ videoId: null, paused: true });
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const ticketRef = useRef<{ videoId: string; ticket: string } | null>(null);
  const lastRemoteTime = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    void loadGoogleCast().then((loaded) => { if (active) setCast(loaded); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!cast) return;
    const onState = () => setCastState(cast.context.getCastState());
    const onRemote = () => {
      const player = cast.remotePlayer;
      const playing = player.isConnected && player.isMediaLoaded ? castVideoId(player.mediaInfo?.customData) : null;
      setRemote({ videoId: playing, paused: player.isPaused });
      if (playing === videoId && player.currentTime > 0) {
        lastRemoteTime.current = player.currentTime;
        if (!live) queueProgressWrite(videoId, player.currentTime, player.duration);
      }
    };
    onState();
    onRemote();
    cast.context.addEventListener(cast.contextEvent.CAST_STATE_CHANGED, onState);
    cast.remoteController.addEventListener(cast.remoteEvent.ANY_CHANGE, onRemote);
    return () => {
      cast.context.removeEventListener(cast.contextEvent.CAST_STATE_CHANGED, onState);
      cast.remoteController.removeEventListener(cast.remoteEvent.ANY_CHANGE, onRemote);
    };
  }, [cast, live, videoId]);

  const connected = cast !== null && castState === cast.castState.CONNECTED;
  const castingThis = connected && remote.videoId === videoId;

  // The TV stopped (or the session ended): continue locally where it stopped.
  const wasCastingThis = useRef(false);
  useEffect(() => {
    if (wasCastingThis.current && !castingThis) {
      const position = lastRemoteTime.current;
      if (position != null && !live) playerRef.current?.seekTo(position, true);
      flushProgressWrite(videoId);
      lastRemoteTime.current = null;
    }
    wasCastingThis.current = castingThis;
  }, [castingThis, live, playerRef, videoId]);

  const revokeTicket = useCallback(() => {
    const previous = ticketRef.current;
    ticketRef.current = null;
    if (previous) void api.revokeCastTicket(previous.videoId, previous.ticket).catch(() => {});
  }, []);

  const startCasting = async () => {
    if (!cast) return;
    if (!castableOrigin()) {
      emitToast(t("castUnreachableAddress"), "danger");
      return;
    }
    setBusy(true);
    try {
      if (!cast.context.getCurrentSession()) await cast.context.requestSession();
      const session = cast.context.getCurrentSession();
      if (!session) return;
      const deadline = Date.now() + PREPARE_TIMEOUT_MS;
      let source = await api.castTicket(videoId);
      while ("preparing" in source && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        source = await api.castTicket(videoId);
      }
      if ("preparing" in source) throw new Error("media preparation timed out");
      const media = cast.createMediaInfo(new URL(source.url, window.location.href).href, source.content_type === "hls" ? "application/x-mpegURL" : "video/mp4");
      media.streamType = live ? cast.streamType.LIVE : cast.streamType.BUFFERED;
      if (source.content_type === "hls") {
        media.hlsSegmentFormat = cast.hlsFmp4;
        media.hlsVideoSegmentFormat = cast.hlsFmp4;
      }
      media.metadata = cast.createMetadata(title, channelTitle, YOUTUBE_ID.test(videoId) ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : null);
      media.customData = { videoId };
      const startAt = live ? 0 : Math.max(0, Number(playerRef.current?.getCurrentTime()) || 0);
      await session.loadMedia(cast.createLoadRequest(media, startAt));
      revokeTicket();
      ticketRef.current = { videoId, ticket: source.ticket };
      playerRef.current?.pauseVideo();
    } catch (error) {
      // Closing Chrome's device picker rejects with "cancel"; that is not a failure.
      if (error !== "cancel") emitToast(t("castFailed"), "danger");
    } finally {
      setBusy(false);
    }
  };

  const stopCasting = () => {
    setMenuOpen(false);
    cast?.context.getCurrentSession()?.endSession(true);
    revokeTicket();
  };

  if (!cast || !castState || castState === cast.castState.NO_DEVICES_AVAILABLE) return null;

  if (!castingThis) {
    return <IconButton
      label={t("castToDevice")}
      disabled={disabled || busy}
      onClick={() => void startCasting()}
    >
      <Cast size={15} />
    </IconButton>;
  }

  const device = cast.context.getCurrentSession()?.getCastDevice().friendlyName ?? "";
  return <Popover
    align="end"
    placement="auto"
    surface="menu"
    open={menuOpen}
    onOpenChange={setMenuOpen}
    trigger={<IconButton variant="secondary" label={t("castCastingTo", { device })} aria-pressed>
      <Cast size={15} />
    </IconButton>}
  >
    <Menu>
      <MenuHeader>{t("castCastingTo", { device })}</MenuHeader>
      <MenuItem icon={remote.paused ? <Play /> : <Pause />} onClick={() => cast.remoteController.playOrPause()}>
        {remote.paused ? t("castResume") : t("castPause")}
      </MenuItem>
      <MenuItem icon={<Square />} onClick={stopCasting}>{t("castStop")}</MenuItem>
    </Menu>
  </Popover>;
}
