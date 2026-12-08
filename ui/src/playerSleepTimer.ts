import { useEffect, useRef, useSyncExternalStore } from "react";

/** Timer lengths the player offers, in minutes. */
export const SLEEP_TIMER_MINUTES = [5, 10, 15, 30, 45, 60] as const;

/** A number of minutes, `"end"` to stop when the current video ends, or `null` for off. */
export type SleepTimerValue = number | "end" | null;

export interface SleepTimerSnapshot {
  /** When a timed timer fires, in epoch milliseconds; null when none is running. */
  endsAt: number | null;
  /** The timer waits for the video to end instead of a clock. */
  atEnd: boolean;
}

export interface SleepTimerClock {
  now: () => number;
  setTimeout: (callback: () => void, milliseconds: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

const systemClock: SleepTimerClock = {
  now: () => Date.now(),
  setTimeout: (callback, milliseconds) => window.setTimeout(callback, milliseconds),
  clearTimeout: (handle) => window.clearTimeout(handle as number),
};

/** Whole minutes left, rounded up so the last minute never reads "0 min". */
export function sleepMinutesLeft(endsAt: number, now: number): number {
  return Math.max(1, Math.ceil((endsAt - now) / 60_000));
}

/**
 * The timer lives outside React so it survives autoplay moving to the next
 * video, which creates the player component again. Players register a handler
 * that pauses them when a timed timer runs out.
 */
export function createSleepTimer(clock: SleepTimerClock = systemClock) {
  let snapshot: SleepTimerSnapshot = { endsAt: null, atEnd: false };
  let handle: unknown = null;
  const listeners = new Set<() => void>();
  const handlers = new Set<() => void>();

  const publish = (next: SleepTimerSnapshot) => {
    snapshot = next;
    for (const listener of listeners) listener();
  };

  const cancel = () => {
    if (handle !== null) clock.clearTimeout(handle);
    handle = null;
  };

  function set(value: SleepTimerValue): void {
    cancel();
    if (typeof value === "number" && value > 0) {
      const endsAt = clock.now() + value * 60_000;
      handle = clock.setTimeout(() => {
        handle = null;
        publish({ endsAt: null, atEnd: false });
        for (const handler of [...handlers]) handler();
      }, value * 60_000);
      publish({ endsAt, atEnd: false });
      return;
    }
    publish({ endsAt: null, atEnd: value === "end" });
  }

  return {
    set,
    snapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** Registers what happens when a timed timer fires; returns the unregister function. */
    onFire(handler: () => void) {
      handlers.add(handler);
      return () => { handlers.delete(handler); };
    },
    /** Called when a video ends: true once when "End of video" was chosen, clearing it. */
    consumeEnd(): boolean {
      if (!snapshot.atEnd) return false;
      publish({ endsAt: null, atEnd: false });
      return true;
    },
  };
}

export const sleepTimer = createSleepTimer();

/** The watch page calls this when a video ends; true means stay here instead of moving on. */
export function consumeSleepEnd(): boolean {
  return sleepTimer.consumeEnd();
}

/** The shared sleep timer's state and setter; `onFire` pauses the calling player. */
export function useSleepTimer(onFire: () => void): SleepTimerSnapshot & { set: (value: SleepTimerValue) => void } {
  const snapshot = useSyncExternalStore(sleepTimer.subscribe, sleepTimer.snapshot);
  const onFireRef = useRef(onFire);
  onFireRef.current = onFire;
  useEffect(() => sleepTimer.onFire(() => onFireRef.current()), []);
  return { ...snapshot, set: sleepTimer.set };
}
