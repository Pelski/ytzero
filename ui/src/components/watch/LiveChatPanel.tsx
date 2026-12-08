import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from "react";
import { BadgeCheck, Crown, Heart, LoaderCircle, MessagesSquare, ShieldCheck } from "lucide-react";
import { api } from "../../api";
import { ApiError } from "../../apiHttp";
import type { LiveChatBadge, LiveChatMessage } from "../../apiTypes";
import { useI18n } from "../../i18n";
import { Badge, ChatMessageGroup, ChatPanel, EmptyState, SectionHeader } from "../ui";
import SocialCompactMessage from "../social/SocialCompactMessage";
import { mergeLiveChatMessages, nextErrorStep, nextPollStep, type LiveChatPollStep, type LiveChatStatus } from "./liveChatPolling";
import "../ui/Skeleton.css";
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

/** Same author in a row, keyed like the room chat; system notices stand alone. */
function groupMessages(messages: LiveChatMessage[]) {
  const groups: Array<Array<{ message: LiveChatMessage; index: number }>> = [];
  messages.forEach((message, index) => {
    const current = groups[groups.length - 1];
    const author = message.authorChannelId ?? message.author;
    const previous = current?.[0].message;
    if (previous && message.kind !== "system" && previous.kind !== "system" && (previous.authorChannelId ?? previous.author) === author) current.push({ message, index });
    else groups.push([{ message, index }]);
  });
  return groups;
}

function LiveChatMessageRow({ message, index, continuation }: { message: LiveChatMessage; index: number; continuation: boolean }) {
  const { t, language } = useI18n();
  if (message.kind === "system") return <div className="live-chat-message--system">{message.text}</div>;
  const published = message.publishedAt ? new Date(message.publishedAt) : null;
  const time = published && !Number.isNaN(published.getTime())
    ? published.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" })
    : undefined;
  const marks = <>
    {message.badges.map((badge) => {
      const Icon = BADGE_ICONS[badge];
      const label = t(BADGE_LABELS[badge]);
      return <span key={badge} className={`live-chat-message__badge live-chat-message__badge--${badge}`} title={label}><Icon size={12} aria-hidden="true" /><span className="sr-only">{label}</span></span>;
    })}
    {message.amount && <Badge variant="warning" size="sm">{message.amount}</Badge>}
  </>;
  return <SocialCompactMessage
    className={message.kind === "paid" || message.kind === "membership" ? "live-chat-message--highlight" : undefined}
    author={{ name: message.author, avatar: message.authorAvatar ?? undefined }}
    authorMarks={marks}
    variant="chat"
    continuation={continuation}
    time={time}
    dateTime={message.publishedAt ?? undefined}
    revealIndex={Math.min(index, 6)}
  >
    {message.text}
  </SocialCompactMessage>;
}

/**
 * Read-only public live chat. The server resolves YouTube's chat and enforces
 * the plugin and profile rules; this panel only polls, deduplicates and renders.
 */
export default function LiveChatPanel({ videoId, upcoming, actions }: { videoId: string; upcoming: boolean; actions?: ReactNode }) {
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

  const groups = useMemo(() => groupMessages(messages), [messages]);

  const empty = status === "loading"
    ? <div className="live-chat-panel__skeleton" role="status" aria-label={t("liveChatLoading")}>
      {Array.from({ length: 8 }, (_, index) => <div className="live-chat-panel__skeleton-row" aria-hidden="true" key={index}>
        <span className="skeleton live-chat-panel__skeleton-avatar" />
        <div className="live-chat-panel__skeleton-body">
          <span className="skeleton skeleton-line live-chat-panel__skeleton-author" />
          <span className="skeleton skeleton-line live-chat-panel__skeleton-text" style={{ width: `${48 + ((index * 17) % 40)}%` }} />
        </div>
      </div>)}
    </div>
    : <EmptyState compact icon={status === "reconnecting" ? <LoaderCircle className="spin" /> : <MessagesSquare />} title={t(
      status === "waiting" ? "liveChatWaiting"
        : status === "reconnecting" ? "liveChatReconnecting"
          : status === "unavailable" ? "liveChatUnavailable"
            : status === "disabled" ? "liveChatDisabled"
              : status === "ended" ? "liveChatEnded"
                : "liveChatEmpty",
    )} />;

  return (
    <ChatPanel
      ref={viewportRef}
      className="live-chat-panel"
      label={t("watchLiveChat")}
      busy={status === "loading"}
      live="off"
      onScroll={trackScrollPosition}
      header={<SectionHeader level={3} title={t("watchLiveChat")} actions={actions} />}
    >
      {messages.length > 0 ? groups.map((group) => <ChatMessageGroup key={group[0].message.id}>
        {group.map(({ message, index }, groupIndex) => <LiveChatMessageRow
          key={message.id}
          message={message}
          index={index}
          continuation={groupIndex > 0}
        />)}
      </ChatMessageGroup>) : empty}
      {messages.length > 0 && status !== "ready" && status !== "loading" && empty}
    </ChatPanel>
  );
}
