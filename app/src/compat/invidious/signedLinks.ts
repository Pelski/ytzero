import { createHmac, timingSafeEqual } from "node:crypto";
import { compatSigningSecret } from "./policy";

/**
 * Links a media player follows without any credentials.
 *
 * A client hands a stream or caption URL to the platform player, which does not
 * carry the token that fetched the document naming it. The link therefore proves
 * itself: an HMAC over what it is for, the profile it plays as, the video and an
 * expiry. It cannot be edited into a link for another video, kind, language or
 * profile, and it stops working on its own after `LINK_TTL_SECONDS`.
 */
export const LINK_TTL_SECONDS = 3 * 60 * 60;

export type LinkResource = "media" | `caption:${string}`;

export function linkSignature(secret: string, resource: string, userId: number, videoId: string, expires: number): string {
  return createHmac("sha256", secret).update(JSON.stringify([resource, userId, videoId, expires])).digest("hex");
}

/** Constant-time, and false (never throwing) for anything malformed or expired. */
export function linkValid(
  secret: string,
  resource: string,
  userId: number,
  videoId: string,
  expires: string | undefined,
  signature: string | undefined,
  now = Date.now(),
): boolean {
  const deadline = Number(expires);
  if (!Number.isSafeInteger(deadline) || deadline * 1000 < now) return false;
  if (deadline * 1000 > now + (LINK_TTL_SECONDS + 60) * 1000) return false;
  if (!signature || !/^[0-9a-f]{64}$/.test(signature)) return false;
  const expected = linkSignature(secret, resource, userId, videoId, deadline);
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(signature, "hex"));
}

export async function signedMediaUrl(origin: string, userId: number, videoId: string, now = Date.now()): Promise<string> {
  const expires = Math.floor(now / 1000) + LINK_TTL_SECONDS;
  const signature = linkSignature(await compatSigningSecret(), "media", userId, videoId, expires);
  return `${origin}/api/v1/media/${encodeURIComponent(videoId)}?u=${userId}&expires=${expires}&signature=${signature}`;
}

/** Relative on purpose: Yattee prefixes caption paths with `/companion` and resolves them against the instance. */
export async function signedCaptionPath(userId: number, videoId: string, language: string, now = Date.now()): Promise<string> {
  const expires = Math.floor(now / 1000) + LINK_TTL_SECONDS;
  const signature = linkSignature(await compatSigningSecret(), `caption:${language}`, userId, videoId, expires);
  return `/api/v1/captions/${encodeURIComponent(videoId)}?lang=${encodeURIComponent(language)}&u=${userId}&expires=${expires}&signature=${signature}`;
}

/** The profile id a link claims, to be checked by `linkValid` before anything is trusted. */
export function claimedProfile(value: string | undefined): number | null {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
