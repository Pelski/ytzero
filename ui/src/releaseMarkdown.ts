/**
 * Parser for the GitHub-flavoured Markdown used in release notes: headings,
 * paragraphs, nested bullet/numbered/task lists, block quotes, alerts
 * (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`), fenced
 * code, tables, rules, and inline emphasis, code, links, issue/advisory/user
 * references. It produces a plain tree that the UI renders as React elements,
 * so release text never reaches the DOM as HTML.
 */
const REPOSITORY_URL = "https://github.com/Pelski/ytzero";

export const RELEASE_ALERT_KINDS = ["note", "tip", "important", "warning", "caution"] as const;
export type ReleaseAlertKind = (typeof RELEASE_ALERT_KINDS)[number];

export type ReleaseInline =
  | { type: "text"; text: string }
  | { type: "break" }
  | { type: "code"; text: string }
  | { type: "strong" | "emphasis" | "strike"; children: ReleaseInline[] }
  | { type: "link"; href: string; children: ReleaseInline[] };

export interface ReleaseListItem {
  /** Task-list state; absent for ordinary items. */
  checked?: boolean;
  blocks: ReleaseBlock[];
}

export type ReleaseBlock =
  | { type: "heading"; level: number; children: ReleaseInline[] }
  | { type: "paragraph"; children: ReleaseInline[] }
  | { type: "list"; ordered: boolean; start: number; items: ReleaseListItem[] }
  | { type: "alert"; kind: ReleaseAlertKind; blocks: ReleaseBlock[] }
  | { type: "quote"; blocks: ReleaseBlock[] }
  | { type: "code"; text: string }
  | { type: "table"; head: ReleaseInline[][]; rows: ReleaseInline[][][] }
  | { type: "rule" };

const MAX_NESTING = 6;

// ---------- inline ----------

function safeHref(target: string): string | null {
  if (/^(?:https?:\/\/|mailto:)/i.test(target)) return target;
  // Relative links in a release body point into the repository.
  if (target.startsWith("/") && !target.startsWith("//")) return `https://github.com${target}`;
  return null;
}

interface InlineRule {
  pattern: RegExp;
  /** Reject a match that starts in the middle of a word or path. */
  wordStart?: boolean;
  build: (match: RegExpExecArray) => ReleaseInline | null;
}

const text = (value: string): ReleaseInline => ({ type: "text", text: value });
const link = (href: string, label: string): ReleaseInline => ({ type: "link", href, children: [text(label)] });

const INLINE_RULES: InlineRule[] = [
  { pattern: /\\([\\`*_{}[\]()#+\-.!|~<>])/y, build: (m) => text(m[1]!) },
  { pattern: /(`+)(?!`)([\s\S]*?[^`])\1(?!`)/y, build: (m) => ({ type: "code", text: m[2]!.replace(/^ (.+) $/s, "$1") }) },
  {
    // Images become links to the picture: release notes never load remote media.
    pattern: /!?\[((?:[^\][\\]|\\.)+)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/y,
    build: (m) => {
      const href = safeHref(m[2]!);
      return href ? { type: "link", href, children: parseReleaseInline(m[1]!) } : null;
    },
  },
  { pattern: /<((?:https?:\/\/|mailto:)[^>\s]+)>/y, build: (m) => link(m[1]!, m[1]!.replace(/^mailto:/, "")) },
  { pattern: /<!--[\s\S]*?-->/y, build: () => text("") },
  { pattern: /\*\*(?=\S)([\s\S]*?\S)\*\*/y, build: (m) => ({ type: "strong", children: parseReleaseInline(m[1]!) }) },
  { pattern: /__(?=\S)([\s\S]*?\S)__(?!\w)/y, wordStart: true, build: (m) => ({ type: "strong", children: parseReleaseInline(m[1]!) }) },
  { pattern: /~~(?=\S)([\s\S]*?\S)~~/y, build: (m) => ({ type: "strike", children: parseReleaseInline(m[1]!) }) },
  { pattern: /\*(?=[^\s*])([\s\S]*?[^\s*])\*(?!\*)/y, build: (m) => ({ type: "emphasis", children: parseReleaseInline(m[1]!) }) },
  { pattern: /_(?=[^\s_])([\s\S]*?[^\s_])_(?!\w)/y, wordStart: true, build: (m) => ({ type: "emphasis", children: parseReleaseInline(m[1]!) }) },
  { pattern: /https?:\/\/[^\s<>]*[^\s<>.,;:!?'")\]]/y, wordStart: true, build: (m) => link(m[0], m[0].replace(/^https?:\/\//, "")) },
  { pattern: /#(\d+)\b/y, wordStart: true, build: (m) => link(`${REPOSITORY_URL}/issues/${m[1]}`, m[0]) },
  // The repository's own advisory page works as soon as it is published; the global database lists it only after GitHub reviews it.
  { pattern: /GHSA(?:-[a-z0-9]{4}){3}\b/y, wordStart: true, build: (m) => link(`${REPOSITORY_URL}/security/advisories/${m[0]}`, m[0]) },
  { pattern: /@([a-z\d](?:[a-z\d-]{0,37}[a-z\d])?)\b/iy, wordStart: true, build: (m) => link(`https://github.com/${m[1]}`, m[0]) },
];

/** Characters that can begin an inline construct; everything else is copied as text in bulk. */
const INLINE_TRIGGER = /[\\`![<*_~h#G@\n]/g;

export function parseReleaseInline(source: string): ReleaseInline[] {
  const out: ReleaseInline[] = [];
  let pending = "";
  const flush = () => {
    if (pending) out.push(text(pending));
    pending = "";
  };
  let index = 0;
  while (index < source.length) {
    INLINE_TRIGGER.lastIndex = index;
    const trigger = INLINE_TRIGGER.exec(source);
    if (!trigger) break;
    pending += source.slice(index, trigger.index);
    index = trigger.index;
    if (source[index] === "\n") {
      pending = pending.replace(/[ \t]+$/, "");
      flush();
      out.push({ type: "break" });
      index += 1;
      continue;
    }
    const previous = index > 0 ? source[index - 1]! : "";
    const midWord = /[\w/]/.test(previous);
    let node: ReleaseInline | null = null;
    let consumed = 0;
    for (const rule of INLINE_RULES) {
      if (rule.wordStart && midWord) continue;
      rule.pattern.lastIndex = index;
      const match = rule.pattern.exec(source);
      if (!match) continue;
      node = rule.build(match);
      if (node) {
        consumed = match[0].length;
        break;
      }
    }
    if (!node) {
      pending += source[index];
      index += 1;
      continue;
    }
    if (node.type === "text") pending += node.text;
    else {
      flush();
      out.push(node);
    }
    index += consumed;
  }
  pending += source.slice(index);
  flush();
  return out;
}

// ---------- blocks ----------

const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const RULE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const QUOTE = /^ {0,3}>[ \t]?/;
const LIST_ITEM = /^( *)([-*+]|\d{1,9}[.)])([ \t]+|$)(.*)$/;
const ALERT = /^\[!(note|tip|important|warning|caution)\][ \t]*$/i;
const TABLE_DIVIDER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

const isBlank = (line: string) => line.trim() === "";
const indentOf = (line: string) => line.length - line.trimStart().length;

function startsBlock(line: string): boolean {
  return HEADING.test(line) || FENCE.test(line) || QUOTE.test(line) || RULE.test(line) || LIST_ITEM.test(line);
}

function tableCells(line: string): string[] {
  // "\|" is a literal pipe inside a cell.
  const trimmed = line.trim().replace(/\\\|/g, "\u0000").replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim().replace(/\u0000/g, "|"));
}

function parseBlocks(lines: string[], depth: number): ReleaseBlock[] {
  const blocks: ReleaseBlock[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    if (isBlank(line)) {
      index += 1;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const marker = fence[1]!;
      const body: string[] = [];
      index += 1;
      while (index < lines.length && !new RegExp(`^ {0,3}${marker[0] === "`" ? "`" : "~"}{${marker.length},}[ \\t]*$`).test(lines[index]!)) {
        body.push(lines[index]!);
        index += 1;
      }
      index += 1;
      blocks.push({ type: "code", text: body.join("\n") });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1]!.length, children: parseReleaseInline(heading[2]!) });
      index += 1;
      continue;
    }

    if (RULE.test(line)) {
      blocks.push({ type: "rule" });
      index += 1;
      continue;
    }

    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      // A quote runs until a blank line; unmarked lines directly after it continue its paragraph.
      while (index < lines.length && !isBlank(lines[index]!) && (QUOTE.test(lines[index]!) || !startsBlock(lines[index]!))) {
        quoted.push(lines[index]!.replace(QUOTE, ""));
        index += 1;
      }
      const alert = ALERT.exec(quoted[0] ?? "");
      const inner = depth < MAX_NESTING ? parseBlocks(alert ? quoted.slice(1) : quoted, depth + 1) : [{ type: "paragraph" as const, children: [text(quoted.join(" "))] }];
      blocks.push(alert ? { type: "alert", kind: alert[1]!.toLowerCase() as ReleaseAlertKind, blocks: inner } : { type: "quote", blocks: inner });
      continue;
    }

    const first = LIST_ITEM.exec(line);
    if (first) {
      const ordered = /\d/.test(first[2]!);
      // As on GitHub, a different bullet character or number delimiter starts a new list.
      const markerKind = (marker: string) => marker[marker.length - 1]!;
      const kind = markerKind(first[2]!);
      const baseIndent = first[1]!.length;
      const items: ReleaseListItem[] = [];
      while (index < lines.length) {
        const item = LIST_ITEM.exec(lines[index]!);
        if (!item || item[1]!.length !== baseIndent || /\d/.test(item[2]!) !== ordered || markerKind(item[2]!) !== kind) break;
        const contentIndent = baseIndent + item[2]!.length + Math.min(Math.max(item[3]!.length, 1), 4);
        const content = [item[4]!];
        index += 1;
        while (index < lines.length) {
          const next = lines[index]!;
          if (isBlank(next)) {
            // A blank line stays inside the item only when indented content follows it.
            let ahead = index + 1;
            while (ahead < lines.length && isBlank(lines[ahead]!)) ahead += 1;
            if (ahead >= lines.length || indentOf(lines[ahead]!) <= baseIndent) break;
            content.push("");
            index += 1;
            continue;
          }
          if (indentOf(next) > baseIndent) {
            content.push(next.slice(Math.min(indentOf(next), contentIndent)));
            index += 1;
            continue;
          }
          // Lazy continuation of the item's paragraph.
          if (!startsBlock(next) && !isBlank(content[content.length - 1]!)) {
            content.push(next.trimStart());
            index += 1;
            continue;
          }
          break;
        }
        const task = /^\[( |x)\][ \t]+/i.exec(content[0]!);
        if (task) content[0] = content[0]!.slice(task[0].length);
        const itemBlocks = depth < MAX_NESTING ? parseBlocks(content, depth + 1) : [{ type: "paragraph" as const, children: [text(content.join(" "))] }];
        items.push({ ...(task ? { checked: task[1] !== " " } : {}), blocks: itemBlocks });
        // Blank lines between sibling items do not end the list.
        let ahead = index;
        while (ahead < lines.length && isBlank(lines[ahead]!)) ahead += 1;
        const sibling = ahead < lines.length ? LIST_ITEM.exec(lines[ahead]!) : null;
        if (sibling && sibling[1]!.length === baseIndent && /\d/.test(sibling[2]!) === ordered && markerKind(sibling[2]!) === kind) index = ahead;
      }
      blocks.push({ type: "list", ordered, start: ordered ? Number.parseInt(first[2]!, 10) : 1, items });
      continue;
    }

    if (line.includes("|") && index + 1 < lines.length && lines[index + 1]!.includes("|") && TABLE_DIVIDER.test(lines[index + 1]!)) {
      const head = tableCells(line).map(parseReleaseInline);
      const rows: ReleaseInline[][][] = [];
      index += 2;
      while (index < lines.length && !isBlank(lines[index]!) && lines[index]!.includes("|")) {
        const cells = tableCells(lines[index]!).map(parseReleaseInline);
        rows.push(head.map((_, column) => cells[column] ?? []));
        index += 1;
      }
      blocks.push({ type: "table", head, rows });
      continue;
    }

    const paragraph: string[] = [];
    while (index < lines.length && !isBlank(lines[index]!) && (paragraph.length === 0 || !startsBlock(lines[index]!))) {
      paragraph.push(lines[index]!.trim());
      index += 1;
    }
    const children = parseReleaseInline(paragraph.join("\n"));
    if (children.length > 0) blocks.push({ type: "paragraph", children });
  }
  return blocks;
}

export function parseReleaseMarkdown(source: string): ReleaseBlock[] {
  return parseBlocks(source.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n"), 0);
}
