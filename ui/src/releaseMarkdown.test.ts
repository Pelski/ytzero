import { describe, expect, test } from "bun:test";
import { parseReleaseInline, parseReleaseMarkdown, type ReleaseBlock, type ReleaseInline } from "./releaseMarkdown";

/** Flattens inline nodes to a compact notation: `**strong**`, `[text](href)`, `` `code` ``. */
function inline(nodes: ReleaseInline[]): string {
  return nodes.map((node) => {
    switch (node.type) {
      case "text": return node.text;
      case "break": return "⏎";
      case "code": return `\`${node.text}\``;
      case "strong": return `<b>${inline(node.children)}</b>`;
      case "emphasis": return `<i>${inline(node.children)}</i>`;
      case "strike": return `<s>${inline(node.children)}</s>`;
      case "link": return `[${inline(node.children)}](${node.href})`;
    }
  }).join("");
}

function outline(blocks: ReleaseBlock[]): unknown[] {
  return blocks.map((block) => {
    switch (block.type) {
      case "heading": return `h${block.level}: ${inline(block.children)}`;
      case "paragraph": return `p: ${inline(block.children)}`;
      case "list": return { [block.ordered ? `ol@${block.start}` : "ul"]: block.items.map((item) => item.checked === undefined ? outline(item.blocks) : [item.checked ? "[x]" : "[ ]", ...outline(item.blocks)]) };
      case "alert": return { [`alert:${block.kind}`]: outline(block.blocks) };
      case "quote": return { quote: outline(block.blocks) };
      case "code": return `code: ${block.text}`;
      case "table": return { table: [block.head.map(inline), ...block.rows.map((row) => row.map(inline))] };
      case "rule": return "rule";
    }
  });
}

describe("release markdown", () => {
  test("parses a GitHub release description with headings, bold bullets and an alert", () => {
    const body = [
      "A security and stability release. Updating is strongly recommended.",
      "",
      "## Security",
      "",
      "- **Passkeys can no longer be added without signing in.** With *Shared login* active. (GHSA-cq69-77mq-xprh)",
      "- **OIDC profiles are tied to the account.** By the account ID (`sub`).",
      "",
      "> [!IMPORTANT]",
      "> **Don't expose YT Zero directly to the internet.** Keep it on your home network.",
      "",
      "## Fixes",
      "",
      "- The container no longer stops. (#253)",
    ].join("\r\n");

    expect(outline(parseReleaseMarkdown(body))).toEqual([
      "p: A security and stability release. Updating is strongly recommended.",
      "h2: Security",
      { ul: [
        ["p: <b>Passkeys can no longer be added without signing in.</b> With <i>Shared login</i> active. ([GHSA-cq69-77mq-xprh](https://github.com/Pelski/ytzero/security/advisories/GHSA-cq69-77mq-xprh))"],
        ["p: <b>OIDC profiles are tied to the account.</b> By the account ID (`sub`)."],
      ] },
      { "alert:important": ["p: <b>Don't expose YT Zero directly to the internet.</b> Keep it on your home network."] },
      "h2: Fixes",
      { ul: [["p: The container no longer stops. ([#253](https://github.com/Pelski/ytzero/issues/253))"]] },
    ]);
  });

  test("recognizes every alert kind and leaves an ordinary quote a quote", () => {
    const source = ["note", "TIP", "Important", "warning", "caution"].map((kind) => `> [!${kind}]\n> Body`).join("\n\n")
      + "\n\n> Just quoted\n> text\n\n> [!UNKNOWN]\n> Body";
    expect(outline(parseReleaseMarkdown(source))).toEqual([
      { "alert:note": ["p: Body"] },
      { "alert:tip": ["p: Body"] },
      { "alert:important": ["p: Body"] },
      { "alert:warning": ["p: Body"] },
      { "alert:caution": ["p: Body"] },
      { quote: ["p: Just quoted⏎text"] },
      { quote: ["p: [!UNKNOWN]⏎Body"] },
    ]);
  });

  test("an alert can hold several blocks", () => {
    expect(outline(parseReleaseMarkdown("> [!WARNING]\n> Before upgrading:\n>\n> - back up `data/`\n> - stop the container"))).toEqual([
      { "alert:warning": ["p: Before upgrading:", { ul: [["p: back up `data/`"], ["p: stop the container"]] }] },
    ]);
  });

  test("parses nested, numbered and task lists with continuation lines", () => {
    const source = [
      "1. First",
      "   continued",
      "2. Second",
      "   - nested one",
      "   - nested two",
      "",
      "- [x] done",
      "- [ ] open",
      "",
      "* loose item",
      "",
      "  second paragraph",
      "* next",
    ].join("\n");
    expect(outline(parseReleaseMarkdown(source))).toEqual([
      { "ol@1": [["p: First⏎continued"], ["p: Second", { ul: [["p: nested one"], ["p: nested two"]] }]] },
      { ul: [["[x]", "p: done"], ["[ ]", "p: open"]] },
      { ul: [["p: loose item", "p: second paragraph"], ["p: next"]] },
    ]);
  });

  test("parses fenced code, tables and rules without interpreting their content", () => {
    const source = "```yaml\nimage: ghcr.io/pelski/ytzero  # **not bold**\n```\n\n| Variable | Default |\n| --- | :-: |\n| `LOG_RETENTION_DAYS` | 30 |\n| a \\| b |\n\n---\n\n### Notes";
    expect(outline(parseReleaseMarkdown(source))).toEqual([
      "code: image: ghcr.io/pelski/ytzero  # **not bold**",
      { table: [["Variable", "Default"], ["`LOG_RETENTION_DAYS`", "30"], ["a | b", ""]] },
      "rule",
      "h3: Notes",
    ]);
  });

  test("links only to web and mail targets and never emits HTML", () => {
    expect(inline(parseReleaseInline("[docs](https://example.com/a_b) <https://x.test/y> https://plain.test/p?q=1. @Pelski ~~old~~ a_b_c 2*3*4"))).toBe(
      "[docs](https://example.com/a_b) [https://x.test/y](https://x.test/y) [plain.test/p?q=1](https://plain.test/p?q=1). [@Pelski](https://github.com/Pelski) <s>old</s> a_b_c 2<i>3</i>4",
    );
    expect(inline(parseReleaseInline("[x](javascript:alert(1)) ![shot](https://img.test/a.png) <img src=x onerror=alert(1)> <!-- hidden -->"))).toBe(
      "[x](javascript:alert(1)) [shot](https://img.test/a.png) <img src=x onerror=alert(1)> ",
    );
    expect(inline(parseReleaseInline("\\*literal\\* and ``code with ` tick`` and path/#12 mail@example.com"))).toBe(
      "*literal* and `code with ` tick` and path/#12 mail@example.com",
    );
  });
});
