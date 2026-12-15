import { RE2JS } from "re2js";

/**
 * Text matching for user-written rules (auto-tags, filters, playlist rules).
 * Regex rules run on RE2, which matches in time linear in the input: a pattern
 * can never backtrack catastrophically and stall the server, whatever a profile
 * types. RE2 has no backreferences or lookaround; such patterns are refused
 * when a rule is saved and never match if one is already stored.
 */
export interface TextRule {
  pattern: string;
  match_type: "contains" | "regex";
  field: "title" | "description" | "both";
}

const MAX_COMPILED = 500;
const compiled = new Map<string, RE2JS | null>();

function compile(pattern: string): RE2JS | null {
  const known = compiled.get(pattern);
  if (known !== undefined) return known;
  let expression: RE2JS | null;
  try {
    expression = RE2JS.compile(pattern, RE2JS.CASE_INSENSITIVE);
  } catch {
    expression = null;
  }
  if (compiled.size >= MAX_COMPILED) compiled.delete(compiled.keys().next().value!);
  compiled.set(pattern, expression);
  return expression;
}

/** Whether a regex rule pattern can be evaluated. */
export function isSupportedRulePattern(pattern: string): boolean {
  return compile(pattern) !== null;
}

export const UNSUPPORTED_RULE_PATTERN = "unsupported regular expression (lookahead, lookbehind and backreferences are not available)";

/** True/false for a usable rule; null when its regex cannot be evaluated at all. */
export function ruleMatchesText(rule: TextRule, title: string, description: string): boolean | null {
  const haystacks: string[] = [];
  if (rule.field === "title" || rule.field === "both") haystacks.push(title ?? "");
  if (rule.field === "description" || rule.field === "both") haystacks.push(description ?? "");
  if (rule.match_type === "regex") {
    const expression = compile(rule.pattern);
    if (!expression) return null;
    return haystacks.some((haystack) => expression.matcher(haystack).find());
  }
  const needle = rule.pattern.toLowerCase();
  return haystacks.some((haystack) => haystack.toLowerCase().includes(needle));
}

/** Let other requests run during a pass over the whole library. */
export async function yieldDuringScan(index: number): Promise<void> {
  if (index > 0 && index % 500 === 0) await Bun.sleep(0);
}
