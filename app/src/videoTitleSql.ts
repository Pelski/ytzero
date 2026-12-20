import { db, getUserSetting } from "./db";
import { normalizeVideoTitlePreference } from "../../shared/videoTitlePreference";

/**
 * SQL expression for the title a profile sees. `uploader_title` holds the
 * creator's original title and is NULL on rows that predate it, so those fall
 * back to the stored (possibly translated) title.
 */
export function videoTitleSql(userId: number, alias = "v"): string {
  return normalizeVideoTitlePreference(getUserSetting(userId, "video_title")) === "original"
    ? `COALESCE(NULLIF(${alias}.uploader_title, ''), ${alias}.title)`
    : `${alias}.title`;
}

/**
 * The title for places shared by every profile (notifications fan-out, child
 * requests, the Invidious API): they follow the primary (owner) profile.
 */
export function ownerVideoTitleSql(alias = "v"): string {
  const owner = db.prepare("SELECT id FROM users ORDER BY id ASC LIMIT 1").get() as { id: number } | null;
  return owner ? videoTitleSql(owner.id, alias) : `${alias}.title`;
}
