import { describe, expect, test } from "bun:test";
import { LINK_TTL_SECONDS, claimedProfile, linkSignature, linkValid } from "./signedLinks";

const secret = "a".repeat(64);
const now = Date.UTC(2026, 0, 1);
const expires = Math.floor(now / 1000) + 600;
const sign = (resource = "media", user = 7, video = "dQw4w9WgXcQ", at = expires) => linkSignature(secret, resource, user, video, at);

describe("signed media links", () => {
  test("accepts exactly the link that was signed", () => {
    expect(linkValid(secret, "media", 7, "dQw4w9WgXcQ", String(expires), sign(), now)).toBe(true);
  });

  test.each([
    ["another video", () => linkValid(secret, "media", 7, "aaaaaaaaaaa", String(expires), sign(), now)],
    ["another profile", () => linkValid(secret, "media", 8, "dQw4w9WgXcQ", String(expires), sign(), now)],
    ["another resource", () => linkValid(secret, "caption:en", 7, "dQw4w9WgXcQ", String(expires), sign(), now)],
    ["another caption language", () => linkValid(secret, "caption:de", 7, "dQw4w9WgXcQ", String(expires), sign("caption:en"), now)],
    ["an extended expiry", () => linkValid(secret, "media", 7, "dQw4w9WgXcQ", String(expires + 60), sign(), now)],
    ["another key", () => linkValid("b".repeat(64), "media", 7, "dQw4w9WgXcQ", String(expires), sign(), now)],
  ])("rejects %s", (_name, check) => {
    expect(check()).toBe(false);
  });

  test("rejects expired, missing and malformed proofs without throwing", () => {
    expect(linkValid(secret, "media", 7, "dQw4w9WgXcQ", String(expires), sign(), now + 601_000)).toBe(false);
    expect(linkValid(secret, "media", 7, "dQw4w9WgXcQ", undefined, sign(), now)).toBe(false);
    expect(linkValid(secret, "media", 7, "dQw4w9WgXcQ", String(expires), undefined, now)).toBe(false);
    expect(linkValid(secret, "media", 7, "dQw4w9WgXcQ", String(expires), "not-hex", now)).toBe(false);
    expect(linkValid(secret, "media", 7, "dQw4w9WgXcQ", "NaN", sign(), now)).toBe(false);
  });

  test("refuses an expiry beyond the link lifetime even when correctly signed", () => {
    const far = Math.floor(now / 1000) + LINK_TTL_SECONDS * 10;
    expect(linkValid(secret, "media", 7, "dQw4w9WgXcQ", String(far), sign("media", 7, "dQw4w9WgXcQ", far), now)).toBe(false);
  });

  test("claims only positive integer profile ids", () => {
    expect(claimedProfile("12")).toBe(12);
    for (const bad of [undefined, "", "0", "-3", "1.5", "abc"]) expect(claimedProfile(bad)).toBeNull();
  });
});
