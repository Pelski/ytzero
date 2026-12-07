import { api } from "../src/routes";
import { db, setUserSetting } from "../src/db";
import { setPluginEnabled, setPluginSettings } from "../src/plugins";

const secondary = db.prepare("INSERT INTO users(name,avatar_color,sort_order,portable_uuid,is_child) VALUES('Child','#123456',1,?,1) RETURNING id")
  .get(crypto.randomUUID()) as { id: number };
const channel = db.prepare("INSERT INTO channels(channel_id,title,url,custom_title) VALUES(?,?,?,?)");
channel.run("UC-owned-a", "Original A", "", "Gamma%_Literal");
channel.run("UC-owned-b", "Original B", "", "Gamma Other");
channel.run("UC-foreign", "Foreign", "", "Gamma Secret");
const follow = db.prepare("INSERT INTO user_channels(user_id,channel_id,followed) VALUES(?,?,1)");
follow.run(1, "UC-owned-a");
follow.run(1, "UC-owned-b");
follow.run(secondary.id, "UC-foreign");
db.prepare("INSERT INTO videos(video_id,channel_id,title) VALUES('bulkvideo001','UC-owned-a','Video A')").run();
const primaryTag = db.prepare("INSERT INTO tags(name,color,user_id,portable_uuid) VALUES('Study','#123456',1,?) RETURNING id")
  .get(crypto.randomUUID()) as { id: number };
const foreignTag = db.prepare("INSERT INTO tags(name,color,user_id,portable_uuid) VALUES('Child','#123456',?,?) RETURNING id")
  .get(secondary.id, crypto.randomUUID()) as { id: number };

async function request(uid: number, path: string, method = "GET", body?: unknown) {
  return api.request(`http://localhost${path}`, {
    method,
    headers: { Cookie: `ytzero_profile=${uid}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const originalFetch = globalThis.fetch;
let sentQueries = 0;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  if (url.host === "suggestqueries.google.com") {
    sentQueries++;
    return new Response(JSON.stringify([url.searchParams.get("q"), ["Gamma tutorial", "Gamma guide"]]), { status: 200 });
  }
  return originalFetch(input, init);
}) as typeof fetch;
const local = await (await request(1, "/search/suggest?q=Gamma%25_Literal")).json();
const prefix = await (await request(1, "/search/suggest?q=Gamma")).json();
await setUserSetting(secondary.id, "child_local_only", "1");
const child = await (await request(secondary.id, "/search/suggest?q=Gamma")).json();
const sentWhileDisabled = sentQueries;
const invalid = await request(1, "/channels/tags/bulk", "POST", { channel_ids: ["UC-owned-a", "UC-foreign"], tag_ids: [primaryTag.id], operation: "add" });
const invalidTag = await request(1, "/channels/tags/bulk", "POST", { channel_ids: ["UC-owned-a"], tag_ids: [foreignTag.id], operation: "add" });
const before = db.prepare("SELECT COUNT(*) AS n FROM channel_tags").get() as { n: number };
const added = await request(1, "/channels/tags/bulk", "POST", { channel_ids: ["UC-owned-a", "UC-owned-b"], tag_ids: [primaryTag.id], operation: "add" });
const repeated = await request(1, "/channels/tags/bulk", "POST", { channel_ids: ["UC-owned-a", "UC-owned-b"], tag_ids: [primaryTag.id], operation: "add" });
const afterAdd = db.prepare("SELECT COUNT(*) AS n FROM channel_tags WHERE tag_id=?").get(primaryTag.id) as { n: number };
const inherited = db.prepare("SELECT source FROM video_tags WHERE video_id='bulkvideo001' AND tag_id=?").get(primaryTag.id) as { source: string } | null;
const removed = await request(1, "/channels/tags/bulk", "POST", { channel_ids: ["UC-owned-a"], tag_ids: [primaryTag.id], operation: "remove" });
const afterRemove = db.prepare("SELECT COUNT(*) AS n FROM channel_tags WHERE tag_id=?").get(primaryTag.id) as { n: number };
const inheritedAfterRemove = db.prepare("SELECT source FROM video_tags WHERE video_id='bulkvideo001' AND tag_id=?").get(primaryTag.id) as { source: string } | null;

let enabled: unknown;
try {
  await setPluginSettings(1, "search-suggest", { language: "en", limit: 3 });
  await setPluginEnabled("search-suggest", true);
  enabled = await (await request(1, "/search/suggest?q=Gamma")).json();
  const sentAfterAdult = sentQueries;
  if (sentAfterAdult !== 1) throw new Error("Expected one opted-in YouTube request");
  await request(secondary.id, "/search/suggest?q=Gamma");
} finally {
  globalThis.fetch = originalFetch;
  await setPluginEnabled("search-suggest", false);
}

console.log("RESULT " + JSON.stringify({
  local, prefix, child, invalid: invalid.status, invalidTag: invalidTag.status, before: before.n,
  added: added.status, repeated: repeated.status, afterAdd: afterAdd.n, inherited: inherited?.source,
  removed: removed.status, afterRemove: afterRemove.n, inheritedAfterRemove, enabled, sentQueries, sentWhileDisabled,
}));
