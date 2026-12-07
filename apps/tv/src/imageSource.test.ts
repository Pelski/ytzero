import { describe, expect, test } from "bun:test";
import { YtZeroApi } from "./api";

describe("TV image authorization", () => {
  const api = new YtZeroApi("https://tv.example", "private-bearer");

  test("sends the bearer to protected images on the configured instance", () => {
    expect(api.avatarSource("/api/profiles/1/avatar")).toEqual({
      uri: "https://tv.example/api/profiles/1/avatar",
      headers: { Authorization: "Bearer private-bearer" },
    });
  });

  test("never sends the bearer to an external image origin", () => {
    expect(api.avatarSource("https://images.example/avatar.png")).toEqual({ uri: "https://images.example/avatar.png" });
    expect(api.thumbnailSource("//images.example/thumbnail.png")).toEqual({ uri: "https://images.example/thumbnail.png" });
  });
});
