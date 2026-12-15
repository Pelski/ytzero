import { describe, expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";
import { classifyCsv, isPlaylistCsvName, isZip, parseNewPipeSubscriptionsJson, parseTakeoutFiles, parseTakeoutPlaylistCsv, parseWatchHistoryHtml, parseWatchHistoryJson, unzipEntries, ZIP_LIMITS } from "./takeout";

describe("parseTakeoutPlaylistCsv", () => {
  test("strips the localized -filmy suffix from Polish exports", () => {
    expect(parseTakeoutPlaylistCsv("Druk 3D-filmy.csv", "Video Id\ndQw4w9WgXcQ\n").name).toBe("Druk 3D");
  });

  test("reads video ids after the header and names the playlist from the file", () => {
    const csv = "Video Id,Playlist Video Creation Timestamp\ndQw4w9WgXcQ,2021-06-01T12:00:00+00:00\naaaaaaaaaaa,2021-06-02T12:00:00+00:00\n";
    const pl = parseTakeoutPlaylistCsv("Takeout/YouTube and YouTube Music/playlists/Favorites-videos.csv", csv);
    expect(pl).toEqual({ name: "Favorites", videos: [
      { videoId: "dQw4w9WgXcQ", addedAt: "2021-06-01 12:00:00", position: 0 },
      { videoId: "aaaaaaaaaaa", addedAt: "2021-06-02 12:00:00", position: 1 },
    ] });
  });

  test("handles headerless exports and de-dupes", () => {
    const pl = parseTakeoutPlaylistCsv("Watch later.csv", "dQw4w9WgXcQ\ndQw4w9WgXcQ\nbbbbbbbbbbb\n");
    expect(pl.name).toBe("Watch later");
    expect(pl.videos).toEqual([
      { videoId: "dQw4w9WgXcQ", addedAt: null, position: 0 },
      { videoId: "bbbbbbbbbbb", addedAt: null, position: 1 },
    ]);
  });

  test("skips metadata rows and blank lines", () => {
    const csv = "Playlist Name,My Mix\nPlaylist Description,\n\nVideo Id,Timestamp\nccccccccccc,2020-01-01\n";
    expect(parseTakeoutPlaylistCsv("x.csv", csv).videos).toEqual([
      { videoId: "ccccccccccc", addedAt: "2020-01-01 00:00:00", position: 0 },
    ]);
  });

  test("returns no videos for a subscriptions export", () => {
    const csv = "Channel Id,Channel Url,Channel Title\nUC1234567890123456789012,https://...,Some Channel\n";
    expect(parseTakeoutPlaylistCsv("subscriptions.csv", csv).videos).toEqual([]);
  });
});

describe("parseWatchHistoryJson", () => {
  const entry = {
    header: "YouTube",
    title: "Watched Some &amp; Video",
    titleUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    subtitles: [{ name: "Some Channel", url: "https://www.youtube.com/channel/UCuAXFkgsw1L7xaCfnd5JJOw" }],
    time: "2024-03-05T17:45:37.000Z",
  };

  test("extracts video, channel, title and UTC timestamp", () => {
    const [e] = parseWatchHistoryJson(JSON.stringify([entry]));
    expect(e).toEqual({
      videoId: "dQw4w9WgXcQ",
      watchedAt: "2024-03-05 17:45:37",
      title: "Some & Video",
      channelId: "UCuAXFkgsw1L7xaCfnd5JJOw",
      channelTitle: "Some Channel",
    });
  });

  test("skips ads and entries without a watch URL", () => {
    const ad = { ...entry, details: [{ name: "From Google Ads" }] };
    const deleted = { header: "YouTube", title: "Watched a video that has been removed", time: "2024-01-01T00:00:00Z" };
    expect(parseWatchHistoryJson(JSON.stringify([ad, deleted]))).toEqual([]);
  });

  test("keeps entries with unparseable dates as undated", () => {
    const [e] = parseWatchHistoryJson(JSON.stringify([{ ...entry, time: "not a date" }]));
    expect(e.watchedAt).toBeNull();
  });

  test("ignores non-history JSON", () => {
    expect(parseWatchHistoryJson('{"foo": 1}')).toEqual([]);
    expect(parseWatchHistoryJson("not json")).toEqual([]);
  });
});

describe("parseWatchHistoryHtml", () => {
  const html = `
    <div class="outer-cell mdl-cell"><div class="mdl-grid">
      <div class="content-cell">Watched&nbsp;<a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ">Never Gonna Give You Up</a><br>
      <a href="https://www.youtube.com/channel/UCuAXFkgsw1L7xaCfnd5JJOw">Rick Astley</a><br>Mar 5, 2024, 5:45:37 PM UTC</div>
    </div></div>`;

  test("extracts entries from outer-cell blocks", () => {
    const [e] = parseWatchHistoryHtml(html);
    expect(e.videoId).toBe("dQw4w9WgXcQ");
    expect(e.title).toBe("Never Gonna Give You Up");
    expect(e.channelId).toBe("UCuAXFkgsw1L7xaCfnd5JJOw");
    expect(e.channelTitle).toBe("Rick Astley");
    expect(e.watchedAt).toMatch(/^2024-03-05 /);
  });

  test("returns nothing for pages without watch links", () => {
    expect(parseWatchHistoryHtml("<html><body>search history</body></html>")).toEqual([]);
  });

  const localized = (date: string) => `
    <div class="outer-cell mdl-cell"><div class="mdl-grid">
      <div class="content-cell">Obejrzano:&nbsp;<a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ">Tytuł</a><br>
      <a href="https://www.youtube.com/channel/UCuAXFkgsw1L7xaCfnd5JJOw">Kanał</a><br>${date}</div>
    </div></div>`;

  test("parses Polish abbreviated-month dates", () => {
    const [e] = parseWatchHistoryHtml(localized("5 mar 2024, 17:45:37 CET"));
    expect(e.watchedAt).toBe("2024-03-05 16:45:37");
  });

  test("parses dates followed by a trailing <br> before </div> (real export shape)", () => {
    const [e] = parseWatchHistoryHtml(localized("23 lip 2026, 01:16:36 CEST<br>"));
    expect(e.watchedAt).toMatch(/^2026-07-2[23] /);
  });

  test("parses Polish genitive full-month dates", () => {
    const [e] = parseWatchHistoryHtml(localized("15 października 2023, 08:01:02 CEST"));
    expect(e.watchedAt).toMatch(/^2023-10-1[45] /);
  });

  test("parses German dotted dates", () => {
    const [e] = parseWatchHistoryHtml(localized("23. Juli 2026, 14:30:05 MESZ"));
    expect(e.watchedAt).toMatch(/^2026-07-2[23] /);
    const [n] = parseWatchHistoryHtml(localized("23.07.2026, 14:30:05 MESZ"));
    expect(n.watchedAt).toMatch(/^2026-07-2[23] /);
  });

  test("parses dates with non-breaking spaces and entities", () => {
    const [e] = parseWatchHistoryHtml(localized("5&nbsp;mar&nbsp;2024, 17:45:37 CET"));
    expect(e.watchedAt).toMatch(/^2024-03-05 /);
  });

  test("still yields undated entries for unknown formats", () => {
    const [e] = parseWatchHistoryHtml(localized("5 xyzmonth 2024, 17:45:37"));
    expect(e.watchedAt).toBeNull();
  });

  test("rejects implausible years Date.parse invents from garbage", () => {
    const [e] = parseWatchHistoryHtml(localized("data nieczytelna 999"));
    expect(e.watchedAt).toBeNull();
  });
});

describe("classifyCsv + parseTakeoutFiles", () => {
  const subsCsv = "Identyfikator kanału,URL kanału,Tytuły kanałów\nUCuAXFkgsw1L7xaCfnd5JJOw,https://x,Rick Astley\n";
  const playlistCsv = "Video Id,Timestamp\ndQw4w9WgXcQ,2021-06-01\n";

  test("classifies by content, not filename", () => {
    expect(classifyCsv(subsCsv)).toBe("subscriptions");
    expect(classifyCsv(playlistCsv)).toBe("playlist");
    expect(classifyCsv("Playlist Id,Title\nPL123,My mix\n")).toBe("other");
  });

  test("assembles a bundle and de-dupes history across formats", () => {
    const json = JSON.stringify([{
      title: "Watched X",
      titleUrl: "https://www.youtube.com/watch?v=aaaaaaaaaaa",
      time: "2024-03-05T17:45:37.000Z",
    }]);
    const html = `<div class="outer-cell"><div class="content-cell"><a href="https://www.youtube.com/watch?v=aaaaaaaaaaa">X</a><br>Mar 5, 2024, 5:45:37 PM UTC</div></div>`;
    const bundle = parseTakeoutFiles([
      { name: "subskrypcje.csv", content: subsCsv },
      { name: "playlists/Ulubione.csv", content: playlistCsv },
      { name: "historia/historia.json", content: json },
      { name: "historia/historia.html", content: html },
    ]);
    expect(bundle.channels).toEqual([{ channelId: "UCuAXFkgsw1L7xaCfnd5JJOw", title: "Rick Astley" }]);
    expect(bundle.playlists).toEqual([{ name: "Ulubione", videos: [
      { videoId: "dQw4w9WgXcQ", addedAt: "2021-06-01 00:00:00", position: 0 },
    ] }]);
    expect(bundle.history).toHaveLength(1);
  });
});

describe("parseNewPipeSubscriptionsJson", () => {
  const youtubeId = "UCIm38XbFgUFykYVQXPSpxTw";

  test("accepts minimal and versioned NewPipe subscription exports", () => {
    const minimal = JSON.stringify({ subscriptions: [{
      service_id: 0,
      url: `https://www.youtube.com/channel/${youtubeId}`,
      name: "#RestartThinking",
    }] });
    expect(parseNewPipeSubscriptionsJson(minimal)).toEqual([{ channelId: youtubeId, title: "#RestartThinking" }]);
    expect(parseNewPipeSubscriptionsJson(JSON.stringify({ app_version: "0.28.4", app_version_int: 1000, ...JSON.parse(minimal) })))
      .toEqual([{ channelId: youtubeId, title: "#RestartThinking" }]);
  });

  test("ignores other services, malformed URLs and duplicate channels", () => {
    const valid = { service_id: 0, url: `https://youtube.com/channel/${youtubeId}`, name: "One" };
    const parsed = parseNewPipeSubscriptionsJson(JSON.stringify({ subscriptions: [
      valid,
      { ...valid, name: "Duplicate" },
      { service_id: 1, url: `https://youtube.com/channel/${youtubeId}`, name: "Other service" },
      { service_id: 0, url: `https://example.com/channel/${youtubeId}`, name: "Wrong host" },
      { service_id: 0, url: "not a URL", name: "Broken" },
    ] }));
    expect(parsed).toEqual([{ channelId: youtubeId, title: "One" }]);
  });

  test("combines NewPipe and Takeout subscriptions without duplicates", () => {
    const bundle = parseTakeoutFiles([
      { name: "newpipe-subscriptions.json", content: JSON.stringify({ subscriptions: [{ service_id: 0, url: `https://www.youtube.com/channel/${youtubeId}`, name: "NewPipe title" }] }) },
      { name: "subscriptions.csv", content: `Channel Id,Channel Url,Channel Title\n${youtubeId},https://www.youtube.com/channel/${youtubeId},Takeout title\n` },
    ]);
    expect(bundle.channels).toEqual([{ channelId: youtubeId, title: "NewPipe title" }]);
  });
});

describe("file classification", () => {
  test("isPlaylistCsvName excludes the index and subscriptions files", () => {
    expect(isPlaylistCsvName("playlists/Favorites-videos.csv")).toBe(true);
    expect(isPlaylistCsvName("playlists.csv")).toBe(false);
    expect(isPlaylistCsvName("subscriptions.csv")).toBe(false);
    expect(isPlaylistCsvName("watch-history.json")).toBe(false);
  });
});

// Build a minimal ZIP (one deflate + one stored entry) to exercise the reader.
function buildZip(entries: { name: string; data: Uint8Array; store?: boolean }[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const enc = new TextEncoder();
  for (const e of entries) {
    const nameBytes = enc.encode(e.name);
    const method = e.store ? 0 : 8;
    const body = e.store ? e.data : deflateRawSync(e.data);
    const local = new Uint8Array(30 + nameBytes.length + body.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, method, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, e.data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(body, 30 + nameBytes.length);
    chunks.push(local);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, method, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, e.data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    central.push(cd);
    offset += local.length;
  }
  const cdStart = offset;
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdStart, true);
  const out = [...chunks, ...central, eocd];
  const total = out.reduce((n, c) => n + c.length, 0);
  const buf = new Uint8Array(total);
  let p = 0;
  for (const c of out) { buf.set(c, p); p += c.length; }
  return buf;
}

describe("unzipEntries", () => {
  test("extracts wanted deflate and stored entries, skipping others", () => {
    const enc = new TextEncoder();
    const zip = buildZip([
      { name: "playlists/Favorites-videos.csv", data: enc.encode("Video Id\ndQw4w9WgXcQ\n") },
      { name: "playlists/Watch later.csv", data: enc.encode("Video Id\naaaaaaaaaaa\n"), store: true },
      { name: "subscriptions.csv", data: enc.encode("Channel Id\n") },
    ]);
    expect(isZip(zip)).toBe(true);
    const entries = unzipEntries(zip, isPlaylistCsvName);
    expect(entries.map((e) => e.name).sort()).toEqual([
      "playlists/Favorites-videos.csv",
      "playlists/Watch later.csv",
    ]);
    const favorites = entries.find((e) => e.name.includes("Favorites"))!;
    expect(new TextDecoder().decode(favorites.bytes)).toContain("dQw4w9WgXcQ");
  });

  test("refuses entries that inflate past the limit instead of allocating them", () => {
    const zip = buildZip([{ name: "playlists/Bomb-videos.csv", data: new Uint8Array(ZIP_LIMITS.entryBytes + 1) }]);
    expect(zip.length).toBeLessThan(2 * 1024 * 1024);
    expect(() => unzipEntries(zip, isPlaylistCsvName)).toThrow("too large");
  });

  test("ignores a lying declared size and still caps the inflate", () => {
    const zip = buildZip([{ name: "playlists/Bomb-videos.csv", data: new Uint8Array(ZIP_LIMITS.entryBytes + 1) }]);
    // Central directory header: set uncompressed size to 1.
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    for (let i = 0; i < zip.length - 4; i++) if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, 1, true);
    expect(() => unzipEntries(zip, isPlaylistCsvName)).toThrow("too large");
  });
});
