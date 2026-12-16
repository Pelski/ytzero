import { readFile, readdir, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const distDirectory = resolve(import.meta.dir, "../dist");
const assetsDirectory = resolve(distDirectory, "assets");

/**
 * Budgets measure what a first page load actually downloads: every script and
 * stylesheet reachable from `dist/index.html` through static imports, not the
 * size of any single chunk. Route budgets cover only what a lazy route adds on
 * top of that eager set (its chunk, its static dependencies and its CSS).
 */
// React 19 added about 79 KB to the eager bundle (577 KB → 656 KB).
const eagerBudgets = { javascript: 660_000, css: 107_000 };

const routeBudgets: Array<{ chunk: RegExp; maximumBytes: number; label: string }> = [
  { chunk: /^SettingsPage-.*\.js$/, maximumBytes: 355_000, label: "settings route" },
  { chunk: /^WatchPage-.*\.js$/, maximumBytes: 342_000, label: "watch route" },
  { chunk: /^PublicSharePage-.*\.js$/, maximumBytes: 105_000, label: "public share route" },
];

const assetBudgets: Array<{ pattern: RegExp; maximumBytes: number; label: string }> = [
  { pattern: /^hls-.*\.js$/, maximumBytes: 550_000, label: "lazy HLS runtime" },
  { pattern: /^EmojiCatalog-.*\.js$/, maximumBytes: 331_000, label: "lazy emoji catalog" },
];

const sizes = new Map<string, number>();
const sources = new Map<string, string>();

async function sizeOf(asset: string): Promise<number> {
  const known = sizes.get(asset);
  if (known != null) return known;
  const bytes = (await stat(resolve(distDirectory, asset))).size;
  sizes.set(asset, bytes);
  return bytes;
}

async function sourceOf(asset: string): Promise<string> {
  const known = sources.get(asset);
  if (known != null) return known;
  const source = await readFile(resolve(distDirectory, asset), "utf8");
  sources.set(asset, source);
  return source;
}

function normalize(reference: string, from: string): string {
  const pathname = reference.split(/[?#]/)[0];
  return pathname.startsWith("/")
    ? pathname.slice(1)
    : resolve("/", dirname(from), pathname).slice(1);
}

/** Static `import ... from "./x.js"`, `import "./x.js"` and `export ... from "./x.js"`; dynamic `import("...")` is excluded. */
async function staticImports(asset: string): Promise<string[]> {
  const source = await sourceOf(asset);
  const found = new Set<string>();
  for (const match of source.matchAll(/(?:\bimport\s*(?:[\w$*{}\s,]*?\bfrom\s*)?|\bexport\s*(?:\*|\{[^}]*\})\s*from\s*)["'](\.{1,2}\/[^"']+\.js)["']/g)) {
    found.add(normalize(match[1], asset));
  }
  return [...found];
}

async function staticClosure(entries: string[]): Promise<Set<string>> {
  const closure = new Set<string>();
  const pending = [...entries];
  while (pending.length > 0) {
    const asset = pending.pop()!;
    if (closure.has(asset)) continue;
    closure.add(asset);
    pending.push(...await staticImports(asset));
  }
  return closure;
}

/** Vite lists a lazy chunk's JS, transitive static dependencies and CSS in the `__vite__mapDeps` call next to its `import()`. */
async function lazyDependencies(asset: string, target: string): Promise<string[] | null> {
  const source = await sourceOf(asset);
  const table = source.match(/m\.f\|\|\(m\.f=\[([^\]]*)\]\)/)?.[1];
  if (table == null) return null;
  const files = [...table.matchAll(/"([^"]+)"/g)].map((entry) => entry[1]);
  const name = target.split("/").pop()!;
  // Rollup quotes the specifier with "…"; Rolldown (Vite 8) uses `…`.
  const start = Math.max(source.indexOf(`import("./${name}")`), source.indexOf(`import(\`./${name}\`)`));
  if (start < 0) return null;
  const tail = source.slice(start + 1);
  const next = tail.indexOf("import(");
  const window = tail.slice(0, next < 0 ? 400 : Math.min(next, 400));
  const indexes = window.match(/__vite__mapDeps\(\[([\d,\s]*)\]\)/)?.[1];
  if (indexes == null) return null;
  return indexes.split(",").filter((index) => index.trim() !== "").map((index) => files[Number(index)]);
}

async function total(files: Iterable<string>): Promise<number> {
  let bytes = 0;
  for (const file of files) bytes += await sizeOf(file);
  return bytes;
}

const html = await readFile(resolve(distDirectory, "index.html"), "utf8");
const eagerScripts = [...html.matchAll(/<script[^>]*\ssrc="([^"]+\.js)"/g)].map((match) => normalize(match[1], "index.html"));
const eagerStyles = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*\shref="([^"]+\.css)"/g)].map((match) => normalize(match[1], "index.html"));
const eagerScriptSet = await staticClosure(eagerScripts);
const eagerStyleSet = new Set(eagerStyles);

const failures: string[] = [];
const kib = (bytes: number) => `${(bytes / 1024).toFixed(1)} KiB`;

const eagerJavaScript = await total(eagerScriptSet);
const eagerCss = await total(eagerStyleSet);
console.log(`eager JavaScript: ${kib(eagerJavaScript)} (${eagerJavaScript} bytes, ${eagerScriptSet.size} files)`);
for (const file of [...eagerScriptSet].sort((a, b) => (sizes.get(b) ?? 0) - (sizes.get(a) ?? 0))) console.log(`  ${file}  ${kib(sizes.get(file) ?? 0)}`);
console.log(`eager CSS: ${kib(eagerCss)} (${eagerCss} bytes, ${eagerStyleSet.size} files)`);
if (eagerJavaScript > eagerBudgets.javascript) failures.push(`eager JavaScript: ${eagerJavaScript} bytes exceeds ${eagerBudgets.javascript}`);
if (eagerCss > eagerBudgets.css) failures.push(`eager CSS: ${eagerCss} bytes exceeds ${eagerBudgets.css}`);

const assets = await readdir(assetsDirectory);
const entryAsset = eagerScripts[0];
for (const budget of routeBudgets) {
  // Rolldown can name a shared chunk after the route module too; the route is the lazily imported one.
  const candidates = assets.filter((asset) => budget.chunk.test(asset));
  let chunk: string | null = null;
  let dependencies: string[] | null = null;
  for (const candidate of candidates) {
    for (const importer of [entryAsset, ...eagerScriptSet]) {
      const found = await lazyDependencies(importer, `assets/${candidate}`);
      if (!found) continue;
      if (chunk && chunk !== `assets/${candidate}`) {
        failures.push(`${budget.label}: more than one lazily imported chunk matches`);
      }
      chunk = `assets/${candidate}`;
      dependencies = found;
      break;
    }
  }
  if (!chunk || !dependencies) {
    failures.push(`${budget.label}: no lazy import of ${candidates.join(", ") || budget.chunk} found in eager chunks`);
    continue;
  }
  const added = dependencies.filter((file) => !eagerScriptSet.has(file) && !eagerStyleSet.has(file));
  const bytes = await total(added);
  console.log(`${budget.label}: +${kib(bytes)} beyond eager (${added.length} files)`);
  if (bytes > budget.maximumBytes) failures.push(`${budget.label}: ${bytes} bytes exceeds ${budget.maximumBytes}`);
}

for (const budget of assetBudgets) {
  const matches = assets.filter((asset) => budget.pattern.test(asset));
  if (matches.length !== 1) {
    failures.push(`${budget.label}: expected one matching asset, found ${matches.length}`);
    continue;
  }
  const bytes = await sizeOf(`assets/${matches[0]}`);
  if (bytes > budget.maximumBytes) failures.push(`${budget.label}: ${bytes} bytes exceeds ${budget.maximumBytes}`);
}

if (failures.length > 0) {
  console.error("UI bundle budget failed:\n" + failures.map((failure) => `- ${failure}`).join("\n"));
  process.exit(1);
}
