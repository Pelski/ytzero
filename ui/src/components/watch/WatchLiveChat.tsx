import { useEffect, useLayoutEffect, useRef, useState } from "react";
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

/** Matches the drawer transition in WatchLiveChat.css. */
const FOLD_MS = 280;
const FOLD_EASING = "cubic-bezier(0.23, 1, 0.32, 1)";

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Chat beside a live stream. With the live-chat plugin on it is read through
 * the server, which also covers streams that have not started yet, and shown
 * in the same chat panel as Watch together; otherwise YouTube's own embedded
 * chat is shown for streams that are live. In theater mode on a wide screen it
 * sits beside the player ("side"), on a single-column layout right under the
 * player ("below"), otherwise in the column next to the page ("aside"). Either
 * way the viewer can fold it away, which also stops reading the chat.
 *
 * Folding animates: beside the player the chat slides out from behind it as a
 * drawer; elsewhere it grows from, and shrinks back to, its title bar. The chat
 * stays mounted until it has finished leaving.
 */
export default function WatchLiveChat({ videoId, liveStatus, placement }: { videoId: string; liveStatus: string; placement: WatchLiveChatPlacement }) {
  const { t } = useI18n();
  const nativeChat = useLiveChatEnabled();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(LIVE_CHAT_COLLAPSED_KEY) === "1");
  const [closing, setClosing] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  // Height the frame had just before a fold changed its content (bar or panel layouts only).
  const heightBeforeRef = useRef<number | null>(null);

  // The drawer beside the player is driven by CSS; it only has to stay mounted while it closes.
  useEffect(() => {
    if (!closing || placement !== "side") return;
    const timer = window.setTimeout(() => setClosing(false), reducedMotion() ? 0 : FOLD_MS);
    return () => window.clearTimeout(timer);
  }, [closing, placement]);

  // Bar and panel layouts: animate the frame's height between what it was and what it is now.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const from = heightBeforeRef.current;
    heightBeforeRef.current = null;
    if (!root || from === null || placement === "side") return;
    if (reducedMotion()) {
      if (closing) setClosing(false);
      return;
    }
    // Closing shrinks the still-mounted panel to the height of the bar that replaces it.
    const to = closing ? root.querySelector<HTMLElement>(".watch-live-chat__bar-measure")?.offsetHeight ?? 48 : root.getBoundingClientRect().height;
    if (Math.abs(to - from) < 1) {
      if (closing) setClosing(false);
      return;
    }
    root.style.overflow = "hidden";
    // A fixed height for the whole run: neither the phone layout's flex fill nor its minimum may override it.
    const frame = (height: number) => ({ height: `${height}px`, minHeight: "0px", flexGrow: 0, flexShrink: 0, flexBasis: "auto" });
    const animation = root.animate([frame(from), frame(to)], { duration: FOLD_MS, easing: FOLD_EASING, fill: closing ? "forwards" : "none" });
    // A finished closing run holds the bar's height until the bar itself is committed;
    // the cleanup below releases it in that same commit, so nothing jumps in between.
    animation.onfinish = () => {
      root.style.overflow = "";
      if (closing) setClosing(false);
    };
    return () => {
      animation.onfinish = null;
      animation.cancel();
      root.style.overflow = "";
    };
  }, [collapsed, closing, placement]);

  if (nativeChat === null) return null;
  if (liveStatus !== "live" && !(nativeChat && liveStatus === "upcoming")) return null;

  const changeCollapsed = (next: boolean) => {
    heightBeforeRef.current = rootRef.current?.getBoundingClientRect().height ?? null;
    setCollapsed(next);
    setClosing(next && !reducedMotion());
    localStorage.setItem(LIVE_CHAT_COLLAPSED_KEY, next ? "1" : "0");
  };

  const state = !collapsed ? "open" : closing ? "closing" : "closed";
  const showPanel = state !== "closed";
  const className = `watch-live-chat watch-live-chat--${placement} watch-live-chat--${state}${state === "closed" ? " watch-live-chat--collapsed" : ""}`;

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
    <IconButton size="sm" variant="ghost" label={t("liveChatHide")} icon={placement === "side" ? <PanelRightClose /> : <ChevronUp />} disabled={collapsed} onClick={() => changeCollapsed(true)} />
  </>;

  const panel = nativeChat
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
    </section>;

  const bar = <div className="watch-live-chat__bar">
    <h2>{t("watchLiveChat")}</h2>
    <IconButton size="sm" variant="ghost" label={t("liveChatShow")} icon={<ChevronDown />} onClick={() => changeCollapsed(false)} />
  </div>;

  if (placement === "side") return <div ref={rootRef} className={className}>
    <div className="watch-live-chat__drawer" aria-hidden={collapsed || undefined}>{showPanel && <div className="watch-live-chat__drawer-panel">{panel}</div>}</div>
    {state === "closed" && <button type="button" className="watch-live-chat__reopen" aria-label={t("liveChatShow")} title={t("liveChatShow")} onClick={() => changeCollapsed(false)}>
      <ChevronsRight aria-hidden="true" />
      <span>{t("watchLiveChat")}</span>
      <ChevronsRight aria-hidden="true" />
    </button>}
  </div>;

  return <div ref={rootRef} className={className}>
    {showPanel ? panel : bar}
    {/* Invisible copy of the folded bar: the height a closing panel shrinks to. */}
    {state === "closing" && <div className="watch-live-chat__bar-measure" aria-hidden="true">{bar}</div>}
  </div>;
}
