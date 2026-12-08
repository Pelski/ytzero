import { mock } from "bun:test";

const realYoutube = await import("../src/youtube");
let importCalls = 0;
mock.module("../src/youtube", () => ({
  ...realYoutube,
  fetchVideoInfo: async (videoId: string) => {
    importCalls++;
    return {
      videoId,
      title: "Searched video",
      uploaderTitle: "Searched video",
      channelId: "UCsearched",
      channelTitle: "Searched channel",
      description: "",
      thumbnail: "",
      viewCount: null,
      publishedAt: null,
      duration: "10:00",
      liveStatus: "none",
      embeddable: true,
    };
  },
}));

const { api } = await import("../src/routes");
const { db, setUserSetting } = await import("../src/db");

db.prepare("INSERT INTO channels(channel_id, title, url) VALUES(?, ?, ?)").run("UClibrary", "Library", "https://youtube.com/channel/UClibrary");
db.prepare("INSERT INTO videos(video_id, channel_id, title) VALUES(?, ?, ?)").run("inlibrary01", "UClibrary", "In library");
const child = db.prepare(
  "INSERT INTO users(name, avatar_color, sort_order, portable_uuid, is_child) VALUES(?, ?, ?, ?, 1) RETURNING id",
).get("Child", "#654321", 2, crypto.randomUUID()) as { id: number };
await setUserSetting(child.id, "child_local_only", "1");

const post = async (profileId: number, videoId: string) => {
  const response = await api.request(`http://localhost/videos/${videoId}/watch`, {
    method: "POST",
    headers: { Cookie: `ytzero_profile=${profileId}`, "Content-Type": "application/json" },
    body: "{}",
  });
  return { status: response.status, body: await response.json() as any };
};
const historyCount = (profileId: number, videoId: string) =>
  (db.prepare("SELECT count(*) AS count FROM history WHERE user_id = ? AND video_id = ?").get(profileId, videoId) as { count: number }).count;
const videoRows = (videoId: string) =>
  (db.prepare("SELECT count(*) AS count FROM videos WHERE video_id = ?").get(videoId) as { count: number }).count;

const existing = await post(1, "inlibrary01");
const imported = await post(1, "searched001");
const importedAgain = await post(1, "searched001");
const childRestricted = await post(child.id, "childblock1");
const invalid = await post(1, "bad");

console.log("RESULT " + JSON.stringify({
  existing,
  existingHistory: historyCount(1, "inlibrary01"),
  imported,
  importedAgain,
  importedRow: videoRows("searched001"),
  importedHistory: historyCount(1, "searched001"),
  childRestricted,
  childRows: videoRows("childblock1"),
  childHistory: historyCount(child.id, "childblock1"),
  invalid,
  importCalls,
}));

db.close();
