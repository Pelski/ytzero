import { strict as assert } from "node:assert";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const { api } = await import("../src/routes");
const { database } = await import("../src/database");
const { setUserSetting } = await import("../src/db");
const { removeDownload } = await import("../src/downloader");

const downloads = resolve(Bun.env.DOWNLOADS_DIR!);
const outside = resolve(downloads, "..", "outside");
mkdirSync(downloads, { recursive: true });
mkdirSync(outside, { recursive: true });
const victims = [join(outside, "victim.db"), join(outside, "victim.db-wal"), join(downloads, "..", "sibling.txt")].map((p) => resolve(p));
for (const victim of victims) writeFileSync(victim, "keep");

const request = (path: string, init?: RequestInit, profile = 1) => api.request(`http://localhost${path}`, {
  ...init,
  headers: { Cookie: `ytzero_profile=${profile}`, ...(init?.headers ?? {}) },
});

// Traversal ids through the route: nothing outside the downloads directory may go.
for (const id of ["..%2Foutside%2Fvictim", "..%2F..%2F" + resolve(downloads, "..").split("/").pop() + "%2Foutside%2Fvictim", "%2E%2E%2Foutside%2Fvictim", "outside%2F..%2F..%2Foutside%2Fvictim"]) {
  const response = await request(`/videos/${id}/download`, { method: "DELETE" });
  assert.notEqual(response.status, 200, `traversal id ${id} must be rejected`);
  for (const victim of victims) assert.ok(existsSync(victim), `${victim} survived ${id}`);
}

// Layers (b) and (c): even when called directly the downloader stays inside its root...
await removeDownload(1, "../outside/victim", { withdrawQueue: true });
await database.prepare("INSERT INTO channels(channel_id,title,url) VALUES('UC-sec','Sec','')").run();
await database.prepare("INSERT INTO videos(video_id,channel_id,title,thumbnail) VALUES('escape-base','UC-sec','Escape','')").run();
await database.prepare("INSERT INTO downloads(video_id,status,source,output_base,requested_by_user_id) VALUES('escape-base','done','manual','../outside/victim',1)").run();
await database.prepare("INSERT INTO download_owners(user_id,video_id,source) VALUES(1,'escape-base','manual')").run();
await removeDownload(1, "escape-base");
for (const victim of victims) assert.ok(existsSync(victim), `${victim} survived a poisoned output_base`);

// ...while a legitimate removal still deletes the video and its sidecars.
await database.prepare("INSERT INTO videos(video_id,channel_id,title,thumbnail) VALUES('legit-video1','UC-sec','Legit','')").run();
const folder = join(downloads, "Sec");
mkdirSync(folder, { recursive: true });
const media = join(folder, "Legit [legit-video1].mp4");
const sidecar = join(folder, "Legit [legit-video1].en.vtt");
writeFileSync(media, "video");
writeFileSync(sidecar, "WEBVTT");
await database.prepare("INSERT INTO downloads(video_id,status,source,path,output_base,requested_by_user_id) VALUES('legit-video1','done','manual',?,'Sec/Legit [legit-video1]',1)").run(media);
await database.prepare("INSERT INTO download_owners(user_id,video_id,source) VALUES(1,'legit-video1','manual')").run();
const removed = await request("/videos/legit-video1/download", { method: "DELETE" });
assert.equal(removed.status, 200);
assert.ok(!existsSync(media) && !existsSync(sidecar), "legitimate download files are removed");

// Child lock on the media endpoints.
await database.prepare("INSERT INTO users(id,name,is_child) VALUES(2,'Child',1)").run();
const childMedia = join(downloads, "child-video1.mp4");
writeFileSync(childMedia, "0123456789");
await database.prepare("INSERT INTO videos(video_id,channel_id,title,thumbnail) VALUES('child-video1','UC-sec','Child','')").run();
await database.prepare("INSERT INTO downloads(video_id,status,source,path,requested_by_user_id) VALUES('child-video1','done','manual',?,1)").run(childMedia);
for (const user of [1, 2]) await database.prepare("INSERT INTO download_owners(user_id,video_id,source) VALUES(?,'child-video1','manual')").run(user);
assert.equal((await request("/videos/child-video1/stream", undefined, 2)).status, 200);
assert.equal((await request("/videos/child-video1/file", undefined, 2)).status, 200);
await setUserSetting(2, "child_parent_locked", "1");
assert.equal((await request("/videos/child-video1/stream", undefined, 2)).status, 403);
assert.equal((await request("/videos/child-video1/file", undefined, 2)).status, 403);
assert.equal((await request("/videos/child-video1/stream", undefined, 1)).status, 200);
assert.equal((await request("/videos/child-video1/file", undefined, 1)).status, 200);

console.log("RESULT download file security passed");
