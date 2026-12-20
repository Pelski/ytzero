import { database } from "./database";
import { ruleMatchesText, yieldDuringScan } from "./rulePatterns";

interface FilterRule {
  id: number;
  pattern: string;
  match_type: "contains" | "regex";
  field: "title" | "description" | "both";
  action: "reject" | "whitelist";
  channel_id: string | null;
  user_id: number | null;
}

/** The texts a rule is matched against. A video can carry two titles: the creator's and YouTube's translation. */
interface VideoText {
  titles: string[];
  description: string;
}

// Archive for one profile, but only if the video is still in their inbox.
const archiveForUser = database.prepare(
  `INSERT INTO user_videos (user_id, video_id, status) VALUES (?, ?, 'archived')
   ON CONFLICT(user_id, video_id) DO UPDATE SET status = 'archived' WHERE user_videos.status = 'inbox'`
);

function matches(rule: FilterRule, text: VideoText): boolean | null {
  let usable = false;
  for (const title of text.titles) {
    const hit = ruleMatchesText(rule, title, text.description);
    if (hit) return true;
    if (hit === false) usable = true;
  }
  return usable ? false : null;
}

/**
 * Whether one profile's rules hide a video. Any matching "hide" rule hides it.
 * "Show only matching" rules work together: a video stays when it matches at
 * least one of them, so several keywords for one channel each keep their own
 * videos. A stored regex that cannot be evaluated decides nothing.
 */
export function filterRulesHide(rules: FilterRule[], text: VideoText): boolean {
  let whitelisted = false;
  let whitelistApplies = false;
  for (const rule of rules) {
    const hit = matches(rule, text);
    if (hit === null) continue;
    if (rule.action === "reject") {
      if (hit) return true;
    } else {
      whitelistApplies = true;
      if (hit) whitelisted = true;
    }
  }
  return whitelistApplies && !whitelisted;
}

function videoText(title: string, otherTitles: Array<string | null | undefined>, description: string): VideoText {
  const titles = [...new Set([title, ...otherTitles].filter((value): value is string => Boolean(value)))];
  return { titles: titles.length > 0 ? titles : [""], description: description ?? "" };
}

const storedTitles = database.prepare("SELECT title, uploader_title FROM videos WHERE video_id = ?");

/**
 * Apply every profile's filter rules to a single new video. Rules are matched
 * against the given title and the titles already stored for the video (the
 * creator's original and YouTube's translation), so a keyword in either works.
 */
export async function applyFilterRules(videoId: string, channelId: string, title: string, description: string) {
  const rules = await database
    .prepare("SELECT * FROM filter_rules WHERE channel_id IS NULL OR channel_id = ?")
    .all(channelId) as FilterRule[];
  if (rules.length === 0) return;
  const stored = await storedTitles.get<{ title: string | null; uploader_title: string | null }>(videoId);
  const text = videoText(title, [stored?.title, stored?.uploader_title], description);
  const byUser = new Map<number, FilterRule[]>();
  for (const rule of rules) {
    if (rule.user_id == null) continue;
    const list = byUser.get(rule.user_id);
    if (list) list.push(rule);
    else byUser.set(rule.user_id, [rule]);
  }
  for (const [userId, userRules] of byUser) {
    if (filterRulesHide(userRules, text)) await archiveForUser.run(userId, videoId);
  }
}

/**
 * Re-apply a profile's rules to its inbox after one of them was added: the
 * whole rule set decides, so a new "show only matching" keyword never hides
 * videos another keyword keeps. Covers the rule's channel, or every channel
 * for a rule without one. Returns the number of videos archived.
 */
export async function applyFilterRuleToAll(ruleId: number): Promise<number> {
  const rule = await database.prepare("SELECT * FROM filter_rules WHERE id = ?").get(ruleId) as FilterRule | null;
  if (!rule || rule.user_id == null) return 0;
  const userRules = await database.prepare("SELECT * FROM filter_rules WHERE user_id = ?").all(rule.user_id) as FilterRule[];

  const where = rule.channel_id
    ? "COALESCE(uv.status, 'inbox') = 'inbox' AND v.channel_id = ?"
    : "COALESCE(uv.status, 'inbox') = 'inbox'";
  const args = rule.channel_id ? [rule.user_id, rule.channel_id] : [rule.user_id];
  const videos = await database.prepare(
    `SELECT v.video_id, v.channel_id, v.title, v.uploader_title, v.description
     FROM videos v
     LEFT JOIN user_videos uv ON uv.video_id = v.video_id AND uv.user_id = ?
     WHERE ${where}`
  ).all(...args) as { video_id: string; channel_id: string; title: string; uploader_title: string | null; description: string }[];

  let count = 0;
  for (const [index, v] of videos.entries()) {
    await yieldDuringScan(index);
    const inScope = userRules.filter((candidate) => candidate.channel_id == null || candidate.channel_id === v.channel_id);
    if (filterRulesHide(inScope, videoText(v.title, [v.uploader_title], v.description))) {
      await archiveForUser.run(rule.user_id, v.video_id);
      count++;
    }
  }
  return count;
}

/** Re-check a stored video, e.g. after YouTube's translated title arrived. */
export async function reapplyFilterRules(videoId: string, channelId: string) {
  const video = await database.prepare("SELECT title, description FROM videos WHERE video_id = ?").get<{ title: string; description: string | null }>(videoId);
  if (video) await applyFilterRules(videoId, channelId, video.title, video.description ?? "");
}
