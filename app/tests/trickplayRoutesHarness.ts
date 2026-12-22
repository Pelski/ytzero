import { strict as assert } from "node:assert";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const { api } = await import("../src/routes");
const { database } = await import("../src/database");

const downloads = resolve(Bun.env.DOWNLOADS_DIR!);
const folder = join(downloads, "Chan");
mkdirSync(folder, { recursive: true });
const media = join(folder, "Clip [clipvideo01].mp4");
const gen = Bun.spawn(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=10:duration=25", "-pix_fmt", "yuv420p", media]);
assert.equal(await gen.exited, 0, "fixture clip");

await database.prepare("INSERT INTO channels(channel_id,title,url) VALUES('UC-tp','Tp','')").run();
await database.prepare("INSERT INTO videos(video_id,channel_id,title,thumbnail) VALUES('clipvideo01','UC-tp','Clip','')").run();
await database.prepare("INSERT INTO downloads(video_id,status,source,path,requested_by_user_id) VALUES('clipvideo01','done','manual',?,1)").run(media);
await database.prepare("INSERT INTO download_owners(user_id,video_id,source) VALUES(1,'clipvideo01','manual')").run();

const request = (path: string, profile = 1) => api.request(`http://localhost${path}`, { headers: { Cookie: `ytzero_profile=${profile}` } });

// First request starts preparing the previews and tells the player to ask again.
const first = await request("/videos/clipvideo01/trickplay");
assert.equal(first.status, 202);
assert.deepEqual(await first.json(), { preparing: true });
const indexPath = join(folder, "Clip [clipvideo01].trickplay.json");
for (let i = 0; i < 100 && !existsSync(indexPath); i++) await Bun.sleep(100);
assert.ok(existsSync(indexPath), "index generated in the background");

const response = await request("/videos/clipvideo01/trickplay");
assert.equal(response.status, 200);
assert.match(response.headers.get("cache-control") ?? "", /private/);
const body = await response.json() as { interval: number; width: number; height: number; columns: number; rows: number; count: number; sheets: number; urls: string[] };
assert.equal(body.interval, 10);
assert.equal(body.count, 3);
assert.equal(body.sheets, 1);
assert.equal(body.width, 160);
assert.equal(body.height, 90);
assert.deepEqual(body.urls, ["/api/videos/clipvideo01/trickplay/0"]);
assert.ok(JSON.parse(readFileSync(indexPath, "utf8")).sheets === 1);

const sheet = await request("/videos/clipvideo01/trickplay/0");
assert.equal(sheet.status, 200);
assert.equal(sheet.headers.get("content-type"), "image/jpeg");
assert.ok((await sheet.arrayBuffer()).byteLength > 500);

// Invalid / out-of-range sheet numbers and unknown ids.
for (const n of ["1", "abc", "0000", "-1", "..%2Fx"]) assert.ok([400, 404].includes((await request(`/videos/clipvideo01/trickplay/${n}`)).status), n);
assert.equal((await request("/videos/not-a-video-id!/trickplay")).status, 404);
assert.equal((await request("/videos/clipvideo02/trickplay")).status, 404);
// The administrator can turn previews off: existing sheets are no longer offered.
const { setDownloadSettings } = await import("../src/downloadConfig");
await setDownloadSettings(1, { trickplay_enabled: 0 });
assert.equal((await request("/videos/clipvideo01/trickplay")).status, 404);
assert.equal((await request("/videos/clipvideo01/trickplay/0")).status, 404);
await setDownloadSettings(1, { trickplay_enabled: 1 });
assert.equal((await request("/videos/clipvideo01/trickplay")).status, 200);
console.log("RESULT trickplay routes");
process.exit(0);
