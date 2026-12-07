import { strict as assert } from "node:assert";
import { Hono } from "hono";
import { api } from "../src/routes";
import { createSession } from "../src/auth";
import { database } from "../src/database";
import { setSetting } from "../src/db";
await setSetting("auth_method", "shared");
await database.prepare("INSERT INTO channels(channel_id,title,url,external) VALUES('UC-temp','Temporary','https://example.test',1)").run();
for (const id of ["video000001", "video000002", "video000003", "video000004", "video000005", "video000006", "video000007", "video000008"]) {
  await database.prepare("INSERT INTO videos(video_id,channel_id,title) VALUES(?,'UC-temp',?)").run(id, id);
}
const second = await database.prepare("INSERT INTO users(name,portable_uuid) VALUES('Second',?) RETURNING id").get<{ id: number }>(crypto.randomUUID());
const token = await createSession(1, "account");
const other = await createSession(second!.id, "profile");
const app = new Hono().route("/api", api);
const request = (path: string, method = "GET", body?: unknown, session = token) => app.request(`http://localhost/api${path}`, {
  method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${session}` },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const saved = await request("/playlists/from-session-queue", "POST", { name: "Queue", video_ids: ["video000001", "video000002", "video000003", "video000001"] });
assert.equal(saved.status, 200);
const { playlist } = await saved.json() as { playlist: { id: number } };
assert.ok(playlist.id);
const entries = async () => database.prepare("SELECT video_id,position FROM user_playlist_videos WHERE playlist_id=? ORDER BY position").all(playlist.id) as Promise<Array<{ video_id: string; position: number }>>;
assert.deepEqual((await entries()).map((row) => row.video_id), ["video000001", "video000002", "video000003"]);
assert.equal((await request(`/playlists/${playlist.id}/videos/video000002`, "DELETE", undefined, other)).status, 404);
assert.equal((await request(`/playlists/${playlist.id}/videos/video000002`, "DELETE")).status, 200);
assert.deepEqual((await entries()).map((row) => row.video_id), ["video000001", "video000003"]);
assert.equal((await request(`/playlists/${playlist.id}/videos`, "POST", { video_id: "video000002" })).status, 200);
assert.equal((await request(`/playlists/${playlist.id}/videos/order`, "PUT", { video_ids: ["video000002", "video000002"] })).status, 400);
assert.equal((await request(`/playlists/${playlist.id}/videos/order`, "PUT", { video_ids: ["video000003"] }, other)).status, 404);
// Simulate a video added after an editor fetched its list: only named videos move.
await database.prepare("INSERT INTO user_playlist_videos(playlist_id,video_id,position) VALUES(?,?,?)").run(playlist.id, "video000004", 3);
const reordered = await request(`/playlists/${playlist.id}/videos/order`, "PUT", { video_ids: ["video000003", "video000001", "video000002"] });
assert.equal(reordered.status, 200);
assert.deepEqual((await entries()).map((row) => row.video_id), ["video000003", "video000001", "video000002", "video000004"]);
// Deleted elsewhere between drag and save must never be recreated.
await database.prepare("DELETE FROM user_playlist_videos WHERE playlist_id=? AND video_id='video000002'").run(playlist.id);
assert.equal((await request(`/playlists/${playlist.id}/videos/order`, "PUT", { video_ids: ["video000002", "video000001"] })).status, 200);
assert.deepEqual((await entries()).map((row) => row.video_id), ["video000001", "video000003", "video000004"]);
const inPlaylist = await request("/external/video000001", "DELETE");
assert.equal(inPlaylist.status, 409);
assert.equal((await inPlaylist.json() as { code: string }).code, "playlist_video_in_use");
assert.equal((await database.prepare("SELECT 1 FROM videos WHERE video_id='video000001'").get()) !== null, true);
await database.prepare("INSERT INTO user_videos(user_id,video_id,status) VALUES(?,?,'queued')").run(second!.id, "video000005");
const queued = await request("/external/video000005", "DELETE");
assert.equal(queued.status, 409);
assert.equal((await queued.json() as { code: string }).code, "queued_video_in_use");
await database.prepare("INSERT INTO user_videos(user_id,video_id,liked) VALUES(1,'video000007',1)").run();
const liked = await request("/external/video000007", "DELETE");
assert.equal(liked.status, 409);
assert.equal((await liked.json() as { code: string }).code, "liked_video_in_use");
await database.prepare("INSERT INTO social_posts(id,author_user_id,video_id) VALUES(?,1,'video000008')").run(crypto.randomUUID());
const shared = await request("/external/video000008", "DELETE");
assert.equal(shared.status, 409);
assert.equal((await shared.json() as { code: string }).code, "social_video_in_use");
assert.equal((await request("/external/video000006", "DELETE")).status, 200);
assert.equal(await database.prepare("SELECT 1 FROM videos WHERE video_id='video000006'").get(), null);
assert.equal((await request("/external", "DELETE")).status, 200);
assert.equal(await database.prepare("SELECT 1 FROM videos WHERE video_id='video000002'").get(), null);
for (const id of ["video000001", "video000003", "video000004", "video000005", "video000007", "video000008"]) {
  assert.ok(await database.prepare("SELECT 1 FROM videos WHERE video_id=?").get(id));
}
console.log("RESULT user playlist transactions, reorder and external protection");
process.exit(0);
