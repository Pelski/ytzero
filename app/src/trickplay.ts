import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join } from "node:path";
import { log } from "./logger";

/** Seek-preview ("trickplay") sprite sheets, stored beside the video as machine-local cache. */
export interface TrickplayIndex {
  /** Seconds between two thumbnails. */
  interval: number;
  /** Size of one thumbnail in pixels. */
  width: number;
  height: number;
  /** Thumbnails per sheet row/column. */
  columns: number;
  rows: number;
  /** Total thumbnails across all sheets. */
  count: number;
  /** Number of sheet images (`<base>.trickplay-NNN.jpg`). */
  sheets: number;
}

const THUMB_WIDTH = 160;
const COLUMNS = 10;
const ROWS = 10;
const TARGET_INTERVAL = 10;
const MIN_INTERVAL = 2;
const MAX_FRAMES = 300;

export function trickplayBase(videoPath: string): string {
  const ext = extname(videoPath);
  return ext ? videoPath.slice(0, -ext.length) : videoPath;
}

export function trickplayIndexPath(videoPath: string): string {
  return `${trickplayBase(videoPath)}.trickplay.json`;
}

export function trickplaySheetPath(videoPath: string, n: number): string {
  return `${trickplayBase(videoPath)}.trickplay-${String(n).padStart(3, "0")}.jpg`;
}

function validIndex(value: unknown): value is TrickplayIndex {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return ["interval", "width", "height", "columns", "rows", "count", "sheets"].every((k) => Number.isInteger(v[k]) && (v[k] as number) > 0);
}

/** The stored index, or null when absent or unreadable. */
export function readTrickplayIndex(videoPath: string): TrickplayIndex | null {
  try {
    const parsed = JSON.parse(readFileSync(trickplayIndexPath(videoPath), "utf8"));
    return validIndex(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Frame interval for a clip: the configured interval, widened so a long video never needs more than 300 frames. */
export function trickplayInterval(durationSeconds: number, baseInterval = TARGET_INTERVAL): number {
  return Math.max(MIN_INTERVAL, baseInterval, Math.ceil(durationSeconds / MAX_FRAMES));
}

/** ffmpeg yields the CPU to everything else (`nice` is part of the container's base system). */
const lowPriority = Bun.which("nice") ? ["nice", "-n", "19"] : [];

/** A file whose single frame takes longer than this (no seek index, broken stream) is not worth a pinned core. */
const FRAME_TIMEOUT_MS = 30_000;
/** Previews prepared because someone opened a video stop once nobody has asked for them for this long. */
export const VIEWER_GRACE_MS = 30_000;

async function run(cmd: string[], timeout: number): Promise<{ code: number; out: string; timedOut: boolean }> {
  const child = Bun.spawn(cmd, { stdout: "pipe", stderr: "ignore", timeout, killSignal: "SIGKILL" });
  const [out, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  return { code, out, timedOut: child.signalCode === "SIGKILL" };
}

/** What a viewer's request for previews starts. */
export type TrickplayRequest = "preparing" | "unavailable";

interface TrickplayJob {
  promise: Promise<TrickplayIndex | null>;
  /** Started after a download (runs to the end) rather than by someone opening the video. */
  background: boolean;
  /** Last time a viewer asked for this video's previews. */
  seenAt: number;
}

export interface TrickplayOptions {
  ffmpeg?: string;
  ffprobe?: string;
  now?: () => number;
  frameTimeoutMs?: number;
}

export function createTrickplay({
  ffmpeg = process.env.FFMPEG_PATH ?? "ffmpeg",
  ffprobe = process.env.FFPROBE_PATH ?? "ffprobe",
  now = Date.now,
  frameTimeoutMs = FRAME_TIMEOUT_MS,
}: TrickplayOptions = {}) {
  const jobs = new Map<string, TrickplayJob>();
  /** videoPath -> mtime of the file we already failed on, so a request loop cannot respawn ffmpeg. */
  const failed = new Map<string, number>();
  let tail: Promise<unknown> = Promise.resolve();

  const viewerLeft = (job: TrickplayJob) => !job.background && now() - job.seenAt > VIEWER_GRACE_MS;

  /** The sheets, null when the video can't have previews, or "paused" when the viewer left part-way. */
  async function build(videoPath: string, mtimeMs: number, baseInterval: number, keepGoing: () => boolean): Promise<TrickplayIndex | null | "paused"> {
    const probe = await run([ffprobe, "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration", "-of", "json", videoPath], frameTimeoutMs);
    if (probe.code !== 0) return null;
    let info: { streams?: { width?: number; height?: number }[]; format?: { duration?: string } };
    try { info = JSON.parse(probe.out); } catch { return null; }
    const stream = info.streams?.[0];
    const duration = Number(info.format?.duration);
    if (!stream?.width || !stream.height || !Number.isFinite(duration) || duration <= 0) return null;

    const interval = trickplayInterval(duration, baseInterval);
    const height = Math.max(2, Math.round((THUMB_WIDTH * stream.height) / stream.width / 2) * 2);
    const expectedCount = Math.max(1, Math.ceil(duration / interval));
    const base = trickplayBase(videoPath);
    const tmpPattern = `${base}.trickplay-tmp-%03d.jpg`;
    const tmpSheet = (n: number) => `${base}.trickplay-tmp-${String(n).padStart(3, "0")}.jpg`;
    // Frames survive a pause, so reopening the video continues where the last viewer left off.
    const key = new Bun.CryptoHasher("sha256").update(`${videoPath}\0${mtimeMs}\0${interval}\0${height}`).digest("hex").slice(0, 24);
    const frames = join(tmpdir(), `ytzero-trickplay-${key}`);
    mkdirSync(frames, { recursive: true });
    const frame = (n: number) => join(frames, `${String(n).padStart(4, "0")}.jpg`);
    const discard = () => {
      for (let n = 0; existsSync(tmpSheet(n)); n++) { try { unlinkSync(tmpSheet(n)); } catch {} }
      rmSync(frames, { recursive: true, force: true });
    };

    // One short ffmpeg per thumbnail: jump to the nearest keyframe before the
    // moment and decode only that frame. Decoding the whole video instead keeps
    // a small server busy for minutes; this costs the same per thumbnail
    // whatever the video's length.
    for (let n = 0; n < expectedCount; n++) {
      if (existsSync(frame(n))) continue;
      if (!keepGoing()) return "paused";
      const at = Math.min(n * interval, Math.max(0, duration - 1));
      const partial = join(frames, `${String(n).padStart(4, "0")}.part.jpg`);
      const grab = await run([
        ...lowPriority, ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-threads", "1",
        "-skip_frame", "nokey", "-ss", String(at), "-noaccurate_seek", "-i", videoPath,
        "-an", "-sn", "-dn", "-frames:v", "1", "-vf", `scale=${THUMB_WIDTH}:${height}`, "-pix_fmt", "yuvj420p", "-q:v", "6", "-f", "image2", partial,
      ], frameTimeoutMs);
      if (grab.timedOut) { discard(); return null; }
      if (grab.code === 0 && existsSync(partial)) renameSync(partial, frame(n));
      // Past the last keyframe (or a broken spot) repeat the previous picture so tiles stay in step with time.
      else if (n === 0) { discard(); return null; }
      else copyFileSync(frame(n - 1), frame(n));
    }
    const encode = await run([
      ...lowPriority, ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-threads", "1",
      "-framerate", "1", "-i", join(frames, "%04d.jpg"),
      "-vf", `tile=${COLUMNS}x${ROWS}`, "-q:v", "6", "-f", "image2", "-start_number", "0", tmpPattern,
    ], frameTimeoutMs * 4);
    rmSync(frames, { recursive: true, force: true });
    if (encode.code !== 0) { discard(); return null; }

    let sheets = 0;
    while (existsSync(tmpSheet(sheets))) sheets++;
    if (sheets === 0) return null;
    try {
      for (let n = 0; n < sheets; n++) renameSync(tmpSheet(n), trickplaySheetPath(videoPath, n));
      const index: TrickplayIndex = { interval, width: THUMB_WIDTH, height, columns: COLUMNS, rows: ROWS, count: Math.min(expectedCount, sheets * COLUMNS * ROWS), sheets };
      const tmpIndex = `${trickplayIndexPath(videoPath)}.tmp`;
      writeFileSync(tmpIndex, JSON.stringify(index));
      renameSync(tmpIndex, trickplayIndexPath(videoPath));
      failed.delete(videoPath);
      return index;
    } catch {
      discard();
      return null;
    }
  }

  /**
   * Generate sheets for a video unless they exist. Runs one ffmpeg at a time and
   * concurrent callers share the same run. A "background" run (after a download)
   * goes to the end; a "viewer" run pauses once nobody has asked for the video's
   * previews for VIEWER_GRACE_MS and resumes from the same frames next time.
   * Failures only log a warning.
   */
  function ensure(videoPath: string, baseInterval = TARGET_INTERVAL, mode: "background" | "viewer" = "background"): Promise<TrickplayIndex | null> {
    const existing = readTrickplayIndex(videoPath);
    if (existing) return Promise.resolve(existing);
    const running = jobs.get(videoPath);
    if (running) {
      running.seenAt = now();
      if (mode === "background") running.background = true;
      return running.promise;
    }
    let mtimeMs: number;
    try { mtimeMs = statSync(videoPath).mtimeMs; } catch { return Promise.resolve(null); }
    if (failed.get(videoPath) === mtimeMs) return Promise.resolve(null);

    const job: TrickplayJob = { background: mode === "background", seenAt: now(), promise: Promise.resolve(null) };
    job.promise = tail.then(async () => {
      if (!existsSync(videoPath) || viewerLeft(job)) return null;
      try {
        const result = await build(videoPath, mtimeMs, baseInterval, () => !viewerLeft(job));
        if (result === "paused") {
          log.info("trickplay.paused", { file: basename(videoPath), reason: "viewer_left" });
          return null;
        }
        if (!result) {
          failed.set(videoPath, mtimeMs);
          log.warn("trickplay.failed", { file: basename(dirname(videoPath)) + "/" + basename(videoPath) });
        }
        return result;
      } catch (e) {
        failed.set(videoPath, mtimeMs);
        log.warn("trickplay.failed", { error: e instanceof Error ? e.message : String(e) });
        return null;
      }
    }).finally(() => { if (jobs.get(videoPath) === job) jobs.delete(videoPath); });
    tail = job.promise;
    jobs.set(videoPath, job);
    return job.promise;
  }

  /**
   * A viewer asked for previews that aren't ready: start or keep alive a viewer
   * run. "unavailable" when this file already failed (until it changes).
   */
  function request(videoPath: string, baseInterval = TARGET_INTERVAL): TrickplayRequest {
    let mtimeMs: number;
    try { mtimeMs = statSync(videoPath).mtimeMs; } catch { return "unavailable"; }
    if (failed.get(videoPath) === mtimeMs) return "unavailable";
    void ensure(videoPath, baseInterval, "viewer");
    return "preparing";
  }

  return { ensure, request, read: readTrickplayIndex };
}
