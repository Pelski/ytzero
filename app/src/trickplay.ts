import { existsSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, extname } from "node:path";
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

/** Frame interval for a clip: ~10s, never below 2s, never more than 300 frames. */
export function trickplayInterval(durationSeconds: number): number {
  return Math.max(MIN_INTERVAL, TARGET_INTERVAL, Math.ceil(durationSeconds / MAX_FRAMES));
}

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

  async function build(videoPath: string): Promise<TrickplayIndex | null> {
    const probe = await run([ffprobe, "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration", "-of", "json", videoPath]);
    if (probe.code !== 0) return null;
    let info: { streams?: { width?: number; height?: number }[]; format?: { duration?: string } };
    try { info = JSON.parse(probe.out); } catch { return null; }
    const stream = info.streams?.[0];
    const duration = Number(info.format?.duration);
    if (!stream?.width || !stream.height || !Number.isFinite(duration) || duration <= 0) return null;

    const interval = trickplayInterval(duration);
    const height = Math.max(2, Math.round((THUMB_WIDTH * stream.height) / stream.width / 2) * 2);
    const expectedCount = Math.max(1, Math.ceil(duration / interval));
    const base = trickplayBase(videoPath);
    const tmpPattern = `${base}.trickplay-tmp-%03d.jpg`;
    const tmpSheet = (n: number) => `${base}.trickplay-tmp-${String(n).padStart(3, "0")}.jpg`;
    const cleanup = () => { for (let n = 0; existsSync(tmpSheet(n)); n++) { try { unlinkSync(tmpSheet(n)); } catch {} } };

    const encode = await run([
      ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
      "-threads", "1", "-i", videoPath, "-an", "-sn", "-dn",
      "-vf", `fps=1/${interval},scale=${THUMB_WIDTH}:${height},tile=${COLUMNS}x${ROWS}`,
      "-filter_threads", "1", "-q:v", "6", "-f", "image2", "-start_number", "0", tmpPattern,
    ]);
    if (encode.code !== 0) { cleanup(); return null; }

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
  function ensure(videoPath: string): Promise<TrickplayIndex | null> {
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
        const index = await build(videoPath);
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
