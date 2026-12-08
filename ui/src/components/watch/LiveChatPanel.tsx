import { useEffect, useLayoutEffect, useRef, useState, type UIEvent } from "react";
import { BadgeCheck, Crown, Heart, MessagesSquare, ShieldCheck } from "lucide-react";
import { api } from "../../api";
import { ApiError } from "../../apiHttp";
import type { LiveChatBadge, LiveChatMessage } from "../../apiTypes";
import { useI18n } from "../../i18n";
import { Badge, EmptyState, ScrollArea } from "../ui";
import { mergeLiveChatMessages, nextErrorStep, nextPollStep, type LiveChatPollStep, type LiveChatStatus } from "./liveChatPolling";
import "../LoadingState.css";
import "./LiveChatPanel.css";

const BOTTOM_STICK_DISTANCE = 48;
const HIDDEN_TAB_RECHECK_MS = 4_000;
const BADGE_ICONS: Record<LiveChatBadge, typeof Crown> = {
  owner: Crown,
  moderator: ShieldCheck,
  verified: BadgeCheck,
  member: Heart,
};
const BADGE_LABELS: Record<LiveChatBadge, "liveChatOwner" | "liveChatModerator" | "liveChatVerified" | "liveChatMember"> = {
  owner: "liveChatOwner",
  moderator: "liveChatModerator",
  verified: "liveChatVerified",
  member: "liveChatMember",
};

function LiveChatMessageRow({ message }: { message: LiveChatMessage }) {
  const { t, language } = useI18n();
  if (message.kind === "system") return <div className="live-chat-message live-chat-message--system">{message.text}</div>;
  const published = message.publishedAt ? new Date(message.publishedAt) : null;
  const time = published && !Number.isNaN(published.getTime())
    ? published.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" })
    : "";
  return (
    <div className={`live-chat-message${message.kind === "paid" || message.kind === "membership" ? " live-chat-message--highlight" : ""}`}>
      {message.authorAvatar && <img className="live-chat-message__avatar" src={message.authorAvatar} alt="" loading="lazy" referrerPolicy="no-referrer" />}
      <div className="live-chat-message__body">
        <div className="live-chat-message__meta">
          {message.badges.map((badge) => {
            const Icon = BADGE_ICONS[badge];
            const label = t(BADGE_LABELS[badge]);
            return <span key={badge} className={`live-chat-message__badge live-chat-message__badge--${badge}`} title={label}><Icon size={12} aria-hidden="true" /><span className="sr-only">{label}</span></span>;
          })}
          <span className="live-chat-message__author">{message.author}</span>
          {message.amount && <Badge variant="warning" size="sm">{message.amount}</Badge>}
          {time && <time className="live-chat-message__time" dateTime={message.publishedAt ?? undefined}>{time}</time>}
        </div>
        {message.text && <div className="live-chat-message__text">{message.text}</div>}
      </div>
    </div>
  );
}

/**
 * Read-only public live chat. The server resolves YouTube's chat and enforces
 * the plugin and profile rules; this panel only polls, deduplicates and renders.
 */
export default function LiveChatPanel({ videoId, upcoming }: { videoId: string; upcoming: boolean }) {
  const { t } = useI18n();
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [status, setStatus] = useState<LiveChatStatus>("loading");
  const viewportRef = useRef<HTMLDivElement>(null);
  const pinnedToBottomRef = useRef(true);

  useEffect(() => {
    setMessages([]);
    setStatus("loading");
    pinnedToBottomRef.current = true;
    let cancelled = false;
    let timer: number | undefined;
    let continuation: string | null = null;
    let failures = 0;
    let unavailableAttempts = 0;

    const apply = (step: LiveChatPollStep) => {
      setStatus(step.status);
      if (step.delayMs !== null && !cancelled) timer = window.setTimeout(tick, step.delayMs);
    };
    const tick = async () => {
      if (document.visibilityState === "hidden") {
        timer = window.setTimeout(tick, HIDDEN_TAB_RECHECK_MS);
        return;
      }
      try {
        const response = await api.liveChat(videoId, continuation);
        if (cancelled) return;
        failures = 0;
        if (response.available) {
          continuation = response.continuation;
          unavailableAttempts = 0;
          setMessages((current) => mergeLiveChatMessages(current, response));
        } else unavailableAttempts += 1;
        apply(nextPollStep(response, upcoming, unavailableAttempts));
      } catch (error) {
        if (cancelled) return;
        failures += 1;
        apply(nextErrorStep(error instanceof ApiError ? error.status : null, failures));
      }
    };

    void tick();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [videoId, upcoming]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (viewport && pinnedToBottomRef.current) viewport.scrollTop = viewport.scrollHeight;
  }, [messages]);

  const trackScrollPosition = (event: UIEvent<HTMLDivElement>) => {
    const viewport = event.currentTarget;
    pinnedToBottomRef.current = viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= BOTTOM_STICK_DISTANCE;
  };

  const empty = status === "loading"
    ? <div role="status" aria-label={t("liveChatLoading")}>
      {Array.from({ length: 8 }, (_, index) => <div className="live-chat-message" aria-hidden="true" key={index}>
        <span className="skeleton live-chat-message__avatar" />
        <div className="live-chat-message__body live-chat-panel__skeleton-body">
          <span className="skeleton skeleton-line live-chat-panel__skeleton-author" />
          <span className="skeleton skeleton-line live-chat-panel__skeleton-text" style={{ width: `${48 + ((index * 17) % 40)}%` }} />
        </div>
      </div>)}
    </div>
    : <EmptyState compact icon={<MessagesSquare />} title={t(
      status === "waiting" ? "liveChatWaiting"
        : status === "unavailable" ? "liveChatUnavailable"
          : status === "disabled" ? "liveChatDisabled"
            : status === "ended" ? "liveChatEnded"
              : "liveChatEmpty",
    )} />;

  return (
    <div className="live-chat-panel">
      <ScrollArea ref={viewportRef} className="live-chat-panel__scroll" viewportClassName="live-chat-panel__messages" onScroll={trackScrollPosition}>
        <div role="log" aria-label={t("watchLiveChat")} aria-live="off">
          {messages.length > 0 ? messages.map((message) => <LiveChatMessageRow key={message.id} message={message} />) : empty}
          {messages.length > 0 && status !== "ready" && status !== "loading" && empty}
        </div>
      </ScrollArea>
    </div>
  );
}
