import { describe, expect, test } from "bun:test";
import { MAX_ANSWER_BYTES, parseByteRange } from "./byteRange";

describe("byte ranges", () => {
  test("an open-ended range is bounded to one answer", () => {
    const size = MAX_ANSWER_BYTES * 3;
    expect(parseByteRange("bytes=0-", size)).toEqual({ start: 0, end: MAX_ANSWER_BYTES - 1 });
    expect(parseByteRange("bytes=100-", size)).toEqual({ start: 100, end: 100 + MAX_ANSWER_BYTES - 1 });
  });

  test("clamps to the end of the file and honours suffix ranges", () => {
    expect(parseByteRange("bytes=90-999", 100)).toEqual({ start: 90, end: 99 });
    expect(parseByteRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
  });

  test("distinguishes no range, unsatisfiable and malformed", () => {
    expect(parseByteRange(undefined, 100)).toBeNull();
    expect(parseByteRange("bytes=0-1,5-6", 100)).toBeNull();
    expect(parseByteRange("bytes=100-", 100)).toBe("unsatisfiable");
    expect(parseByteRange("bytes=5-2", 100)).toBe("unsatisfiable");
    expect(parseByteRange("bytes=-0", 100)).toBe("unsatisfiable");
  });
});
