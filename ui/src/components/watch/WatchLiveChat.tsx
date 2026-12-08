import { useState } from "react";
import { ChevronDown, ChevronsRight, ChevronUp, ExternalLink, PanelRightClose } from "lucide-react";
import { useI18n } from "../../i18n";
import { markYouTubeUrl } from "../../youtubeUrl";
import { ButtonAnchor, IconButton } from "../ui";
import LiveChatPanel from "./LiveChatPanel";
import { useLiveChatEnabled } from "./useLiveChatEnabled";
import "./WatchLiveChat.css";

/** Browser-stored layout preference: machine-bound, never synced. */
export const LIVE_CHAT_COLLAPSED_KEY = "ytzero.watch.liveChatCollapsed";

export type WatchLiveChatPlacement = "side" | "below" | "aside";

/**
 * Chat beside a live stream. With the live-chat plugin on it is read through
 * the server, which also covers streams that have not started yet, and shown
 * in the same chat panel as Watch together; otherwise YouTube's own embedded
 * chat is shown for streams that are live. In theater mode on a wide screen it
 * sits beside the player ("side"), on a single-column layout right under the
 * player ("below"), otherwise in the column next to the page ("aside"). Either
 * way the viewer can fold it away, which also stops reading the chat.
 */
export default function WatchLiveChat({ videoId, liveStatus, placement }: { videoId: string; liveStatus: string; placement: WatchLiveChatPlacement }) {
  const { t } = useI18n();
  const nativeChat = useLiveChatEnabled();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(LIVE_CHAT_COLLAPSED_KEY) === "1");
  if (nativeChat === null) return null;
  if (liveStatus !== "live" && !(nativeChat && liveStatus === "upcoming")) return null;

  const changeCollapsed = (next: boolean) => {
    setCollapsed(next);
    localStorage.setItem(LIVE_CHAT_COLLAPSED_KEY, next ? "1" : "0");
  };
  const className = `watch-live-chat watch-live-chat--${placement}`;

  if (collapsed) return <div className={`${className} watch-live-chat--collapsed`}>
    {placement === "side"
      ? <button type="button" className="watch-live-chat__reopen" aria-label={t("liveChatShow")} title={t("liveChatShow")} onClick={() => changeCollapsed(false)}>
        <ChevronsRight aria-hidden="true" />
        <span>{t("watchLiveChat")}</span>
        <ChevronsRight aria-hidden="true" />
      </button>
      : <div className="watch-live-chat__bar">
        <h2>{t("watchLiveChat")}</h2>
        <IconButton size="sm" variant="ghost" label={t("liveChatShow")} icon={<ChevronDown />} onClick={() => changeCollapsed(false)} />
      </div>}
  </div>;

  const actions = <>
    <ButtonAnchor
      size="sm"
      variant="ghost"
      className="ui-button--icon"
      href={markYouTubeUrl(`https://www.youtube.com/live_chat?is_popout=1&v=${encodeURIComponent(videoId)}`)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("watchOpenLiveChat")}
      title={t("watchOpenLiveChat")}
    ><ExternalLink /></ButtonAnchor>
    <IconButton size="sm" variant="ghost" label={t("liveChatHide")} icon={placement === "side" ? <PanelRightClose /> : <ChevronUp />} onClick={() => changeCollapsed(true)} />
  </>;

  return <div className={className}>
    {nativeChat
      ? <LiveChatPanel videoId={videoId} upcoming={liveStatus === "upcoming"} actions={actions} />
      : <section className="watch-live-chat__embed" aria-label={t("watchLiveChat")}>
        <div className="watch-live-chat__bar">
          <h2>{t("watchLiveChat")}</h2>
          <div className="watch-live-chat__actions">{actions}</div>
        </div>
        <iframe
          key={videoId}
          aria-label={t("watchLiveChat")}
          src={`https://www.youtube.com/live_chat?v=${encodeURIComponent(videoId)}&embed_domain=${encodeURIComponent(window.location.hostname)}`}
          referrerPolicy="strict-origin-when-cross-origin"
          allow="clipboard-write"
        />
      </section>}
  </div>;
}
