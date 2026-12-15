import { XMLParser } from "fast-xml-parser";
import { youtubeFetch } from "./youtubeFetch";
import { trackYouTubeCall } from "./youtubeTraffic";
import { parsePublishedTimeText, type PublishedAgo } from "./youtubeLocaleText";
import { createRequire } from "module";
import { decodeHtmlEntities } from "./htmlEntities";
import { createYoutubeSearch, parseAbbreviatedCount } from "./youtubeSearch";
import { isYouTubeRateLimitError, isYouTubeRefusalError, readYouTubeResponse, YouTubeRefusalError, youtubeRefusalGate } from "./youtubeRateLimit";
import { DeletedVideoError, fetchVideoOEmbedAvailability, firstAvailabilityFailure, isDeletedVideoError, isPrivateVideoError, PrivateVideoError } from "./youtubeVideoAvailability";
import { inferIsShortFromMetadata } from "./shortClassification";
import { resolveYouTubeLanguage, youtubeRequestHeaders, youtubeRssHeaders, type ResolvedYouTubeLanguage } from "./youtubeRequestLanguage";
import { MetadataCookieFallbackBudget, retryVideoInfoWithCookies } from "./videoMetadataFallback";
import { AsyncTtlCache } from "./asyncTtlCache";
import { readYouTubeBodyWithCookies, readYouTubeResponseWithCookies, refreshYouTubeResponseCookies } from "./youtubeCookieJar";
import { log } from "./logger";
export { DeletedVideoError, fetchVideoOEmbedAvailability, isDeletedVideoError, isPrivateVideoError, PrivateVideoError, videoOEmbedAvailabilityFromStatus } from "./youtubeVideoAvailability";
const _require = createRequire(import.meta.url);
const InnerTubeClient = _require("innertube.js");
const _yt = new InnerTubeClient();

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_" });

export interface FeedVideo {
  videoId: string;
  title: string;
  description: string;
  thumbnail: string;
  publishedAt: string;
  views: number | null;
  likes: number | null;
  channelId?: string;
  channelTitle?: string;
  /** RSS links Shorts as /shorts/<id>; true only for that positive signal. */
  isShort?: boolean;
}

export interface ChannelFeed {
  channelId: string;
  channelTitle: string;
  videos: FeedVideo[];
}

function asArray<T>(v: T | T[] | undefined): T[] {
  if (v === undefined) return [];
  return Array.isArray(v) ? v : [v];
}

export async function fetchChannelFeed(channelId: string, userId?: number): Promise<ChannelFeed> {
  const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
  const res = await youtubeFetch(url, { headers: youtubeRssHeaders(userId) });
  const doc = xml.parse(await readYouTubeResponse(res, `RSS fetch failed for ${channelId}`));
  const feed = doc.feed ?? {};
  const videos: FeedVideo[] = asArray(feed.entry).map((e: any) => {
    const community = e["media:group"]?.["media:community"];
    const views = Number(community?.["media:statistics"]?.["@_views"]);
    const likes = Number(community?.["media:starRating"]?.["@_count"]);
    const links = asArray<any>(e.link).map((link) => String(link?.["@_href"] ?? ""));
    return {
      videoId: e["yt:videoId"] ?? "",
      title: decodeHtmlEntities(String(e.title ?? "")),
      description: String(e["media:group"]?.["media:description"] ?? ""),
      thumbnail:
        e["media:group"]?.["media:thumbnail"]?.["@_url"] ??
        `https://i.ytimg.com/vi/${e["yt:videoId"]}/hqdefault.jpg`,
      publishedAt: e.published ?? "",
      views: Number.isFinite(views) ? views : null,
      likes: Number.isFinite(likes) ? likes : null,
      channelId,
      channelTitle: decodeHtmlEntities(String(feed.title ?? "")),
      isShort: links.some((href) => /^https:\/\/www\.youtube\.com\/shorts\//.test(href)),
    };
  });
  return {
    channelId,
    channelTitle: decodeHtmlEntities(String(feed.title ?? "")),
    videos: videos.filter((v) => v.videoId),
  };
}

/** Raised for a channel input that is not a YouTube URL, id or handle. */
export class ChannelInputError extends Error {}

const CHANNEL_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"]);
const CHANNEL_REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const CHANNEL_REDIRECT_LIMIT = 4;

function safeChannelUrl(candidate: string, base?: string): string | null {
  try {
    const url = base ? new URL(candidate, base) : new URL(candidate);
    // A pasted http:// YouTube link is fetched over https, never as typed.
    if (url.protocol === "http:" && !url.port) url.protocol = "https:";
    if (url.protocol !== "https:" || url.username || url.password || url.port || !CHANNEL_HOSTS.has(url.hostname.toLowerCase())) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Resolve any YouTube channel URL or @handle to a channel ID (UC...). */
export async function resolveChannelId(input: string, userId?: number): Promise<{ channelId: string; title: string; thumbnail: string }> {
  let candidate = input.trim();
  if (/^UC[\w-]{22}$/.test(candidate)) {
    candidate = `https://www.youtube.com/channel/${candidate}`;
  } else if (candidate.startsWith("@")) {
    candidate = `https://www.youtube.com/${candidate}`;
  } else if (!/^[a-z][a-z0-9+.-]*:/i.test(candidate)) {
    candidate = `https://www.youtube.com/${candidate.replace(/^[/\\]+/, "")}`;
  }
  const first = safeChannelUrl(candidate);
  if (!first) throw new ChannelInputError("Enter a YouTube channel URL, @handle or channel ID");
  let url: string = first;
  // Redirects are followed by hand so every hop stays on YouTube; the profile's
  // cookies are only ever sent to a validated YouTube host.
  let res: Response | undefined;
  for (let hop = 0; hop <= CHANNEL_REDIRECT_LIMIT; hop += 1) {
    res = await youtubeFetch(url, { headers: youtubeRequestHeaders(userId), redirect: "manual" });
    if (!CHANNEL_REDIRECT_STATUSES.has(res.status)) break;
    const location = res.headers.get("location");
    await res.body?.cancel().catch(() => {});
    const next: string | null = location && hop < CHANNEL_REDIRECT_LIMIT ? safeChannelUrl(location, url) : null;
    if (!next) throw new ChannelInputError("Channel page redirected somewhere that is not YouTube");
    url = next;
  }
  const html = await readYouTubeResponseWithCookies(res!, "Failed to fetch channel page", userId, url);
  // The canonical link is authoritative; "channelId" occurrences in page data
  // can belong to recommended channels.
  const idMatch =
    html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/) ??
    html.match(/"channelId":"(UC[\w-]{22})"/);
  if (!idMatch) throw new Error("No channel ID found on page");
  const titleMatch = html.match(/<meta property="og:title" content="([^"]*)"/);
  const thumbMatch = html.match(/<meta property="og:image" content="([^"]*)"/);
  return {
    channelId: idMatch[1],
    title: decodeHtmlEntities(titleMatch?.[1] ?? ""),
    thumbnail: thumbMatch?.[1] ?? "",
  };
}

export interface LiveInfo {
  videoId: string;
  title: string;
  thumbnail: string;
  isLiveNow: boolean;
  isUpcoming: boolean;
  scheduledStartTime?: number | null;
}

/**
 * Scrape https://www.youtube.com/channel/<id>/live to detect a current or
 * upcoming livestream. Returns null when the channel is not live.
 */
export async function fetchLiveInfo(channelId: string, userId?: number): Promise<LiveInfo | null> {
  const url = `https://www.youtube.com/channel/${channelId}/live`;
  const res = await youtubeFetch(url, {
    headers: youtubeRequestHeaders(userId),
    redirect: "follow",
  });
  const html = await readYouTubeResponseWithCookies(res, "channel live request failed", userId, url);
  return parseChannelLiveInfo(html);
}

/** Interpret a channel's /live response independently of the network request. */
export function parseChannelLiveInfo(html: string): LiveInfo | null {
  // When the channel has a live/upcoming stream, /live canonicalizes to the
  // watch page; otherwise it canonicalizes back to the channel page.
  const videoIdMatch = html.match(
    /<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/
  );
  if (!videoIdMatch) return null;

  // "isLive":true is set only while the stream is actually broadcasting;
  // ended streams keep "isLiveContent":true but drop "isLive".
  const isUpcoming = /"isUpcoming"\s*:\s*true/.test(html);
  const isLiveNow = !isUpcoming && /"isLive"\s*:\s*true/.test(html);
  if (!isLiveNow && !isUpcoming) return null;

  const titleMatch = html.match(/<meta name="title" content="([^"]*)"/);
  const scheduledStartTime = html.match(/"scheduledStartTime"\s*:\s*"?(\d{10,13})"?/)?.[1];
  return {
    videoId: videoIdMatch[1],
    title: decodeHtmlEntities(titleMatch?.[1] ?? ""),
    thumbnail: `https://i.ytimg.com/vi/${videoIdMatch[1]}/hqdefault.jpg`,
    isLiveNow,
    isUpcoming: !isLiveNow && isUpcoming,
    scheduledStartTime: scheduledStartTime
      ? Number(scheduledStartTime) * (scheduledStartTime.length === 10 ? 1000 : 1)
      : null,
  };
}

/** Extract the ytInitialData JSON blob embedded in a YouTube page. */
function extractVariable(html: string, name: string): any | null {
  const marker = `${name} = `;
  const idx = html.indexOf(marker);
  if (idx < 0) return null;
  // Find the start of the JSON object/array.
  let start = idx + marker.length;
  const open = html[start];
  if (open !== "{" && open !== "[") return null;
  const close = open === "{" ? "}" : "]";
  // Brace-match while respecting string literals and escapes, because the
  // surrounding <script> can contain trailing JS after the JSON (e.g.
  // ytInitialPlayerResponse is followed by more code in the same tag).
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function extractInitialData(html: string): any | null {
  return extractVariable(html, "ytInitialData");
}

/** Collect every value stored under the given key anywhere in a JSON tree. */
function deepCollect(node: any, key: string, out: any[] = []): any[] {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) deepCollect(item, key, out);
    return out;
  }
  for (const [k, v] of Object.entries(node)) {
    if (k === key) out.push(v);
    deepCollect(v, key, out);
  }
  return out;
}

function isSubscriberText(text: string): boolean {
  return /(subscribers?|subskryb|abonn|suscrip|inscrito|iscritt)/i.test(text);
}

function isVideoCountText(text: string): boolean {
  return /\b(videos?|film(?:y|ów)?)\b/i.test(text) || /vidéos?/i.test(text);
}

function isViewCountText(text: string): boolean {
  return /(views?|wyświe|aufrufe|vues|visualizac|visualizz|reproduc)/i.test(text);
}

function cleanSubscriberCount(text: string): string {
  return text
    .replace(/subscribers?/gi, "")
    .replace(/subskrybent(?:ów|y)?/gi, "")
    .replace(/subskrypcji/gi, "")
    .replace(/abonn(?:és|enten)?/gi, "")
    .replace(/suscriptores?/gi, "")
    .replace(/inscritos?/gi, "")
    .replace(/iscritti/gi, "")
    .replace(/[•·]/g, "")
    .trim();
}

function cleanVideoCount(text: string): string {
  return text
    .replace(/\s*(videos?|vidéos?|film(?:y|ów)?)\s*/gi, "")
    .replace(/[•·]/g, "")
    .trim();
}

function textFromMetadataPart(part: any): string[] {
  return [part?.text?.content, part?.accessibilityLabel]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0);
}

function extractHeaderStats(data: any): { subscriberCount: string; stats: string[] } {
  const pageHeader = deepCollect(data, "pageHeaderRenderer")[0];
  const headerMetadata = pageHeader?.content?.pageHeaderViewModel?.metadata?.contentMetadataViewModel;
  const metadataRows = Array.isArray(headerMetadata?.metadataRows) ? headerMetadata.metadataRows : [];
  const stats: string[] = [];
  let subscriberCount = "";

  for (const row of metadataRows) {
    for (const part of Array.isArray(row?.metadataParts) ? row.metadataParts : []) {
      const texts = textFromMetadataPart(part);
      const visible = texts[0] ?? "";
      const searchable = texts.join(" ");
      if (!visible || visible.length >= 80) continue;
      if (visible.startsWith("@")) continue;
      if (isSubscriberText(searchable)) {
        subscriberCount ||= cleanSubscriberCount(visible);
      } else if (isVideoCountText(searchable)) {
        stats.push(cleanVideoCount(visible));
      }
    }
  }

  if (subscriberCount || stats.length > 0) {
    return { subscriberCount, stats: [...new Set(stats.filter(Boolean))] };
  }

  const fallbackStats: string[] = [];
  for (const parts of deepCollect(data, "metadataParts")) {
    for (const part of Array.isArray(parts) ? parts : []) {
      const texts = textFromMetadataPart(part);
      const visible = texts[0] ?? "";
      const searchable = texts.join(" ");
      if (!visible || visible.length >= 80 || visible.startsWith("@")) continue;
      if (isSubscriberText(searchable)) subscriberCount ||= cleanSubscriberCount(visible);
      else if (isVideoCountText(searchable)) fallbackStats.push(cleanVideoCount(visible));
    }
    if (subscriberCount) break;
  }
  return { subscriberCount, stats: [...new Set(fallbackStats.filter(Boolean))] };
}

export interface ChannelLink {
  title: string;
  url: string;
}

export interface ChannelAbout {
  channelId: string;
  title: string;
  description: string;
  avatar: string;
  banner: string;
  subscriberCount: string;
  stats: string[];
  links: ChannelLink[];
  joinedDate: string;
  viewCount: string;
  handle: string;
}

export interface WatchSubscriberCount {
  subscriberCount: string;
  videoId: string;
  ownerChannelId: string;
  ownerTitle: string;
}

const aboutCache = new Map<string, { at: number; data: ChannelAbout }>();
const ABOUT_TTL = 10 * 60_000;

export async function fetchChannelAbout(channelId: string): Promise<ChannelAbout> {
  const cached = aboutCache.get(channelId);
  if (cached && Date.now() - cached.at < ABOUT_TTL) return cached.data;

  const data = await trackYouTubeCall("api", () => _yt.getChannel({ channelId }), isYouTubeRefusalError);

  const meta = deepCollect(data, "channelMetadataRenderer")[0] ?? {};
  const avatar: string = meta.avatar?.thumbnails?.at(-1)?.url ?? "";
  const title = decodeHtmlEntities(String(meta.title ?? ""));
  const description: string = meta.description ?? "";
  const handle: string =
    (meta.vanityChannelUrl ?? "").replace(/^https?:\/\/www\.youtube\.com\//, "") ||
    (meta.ownerUrls?.[0] ?? "").replace(/^https?:\/\/www\.youtube\.com\//, "");

  const banner: string =
    deepCollect(data, "imageBannerViewModel")[0]?.image?.sources?.at(-1)?.url ?? "";

  const { subscriberCount, stats } = extractHeaderStats(data);

  const about: ChannelAbout = {
    channelId,
    title,
    description,
    avatar,
    banner,
    subscriberCount,
    stats: [...new Set(stats)],
    links: [],
    joinedDate: "",
    viewCount: "",
    handle,
  };
  aboutCache.set(channelId, { at: Date.now(), data: about });
  return about;
}

function extractSubscriberCountText(node: any): string {
  const simple = node?.simpleText;
  if (typeof simple === "string" && isSubscriberText(simple)) {
    return cleanSubscriberCount(simple);
  }
  const label = node?.accessibility?.accessibilityData?.label;
  if (typeof label === "string" && isSubscriberText(label)) {
    return cleanSubscriberCount(label);
  }
  return "";
}

export async function fetchVideoOwnerSubscriberCount(videoId: string, userId?: number): Promise<WatchSubscriberCount | null> {
  const url = `https://www.youtube.com/watch?v=${videoId}`;
  const res = await youtubeFetch(url, { headers: youtubeRequestHeaders(userId) });
  const html = await readYouTubeBodyWithCookies(res, userId, url);
  if (!res.ok) return null;
  const data = extractInitialData(html);
  const owner = deepCollect(data, "videoOwnerRenderer")[0];
  if (!owner) return null;
  const subscriberCount = extractSubscriberCountText(owner.subscriberCountText);
  if (!subscriberCount) return null;
  return {
    subscriberCount,
    videoId,
    ownerChannelId: owner.navigationEndpoint?.browseEndpoint?.browseId ?? "",
    ownerTitle: decodeHtmlEntities(owner.title?.runs?.[0]?.text ?? owner.title?.simpleText ?? ""),
  };
}

export async function fetchChannelSubscriberCountFromWatch(channelId: string, userId?: number): Promise<WatchSubscriberCount | null> {
  const feed = await fetchChannelFeed(channelId, userId);
  for (const video of feed.videos.slice(0, 3)) {
    const result = await fetchVideoOwnerSubscriberCount(video.videoId, userId);
    if (result?.subscriberCount) return result;
  }
  return null;
}

export interface PlaylistInfo {
  playlistId: string;
  title: string;
  thumbnail: string;
  videoCount: string;
}

const playlistCache = new Map<string, { at: number; data: PlaylistInfo[]; complete: boolean }>();
const MAX_BROWSE_CONTINUATION_PAGES = 50;

function collectChannelPlaylists(data: any, out: PlaylistInfo[], seen: Set<string>) {
  // Legacy markup.
  for (const r of deepCollect(data, "gridPlaylistRenderer")) {
    if (!r?.playlistId || seen.has(r.playlistId)) continue;
    seen.add(r.playlistId);
    out.push({
      playlistId: r.playlistId,
      title: decodeHtmlEntities(r.title?.runs?.[0]?.text ?? r.title?.simpleText ?? ""),
      thumbnail: r.thumbnail?.thumbnails?.at(-1)?.url ?? "",
      videoCount: r.videoCountShortText?.simpleText ?? "",
    });
  }
  // Current markup (lockup view models).
  for (const vm of deepCollect(data, "lockupViewModel")) {
    const id = vm?.contentId;
    if (!id || seen.has(id) || !/^LOCKUP_CONTENT_TYPE_(?:PLAYLIST|PODCAST)$/.test(String(vm?.contentType ?? ""))) continue;
    seen.add(id);
    const badges = deepCollect(vm, "thumbnailBadgeViewModel")
      .map((b: any) => b?.text)
      .filter((t: any) => typeof t === "string");
    out.push({
      playlistId: id,
      title: decodeHtmlEntities(vm?.metadata?.lockupMetadataViewModel?.title?.content ?? ""),
      thumbnail: deepCollect(vm, "sources")[0]?.[0]?.url ?? "",
      videoCount: badges[0] ?? "",
    });
  }
}

/** Parse the playlists present in a channel page's initial payload. Exported
 * separately so YouTube layout changes can be covered with fixture tests. */
export function parseChannelPlaylistsHtml(html: string): PlaylistInfo[] {
  const out: PlaylistInfo[] = [];
  collectChannelPlaylists(extractInitialData(html), out, new Set<string>());
  return out;
}

export function playlistContinuationToken(data: any): string | null {
  for (const renderer of deepCollect(data, "continuationItemRenderer")) {
    const token = renderer?.continuationEndpoint?.continuationCommand?.token;
    if (typeof token === "string" && token) return token;
  }
  // Current view-model markup used by channel and playlist pages.
  for (const viewModel of deepCollect(data, "continuationItemViewModel")) {
    const token = viewModel?.continuationCommand?.innertubeCommand?.continuationCommand?.token
      ?? viewModel?.continuationEndpoint?.continuationCommand?.token;
    if (typeof token === "string" && token) return token;
  }
  return null;
}

function innertubeBrowseConfig(html: string): { apiKey: string; clientVersion: string } | null {
  const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1];
  const clientVersion = html.match(/"INNERTUBE_CONTEXT_CLIENT_VERSION":"([^"]+)"/)?.[1];
  return apiKey && clientVersion ? { apiKey, clientVersion } : null;
}

export function playlistContinuationBody(token: string, clientVersion: string, language: string) {
  return {
    context: { client: { clientName: "WEB", clientVersion, hl: language, gl: "US" } },
    continuation: token,
  };
}

async function fetchBrowseContinuation(token: string, config: { apiKey: string; clientVersion: string }, language: ResolvedYouTubeLanguage) {
  const url = `https://www.youtube.com/youtubei/v1/browse?prettyPrint=false&key=${encodeURIComponent(config.apiKey)}`;
  const res = await youtubeFetch(url, {
    method: "POST",
    headers: { ...youtubeRequestHeaders(language.userId, language), "Content-Type": "application/json", Origin: "https://www.youtube.com" },
    body: JSON.stringify(playlistContinuationBody(token, config.clientVersion, language.hl)),
  });
  return JSON.parse(await readYouTubeResponseWithCookies(res, "browse continuation fetch failed", language.userId, url));
}

export async function fetchChannelPlaylists(channelId: string, force = false, userId?: number): Promise<PlaylistInfo[]> {
  const language = resolveYouTubeLanguage(userId);
  const cacheKey = `${language.cacheKey}:${channelId}`;
  const cached = playlistCache.get(cacheKey);
  // Older versions cached only YouTube's first page (~30 cards). Re-fetch that
  // boundary case once so it is upgraded to a complete paginated result.
  if (!force && cached && cached.complete && Date.now() - cached.at < ABOUT_TTL) return cached.data;

  const url = `https://www.youtube.com/channel/${channelId}/playlists`;
  const res = await youtubeFetch(url, {
    headers: youtubeRequestHeaders(userId, language),
  });
  const html = await readYouTubeResponseWithCookies(res, "playlists fetch failed", language.userId, url);
  const data = extractInitialData(html);
  const out: PlaylistInfo[] = [];
  const seen = new Set<string>();
  collectChannelPlaylists(data, out, seen);

  const config = innertubeBrowseConfig(html);
  let token = playlistContinuationToken(data);
  let complete = true;
  for (let page = 0; config && token && page < MAX_BROWSE_CONTINUATION_PAGES; page++) {
    const previousToken = token;
    try {
      const continuation = await fetchBrowseContinuation(token, config, language);
      collectChannelPlaylists(continuation, out, seen);
      token = playlistContinuationToken(continuation);
      if (token === previousToken) break;
    } catch (error) {
      if (isYouTubeRateLimitError(error)) throw error;
      complete = false;
      break;
    }
  }
  if (token) complete = false;
  playlistCache.set(cacheKey, { at: Date.now(), data: out, complete });
  return out;
}

export interface PlaylistVideo {
  videoId: string;
  title: string;
  thumbnail: string;
  channelTitle: string;
  duration: string;
  index: number;
  channelId: string;
}

const playlistFeedCache = new Map<string, { at: number; data: PlaylistFeed }>();
const playlistVideosCache = new Map<string, { at: number; videos: PlaylistVideo[]; complete: boolean }>();

export interface PlaylistFeed {
  playlistId: string;
  title: string;
  /** Channel that owns the playlist (from the feed's top-level yt:channelId). */
  channelId: string;
  channelTitle: string;
  videos: FeedVideo[];
}

export interface VideoDuration { videoId: string; duration: string; }

export async function fetchChannelVideosDurations(channelId: string, userId?: number): Promise<VideoDuration[]> {
  const url = `https://www.youtube.com/channel/${channelId}/videos`;
  const res = await youtubeFetch(url, { headers: youtubeRequestHeaders(userId) });
  const html = await readYouTubeBodyWithCookies(res, userId, url);
  if (!res.ok) return [];
  const data = extractInitialData(html);
  const out: VideoDuration[] = [];
  for (const r of deepCollect(data, "videoRenderer")) {
    if (r?.videoId && r?.lengthText?.simpleText) {
      out.push({ videoId: r.videoId, duration: r.lengthText.simpleText });
    }
  }
  return out;
}

/**
 * Fetch a playlist via its RSS feed (`?playlist_id=`), which shares the Atom
 * format used by channel feeds. More reliable than scraping the playlist page,
 * but capped at ~15 entries and without per-video duration.
 */
export async function fetchPlaylistFeed(playlistId: string, force = false, userId?: number): Promise<PlaylistFeed> {
  const cacheKey = `${resolveYouTubeLanguage(userId).cacheKey}:${playlistId}`;
  const cached = playlistFeedCache.get(cacheKey);
  if (!force && cached && Date.now() - cached.at < ABOUT_TTL) return cached.data;

  const url = `https://www.youtube.com/feeds/videos.xml?playlist_id=${playlistId}`;
  const res = await youtubeFetch(url, { headers: youtubeRssHeaders(userId) });
  const doc = xml.parse(await readYouTubeResponse(res, "playlist feed fetch failed"));
  const feed = doc.feed ?? {};
  const videos: FeedVideo[] = asArray(feed.entry)
    .map((e: any): FeedVideo => {
      const community = e["media:group"]?.["media:community"];
      const views = Number(community?.["media:statistics"]?.["@_views"]);
      const likes = Number(community?.["media:starRating"]?.["@_count"]);
      const videoId = e["yt:videoId"] ?? "";
      return {
        videoId,
        title: decodeHtmlEntities(String(e["media:group"]?.["media:title"] ?? e.title ?? "")),
        description: String(e["media:group"]?.["media:description"] ?? ""),
        thumbnail:
          e["media:group"]?.["media:thumbnail"]?.["@_url"] ??
          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        publishedAt: e.published ?? "",
        views: Number.isFinite(views) ? views : null,
        likes: Number.isFinite(likes) ? likes : null,
        channelId: String(e["yt:channelId"] ?? feed["yt:channelId"] ?? ""),
        channelTitle: decodeHtmlEntities(String(e.author?.name ?? feed.author?.name ?? "")),
      };
    })
    .filter((v) => v.videoId);

  const data: PlaylistFeed = {
    playlistId,
    title: decodeHtmlEntities(String(feed.title ?? "")),
    channelId: String(feed["yt:channelId"] ?? ""),
    channelTitle: decodeHtmlEntities(String(feed.author?.name ?? feed.title ?? "")),
    videos,
  };
  playlistFeedCache.set(cacheKey, { at: Date.now(), data });
  return data;
}

function collectPlaylistVideos(data: any, out: PlaylistVideo[], seen: Set<string>) {
  for (const renderer of deepCollect(data, "playlistVideoRenderer")) {
    const videoId = renderer?.videoId;
    if (!videoId || seen.has(videoId)) continue;
    seen.add(videoId);
    const bylineRun = renderer?.shortBylineText?.runs?.[0] ?? renderer?.longBylineText?.runs?.[0];
    const rawIndex = renderer?.index?.simpleText ?? String(out.length + 1);
    out.push({
      videoId,
      title: decodeHtmlEntities(renderer?.title?.runs?.[0]?.text ?? renderer?.title?.simpleText ?? ""),
      thumbnail: renderer?.thumbnail?.thumbnails?.at(-1)?.url ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      channelTitle: decodeHtmlEntities(bylineRun?.text ?? ""),
      channelId: bylineRun?.navigationEndpoint?.browseEndpoint?.browseId ?? "",
      duration: renderer?.lengthText?.simpleText ?? "",
      index: Number.parseInt(String(rawIndex).replace(/\D/g, ""), 10) || out.length,
    });
  }
  // Current playlist markup. YouTube migrated the first page (normally 100
  // entries) from playlistVideoRenderer to lockupViewModel.
  for (const vm of deepCollect(data, "lockupViewModel")) {
    const video = playlistVideoFromLockup(vm, out.length + 1);
    if (!video || seen.has(video.videoId)) continue;
    seen.add(video.videoId);
    out.push(video);
  }
}

export function playlistVideoFromLockup(vm: any, fallbackIndex: number): PlaylistVideo | null {
  if (!vm?.contentId || vm?.contentType !== "LOCKUP_CONTENT_TYPE_VIDEO") return null;
  const metadata = vm?.metadata?.lockupMetadataViewModel;
  const rows = metadata?.metadata?.contentMetadataViewModel?.metadataRows ?? [];
  const channelText = rows?.[0]?.metadataParts?.[0]?.text;
  const channelCommand = channelText?.commandRuns?.[0]?.onTap?.innertubeCommand;
  const imageChannelCommand = metadata?.image?.decoratedAvatarViewModel?.rendererContext?.commandContext?.onTap?.innertubeCommand;
  const watchEndpoint = vm?.rendererContext?.commandContext?.onTap?.innertubeCommand?.watchEndpoint;
  const badges = deepCollect(vm?.contentImage, "thumbnailBadgeViewModel")
    .map((badge: any) => String(badge?.text ?? ""));
  const duration = badges.find((text: string) => /^\d+(?::\d+)+$/.test(text)) ?? "";
  const sourceGroups = deepCollect(vm?.contentImage, "sources");
  const thumbnailSources = sourceGroups.find((sources: any) => Array.isArray(sources) && sources.some((source) => source?.url)) ?? [];
  return {
    videoId: vm.contentId,
    title: decodeHtmlEntities(metadata?.title?.content ?? ""),
    thumbnail: thumbnailSources.at(-1)?.url ?? `https://i.ytimg.com/vi/${vm.contentId}/hqdefault.jpg`,
    channelTitle: decodeHtmlEntities(channelText?.content ?? ""),
    channelId: channelCommand?.browseEndpoint?.browseId ?? imageChannelCommand?.browseEndpoint?.browseId ?? "",
    duration,
    index: Number.isFinite(watchEndpoint?.index) ? Number(watchEndpoint.index) + 1 : fallbackIndex,
  };
}

export async function fetchPlaylistSnapshot(playlistId: string, force = false, userId?: number): Promise<{ videos: PlaylistVideo[]; complete: boolean }> {
  const language = resolveYouTubeLanguage(userId);
  const cacheKey = `${language.cacheKey}:${playlistId}`;
  const cached = playlistVideosCache.get(cacheKey);
  if (!force && cached && Date.now() - cached.at < ABOUT_TTL) return { videos: cached.videos, complete: cached.complete };

  const url = `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`;
  const res = await youtubeFetch(url, { headers: youtubeRequestHeaders(userId, language) });
  const html = await readYouTubeResponseWithCookies(res, "playlist page fetch failed", language.userId, url);
  const data = extractInitialData(html);
  const videos: PlaylistVideo[] = [];
  const seen = new Set<string>();
  collectPlaylistVideos(data, videos, seen);
  const config = innertubeBrowseConfig(html);
  let token = playlistContinuationToken(data);
  let complete = true;
  for (let page = 0; config && token && page < MAX_BROWSE_CONTINUATION_PAGES; page++) {
    const previousToken = token;
    try {
      const continuation = await fetchBrowseContinuation(token, config, language);
      collectPlaylistVideos(continuation, videos, seen);
      token = playlistContinuationToken(continuation);
      if (token === previousToken) { complete = false; break; }
    } catch (error) {
      if (isYouTubeRateLimitError(error)) throw error;
      complete = false;
      break;
    }
  }
  if (token) complete = false;

  if (videos.length === 0) {
    const feed = await fetchPlaylistFeed(playlistId, force, userId);
    const fallback = feed.videos.map((video, index) => ({
      videoId: video.videoId,
      title: video.title,
      thumbnail: video.thumbnail,
      channelTitle: video.channelTitle || feed.channelTitle,
      channelId: video.channelId || feed.channelId,
      duration: "",
      index,
    }));
    playlistVideosCache.set(cacheKey, { at: Date.now(), videos: fallback, complete: false });
    return { videos: fallback, complete: false };
  }
  playlistVideosCache.set(cacheKey, { at: Date.now(), videos, complete });
  return { videos, complete };
}

/** Complete playlist videos shaped for the watch page and playlist library. */
export async function fetchPlaylistVideos(playlistId: string, userId?: number): Promise<PlaylistVideo[]> {
  return (await fetchPlaylistSnapshot(playlistId, false, userId)).videos;
}

export interface ScrapedVideo {
  videoId: string;
  title: string;
  thumbnail: string;
  duration: string;
  viewCount: number | null;
  publishedAt: string | null;
  publishedAtApproximate: boolean;
  membersOnly: boolean;
  isStream?: boolean;
  isLive?: boolean;
}

export function hasMembersOnlyBadge(node: any): boolean {
  return deepCollect(node, "badgeViewModel").some((badge: any) =>
    badge?.badgeStyle === "BADGE_MEMBERS_ONLY" || badge?.iconName === "SPONSORSHIP_STAR"
  ) || deepCollect(node, "metadataBadgeRenderer").some((badge: any) =>
    badge?.style === "BADGE_STYLE_TYPE_MEMBERS_ONLY"
  );
}

export function hasLiveBadge(node: any): boolean {
  return deepCollect(node, "thumbnailBadgeViewModel").some((badge: any) =>
    badge?.badgeStyle === "THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE"
    || badge?.icon?.sources?.some((source: any) => source?.clientResource?.imageName === "LIVE")
    || badge?.text === "LIVE"
  ) || deepCollect(node, "metadataBadgeRenderer").some((badge: any) =>
    badge?.style === "BADGE_STYLE_TYPE_LIVE_NOW"
  ) || deepCollect(node, "thumbnailOverlayTimeStatusRenderer").some((badge: any) =>
    badge?.style === "LIVE"
  );
}

function relativePublishedFromNode(node: any): string | null {
  for (const parts of deepCollect(node, "metadataParts")) {
    for (const part of Array.isArray(parts) ? parts : []) {
      for (const text of textFromMetadataPart(part)) {
        const parsed = parsePublishedTimeText(text);
        if (parsed) return relativePublishedAt(parsed);
      }
    }
  }
  const legacy = node?.publishedTimeText?.simpleText
    ?? node?.publishedTimeText?.runs?.map((part: any) => part.text).join("");
  const parsed = parsePublishedTimeText(legacy);
  return parsed ? relativePublishedAt(parsed) : null;
}

function collectChannelTabVideos(data: any, out: ScrapedVideo[], seen: Set<string>) {
  for (const r of deepCollect(data, "videoRenderer")) {
    if (!r?.videoId || seen.has(r.videoId)) continue;
    seen.add(r.videoId);
    const viewStr =
      r?.viewCountText?.simpleText ?? r?.viewCountText?.runs?.[0]?.text ?? "";
    out.push({
      videoId: r.videoId,
      title: decodeHtmlEntities(r.title?.runs?.[0]?.text ?? r.title?.simpleText ?? ""),
      thumbnail:
        r.thumbnail?.thumbnails?.at(-1)?.url ??
        `https://i.ytimg.com/vi/${r.videoId}/hqdefault.jpg`,
      duration: r.lengthText?.simpleText ?? "",
      viewCount: viewStr ? parseAbbreviatedCount(viewStr) : null,
      publishedAt: relativePublishedFromNode(r),
      publishedAtApproximate: true,
      membersOnly: hasMembersOnlyBadge(r),
      isLive: hasLiveBadge(r),
    });
  }

  // Current YouTube channel pages use richItemRenderer / lockupViewModel
  // cards instead of videoRenderer. This is notably used by /streams, so
  // without it completed streams are silently skipped.
  for (const vm of deepCollect(data, "lockupViewModel")) {
    const contentId = vm?.contentType === "LOCKUP_CONTENT_TYPE_VIDEO" ? vm?.contentId : null;
    const videoId = contentId ?? deepCollect(vm, "watchEndpoint")[0]?.videoId;
    if (!videoId || seen.has(videoId)) continue;
    const title = vm?.metadata?.lockupMetadataViewModel?.title?.content;
    if (!title) continue;
    seen.add(videoId);
    const badges = deepCollect(vm, "thumbnailBadgeViewModel")
      .map((badge: any) => badge?.text)
      .filter((text: any): text is string => typeof text === "string");
    out.push({
      videoId,
      title: decodeHtmlEntities(title),
      thumbnail:
        vm?.contentImage?.thumbnailViewModel?.image?.sources?.at(-1)?.url ??
        `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      duration: badges.find((text) => /^\d{1,2}:\d{2}(?::\d{2})?$/.test(text)) ?? "",
      viewCount: null,
      publishedAt: relativePublishedFromNode(vm),
      publishedAtApproximate: true,
      membersOnly: hasMembersOnlyBadge(vm),
      isLive: hasLiveBadge(vm),
    });
  }
}

/** Scrape a channel tab for uploads or completed livestreams. Full-history
 * pagination is opt-in because the lightweight streams lookup also runs as
 * part of frequent live-status refreshes. */
async function fetchChannelTabVideos(
  channelId: string,
  tab: "videos" | "streams",
  userId?: number,
  fullHistory = false,
): Promise<ScrapedVideo[]> {
  const language = resolveYouTubeLanguage(userId);
  const url = `https://www.youtube.com/channel/${channelId}/${tab}`;
  const res = await youtubeFetch(url, { headers: youtubeRequestHeaders(userId, language) });
  const html = await readYouTubeResponseWithCookies(res, `channel ${tab} request failed`, language.userId, url);
  const data = extractInitialData(html);
  if (!data) throw new Error(`channel ${tab} data missing`);
  const out: ScrapedVideo[] = [];
  const seen = new Set<string>();
  collectChannelTabVideos(data, out, seen);
  if (!fullHistory) return out;

  const config = innertubeBrowseConfig(html);
  let token = playlistContinuationToken(data);
  if (token && !config) throw new Error(`channel ${tab} continuation configuration missing`);
  const requestedTokens = new Set<string>();
  // Page one already succeeded: a later failure, a loop, or the page cap keeps
  // what was collected. Only rate limits and refusals must surface so the
  // caller backs off instead of hammering YouTube.
  for (let page = 0; config && token && page < MAX_BROWSE_CONTINUATION_PAGES; page++) {
    if (requestedTokens.has(token)) break;
    requestedTokens.add(token);
    try {
      const continuation = await fetchBrowseContinuation(token, config, language);
      collectChannelTabVideos(continuation, out, seen);
      token = playlistContinuationToken(continuation);
    } catch (error) {
      if (isYouTubeRateLimitError(error) || isYouTubeRefusalError(error)) throw error;
      log.warn("channel.history_truncated", { channelId, tab, page, collected: out.length, error: error instanceof Error ? error.message : String(error) });
      break;
    }
  }
  return out;
}

/** Scrape the first page of the channel's ordinary uploads tab. */
export async function fetchChannelVideos(channelId: string, userId?: number): Promise<ScrapedVideo[]> {
  return fetchChannelTabVideos(channelId, "videos", userId);
}

/** Scrape the complete ordinary upload history for a full channel sync. */
export async function fetchAllChannelVideos(channelId: string, userId?: number): Promise<ScrapedVideo[]> {
  return fetchChannelTabVideos(channelId, "videos", userId, true);
}

/** Scrape the first page of current and archived livestreams. */
export async function fetchChannelStreams(channelId: string, userId?: number): Promise<ScrapedVideo[]> {
  return (await fetchChannelTabVideos(channelId, "streams", userId)).map((video) => ({ ...video, isStream: true }));
}

/** Scrape the complete livestream history for a full channel sync. */
export async function fetchAllChannelStreams(channelId: string, userId?: number): Promise<ScrapedVideo[]> {
  return (await fetchChannelTabVideos(channelId, "streams", userId, true)).map((video) => ({ ...video, isStream: true }));
}

export interface SearchResult {
  videoId: string;
  title: string;
  thumbnail: string;
  duration: string;
  channelId: string;
  channelTitle: string;
  channelAvatar: string | null;
  viewCount: number | null;
  published: PublishedAgo | null;
}

export interface ChannelSearchResult {
  channelId: string;
  title: string;
  thumbnail: string;
  handle: string;
  subscriberCount: string;
  videoCount: string;
}

export { parsePublishedTimeText, type PublishedAgo };

export function relativePublishedAt(published: PublishedAgo, now = new Date()): string {
  const date = new Date(now);
  const value = Math.max(0, published.value);
  if (published.unit === "year") date.setUTCFullYear(date.getUTCFullYear() - value);
  else if (published.unit === "month") date.setUTCMonth(date.getUTCMonth() - value);
  else {
    const seconds = value * ({ second: 1, minute: 60, hour: 3600, day: 86400, week: 604800 } as const)[published.unit];
    date.setTime(date.getTime() - seconds * 1000);
  }
  return date.toISOString();
}

export const {
  collectSearchVideos,
  searchChannelFromLockup,
  searchVideoFromLockup,
  searchYouTube,
} = createYoutubeSearch({
  requestHeaders: youtubeRequestHeaders,
  resolveCacheKey: (userId) => resolveYouTubeLanguage(userId).cacheKey,
  cleanSubscriberCount,
  deepCollect,
  extractInitialData,
  isSubscriberText,
  isVideoCountText,
  isViewCountText,
  parsePublishedTimeText,
});

export interface VideoInfo {
  videoId: string;
  title: string;
  /** Uploader's own title, independent of YouTube's localized page heading. */
  uploaderTitle: string;
  channelId: string;
  channelTitle: string;
  description: string;
  thumbnail: string;
  viewCount: number | null;
  publishedAt: string | null;
  duration: string | null;
  liveStatus: "none" | "live" | "upcoming" | "was_live";
  /** Whether YouTube explicitly permits the iframe player; null means unknown. */
  embeddable: boolean | null;
}

export interface VideoCreatorInfo {
  channelId: string;
  title: string;
  avatar: string;
  handle: string;
  isOwner: boolean;
}

/** Parse YouTube's native multi-creator attribution dialog. This deliberately
 * ignores @mentions in descriptions: only channels explicitly attached by
 * YouTube count as collaborators. */
export function parseVideoCreatorsFromInitialData(data: any, ownerChannelId: string): VideoCreatorInfo[] {
  // `attributedTitle` and the dialog command are siblings in some watch-page
  // payloads and nested in others. Scan dialogs directly instead of depending
  // on that unstable wrapper shape.
  const dialogs = [
    ...deepCollect(data, "dialogViewModel"),
    ...deepCollect(data, "showDialogViewModel"),
  ];
  for (const dialog of dialogs) {
    const items = dialog?.customContent?.listViewModel?.listItems;
    if (!Array.isArray(items) || items.length < 2) continue;

    const creators: VideoCreatorInfo[] = [];
    const seen = new Set<string>();
    for (const item of items) {
      const model = item?.listItemViewModel;
      const title = model?.title?.content;
      const channelId = deepCollect(model?.title, "browseEndpoint")[0]?.browseId
        ?? deepCollect(model?.leadingAccessory, "browseEndpoint")[0]?.browseId;
      if (typeof channelId !== "string" || !channelId.startsWith("UC") || seen.has(channelId) || typeof title !== "string" || !title) continue;
      seen.add(channelId);
      const sources = deepCollect(model?.leadingAccessory, "sources")
        .flat()
        .filter((source: any) => typeof source?.url === "string");
      const subtitle = typeof model?.subtitle?.content === "string" ? model.subtitle.content : "";
      const handleMatch = subtitle.match(/@([\p{L}\p{N}._-]+)/u);
      creators.push({
        channelId,
        title: decodeHtmlEntities(title),
        avatar: sources.at(-1)?.url ?? "",
        handle: handleMatch ? `@${handleMatch[1]}` : "",
        isOwner: channelId === ownerChannelId,
      });
    }
    if (creators.length > 1 && (!ownerChannelId || creators.some((creator) => creator.isOwner))) {
      if (!ownerChannelId) creators[0].isOwner = true;
      return creators;
    }
  }
  return [];
}

export function parseVideoCreatorsFromHtml(html: string): VideoCreatorInfo[] {
  const player = extractVariable(html, "ytInitialPlayerResponse");
  const ownerChannelId = player?.videoDetails?.channelId
    ?? player?.microformat?.playerMicroformatRenderer?.externalChannelId
    ?? "";
  return parseVideoCreatorsFromInitialData(extractInitialData(html), ownerChannelId);
}

export async function fetchVideoCreators(videoId: string, userId?: number): Promise<VideoCreatorInfo[]> {
  const url = `https://www.youtube.com/watch?v=${videoId}`;
  const res = await youtubeFetch(url, { headers: youtubeRequestHeaders(userId) });
  return parseVideoCreatorsFromHtml(await readYouTubeResponseWithCookies(res, "YouTube creators fetch failed", userId, url));
}

const VIDEO_INFO_TTL = 10 * 60_000;
const videoInfoCache = new AsyncTtlCache<VideoInfo>({ ttlMs: VIDEO_INFO_TTL });

function videoInfoFromPlayerResponse(videoId: string, pr: any): VideoInfo {
  const vd = pr?.videoDetails;
  if (!vd?.videoId) {
    // Surface why YouTube withheld the video: a stripped player response with
    // playabilityStatus LOGIN_REQUIRED + "confirm you're not a bot" means the
    // server's egress IP is bot-flagged (VPN/WARP/datacenter), not a bug here.
    const ps = pr?.playabilityStatus;
    const renderer = ps?.errorScreen?.playerErrorMessageRenderer;
    const reason = ps?.reason
      ?? renderer?.reason?.simpleText
      ?? renderer?.reason?.runs?.map((part: any) => part?.text ?? "").join("")
      ?? renderer?.subreason?.simpleText
      ?? renderer?.subreason?.runs?.map((part: any) => part?.text ?? "").join("");
    const detail = pr == null
      ? "no player response"
      : [ps?.status, reason].filter(Boolean).join(": ") || "no playabilityStatus";
    if (/\bprivate video\b/i.test(detail)) throw new PrivateVideoError(detail);
    if (isDeletedVideoError(new Error(detail))) throw new DeletedVideoError(detail);
    throw new Error(`videoDetails missing (${detail})`);
  }

  const mf = pr?.microformat?.playerMicroformatRenderer;
  const lengthSec = parseInt(vd.lengthSeconds ?? "", 10);
  const duration = Number.isFinite(lengthSec) && lengthSec > 0
    ? `${Math.floor(lengthSec / 60)}:${String(lengthSec % 60).padStart(2, "0")}`
    : null;
  const scheduledStart = pr?.playabilityStatus?.liveStreamability?.liveStreamabilityRenderer
    ?.offlineSlate?.liveStreamOfflineSlateRenderer?.scheduledStartTime;
  const liveStatus: VideoInfo["liveStatus"] = vd.isLive === true
    ? "live"
    : scheduledStart || pr?.playabilityStatus?.status === "LIVE_STREAM_OFFLINE"
      ? "upcoming"
      : vd.isLiveContent === true
        ? "was_live"
        : "none";

  return {
    videoId: vd.videoId,
    title: decodeHtmlEntities(vd.title ?? ""),
    uploaderTitle: decodeHtmlEntities(vd.title ?? ""),
    channelId: vd.channelId ?? mf?.externalChannelId ?? "",
    channelTitle: decodeHtmlEntities(vd.author ?? mf?.ownerChannelName ?? ""),
    description: vd.shortDescription ?? "",
    thumbnail: vd.thumbnail?.thumbnails?.at(-1)?.url
      ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    viewCount: parseInt(vd.viewCount ?? "", 10) || null,
    publishedAt: mf?.publishDate ?? null,
    duration,
    liveStatus,
    embeddable: typeof pr?.playabilityStatus?.playableInEmbed === "boolean"
      ? pr.playabilityStatus.playableInEmbed : null,
  };
}

/** The watch heading follows the requested language; videoDetails.title does not. */
export function titleFromWatchInitialData(data: unknown): string | null {
  const heading = deepCollect(data, "videoPrimaryInfoRenderer")[0]?.title;
  const text = heading?.simpleText ?? heading?.runs?.map((run: { text?: unknown }) => typeof run?.text === "string" ? run.text : "").join("");
  return typeof text === "string" && text.trim() ? decodeHtmlEntities(text.trim()) : null;
}

async function fetchVideoInfoFromInnerTube(videoId: string): Promise<VideoInfo> {
  const data = await trackYouTubeCall("api", () => _yt.player({ videoId }), isYouTubeRefusalError);
  return videoInfoFromPlayerResponse(videoId, data);
}

async function fetchVideoInfoFromEmbed(videoId: string, userId?: number): Promise<VideoInfo> {
  const res = await youtubeFetch(`https://www.youtube.com/embed/${videoId}`, { headers: youtubeRequestHeaders(userId, undefined, false) });
  if (!res.ok) throw new Error(`YouTube embed fetch failed (${res.status})`);
  const pr = extractVariable(await res.text(), "ytInitialPlayerResponse");
  return videoInfoFromPlayerResponse(videoId, pr);
}

export interface FetchVideoInfoOptions {
  force?: boolean;
  userId?: number;
  cookieFallbackBudget?: MetadataCookieFallbackBudget;
}

async function fetchVideoInfoAnonymously(videoId: string, userId?: number): Promise<VideoInfo> {
  let result: VideoInfo;
  try {
    youtubeRefusalGate.enter();
    const url = `https://www.youtube.com/watch?v=${videoId}`;
    // Keep the fast public path anonymous. A configured profile jar is used
    // only by the explicit yt-dlp retry after an address refusal.
    const res = await youtubeFetch(url, { headers: youtubeRequestHeaders(userId, undefined, false) });
    if (!res.ok) throw new Error(`YouTube fetch failed (${res.status})`);
    const html = await res.text();
    const pr = extractVariable(html, "ytInitialPlayerResponse");
    result = videoInfoFromPlayerResponse(videoId, pr);
    result.title = titleFromWatchInitialData(extractInitialData(html)) ?? result.title;
  } catch (htmlError) {
    // Once the gate is active, do not spend two more anonymous requests. The
    // first refusal in a cycle is different: preserve the normal three-source
    // diagnosis before deciding whether cookie fallback is appropriate.
    if (htmlError instanceof YouTubeRefusalError) throw htmlError;
    try {
      result = await fetchVideoInfoFromInnerTube(videoId);
    } catch (innerTubeError) {
      try {
        result = await fetchVideoInfoFromEmbed(videoId, userId);
      } catch (embedError) {
        const errors = [htmlError, innerTubeError, embedError];
        const availabilityFailure = firstAvailabilityFailure(errors);
        if (availabilityFailure) {
          youtubeRefusalGate.answered();
          throw availabilityFailure;
        }
        const primary = htmlError instanceof Error ? htmlError.message : String(htmlError);
        const fallback = innerTubeError instanceof Error ? innerTubeError.message : String(innerTubeError);
        const embed = embedError instanceof Error ? embedError.message : String(embedError);
        const aggregate = new Error(`video info failed: html=${primary}; innertube=${fallback}; embed=${embed}`);
        if (errors.some(isYouTubeRefusalError)) {
          youtubeRefusalGate.refused(aggregate);
          throw aggregate;
        }
        youtubeRefusalGate.releaseProbe();
        throw aggregate;
      }
    }
  }
  youtubeRefusalGate.answered();
  return result;
}

export async function fetchVideoInfo(videoId: string, options: FetchVideoInfoOptions = {}): Promise<VideoInfo> {
  const cacheKey = `${resolveYouTubeLanguage(options.userId).cacheKey}:${videoId}`;
  return videoInfoCache.run(cacheKey, async () => {
    try {
      return await fetchVideoInfoAnonymously(videoId, options.userId);
    } catch (error) {
      if (!isYouTubeRefusalError(error)) throw error;
      return await retryVideoInfoWithCookies(videoId, error, {
        userId: options.userId,
        budget: options.cookieFallbackBudget,
      });
    }
  }, options.force);
}

/** Fetch only the exact publish date without requiring a playable video. */
export async function fetchVideoPublishedAt(videoId: string, userId?: number): Promise<string | null> {
  const url = `https://www.youtube.com/watch?v=${videoId}`;
  const res = await youtubeFetch(url, { headers: youtubeRequestHeaders(userId) });
  let html: string;
  try {
    html = await readYouTubeResponseWithCookies(res, "YouTube publication date fetch failed", userId, url);
  } catch (error) {
    if (isYouTubeRateLimitError(error)) throw error;
    return null;
  }
  const playerDate = extractVariable(html, "ytInitialPlayerResponse")
    ?.microformat?.playerMicroformatRenderer?.publishDate;
  const raw = typeof playerDate === "string" ? playerDate
    : html.match(/"publishDate":"([^"]+)"/)?.[1]
      ?? html.match(/"uploadDate":"([^"]+)"/)?.[1]
      ?? html.match(/itemprop="datePublished" content="([^"]+)"/)?.[1];
  if (!raw || !/^\d{4}-\d{2}-\d{2}/.test(raw)) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export interface VideoChapter {
  title: string;
  /** Start offset in whole seconds. */
  start: number;
}

const chaptersCache = new Map<string, { at: number; data: VideoChapter[] }>();
const CHAPTERS_TTL = 60 * 60_000;

/**
 * Scrape a video's chapter list from the watch page (same source as durations).
 * Chapters live in `ytInitialData` under `chapterRenderer` — YouTube derives
 * them from description timestamps or creator-defined markers. Returns an empty
 * list when the video has no chapters. No YouTube API involved.
 */
export async function fetchVideoChapters(videoId: string, userId?: number): Promise<VideoChapter[]> {
  const cacheKey = `${resolveYouTubeLanguage(userId).cacheKey}:${videoId}`;
  const cached = chaptersCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CHAPTERS_TTL) return cached.data;

  const url = `https://www.youtube.com/watch?v=${videoId}`;
  const res = await youtubeFetch(url, { headers: youtubeRequestHeaders(userId) });
  const html = await readYouTubeBodyWithCookies(res, userId, url);
  if (!res.ok) return [];
  const data = extractInitialData(html);
  const out: VideoChapter[] = [];
  const seen = new Set<number>();
  for (const ch of deepCollect(data, "chapterRenderer")) {
    const title = ch?.title?.simpleText;
    const start = Math.floor(Number(ch?.timeRangeStartMillis) / 1000);
    if (typeof title !== "string" || !title || !Number.isFinite(start) || seen.has(start)) continue;
    seen.add(start);
    out.push({ title, start });
  }
  out.sort((a, b) => a.start - b.start);
  chaptersCache.set(cacheKey, { at: Date.now(), data: out });
  return out;
}

/**
 * Detect whether a video is a YouTube Short. /shorts/<id> responds 200 for
 * Shorts and redirects (303) to /watch for regular videos.
 */
export async function classifyIsShort(
  videoId: string,
  title: string,
  fetchImpl: typeof fetch = youtubeFetch as typeof fetch,
  duration?: string | null,
): Promise<boolean | null> {
  const local = inferIsShortFromMetadata(title, duration);
  if (local !== null) return local;
  youtubeRefusalGate.enter();
  try {
    const res = await fetchImpl(`https://www.youtube.com/shorts/${videoId}`, {
      method: "HEAD",
      redirect: "manual",
      headers: youtubeRequestHeaders(),
    });
    refreshYouTubeResponseCookies(res, undefined, `https://www.youtube.com/shorts/${videoId}`);
    if (res.status === 429) throw youtubeRefusalGate.refused(new Error("YouTube shorts fetch failed (429)"));
    if (res.status === 200) {
      const availability = await fetchVideoOEmbedAvailability(videoId, fetchImpl);
      youtubeRefusalGate.answered();
      return availability === "available" ? true : null;
    }
    const location = res.headers.get("location") ?? "";
    if (res.status >= 300 && res.status < 400 && /\/watch(?:\?|$)/i.test(location)) {
      youtubeRefusalGate.answered();
      return false;
    }
    youtubeRefusalGate.answered();
    return null;
  } catch (error) {
    if (error instanceof Error && error.name === "YouTubeRefusalError") throw error;
    youtubeRefusalGate.releaseProbe();
    return null;
  }
}

/** Parse an OPML export (e.g. from NewPipe/FreeTube) into channel IDs. */
export function parseOpml(content: string): { channelId: string; title: string }[] {
  const doc = xml.parse(content);
  const result: { channelId: string; title: string }[] = [];
  const walk = (node: any) => {
    for (const outline of asArray<any>(node?.outline)) {
      const xmlUrl: string = outline["@_xmlUrl"] ?? "";
      const m = xmlUrl.match(/channel_id=(UC[\w-]{22})/);
      if (m) result.push({ channelId: m[1], title: decodeHtmlEntities(outline["@_title"] ?? outline["@_text"] ?? "") });
      walk(outline);
    }
  };
  walk(doc?.opml?.body ?? {});
  return result;
}

/** Parse a Google Takeout subscriptions.csv (Channel Id, Channel Url, Channel Title). */
export function parseTakeoutCsv(content: string): { channelId: string; title: string }[] {
  const lines = content.split(/\r?\n/).filter((l) => l.trim());
  const result: { channelId: string; title: string }[] = [];
  for (const line of lines) {
    const m = line.match(/(UC[\w-]{22})/);
    if (!m) continue;
    // Title is the last CSV column; tolerate commas elsewhere.
    const cols = line.split(",");
    result.push({ channelId: m[1], title: decodeHtmlEntities(cols.length >= 3 ? cols.slice(2).join(",").trim() : "") });
  }
  return result;
}
