import { useEffect, useRef, useState, type RefObject } from "react";
import { Airplay, Pause, Play, Square } from "lucide-react";
import { api } from "../../api";
import { emitToast } from "../../events";
import { useI18n } from "../../i18n";
import type { WatchPlayerHandle } from "../../playerHandle";
import { flushProgressWrite, queueProgressWrite } from "../../progressWriteQueue";
import { requestRemoteMediaSource, type RemoteMediaSource } from "../../remoteMediaTicket";
import { IconButton, Menu, MenuHeader, MenuItem, Popover } from "../ui";

type AirPlayVideo = HTMLVideoElement & {
  webkitShowPlaybackTargetPicker(): void;
  webkitCurrentPlaybackTargetIsWireless: boolean;
};
type AvailabilityEvent = Event & { availability?: string };

/**
 * Safari AirPlay for the current video. The Apple TV fetches the media from
 * YT Zero through a media ticket, so a dedicated element carries the ticket
 * URL instead of the page player (which may be the YouTube embed). The picker
 * must open inside the click, so the ticket is requested ahead of time.
 */
export default function WatchAirPlayControl({ videoId, live, playerRef, disabled }: {
  videoId: string;
  live: boolean;
  playerRef: RefObject<WatchPlayerHandle | null>;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const videoRef = useRef<AirPlayVideo | null>(null);
  const [available, setAvailable] = useState(false);
  const [source, setSource] = useState<RemoteMediaSource | null>(null);
  const [wireless, setWireless] = useState(false);
  const [paused, setPaused] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const pendingStart = useRef(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onAvailability = (event: Event) => setAvailable((event as AvailabilityEvent).availability === "available");
    const onWireless = () => {
      const active = video.webkitCurrentPlaybackTargetIsWireless;
      setWireless(active);
      if (active && pendingStart.current) {
        pendingStart.current = false;
        playerRef.current?.pauseVideo();
        void video.play().catch(() => emitToast(t("castFailed"), "danger"));
      }
      if (!active) {
        // AirPlay ended (here or from the Apple TV): continue locally there.
        video.pause();
        if (!live && video.currentTime > 0) playerRef.current?.seekTo(video.currentTime, true);
        flushProgressWrite(videoId);
      }
    };
    const onTime = () => { if (!live && video.webkitCurrentPlaybackTargetIsWireless && video.currentTime > 0) queueProgressWrite(videoId, video.currentTime, video.duration); };
    const onPlayState = () => setPaused(video.paused);
    video.addEventListener("webkitplaybacktargetavailabilitychanged", onAvailability);
    video.addEventListener("webkitcurrentplaybacktargetiswirelesschanged", onWireless);
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("play", onPlayState);
    video.addEventListener("pause", onPlayState);
    return () => {
      video.removeEventListener("webkitplaybacktargetavailabilitychanged", onAvailability);
      video.removeEventListener("webkitcurrentplaybacktargetiswirelesschanged", onWireless);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("play", onPlayState);
      video.removeEventListener("pause", onPlayState);
    };
  }, [live, playerRef, t, videoId]);

  // Prepare the ticket once a receiver exists; revoke it when leaving the video.
  useEffect(() => {
    if (!available) return;
    let active = true;
    let issued: RemoteMediaSource | null = null;
    void requestRemoteMediaSource(videoId).then((next) => {
      issued = next;
      if (active) setSource(next);
      else void api.revokeCastTicket(videoId, next.ticket).catch(() => {});
    }).catch(() => {});
    return () => {
      active = false;
      setSource(null);
      if (issued) void api.revokeCastTicket(videoId, issued.ticket).catch(() => {});
    };
  }, [available, videoId]);

  const start = () => {
    const video = videoRef.current;
    if (!video || !source) return;
    if (!live) video.currentTime = Math.max(0, Number(playerRef.current?.getCurrentTime()) || 0);
    pendingStart.current = true;
    video.webkitShowPlaybackTargetPicker();
  };

  const stop = () => {
    setMenuOpen(false);
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    // Opening the picker lets the user switch the AirPlay output back to this device.
    video.webkitShowPlaybackTargetPicker();
  };

  const element = <video ref={(node) => { videoRef.current = node as AirPlayVideo | null; }} src={source?.url} preload="none" playsInline x-webkit-airplay="allow" hidden />;
  if (!available) return element;
  if (!wireless) {
    return <>
      {element}
      <IconButton label={t("airPlayToDevice")} disabled={disabled || !source} onClick={start}><Airplay size={15} /></IconButton>
    </>;
  }
  return <>
    {element}
    <Popover
      align="end"
      placement="auto"
      surface="menu"
      open={menuOpen}
      onOpenChange={setMenuOpen}
      trigger={<IconButton variant="secondary" label={t("airPlayPlaying")} aria-pressed><Airplay size={15} /></IconButton>}
    >
      <Menu>
        <MenuHeader>{t("airPlayPlaying")}</MenuHeader>
        <MenuItem icon={paused ? <Play /> : <Pause />} onClick={() => { const video = videoRef.current; if (video) void (video.paused ? video.play() : Promise.resolve(video.pause())); }}>
          {paused ? t("castResume") : t("castPause")}
        </MenuItem>
        <MenuItem icon={<Square />} onClick={stop}>{t("airPlayStop")}</MenuItem>
      </Menu>
    </Popover>
  </>;
}
