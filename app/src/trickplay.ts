import { copyFileSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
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

async function run(cmd: string[]): Promise<{ code: number; out: string }> {
  const child = Bun.spawn(cmd, { stdout: "pipe", stderr: "ignore" });
  const [out, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  return { code, out };
}

export function createTrickplay(ffmpeg = process.env.FFMPEG_PATH ?? "ffmpeg", ffprobe = process.env.FFPROBE_PATH ?? "ffprobe") {
  const pending = new Map<string, Promise<TrickplayIndex | null>>();
  /** videoPath -> mtime of the file we already failed on, so a request loop cannot respawn ffmpeg. */
  const failed = new Map<string, number>();
  let tail: Promise<unknown> = Promise.resolve();

  async function build(videoPath: string, baseInterval: number): Promise<TrickplayIndex | null> {
    const probe = await run([ffprobe, "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration", "-of", "json", videoPath]);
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
    const frames = mkdtempSync(join(tmpdir(), "ytzero-trickplay-"));
    const frame = (n: number) => join(frames, `${String(n).padStart(4, "0")}.jpg`);
    const cleanup = () => {
      for (let n = 0; existsSync(tmpSheet(n)); n++) { try { unlinkSync(tmpSheet(n)); } catch {} }
      rmSync(frames, { recursive: true, force: true });
    };

    try {
      // One short ffmpeg per thumbnail: jump to the nearest keyframe before the
      // moment and decode only that frame. Decoding the whole video instead keeps
      // a small NAS busy for minutes; this costs the same few milliseconds per
      // thumbnail whatever the video's length, codec or resolution.
      for (let n = 0; n < expectedCount; n++) {
        const at = Math.min(n * interval, Math.max(0, duration - 1));
        const grab = await run([
          ...lowPriority, ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-threads", "1",
          "-skip_frame", "nokey", "-ss", String(at), "-noaccurate_seek", "-i", videoPath,
          "-an", "-sn", "-dn", "-frames:v", "1", "-vf", `scale=${THUMB_WIDTH}:${height}`, "-pix_fmt", "yuvj420p", "-q:v", "6", frame(n),
        ]);
        // Past the last keyframe (or a broken spot) repeat the previous picture so tiles stay in step with time.
        if (grab.code !== 0 || !existsSync(frame(n))) {
          if (n === 0) { cleanup(); return null; }
          copyFileSync(frame(n - 1), frame(n));
        }
      }
      const encode = await run([
        ...lowPriority, ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-threads", "1",
        "-framerate", "1", "-i", join(frames, "%04d.jpg"),
        "-vf", `tile=${COLUMNS}x${ROWS}`, "-q:v", "6", "-f", "image2", "-start_number", "0", tmpPattern,
      ]);
      if (encode.code !== 0) { cleanup(); return null; }
    } finally {
      rmSync(frames, { recursive: true, force: true });
    }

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
      cleanup();
      return null;
    }
  }

  /**
   * Generate sheets for a video unless they exist. Runs one ffmpeg at a time,
   * concurrent callers share the same run, and failures only log a warning.
   */
  function ensure(videoPath: string, baseInterval = TARGET_INTERVAL): Promise<TrickplayIndex | null> {
    const existing = readTrickplayIndex(videoPath);
    if (existing) return Promise.resolve(existing);
    const running = pending.get(videoPath);
    if (running) return running;
    let mtimeMs: number;
    try { mtimeMs = statSync(videoPath).mtimeMs; } catch { return Promise.resolve(null); }
    if (failed.get(videoPath) === mtimeMs) return Promise.resolve(null);

    const operation = tail.then(async () => {
      if (!existsSync(videoPath)) return null;
      try {
        const index = await build(videoPath, baseInterval);
        if (!index) {
          failed.set(videoPath, mtimeMs);
          log.warn("trickplay.failed", { file: basename(dirname(videoPath)) + "/" + basename(videoPath) });
        }
        return index;
      } catch (e) {
        failed.set(videoPath, mtimeMs);
        log.warn("trickplay.failed", { error: e instanceof Error ? e.message : String(e) });
        return null;
      }
    }).finally(() => pending.delete(videoPath));
    tail = operation;
    pending.set(videoPath, operation);
    return operation;
  }

  return { ensure, read: readTrickplayIndex };
}
