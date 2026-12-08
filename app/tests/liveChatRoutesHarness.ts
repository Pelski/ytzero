import { mock } from "bun:test";

const calls: Array<{ userId: number; videoId: string; continuation: string | null | undefined }> = [];
let failure: Error | null = null;
const realLiveChat = await import("../src/liveChat");
mock.module("../src/liveChat", () => ({
  ...realLiveChat,
  fetchLiveChat: async (userId: number, videoId: string, continuation?: string | null) => {
    calls.push({ userId, videoId, continuation });
    if (failure) throw failure;
    return { available: true, messages: [], continuation: "next", reason: null, pollAfterMs: 4_000 };
  },
}));

const { api } = await import("../src/routes");
const { db } = await import("../src/db");
const { setPluginEnabled } = await import("../src/plugins");

const child = db.prepare(
  "INSERT INTO users(name, avatar_color, sort_order, portable_uuid, is_child) VALUES(?, ?, ?, ?, 1) RETURNING id",
).get("Child", "#654321", 2, crypto.randomUUID()) as { id: number };

const post = async (profileId: number, videoId: string, body: unknown = {}) => {
  const response = await api.request(`http://localhost/videos/${videoId}/live-chat`, {
    method: "POST",
    headers: { Cookie: `ytzero_profile=${profileId}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, cache: response.headers.get("Cache-Control"), body: await response.json() as any };
};

const disabled = await post(1, "live1234567");
await setPluginEnabled("live-chat", true);
const callsAfterDisabled = calls.length;
const invalid = await post(1, "bad");
const asChild = await post(child.id, "live1234567");
const callsAfterChild = calls.length;
const first = await post(1, "live1234567");
const followUp = await post(1, "live1234567", { continuation: "opaque-token" });
const oversized = await post(1, "live1234567", { continuation: "x".repeat(5_000) });
failure = new Error("YouTube returned 429");
const rateLimited = await post(1, "live1234567");
failure = new Error("boom");
const broken = await post(1, "live1234567");

console.log("RESULT " + JSON.stringify({
  disabled, callsAfterDisabled, invalid, asChild, callsAfterChild, first, followUp, oversized, rateLimited, broken, calls,
}));
db.close();
