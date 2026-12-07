import { describe, expect, test } from "bun:test";
import {
  DeletedVideoError,
  classifyIsShort,
  isDeletedVideoError,
  isPrivateVideoError,
  PrivateVideoError,
  videoOEmbedAvailabilityFromStatus,
} from "./youtube";
import { firstAvailabilityFailure } from "./youtubeVideoAvailability";

describe("private video errors", () => {
  test("recognizes typed and YouTube player errors", () => {
    expect(isPrivateVideoError(new PrivateVideoError())).toBe(true);
    expect(isPrivateVideoError(new Error("videoDetails missing (LOGIN_REQUIRED: Private video)"))).toBe(true);
  });

  test("does not classify unrelated login errors as private", () => {
    expect(isPrivateVideoError(new Error("LOGIN_REQUIRED: Sign in to confirm you're not a bot"))).toBe(false);
  });
});

describe("deleted video errors", () => {
  test("recognizes typed and YouTube player deletion messages", () => {
    expect(isDeletedVideoError(new DeletedVideoError())).toBe(true);
    expect(isDeletedVideoError(new Error("videoDetails missing (ERROR: Video unavailable)"))).toBe(true);
    expect(isDeletedVideoError(new Error("This video has been removed by the uploader"))).toBe(true);
  });

  test("recognizes localized deletion messages (fr/de/pl)", () => {
    expect(isDeletedVideoError(new Error("Vidéo non disponible"))).toBe(true);
    expect(isDeletedVideoError(new Error("Video nicht verfügbar"))).toBe(true);
    expect(isDeletedVideoError(new Error("Film niedostępny"))).toBe(true);
    expect(isDeletedVideoError(new Error("videoDetails missing (ERROR: Vidéo non disponible)"))).toBe(true);
  });

  test("does not classify transient or authentication failures as deletions", () => {
    expect(isDeletedVideoError(new Error("YouTube fetch failed (503)"))).toBe(false);
    expect(isDeletedVideoError(new Error("Sign in to confirm you're not a bot"))).toBe(false);
  });
});

test("uses the earliest authoritative availability verdict across watch, client and embed", () => {
  const deleted = new DeletedVideoError();
  const privateVideo = new PrivateVideoError();
  expect(firstAvailabilityFailure([deleted, new Error("temporary failure"), privateVideo])).toBeInstanceOf(DeletedVideoError);
  expect(firstAvailabilityFailure([new Error("temporary failure"), privateVideo, deleted])).toBeInstanceOf(PrivateVideoError);
  expect(firstAvailabilityFailure([new Error("timeout"), new Error("503")])).toBeNull();
});

describe("oEmbed availability", () => {
  test("treats only authoritative statuses as available or unavailable", () => {
    expect(videoOEmbedAvailabilityFromStatus(200)).toBe("available");
    expect(videoOEmbedAvailabilityFromStatus(401)).toBe("unavailable");
    expect(videoOEmbedAvailabilityFromStatus(403)).toBe("unavailable");
    expect(videoOEmbedAvailabilityFromStatus(404)).toBe("unavailable");
    expect(videoOEmbedAvailabilityFromStatus(429)).toBe("unknown");
    expect(videoOEmbedAvailabilityFromStatus(503)).toBe("unknown");
  });

  test("does not classify a deleted video's 200 Shorts route as a Short", async () => {
    const statuses = [200, 404];
    const fetchImpl = (async () => new Response(null, { status: statuses.shift() })) as unknown as typeof fetch;
    expect(await classifyIsShort("deleted", "Ordinary title", fetchImpl)).toBeNull();
    expect(statuses).toEqual([]);
  });
});
