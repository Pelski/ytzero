import { describe, expect, test } from "bun:test";
import { boundedPollDelay, DEFAULT_POLL_MS, MAX_POLL_MS, MIN_POLL_MS, parseLiveChatPage, parseLiveChatResponse } from "./liveChat";

const run = (text: string) => ({ runs: [{ text }] });

function watchPage(renderer: unknown, extra: Record<string, unknown> = {}, credentials = true, legacyWrapper = false): string {
  const bar = legacyWrapper ? { conversationBarRenderer: { liveChatRenderer: renderer, ...extra } } : { liveChatRenderer: renderer, ...extra };
  const data = { contents: { twoColumnWatchNextResults: { conversationBar: bar } } };
  const keys = credentials ? '"INNERTUBE_API_KEY":"key-123","INNERTUBE_CLIENT_VERSION":"2.20260101.00.00"' : "";
  return `<html><script>var ytInitialData = ${JSON.stringify(data)};</script><script>ytcfg.set({${keys}});</script></html>`;
}

describe("live chat watch-page parsing", () => {
  test("finds the first continuation and the InnerTube credentials", () => {
    const expected = {
      available: true,
      config: { apiKey: "key-123", clientVersion: "2.20260101.00.00" },
      continuation: "first-token",
    } as const;
    const renderer = { continuations: [{ reloadContinuationData: { continuation: "first-token" } }] };
    expect(parseLiveChatPage(watchPage(renderer))).toEqual(expected);
    expect(parseLiveChatPage(watchPage(renderer, {}, true, true))).toEqual(expected);
  });

  test("reports a stream whose chat the owner turned off", () => {
    const notice = { availabilityMessage: { messageRenderer: { text: run("Chat is disabled for this live stream.") } } };
    expect(parseLiveChatPage(watchPage(undefined, notice))).toEqual({ available: false, reason: "disabled" });
    expect(parseLiveChatPage(watchPage(undefined, notice, true, true))).toEqual({ available: false, reason: "disabled" });
  });

  test("reports a watch page without the stream's own chat as unavailable", () => {
    expect(parseLiveChatPage(watchPage(undefined))).toEqual({ available: false, reason: "unavailable" });
    const elsewhere = { contents: { twoColumnWatchNextResults: { conversationBar: {} }, shelf: { liveChatRenderer: { continuations: [{ reloadContinuationData: { continuation: "other-stream" } }] } } } };
    const html = `<script>var ytInitialData = ${JSON.stringify(elsewhere)};</script>"INNERTUBE_API_KEY":"k","INNERTUBE_CLIENT_VERSION":"v"`;
    expect(parseLiveChatPage(html)).toEqual({ available: false, reason: "unavailable" });
  });

  test("does not call the chat unavailable when YouTube did not send a usable watch page", () => {
    // A bot check or consent wall has no watch results; a page cut short has no credentials.
    expect(parseLiveChatPage("<html>Sign in to confirm you’re not a bot</html>")).toEqual({ available: false, reason: "incomplete" });
    expect(parseLiveChatPage(`<script>var ytInitialData = ${JSON.stringify({ contents: {} })};</script>`)).toEqual({ available: false, reason: "incomplete" });
    const noCredentials = watchPage({ continuations: [{ reloadContinuationData: { continuation: "token" } }] }, {}, false);
    expect(parseLiveChatPage(noCredentials)).toEqual({ available: false, reason: "incomplete" });
  });

  test("does not follow the replay of a stream that has ended", () => {
    const html = watchPage({ isReplay: true, continuations: [{ playerSeekContinuationData: { continuation: "seek" } }, { reloadContinuationData: { continuation: "token" } }] });
    expect(parseLiveChatPage(html)).toEqual({ available: false, reason: "ended" });
  });

  test("survives braces and quotes inside string values", () => {
    const html = watchPage({ continuations: [{ reloadContinuationData: { continuation: "tok}en\"{" } }] }, { note: "} \" {" });
    const page = parseLiveChatPage(html);
    expect(page.available && page.continuation).toBe("tok}en\"{");
  });
});

describe("live chat response parsing", () => {
  const message = {
    id: "msg-1",
    timestampUsec: "1767225600000000",
    authorName: { simpleText: "  Alice " },
    authorExternalChannelId: "UC-alice",
    authorPhoto: { thumbnails: [{ url: "https://yt3.ggpht.com/alice=s32" }, { url: "https://yt3.ggpht.com/alice=s64" }] },
    authorBadges: [
      { liveChatAuthorBadgeRenderer: { icon: { iconType: "MODERATOR" } } },
      { liveChatAuthorBadgeRenderer: { icon: { iconType: "VERIFIED" } } },
      { liveChatAuthorBadgeRenderer: { tooltip: "Member (2 months)", customThumbnail: { thumbnails: [] } } },
      { liveChatAuthorBadgeRenderer: { icon: { iconType: "MODERATOR" } } },
    ],
    message: { runs: [{ text: "hello " }, { emoji: { shortcuts: [":wave:"], emojiId: "wave-id", isCustomEmoji: true } }, { emoji: { shortcuts: [":red_heart:"], emojiId: "❤" } }, { text: " there" }] },
  };

  function response(actions: unknown[], continuations: unknown[] = [{ invalidationContinuationData: { continuation: "next", timeoutMs: 5200 } }]) {
    return { continuationContents: { liveChatContinuation: { actions, continuations } } };
  }
  const add = (item: unknown) => ({ addChatItemAction: { item } });
  const parse = (data: unknown) => {
    const parsed = parseLiveChatResponse(data);
    if (!parsed) throw new Error("expected chat contents");
    return parsed;
  };

  test("normalizes a text message with badges, avatar, emoji and time", () => {
    const parsed = parse(response([add({ liveChatTextMessageRenderer: message })]));
    expect(parsed.messages).toEqual([{
      id: "msg-1",
      kind: "message",
      author: "Alice",
      authorChannelId: "UC-alice",
      authorAvatar: "https://yt3.ggpht.com/alice=s32",
      badges: ["moderator", "verified", "member"],
      text: "hello :wave:❤ there",
      publishedAt: "2026-01-01T00:00:00.000Z",
      amount: null,
    }]);
    expect(parsed.continuation).toBe("next");
    expect(parsed.pollAfterMs).toBe(5_200);
  });

  test("keeps paid, membership and system items, and drops everything else", () => {
    const parsed = parse(response([
      add({ liveChatPaidMessageRenderer: { ...message, id: "paid", purchaseAmountText: { simpleText: "$5.00" } } }),
      add({ liveChatMembershipItemRenderer: { id: "member", authorName: { simpleText: "Bob" }, headerSubtext: run("Welcome to the channel!") } }),
      add({ liveChatViewerEngagementMessageRenderer: { id: "system", message: run("Welcome to live chat!"), authorName: { simpleText: "YouTube" } } }),
      add({ liveChatPlaceholderItemRenderer: { id: "placeholder" } }),
      add({ liveChatTextMessageRenderer: { id: "empty", authorName: { simpleText: "Quiet" }, message: { runs: [] } } }),
      { removeChatItemAction: { targetItemId: "msg-1" } },
    ]));
    expect(parsed.messages.map((item) => [item.id, item.kind])).toEqual([["paid", "paid"], ["member", "membership"], ["system", "system"]]);
    expect(parsed.messages[0].amount).toBe("$5.00");
    expect(parsed.messages[1].text).toBe("Welcome to the channel!");
    expect(parsed.messages[2]).toMatchObject({ author: "", authorAvatar: null, badges: [] });
  });

  test("does not trust an avatar that is not an https URL", () => {
    const parsed = parse(response([add({ liveChatTextMessageRenderer: { ...message, authorPhoto: { thumbnails: [{ url: "javascript:alert(1)" }] } } })]));
    expect(parsed.messages[0].authorAvatar).toBeNull();
  });

  test("gives a message without an id a stable derived one", () => {
    const withoutId = { ...message, id: undefined };
    const first = parse(response([add({ liveChatTextMessageRenderer: withoutId })])).messages[0].id;
    const second = parse(response([add({ liveChatTextMessageRenderer: withoutId })])).messages[0].id;
    expect(first).toBe(second);
    expect(first).toContain("Alice");
  });

  test("collects moderator removals and replacements", () => {
    const parsed = parse(response([
      { removeChatItemAction: { targetItemId: "gone" } },
      { markChatItemAsDeletedAction: { targetItemId: "deleted" } },
      { removeChatItemByAuthorAction: { externalChannelId: "UC-spam" } },
      { markChatItemsByAuthorAsDeletedAction: { externalChannelId: "UC-banned" } },
      { replaceChatItemAction: { targetItemId: "placeholder", replacementItem: { liveChatTextMessageRenderer: { ...message, id: "real" } } } },
    ]));
    expect(parsed.removedMessageIds).toEqual(["gone", "deleted"]);
    expect(parsed.removedAuthorIds).toEqual(["UC-spam", "UC-banned"]);
    expect(parsed.replacements.map((entry) => [entry.targetId, entry.message.id])).toEqual([["placeholder", "real"]]);
  });

  test("tells a chat that ended apart from an answer without chat contents", () => {
    // A stale token or an error body carries no liveChatContinuation: retry, do not end.
    expect(parseLiveChatResponse({})).toBeNull();
    expect(parseLiveChatResponse(null)).toBeNull();
    expect(parseLiveChatResponse({ responseContext: {}, error: { code: 400 } })).toBeNull();
    // A continuation block without a next token is how YouTube ends a chat.
    expect(parse(response([], [])).continuation).toBeNull();
    expect(parse(response([], [])).pollAfterMs).toBe(DEFAULT_POLL_MS);
  });

  test("bounds the poll interval YouTube asks for", () => {
    expect(boundedPollDelay(100)).toBe(MIN_POLL_MS);
    expect(boundedPollDelay(120_000)).toBe(MAX_POLL_MS);
    expect(boundedPollDelay(undefined)).toBe(DEFAULT_POLL_MS);
    expect(boundedPollDelay(Number.NaN)).toBe(DEFAULT_POLL_MS);
  });
});
