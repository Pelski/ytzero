import { describe, expect, test } from "bun:test";
import { parseChannelLiveInfo } from "./youtube";

describe("channel /live metadata", () => {
  const watchCanonical = '<link rel="canonical" href="https://www.youtube.com/watch?v=cPkbpMRYC34">';

  test("reads an abandoned scheduled start in seconds from the canonical watch page", () => {
    const info = parseChannelLiveInfo(`${watchCanonical}<meta name="title" content="Late premiere"><script>{"isUpcoming":true,"scheduledStartTime":"1467550680"}</script>`);
    expect(info).toMatchObject({ videoId: "cPkbpMRYC34", isUpcoming: true, isLiveNow: false, scheduledStartTime: 1467550680000 });
  });

  test("keeps the actual live state and tolerates an unknown schedule", () => {
    expect(parseChannelLiveInfo(`${watchCanonical}<script>{"isLive":true}</script>`))
      .toMatchObject({ isLiveNow: true, isUpcoming: false, scheduledStartTime: null });
    expect(parseChannelLiveInfo('<link rel="canonical" href="https://www.youtube.com/channel/UC0000000000000000000000">'))
      .toBeNull();
  });
});
