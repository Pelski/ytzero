import { describe, expect, test } from "bun:test";
import type { LiveChatMessage, LiveChatResponse } from "../../apiTypes";
import { MAX_LIVE_CHAT_MESSAGES, mergeLiveChatMessages, nextErrorStep, nextPollStep } from "./liveChatPolling";

const message = (id: string, authorChannelId: string | null = null): LiveChatMessage => ({ id, kind: "message", author: "A", authorChannelId, authorAvatar: null, badges: [], text: id, publishedAt: null, amount: null });
const answer = (patch: Partial<LiveChatResponse>): LiveChatResponse => ({ available: true, messages: [], removedMessageIds: [], removedAuthorIds: [], replacements: [], continuation: "next", reason: null, pollAfterMs: 4_000, ...patch });

describe("live chat message window", () => {
  test("drops messages that were already shown and keeps the order", () => {
    const first = mergeLiveChatMessages([], answer({ messages: [message("a"), message("b"), message("a")] }));
    expect(first.map((item) => item.id)).toEqual(["a", "b"]);
    const second = mergeLiveChatMessages(first, answer({ messages: [message("b"), message("c")] }));
    expect(second.map((item) => item.id)).toEqual(["a", "b", "c"]);
  });

  test("removes deleted messages by id and by author, and swaps replacements in place", () => {
    const current = [message("a", "UC-1"), message("b", "UC-2"), message("c", "UC-1"), message("placeholder")];
    const merged = mergeLiveChatMessages(current, answer({
      removedMessageIds: ["b"],
      removedAuthorIds: ["UC-1"],
      replacements: [{ targetId: "placeholder", message: message("real", "UC-3") }],
    }));
    expect(merged.map((item) => item.id)).toEqual(["real"]);
  });

  test("returns the same array when nothing is new, so React does not re-render", () => {
    const current = [message("a")];
    expect(mergeLiveChatMessages(current, answer({ messages: [message("a")] }))).toBe(current);
  });

  test("keeps only the newest messages", () => {
    const flood = Array.from({ length: MAX_LIVE_CHAT_MESSAGES + 25 }, (_, index) => message(`m${index}`));
    const merged = mergeLiveChatMessages([], answer({ messages: flood }));
    expect(merged.length).toBe(MAX_LIVE_CHAT_MESSAGES);
    expect(merged[0].id).toBe("m25");
    expect(merged[merged.length - 1].id).toBe(`m${MAX_LIVE_CHAT_MESSAGES + 24}`);
  });
});

describe("live chat polling decisions", () => {
  test("follows the interval YouTube asked for and stops when the chat ends", () => {
    expect(nextPollStep(answer({ pollAfterMs: 7_000 }), false, 0)).toEqual({ status: "ready", delayMs: 7_000 });
    expect(nextPollStep(answer({ continuation: null }), false, 0)).toEqual({ status: "ended", delayMs: null });
  });

  test("a scheduled stream waits for its chat to open instead of giving up", () => {
    const none = answer({ available: false, continuation: null, reason: "unavailable" });
    expect(nextPollStep(none, true, 10)).toEqual({ status: "waiting", delayMs: 60_000 });
  });

  test("a live stream without chat is retried, reported, and still checked now and then", () => {
    const none = answer({ available: false, continuation: null, reason: "unavailable" });
    expect(nextPollStep(none, false, 0)).toEqual({ status: "loading", delayMs: 15_000 });
    expect(nextPollStep(none, false, 3)).toEqual({ status: "unavailable", delayMs: 60_000 });
  });

  test("never polls a chat the owner turned off or one that has ended", () => {
    expect(nextPollStep(answer({ available: false, continuation: null, reason: "disabled" }), true, 0)).toEqual({ status: "disabled", delayMs: null });
    expect(nextPollStep(answer({ available: false, continuation: null, reason: "ended" }), true, 0)).toEqual({ status: "ended", delayMs: null });
  });

  test("failures reconnect with a growing pause instead of calling the chat unavailable", () => {
    expect(nextErrorStep(502, 1)).toEqual({ status: "loading", delayMs: 4_000 });
    expect(nextErrorStep(502, 4)).toEqual({ status: "reconnecting", delayMs: 16_000 });
    expect(nextErrorStep(502, 50)).toEqual({ status: "reconnecting", delayMs: 30_000 });
    expect(nextErrorStep(429, 1)).toEqual({ status: "reconnecting", delayMs: 30_000 });
  });

  test("stops only when this server refuses the chat", () => {
    expect(nextErrorStep(403, 1)).toEqual({ status: "unavailable", delayMs: null });
  });
});
