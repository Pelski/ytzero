import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DESIGN_WIDTH, resolveTvCanvas } from "./viewport";

test("an Apple television already offers the design canvas, and is left alone", () => {
  expect(resolveTvCanvas({ width: 1920, height: 1080 })).toEqual({ width: 1920, height: 1080, scale: 1, fontScale: 1 });
});

test("a television that reports half the design width gets the canvas back, shrunk onto it", () => {
  const canvas = resolveTvCanvas({ width: 960, height: 540 });
  expect(canvas).toEqual({ width: 1920, height: 1080, scale: 0.5, fontScale: 1 });
  expect(canvas.width * canvas.scale).toBe(960);
  expect(canvas.height * canvas.scale).toBe(540);
});

test("a screen wider than the design is given the extra room, not a magnified copy", () => {
  expect(resolveTvCanvas({ width: 2560, height: 1440 })).toMatchObject({ width: 2560, height: 1440, scale: 1 });
});

test("an unusual aspect ratio keeps its own shape", () => {
  expect(resolveTvCanvas({ width: 960, height: 600 })).toMatchObject({ width: 1920, height: 1200, scale: 0.5 });
});

test("a screen that has not been measured yet divides nothing by zero", () => {
  expect(resolveTvCanvas({ width: 0, height: 0 })).toMatchObject({ width: DESIGN_WIDTH, height: 1080, scale: 1 });
  expect(resolveTvCanvas({ width: Number.NaN, height: 540 })).toMatchObject({ scale: 1 });
});

test("the system text size preference is carried, not absorbed", () => {
  expect(resolveTvCanvas({ width: 960, height: 540, fontScale: 1.3 }).fontScale).toBe(1.3);
  expect(resolveTvCanvas({ width: 960, height: 540, fontScale: 0 }).fontScale).toBe(1);
});

function sourceFiles(directory: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(path));
    else if (/\.tsx?$/.test(entry.name) && !entry.name.includes(".test.")) found.push(path);
  }
  return found.sort();
}

test("nothing below the root measures the raw window instead of the canvas", () => {
  const offenders = sourceFiles(new URL("../src", import.meta.url).pathname)
    .filter((file) => !file.endsWith("/viewport.ts") && readFileSync(file, "utf8").includes("useWindowDimensions"));
  expect(offenders).toEqual([]);
});

test("screen-coordinate measurements are only used where they are divided by the canvas scale", () => {
  const allowed = ["/screens/FeedScreen.tsx"];
  const offenders = sourceFiles(new URL("../src", import.meta.url).pathname)
    .filter((file) => /measureInWindow|\bpageX\b|\bpageY\b/.test(readFileSync(file, "utf8")))
    .filter((file) => !allowed.some((suffix) => file.endsWith(suffix)));
  expect(offenders).toEqual([]);
  const feed = readFileSync(new URL("./screens/FeedScreen.tsx", import.meta.url).pathname, "utf8");
  expect(feed).toContain("(y - anchor) / scale");
});

test("every modal applies the canvas again, being a root of its own", () => {
  const offenders = sourceFiles(new URL("../src", import.meta.url).pathname).filter((file) => {
    if (file.endsWith("/TvModalCanvas.tsx")) return false;
    const text = readFileSync(file, "utf8");
    return text.includes("<Modal") && !text.includes("<TvModalCanvas>");
  });
  expect(offenders).toEqual([]);
});

test("the root itself publishes a canvas for everything below it", () => {
  const root = readFileSync(new URL("../App.tsx", import.meta.url).pathname, "utf8");
  expect(root).toContain("resolveTvCanvas");
  expect(root).toContain("<ViewportProvider");
});
