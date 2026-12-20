import { describe, expect, test } from "bun:test";
import { database } from "./database";
import { applyFilterRules, applyFilterRuleToAll, filterRulesHide } from "./filterRules";

type Rule = Parameters<typeof filterRulesHide>[0][number];
const rule = (pattern: string, action: Rule["action"], channel_id: string | null = null): Rule =>
  ({ id: 0, pattern, match_type: "contains", field: "title", action, channel_id, user_id: 1 });
const text = (...titles: string[]) => ({ titles, description: "" });

describe("filter rules", () => {
  test("several 'show only matching' keywords each keep their own videos", () => {
    const rules = [rule("Podcast", "whitelist"), rule("Live Show", "whitelist")];
    expect(filterRulesHide(rules, text("Weekly Podcast #12"))).toBe(false);
    expect(filterRulesHide(rules, text("The Live Show returns"))).toBe(false);
    expect(filterRulesHide(rules, text("Unboxing a phone"))).toBe(true);
  });

  test("a hide rule wins over a matching keyword, and either title can match", () => {
    expect(filterRulesHide([rule("Podcast", "whitelist"), rule("trailer", "reject")], text("Podcast trailer"))).toBe(true);
    expect(filterRulesHide([rule("Kochen", "whitelist")], text("Cooking pasta", "Pasta kochen"))).toBe(false);
  });

  test("new videos and newly added rules use the whole rule set", async () => {
    await database.prepare("DELETE FROM filter_rules WHERE channel_id = 'UCfilterrules'").run();
    await database.prepare("DELETE FROM user_videos WHERE video_id LIKE 'filtvideo%'").run();
    await database.prepare("DELETE FROM videos WHERE video_id LIKE 'filtvideo%'").run();
    await database.prepare("INSERT OR IGNORE INTO channels(channel_id,title) VALUES('UCfilterrules','Shows')").run();
    const insert = database.prepare("INSERT INTO videos(video_id,channel_id,title,uploader_title,thumbnail) VALUES(?, 'UCfilterrules', ?, ?, '')");
    await insert.run("filtvideo01", "Weekly Podcast #1", "Weekly Podcast #1");
    await insert.run("filtvideo02", "The Live Show", "Die Live-Show");
    await insert.run("filtvideo03", "Unboxing", "Unboxing");
    const add = database.prepare("INSERT INTO filter_rules (pattern, match_type, field, action, channel_id, user_id) VALUES (?, 'contains', 'title', 'whitelist', 'UCfilterrules', 1) RETURNING id");
    const first = await add.get<{ id: number }>("Podcast");
    expect(await applyFilterRuleToAll(first!.id)).toBe(2);
    // The second keyword must not hide what the first keeps; it restores nothing either.
    await database.prepare("DELETE FROM user_videos WHERE user_id = 1 AND video_id LIKE 'filtvideo%'").run();
    const second = await add.get<{ id: number }>("Live-Show");
    expect(await applyFilterRuleToAll(second!.id)).toBe(1);
    const archived = await database.prepare("SELECT video_id FROM user_videos WHERE user_id = 1 AND status = 'archived' AND video_id LIKE 'filtvideo%'").all<{ video_id: string }>();
    expect(archived.map((row) => row.video_id)).toEqual(["filtvideo03"]);

    await insert.run("filtvideo04", "New Podcast", "New Podcast");
    await applyFilterRules("filtvideo04", "UCfilterrules", "New Podcast", "");
    expect(await database.prepare("SELECT 1 FROM user_videos WHERE user_id = 1 AND video_id = 'filtvideo04' AND status = 'archived'").get()).toBeNull();
  });
});
