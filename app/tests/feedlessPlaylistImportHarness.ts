import { strict as assert } from "node:assert";
import { database } from "../src/database";
import { importPlaylistVideos } from "../src/refresher";

const lockup = (id: string, channelId: string) => ({ lockupViewModel: {
  contentId: id, contentType: "LOCKUP_CONTENT_TYPE_VIDEO",
  metadata: { lockupMetadataViewModel: {
    title: { content: `Title ${id}` },
    metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: {
      content: channelId, commandRuns: [{ onTap: { innertubeCommand: { browseEndpoint: { browseId: channelId } } } }],
    } }] }] } },
  } },
} });
const page = (items: unknown[]) => `<html><script>var ytInitialData = ${JSON.stringify({ items })};</script></html>`;
let mode: "down" | "page" = "down";
let items: unknown[] = [];
globalThis.fetch = (async (input: any) => {
  const url = String(input?.url ?? input);
  if (mode === "down") throw new TypeError("network down");
  if (url.includes("/feeds/videos.xml")) return new Response("nope", { status: 500 });
  return new Response(page(items), { status: 200 });
}) as typeof fetch;

// Neither feed nor page loaded: the failure surfaces and the stored row is untouched.
await database.prepare("INSERT INTO channels(channel_id,title,url,external) VALUES('UCowner','Owner','https://example.test',1)").run();
await database.prepare("INSERT INTO channel_playlists(playlist_id,channel_id,title,video_count) VALUES('PLdown','UCowner','Known','42 videos')").run();
await assert.rejects(importPlaylistVideos("PLdown", true));
const kept = await database.prepare("SELECT video_count,last_synced_at FROM channel_playlists WHERE playlist_id='PLdown'").get() as any;
assert.equal(kept.video_count, "42 videos");
assert.equal(kept.last_synced_at, null);

// Feed-less playlist spanning several channels: no guessed owner, nothing stored.
mode = "page";
items = [lockup("video000001", "UCguestA"), lockup("video000002", "UCguestB")];
assert.deepEqual(await importPlaylistVideos("PLcurated", true), { added: 0, channelId: "" });
assert.equal(await database.prepare("SELECT 1 FROM channel_playlists WHERE playlist_id='PLcurated'").get(), null);
assert.equal(await database.prepare("SELECT 1 FROM videos WHERE video_id='video000001'").get(), null);

// Feed-less playlist with a single channel: that channel owns it.
items = [lockup("video000003", "UCsolo"), lockup("video000004", "UCsolo")];
assert.deepEqual(await importPlaylistVideos("PLsolo", true), { added: 2, channelId: "UCsolo" });
const row = await database.prepare("SELECT channel_id,video_count FROM channel_playlists WHERE playlist_id='PLsolo'").get() as any;
assert.deepEqual({ ...row }, { channel_id: "UCsolo", video_count: "2" });
console.log("RESULT feedless playlist import");
