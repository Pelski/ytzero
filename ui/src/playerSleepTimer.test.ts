import { describe, expect, test } from "bun:test";
import { createSleepTimer, sleepMinutesLeft, type SleepTimerClock } from "./playerSleepTimer";

function fakeClock() {
  let now = 1_000_000;
  let nextHandle = 1;
  const pending = new Map<number, { at: number; callback: () => void }>();
  const clock: SleepTimerClock = {
    now: () => now,
    setTimeout: (callback, milliseconds) => {
      const handle = nextHandle++;
      pending.set(handle, { at: now + milliseconds, callback });
      return handle;
    },
    clearTimeout: (handle) => { pending.delete(handle as number); },
  };
  return {
    clock,
    pending,
    advance(milliseconds: number) {
      now += milliseconds;
      for (const [handle, timer] of [...pending]) {
        if (timer.at > now) continue;
        pending.delete(handle);
        timer.callback();
      }
    },
  };
}

describe("sleep timer", () => {
  test("a timed timer pauses every registered player once and then turns itself off", () => {
    const fake = fakeClock();
    const timer = createSleepTimer(fake.clock);
    let paused = 0;
    timer.onFire(() => { paused++; });
    timer.set(5);
    expect(timer.snapshot()).toEqual({ endsAt: 1_000_000 + 300_000, atEnd: false });
    fake.advance(299_999);
    expect(paused).toBe(0);
    fake.advance(1);
    expect(paused).toBe(1);
    expect(timer.snapshot()).toEqual({ endsAt: null, atEnd: false });
    fake.advance(600_000);
    expect(paused).toBe(1);
  });

  test("choosing again replaces the running timer and Off cancels it", () => {
    const fake = fakeClock();
    const timer = createSleepTimer(fake.clock);
    let paused = 0;
    timer.onFire(() => { paused++; });
    timer.set(5);
    timer.set(10);
    expect(fake.pending.size).toBe(1);
    fake.advance(300_000);
    expect(paused).toBe(0);
    fake.advance(300_000);
    expect(paused).toBe(1);
    timer.set(15);
    timer.set(null);
    expect(fake.pending.size).toBe(0);
    expect(timer.snapshot()).toEqual({ endsAt: null, atEnd: false });
    timer.set(0);
    expect(fake.pending.size).toBe(0);
  });

  test("End of video has no clock and is consumed exactly once", () => {
    const fake = fakeClock();
    const timer = createSleepTimer(fake.clock);
    let paused = 0;
    timer.onFire(() => { paused++; });
    timer.set("end");
    expect(fake.pending.size).toBe(0);
    expect(timer.snapshot()).toEqual({ endsAt: null, atEnd: true });
    fake.advance(3_600_000);
    expect(paused).toBe(0);
    expect(timer.consumeEnd()).toBe(true);
    expect(timer.consumeEnd()).toBe(false);
    expect(timer.snapshot().atEnd).toBe(false);
  });

  test("switching from a timed timer to End of video drops the clock", () => {
    const fake = fakeClock();
    const timer = createSleepTimer(fake.clock);
    let paused = 0;
    timer.onFire(() => { paused++; });
    timer.set(5);
    timer.set("end");
    fake.advance(600_000);
    expect(paused).toBe(0);
    expect(timer.snapshot()).toEqual({ endsAt: null, atEnd: true });
  });

  test("subscribers see each change and an unregistered player is not paused", () => {
    const fake = fakeClock();
    const timer = createSleepTimer(fake.clock);
    let changes = 0;
    const stop = timer.subscribe(() => { changes++; });
    let paused = 0;
    const forget = timer.onFire(() => { paused++; });
    timer.set(5);
    timer.set(null);
    expect(changes).toBe(2);
    stop();
    timer.set("end");
    expect(changes).toBe(2);
    timer.set(5);
    forget();
    fake.advance(300_000);
    expect(paused).toBe(0);
  });

  test("minutes left round up and never read zero", () => {
    expect(sleepMinutesLeft(1_000_000 + 300_000, 1_000_000)).toBe(5);
    expect(sleepMinutesLeft(1_000_000 + 60_001, 1_000_000)).toBe(2);
    expect(sleepMinutesLeft(1_000_000 + 1, 1_000_000)).toBe(1);
    expect(sleepMinutesLeft(1_000_000 - 5, 1_000_000)).toBe(1);
  });
});
