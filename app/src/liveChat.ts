import { log } from "./logger";
import { isYouTubeRateLimitError, isYouTubeRefusalError, youtubeRefusalGate } from "./youtubeRateLimit";
import { readYouTubeResponseWithCookies } from "./youtubeCookieJar";
import { resolveYouTubeLanguage, youtubeRequestHeaders, type ResolvedYouTubeLanguage } from "./youtubeRequestLanguage";
import { youtubeFetch } from "./youtubeFetch";
import { validYouTubeVideoId } from "./youtubeComments";

/**
 * YouTube's popout chat sends `X-Frame-Options: SAMEORIGIN`, and the embedded
 * chat needs the viewer's browser to talk to YouTube directly. This module reads
 * the same public chat through YouTube's InnerTube continuation endpoint from
 * the server instead. It is read-only and never stores messages: they exist
 * only in the response and in the viewer's browser.
 */

export type LiveChatBadge = "owner" | "moderator" | "verified" | "member";
export type LiveChatMessageKind = "message" | "paid" | "membership" | "system";
export type LiveChatEndReason = "unavailable" | "disabled" | "ended";

export interface LiveChatMessage {
  id: string;
  kind: LiveChatMessageKind;
  author: string;
  /** YouTube channel id of the author, used to apply moderator removals by author. */
  authorChannelId: string | null;
  authorAvatar: string | null;
  badges: LiveChatBadge[];
  text: string;
  /** ISO timestamp derived from the renderer's microsecond clock. */
  publishedAt: string | null;
  /** Purchase amount for paid messages, already formatted by YouTube. */
  amount: string | null;
}

export interface LiveChatResult {
  available: boolean;
  messages: LiveChatMessage[];
  removedMessageIds: string[];
  removedAuthorIds: string[];
  replacements: LiveChatReplacement[];
  /** Opaque token for the next poll; null when the chat cannot be followed further. */
  continuation: string | null;
  reason: LiveChatEndReason | null;
  /** Delay YouTube asked for before the next poll, bounded to a polite range. */
  pollAfterMs: number;
}

interface InnerTubeConfig {
  apiKey: string;
  clientVersion: string;
}

export type LiveChatPage =
  | { available: true; config: InnerTubeConfig; continuation: string }
  | { available: false; reason: LiveChatEndReason }
  /** The page was not a usable watch page (bot check, consent wall, cut short): try again later. */
  | { available: false; reason: "incomplete" };

export interface LiveChatReplacement {
  targetId: string;
  message: LiveChatMessage;
}

export interface LiveChatPoll {
  messages: LiveChatMessage[];
  /** Message ids moderators removed or marked deleted. */
  removedMessageIds: string[];
  /** Channel ids whose messages were removed. */
  removedAuthorIds: string[];
  /** Messages that replace an earlier (placeholder) message. */
  replacements: LiveChatReplacement[];
  continuation: string | null;
  pollAfterMs: number;
}

export const MIN_POLL_MS = 2_000;
export const MAX_POLL_MS = 10_000;
export const DEFAULT_POLL_MS = 4_000;

// The watch page carries the current InnerTube key/version. Cache it for the
// process so every poll after the first does not have to download a ~1.7 MB
// watch page. It is machine-bound, non-portable, and safe to discard.
const CONFIG_TTL_MS = 6 * 60 * 60_000;
let configCache: (InnerTubeConfig & { at: number }) | null = null;

function currentConfig(now = Date.now()): InnerTubeConfig | null {
  if (!configCache || now - configCache.at > CONFIG_TTL_MS) return null;
  return { apiKey: configCache.apiKey, clientVersion: configCache.clientVersion };
}

function rememberConfig(config: InnerTubeConfig): void {
  configCache = { ...config, at: Date.now() };
}

function asArray<T>(value: T | T[] | null | undefined): T[] {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function collectValues(root: unknown, key: string, out: any[] = []): any[] {
  if (!root || typeof root !== "object") return out;
  const record = root as Record<string, unknown>;
  if (key in record) out.push(record[key]);
  for (const value of Object.values(record)) collectValues(value, key, out);
  return out;
}

/** Read a balanced JSON object assigned after any occurrence of one of `markers`. */
function extractAssignedJson(html: string, markers: readonly string[]): any | null {
  for (const marker of markers) {
    let index = html.indexOf(marker);
    while (index >= 0) {
      let start = index + marker.length;
      while (start < html.length && /\s/.test(html[start])) start++;
      if (html[start] === "{") {
        const parsed = parseBalancedObject(html, start);
        if (parsed !== null) return parsed;
      }
      index = html.indexOf(marker, index + marker.length);
    }
  }
  return null;
}

function parseBalancedObject(html: string, start: number): any | null {
  let depth = 0;
  let quote = "";
  let escaped = false;
  for (let index = start; index < html.length; index++) {
    const char = html[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = "";
      continue;
    }
    if (char === '"') { quote = char; continue; }
    if (char === "{") depth++;
    else if (char === "}" && --depth === 0) {
      try { return JSON.parse(html.slice(start, index + 1)); } catch { return null; }
    }
  }
  return null;
}

function runText(value: any): string {
  if (!value) return "";
  if (typeof value.simpleText === "string") return value.simpleText;
  const runs = Array.isArray(value.runs) ? value.runs : [];
  return runs.map((run: any) => {
    if (typeof run?.text === "string") return run.text;
    const emoji = run?.emoji;
    if (!emoji) return "";
    // Standard emoji carry the character itself; only channel emotes have no
    // character and need their `:shortcode:` text.
    return emoji.isCustomEmoji ? emoji.shortcuts?.[0] ?? "" : emoji.emojiId ?? emoji.shortcuts?.[0] ?? "";
  }).join("");
}

function authorName(renderer: any): string {
  return runText(renderer?.authorName).trim();
}

function authorAvatar(renderer: any): string | null {
  const thumbnails = asArray<any>(renderer?.authorPhoto?.thumbnails);
  const url = thumbnails[0]?.url;
  return typeof url === "string" && /^https:\/\//.test(url) ? url : null;
}

function badges(renderer: any): LiveChatBadge[] {
  const result: LiveChatBadge[] = [];
  for (const entry of asArray<any>(renderer?.authorBadges)) {
    const badge = entry?.liveChatAuthorBadgeRenderer;
    const iconType = String(badge?.icon?.iconType ?? "").toUpperCase();
    if (iconType === "OWNER") result.push("owner");
    else if (iconType === "MODERATOR") result.push("moderator");
    else if (iconType === "VERIFIED") result.push("verified");
    else if (badge?.customThumbnail || /member/i.test(String(badge?.tooltip ?? ""))) result.push("member");
  }
  return [...new Set(result)];
}

function publishedAt(renderer: any): string | null {
  const usec = Number(renderer?.timestampUsec);
  if (!Number.isFinite(usec) || usec <= 0) return null;
  return new Date(usec / 1_000).toISOString();
}

function baseMessage(renderer: any, kind: LiveChatMessageKind, text: string): LiveChatMessage {
  return {
    id: String(renderer?.id ?? ""),
    kind,
    author: authorName(renderer),
    authorChannelId: typeof renderer?.authorExternalChannelId === "string" ? renderer.authorExternalChannelId : null,
    authorAvatar: authorAvatar(renderer),
    badges: badges(renderer),
    text: text.trim(),
    publishedAt: publishedAt(renderer),
    amount: null,
  };
}

function parseMessage(renderer: any, kind: LiveChatMessageKind): LiveChatMessage | null {
  if (!renderer) return null;
  let message: LiveChatMessage;
  if (kind === "message") {
    message = baseMessage(renderer, kind, runText(renderer.message));
  } else if (kind === "paid") {
    message = baseMessage(renderer, kind, runText(renderer.message));
    message.amount = runText(renderer.purchaseAmountText).trim() || runText(renderer.headerSubtext).trim() || null;
  } else if (kind === "membership") {
    message = baseMessage(renderer, kind, runText(renderer.message) || runText(renderer.headerSubtext));
  } else {
    message = baseMessage(renderer, kind, runText(renderer.message));
    message.author = "";
    message.authorChannelId = null;
    message.authorAvatar = null;
    message.badges = [];
  }
  if (!message.id) message.id = `${message.publishedAt ?? "unknown"}:${message.author}:${message.text}`;
  // A paid sticker or an empty-text super chat is still worth showing.
  if (!message.text && !(kind === "paid" && message.amount)) return null;
  return message;
}

function continuationEntry(list: any): { token: string; timeoutMs: number | null } | null {
  for (const entry of asArray<any>(list)) {
    const data = entry?.invalidationContinuationData ?? entry?.reloadContinuationData ?? entry?.timedContinuationData;
    const token = data?.continuation;
    if (typeof token !== "string" || !token) continue;
    const timeout = Number(data?.timeoutMs);
    return { token, timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : null };
  }
  return null;
}

/** Clamp YouTube's requested interval so a profile never hammers the endpoint. */
export function boundedPollDelay(timeoutMs: number | null | undefined): number {
  if (!timeoutMs || !Number.isFinite(timeoutMs)) return DEFAULT_POLL_MS;
  return Math.min(MAX_POLL_MS, Math.max(MIN_POLL_MS, Math.round(timeoutMs)));
}

/** Parse the watch page into the initial chat continuation plus InnerTube credentials. */
export function parseLiveChatPage(html: string): LiveChatPage {
  const data = extractAssignedJson(html, ["var ytInitialData = ", "ytInitialData = ", 'window["ytInitialData"] = ']);
  const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1];
  const clientVersion = html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1]
    ?? html.match(/"INNERTUBE_CONTEXT_CLIENT_VERSION":"([^"]+)"/)?.[1];
  const watchResults = data?.contents?.twoColumnWatchNextResults;
  // No watch results means YouTube answered with something else than the
  // stream's page. That says nothing about the chat, so it is not "unavailable".
  if (!watchResults) return { available: false, reason: "incomplete" };

  // Only the current video's conversation bar counts, never a chat renderer in a
  // recommended shelf. YouTube places the renderer directly in the bar; older
  // pages wrapped it in a conversationBarRenderer.
  const conversationBar = watchResults.conversationBar;
  const renderer = conversationBar?.liveChatRenderer ?? conversationBar?.conversationBarRenderer?.liveChatRenderer;
  // After a stream ends YouTube swaps in a replay renderer. This panel follows
  // live chat only, so a replay is the end of the conversation.
  if (renderer?.isReplay === true) return { available: false, reason: "ended" };
  const continuation = continuationEntry(renderer?.continuations);
  if (renderer && continuation) {
    if (!apiKey || !clientVersion) return { available: false, reason: "incomplete" };
    return { available: true, config: { apiKey, clientVersion }, continuation: continuation.token };
  }

  const availability = collectValues(conversationBar, "availabilityMessage")
    .map((message) => runText(message?.messageRenderer?.text))
    .join(" ");
  if (/disabled|turned off/i.test(availability)) return { available: false, reason: "disabled" };
  return { available: false, reason: "unavailable" };
}

/**
 * Normalize a get_live_chat response into messages and the next poll token.
 * Returns null when the answer carries no chat continuation at all (an error
 * or a stale token), which is not the same as a chat that has ended.
 */
export function parseLiveChatResponse(data: any): LiveChatPoll | null {
  const root = data?.continuationContents?.liveChatContinuation
    ?? data?.liveChatContinuation
    ?? null;
  if (!root) return null;
  const messages: LiveChatMessage[] = [];
  const removedMessageIds: string[] = [];
  const removedAuthorIds: string[] = [];
  const replacements: LiveChatReplacement[] = [];
  const parseItem = (item: any): LiveChatMessage | null => {
    if (!item) return null;
    const renderer = item.liveChatTextMessageRenderer
      ?? item.liveChatPaidMessageRenderer
      ?? item.liveChatMembershipItemRenderer
      ?? item.liveChatPaidStickerRenderer
      ?? item.liveChatViewerEngagementMessageRenderer
      ?? item.liveChatModeChangeMessageRenderer;
    if (!renderer) return null;
    const kind: LiveChatMessageKind = item.liveChatTextMessageRenderer ? "message"
      : item.liveChatViewerEngagementMessageRenderer || item.liveChatModeChangeMessageRenderer ? "system"
        : item.liveChatMembershipItemRenderer ? "membership"
          : "paid";
    return parseMessage(renderer, kind);
  };
  for (const action of asArray<any>(root?.actions)) {
    if (action?.addChatItemAction) {
      const message = parseItem(action.addChatItemAction.item);
      if (message) messages.push(message);
      continue;
    }
    const removedId = action?.removeChatItemAction?.targetItemId
      ?? action?.markChatItemAsDeletedAction?.targetItemId;
    if (typeof removedId === "string" && removedId) removedMessageIds.push(removedId);
    const removedAuthor = action?.removeChatItemByAuthorAction?.externalChannelId
      ?? action?.markChatItemsByAuthorAsDeletedAction?.externalChannelId;
    if (typeof removedAuthor === "string" && removedAuthor) removedAuthorIds.push(removedAuthor);
    const replace = action?.replaceChatItemAction;
    if (typeof replace?.targetItemId === "string" && replace.targetItemId) {
      const message = parseItem(replace.replacementItem);
      if (message) replacements.push({ targetId: replace.targetItemId, message });
    }
  }
  const next = continuationEntry(root?.continuations);
  return { messages, removedMessageIds, removedAuthorIds, replacements, continuation: next?.token ?? null, pollAfterMs: boundedPollDelay(next?.timeoutMs) };
}

function pageUrl(videoId: string, language: ResolvedYouTubeLanguage): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=${encodeURIComponent(language.hl)}`;
}

async function loadPage(userId: number, videoId: string, language: ResolvedYouTubeLanguage): Promise<LiveChatPage> {
  // Always English: the page only supplies the continuation, credentials and
  // the "chat disabled" notice, which is matched in English. Message language
  // comes from the `hl` sent to get_live_chat.
  const english: ResolvedYouTubeLanguage = { ...language, hl: "en", acceptLanguage: "en-US,en;q=0.9" };
  const url = pageUrl(videoId, english);
  const response = await youtubeFetch(url, { headers: youtubeRequestHeaders(userId, english) }, 20_000);
  const html = await readYouTubeResponseWithCookies(response, "live chat page fetch failed", userId, url);
  return parseLiveChatPage(html);
}

async function pollChat(
  continuation: string,
  config: InnerTubeConfig,
  language: ResolvedYouTubeLanguage,
  videoId: string,
): Promise<LiveChatPoll> {
  const url = `https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?prettyPrint=false&key=${encodeURIComponent(config.apiKey)}`;
  const response = await youtubeFetch(url, {
    method: "POST",
    headers: {
      ...youtubeRequestHeaders(language.userId, language),
      "Content-Type": "application/json",
      "X-Youtube-Client-Name": "1",
      "X-Youtube-Client-Version": config.clientVersion,
      Origin: "https://www.youtube.com",
      Referer: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
    },
    body: JSON.stringify({
      context: {
        client: {
          clientName: "WEB",
          clientVersion: config.clientVersion,
          hl: language.hl,
          gl: "US",
        },
      },
      continuation,
    }),
  }, 10_000);
  const body = await readYouTubeResponseWithCookies(response, "live chat fetch failed", language.userId, url);
  const poll = parseLiveChatResponse(JSON.parse(body));
  if (!poll) throw new Error("live chat response without chat contents");
  return poll;
}

function followed(next: LiveChatPoll): LiveChatResult {
  return {
    available: true,
    messages: next.messages,
    removedMessageIds: next.removedMessageIds,
    removedAuthorIds: next.removedAuthorIds,
    replacements: next.replacements,
    continuation: next.continuation,
    reason: next.continuation ? null : "ended",
    pollAfterMs: next.pollAfterMs,
  };
}

function unavailable(reason: LiveChatEndReason): LiveChatResult {
  return { available: false, messages: [], removedMessageIds: [], removedAuthorIds: [], replacements: [], continuation: null, reason, pollAfterMs: DEFAULT_POLL_MS };
}

/**
 * Read public live-chat messages for a stream. The first call resolves the
 * chat continuation from the watch page; later calls pass the returned token.
 */
export async function fetchLiveChat(
  userId: number,
  videoId: string,
  continuation?: string | null,
): Promise<LiveChatResult> {
  if (!validYouTubeVideoId(videoId)) return unavailable("unavailable");
  youtubeRefusalGate.enter();
  try {
    const result = await readLiveChat(userId, videoId, continuation);
    youtubeRefusalGate.answered();
    return result;
  } catch (error) {
    if (isYouTubeRefusalError(error)) throw youtubeRefusalGate.refused(error);
    youtubeRefusalGate.releaseProbe();
    throw error;
  }
}

async function readLiveChat(
  userId: number,
  videoId: string,
  continuation?: string | null,
): Promise<LiveChatResult> {
  const language = resolveYouTubeLanguage(userId);

  // Continue an existing session when the cached InnerTube credentials are
  // still valid. A stale token or recycled credentials fall back to a fresh
  // page lookup below.
  if (continuation) {
    const config = currentConfig();
    if (config) {
      try {
        return followed(await pollChat(continuation, config, language, videoId));
      } catch (error) {
        if (isYouTubeRateLimitError(error)) throw error;
        log.warn("live_chat.continuation_failed", {
          videoId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  const page = await loadPage(userId, videoId, language);
  if (!page.available && page.reason === "incomplete") throw new Error("live chat page was not a usable watch page");
  if (!page.available) return unavailable(page.reason);
  rememberConfig(page.config);
  return followed(await pollChat(page.continuation, page.config, language, videoId));
}
