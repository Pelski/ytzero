import { ExternalLink } from "lucide-react";
import { useI18n } from "../../i18n";
import { markYouTubeUrl } from "../../youtubeUrl";
import { ButtonAnchor } from "../ui";
import LiveChatPanel from "./LiveChatPanel";
import { useLiveChatEnabled } from "./useLiveChatEnabled";
import "./WatchLiveChat.css";

/**
 * Chat beside a live stream. With the live-chat plugin on it is read through
 * the server, which also covers streams that have not started yet, and shown
 * in the same chat panel as Watch together; otherwise YouTube's own embedded
 * chat is shown for streams that are live.
 */
export default function WatchLiveChat({ videoId, liveStatus }: { videoId: string; liveStatus: string }) {
  const { t } = useI18n();
  const nativeChat = useLiveChatEnabled();
  if (nativeChat === null) return null;
  if (liveStatus !== "live" && !(nativeChat && liveStatus === "upcoming")) return null;
  const popout = <ButtonAnchor size="sm" variant="ghost" href={markYouTubeUrl(`https://www.youtube.com/live_chat?is_popout=1&v=${encodeURIComponent(videoId)}`)} target="_blank" rel="noopener noreferrer" leadingIcon={<ExternalLink size={15} />}>{t("watchOpenLiveChat")}</ButtonAnchor>;
  if (nativeChat) return <div className="watch-live-chat--native">
    <LiveChatPanel videoId={videoId} upcoming={liveStatus === "upcoming"} actions={popout} />
  </div>;
  return (
    <section className="watch-live-chat">
      <div className="watch-live-chat__header">
        <h2>{t("watchLiveChat")}</h2>
        {popout}
      </div>
      <iframe
        key={videoId}
        aria-label={t("watchLiveChat")}
        src={`https://www.youtube.com/live_chat?v=${encodeURIComponent(videoId)}&embed_domain=${encodeURIComponent(window.location.hostname)}`}
        referrerPolicy="strict-origin-when-cross-origin"
        allow="clipboard-write"
      />
    </section>
  );
}
