import { describe, expect, test } from "bun:test";
import { createLoginThrottle, LOGIN_FAILURES_PER_ADDRESS, LOGIN_FAILURES_PER_PEER, LOGIN_FAILURES_PER_USERNAME, LOGIN_WINDOW_MS } from "./loginThrottle";

describe("login throttle", () => {
  test("locks a username after repeated failures, then releases after the window", () => {
    let t = 0;
    const throttle = createLoginThrottle(() => t);
    for (let i = 0; i < LOGIN_FAILURES_PER_USERNAME; i++) {
      expect(throttle.retryAfter("1.1.1.1", "Ann")).toBe(0);
      throttle.fail("1.1.1.1", "Ann");
    }
    expect(throttle.retryAfter("1.1.1.1", "ann")).toBe(LOGIN_WINDOW_MS / 1000);
    expect(throttle.retryAfter("2.2.2.2", "ann")).toBe(0);
    t = LOGIN_WINDOW_MS;
    expect(throttle.retryAfter("1.1.1.1", "ann")).toBe(0);
  });

  test("success clears the username count", () => {
    const throttle = createLoginThrottle(() => 0);
    for (let i = 0; i < LOGIN_FAILURES_PER_USERNAME - 1; i++) throttle.fail("a", "ann");
    throttle.succeed("a", "ann");
    throttle.fail("a", "ann");
    expect(throttle.retryAfter("a", "ann")).toBe(0);
  });

  test("an address is locked across usernames", () => {
    const throttle = createLoginThrottle(() => 0);
    for (let i = 0; i < LOGIN_FAILURES_PER_ADDRESS; i++) throttle.fail("a", `user${i}`);
    expect(throttle.retryAfter("a", "fresh")).toBeGreaterThan(0);
    expect(throttle.retryAfter("b", "fresh")).toBe(0);
  });

  test("success clears the username and gives back the attempt counted against the address", () => {
    const throttle = createLoginThrottle(() => 0);
    for (let i = 0; i < LOGIN_FAILURES_PER_ADDRESS - 1; i++) throttle.fail("a", `user${i}`);
    throttle.fail("a", "ann");
    expect(throttle.retryAfter("a", "fresh")).toBeGreaterThan(0);
    throttle.succeed("a", "ann");
    expect(throttle.retryAfter("a", "fresh")).toBe(0);
  });

  test("a failure is counted by one call, so attempts recorded up front hit the limit at once", () => {
    const throttle = createLoginThrottle(() => 0);
    let allowed = 0;
    for (let i = 0; i < 50; i++) {
      if (throttle.retryAfter("a", "ann") > 0) continue;
      throttle.fail("a", "ann");
      allowed++;
    }
    expect(allowed).toBe(LOGIN_FAILURES_PER_USERNAME);
  });

  test("an oversized username is bounded and expired entries are dropped", () => {
    let t = 0;
    const throttle = createLoginThrottle(() => t);
    const huge = "x".repeat(1_000_000);
    for (let i = 0; i < LOGIN_FAILURES_PER_USERNAME; i++) throttle.fail("a", huge);
    expect(throttle.retryAfter("a", huge)).toBeGreaterThan(0);
    for (let i = 0; i < 100; i++) throttle.fail(`h${i}`, `u${i}`);
    t = LOGIN_WINDOW_MS;
    throttle.fail("z", "z");
    expect(throttle.size()).toBe(2);
  });

  test("a peer that presents a new forwarded address for every guess is still stopped", () => {
    const throttle = createLoginThrottle(() => 0);
    for (let i = 0; i < LOGIN_FAILURES_PER_PEER; i++) {
      expect(throttle.retryAfter(`203.0.113.${i}`, "owner", "192.168.1.50")).toBe(0);
      throttle.fail(`203.0.113.${i}`, "owner", "192.168.1.50");
    }
    expect(throttle.retryAfter("198.51.100.7", "owner", "192.168.1.50")).toBeGreaterThan(0);
    expect(throttle.retryAfter("198.51.100.7", "owner", "192.168.1.51")).toBe(0);
  });
});
