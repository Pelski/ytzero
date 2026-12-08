import type { LiveChatMessage, LiveChatResponse } from "../../apiTypes";

export const MAX_LIVE_CHAT_MESSAGES = 200;
const UPCOMING_RETRY_MS = 60_000;
const LIVE_RETRY_MS = 15_000;
const LIVE_RETRY_LIMIT = 3;
const UNAVAILABLE_RECHECK_MS = 60_000;
const RATE_LIMIT_RETRY_MS = 30_000;
const ERROR_RETRY_STEP_MS = 4_000;
const ERROR_RETRY_MAX_MS = 30_000;
const ERRORS_BEFORE_RECONNECTING = 2;

export type LiveChatStatus = "loading" | "ready" | "waiting" | "reconnecting" | "unavailable" | "disabled" | "ended";

export interface LiveChatPollStep {
  status: LiveChatStatus;
  /** Milliseconds until the next poll; null stops polling. */
  delayMs: number | null;
}

type LiveChatChanges = Pick<LiveChatResponse, "messages" | "removedMessageIds" | "removedAuthorIds" | "replacements">;

/**
 * Apply one poll to the window: swap replaced messages in place, drop messages
 * moderators removed (by id or author), then append unseen ones, keeping only
 * the newest `MAX_LIVE_CHAT_MESSAGES`.
 */
export function mergeLiveChatMessages(current: LiveChatMessage[], changes: LiveChatChanges): LiveChatMessage[] {
  const removedIds = new Set(changes.removedMessageIds);
  const removedAuthors = new Set(changes.removedAuthorIds);
  const replaced = new Map(changes.replacements.map((entry) => [entry.targetId, entry.message]));
  const removed = (message: LiveChatMessage) => removedIds.has(message.id)
    || (message.authorChannelId !== null && removedAuthors.has(message.authorChannelId));

  let changed = false;
  const kept: LiveChatMessage[] = [];
  for (const message of current) {
    const replacement = replaced.get(message.id);
    if (replacement) replaced.delete(message.id);
    const next = replacement ?? message;
    if (next !== message) changed = true;
    if (removed(next)) { changed = true; continue; }
    kept.push(next);
  }
  const seen = new Set(kept.map((message) => message.id));
  const fresh = changes.messages.filter((message) => message.id && !removed(message) && !seen.has(message.id) && seen.add(message.id));
  if (!changed && fresh.length === 0) return current;
  const merged = fresh.length > 0 ? [...kept, ...fresh] : kept;
  return merged.length > MAX_LIVE_CHAT_MESSAGES ? merged.slice(merged.length - MAX_LIVE_CHAT_MESSAGES) : merged;
}

/**
 * Decide what a successful answer means. A scheduled stream has no chat yet, so
 * it is polled slowly until the stream starts; a live one whose page shows no
 * chat is retried a few times before the panel says so, and then still checked
 * now and then, because a stream can open its chat later.
 */
export function nextPollStep(response: LiveChatResponse, upcoming: boolean, unavailableAttempts: number): LiveChatPollStep {
  if (response.available) {
    return response.continuation
      ? { status: "ready", delayMs: response.pollAfterMs }
      : { status: "ended", delayMs: null };
  }
  if (response.reason === "ended") return { status: "ended", delayMs: null };
  if (response.reason === "disabled") return { status: "disabled", delayMs: null };
  if (upcoming) return { status: "waiting", delayMs: UPCOMING_RETRY_MS };
  return unavailableAttempts < LIVE_RETRY_LIMIT
    ? { status: "loading", delayMs: LIVE_RETRY_MS }
    : { status: "unavailable", delayMs: UNAVAILABLE_RECHECK_MS };
}

/**
 * Back off after a failed request. A failure (YouTube busy, a bot check, a
 * timeout) says nothing about the chat itself, so the panel reconnects and
 * keeps trying; only a refusal from this server (403: plugin off, child
 * profile) stops it.
 */
export function nextErrorStep(httpStatus: number | null, failures: number): LiveChatPollStep {
  if (httpStatus === 403) return { status: "unavailable", delayMs: null };
  if (httpStatus === 429) return { status: "reconnecting", delayMs: RATE_LIMIT_RETRY_MS };
  return {
    status: failures >= ERRORS_BEFORE_RECONNECTING ? "reconnecting" : "loading",
    delayMs: Math.min(ERROR_RETRY_STEP_MS * Math.max(1, failures), ERROR_RETRY_MAX_MS),
  };
}
