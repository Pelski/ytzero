const { api } = await import("../src/routes");
const { db } = await import("../src/db");

db.prepare("INSERT INTO channels(channel_id,title,url) VALUES('UC-continue','Continue channel','https://youtube.com/channel/UC-continue')").run();
db.prepare("INSERT INTO user_channels(user_id,channel_id,followed) VALUES(1,'UC-continue',1)").run();
for (const [index, id] of ["partial0001", "partial0002", "partial0003"].entries()) {
  const published = new Date(Date.UTC(2026, 7, index + 1, 12)).toISOString();
  db.prepare("INSERT INTO videos(video_id,channel_id,title,published_at,duration) VALUES(?,?,?,?,'10:00')").run(id, "UC-continue", id, published);
  db.prepare("INSERT INTO user_videos(user_id,video_id,status,watch_position,watch_duration) VALUES(1,?,'inbox',120,600)").run(id);
  db.prepare("INSERT INTO history(user_id,video_id,watched_at) VALUES(1,?,?)").run(id, `2026-09-0${index + 1} 10:00:00`);
}

const request = (path: string, method = "GET", body?: unknown) => api.request(`http://localhost${path}`, {
  method,
  headers: { Cookie: "ytzero_profile=1", "Content-Type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
});

const initial = await (await request("/feed-builder")).json() as any;
await request("/feed-builder", "PUT", {
  expectedRevision: initial.config.revision,
  config: {
    ...initial.config,
    mode: "composed",
    sections: { continueWatching: { visible: true, afterStandardRows: 0 }, scheduled: { visible: false, afterStandardRows: 0 } },
    recipes: [],
  },
});

const continueIds = async () => {
  const page = await (await request("/feed/compositions", "POST", { columns: 3, tags: [], showAll: false, sort: "published", seed: "continue-seed" })).json() as any;
  return page.blocks.filter((block: any) => block.type === "continue").flatMap((block: any) => block.videos.map((video: any) => video.video_id)) as string[];
};
const shelfBefore = await continueIds();
const completeStatus = (await request("/videos/partial0002/complete", "POST")).status;
const shelfAfter = await continueIds();
const inProgressAfter = ((await (await request("/in-progress")).json()) as any).videos.map((video: any) => video.video_id) as string[];
const undoStatus = (await request("/videos/partial0002/complete", "DELETE")).status;

console.log("RESULT " + JSON.stringify({ shelfBefore, completeStatus, shelfAfter, inProgressAfter, undoStatus }));
db.close();
