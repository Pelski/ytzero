import { describe, expect, test } from "bun:test";
import { isSupportedRulePattern, ruleMatchesText } from "./rulePatterns";

const regex = (pattern: string, field: "title" | "description" | "both" = "title") => ({ pattern, match_type: "regex" as const, field });

describe("rule patterns", () => {
  test("a catastrophic-backtracking pattern finishes quickly", () => {
    const started = performance.now();
    expect(ruleMatchesText(regex("^(\\w+\\s?)+$", "description"), "", `${"a".repeat(20_000)}!`)).toBe(false);
    expect(ruleMatchesText(regex("(a+)+$"), `${"a".repeat(20_000)}b`, "")).toBe(false);
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  test("matches case-insensitively, including non-ASCII text, in the selected field", () => {
    expect(ruleMatchesText(regex("rep.ir|guide\\b"), "Future REPAIR notes", "")).toBe(true);
    expect(ruleMatchesText(regex("ŻÓŁĆ"), "zażółć gęślą jaźń", "")).toBe(true);
    expect(ruleMatchesText(regex("^ep\\.?\\s*\\d+", "description"), "ep 12", "nothing")).toBe(false);
    expect(ruleMatchesText(regex("\\d{2,4}", "both"), "none", "year 2026")).toBe(true);
    expect(ruleMatchesText({ pattern: "RePair", match_type: "contains", field: "title" }, "bike repair", "")).toBe(true);
  });

  test("patterns RE2 cannot run are reported as unusable instead of matching or missing", () => {
    for (const pattern of ["(?!shorts)video", "(a)\\1", "(?<=x)y", "("]) {
      expect(isSupportedRulePattern(pattern)).toBe(false);
      expect(ruleMatchesText(regex(pattern), "video", "")).toBeNull();
    }
    expect(isSupportedRulePattern("(?:live|premiere)\\s+#\\d+")).toBe(true);
  });
});
