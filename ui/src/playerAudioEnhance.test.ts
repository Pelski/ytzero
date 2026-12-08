import { afterEach, describe, expect, test as baseTest } from "bun:test";
import { createAudioEnhancer, enhanceParameters } from "./playerAudioEnhance";
import { readAudioEnhanceMode, writeAudioEnhanceMode } from "./playerAudioEnhanceMode";

class FakeParam {
  value = 0;
  setValueAtTime(value: number) { this.value = value; }
}

class FakeNode {
  connect<T>(next: T): T { return next; }
}

class FakeBiquad extends FakeNode {
  type = "";
  frequency = new FakeParam();
  gain = new FakeParam();
  Q = new FakeParam();
}

class FakeCompressor extends FakeNode {
  threshold = new FakeParam();
  knee = new FakeParam();
  ratio = new FakeParam();
  attack = new FakeParam();
  release = new FakeParam();
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
}

class FakeContext {
  state: "running" | "suspended" | "closed";
  currentTime = 0;
  destination = new FakeNode();
  gains: FakeGain[] = [];
  compressors: FakeCompressor[] = [];
  biquads: FakeBiquad[] = [];
  sources = 0;
  throwOnSource = false;
  constructor(state: "running" | "suspended") { this.state = state; }
  createMediaElementSource() {
    if (this.throwOnSource) throw new Error("already connected");
    this.sources++;
    return new FakeNode();
  }
  createBiquadFilter() { const node = new FakeBiquad(); this.biquads.push(node); return node; }
  createDynamicsCompressor() { const node = new FakeCompressor(); this.compressors.push(node); return node; }
  createGain() { const node = new FakeGain(); this.gains.push(node); return node; }
  async resume() { this.state = "running"; }
  async close() { this.state = "closed"; }
}

const video = {} as HTMLMediaElement;
const off = { stableVolume: false, voiceBoost: false };
const original = Object.getOwnPropertyDescriptor(globalThis, "window");

function installWindow() {
  Object.defineProperty(globalThis, "window", { value: new EventTarget(), configurable: true, writable: true });
}

afterEach(() => {
  if (original) Object.defineProperty(globalThis, "window", original);
  else Reflect.deleteProperty(globalThis, "window");
});

describe("audio enhancement parameters", () => {
  baseTest("a stage that is off is transparent and an enabled stage is not", () => {
    expect(enhanceParameters(off)).toEqual({ highpassHz: 10, presenceGainDb: 0, compressorThresholdDb: 0, compressorKnee: 0, compressorRatio: 1, makeupGain: 1 });
    const stable = enhanceParameters({ stableVolume: true, voiceBoost: false });
    expect(stable.compressorRatio > 1).toBe(true);
    expect(stable.compressorThresholdDb < 0).toBe(true);
    expect(stable.highpassHz).toBe(10);
    const voice = enhanceParameters({ stableVolume: false, voiceBoost: true });
    expect(voice.presenceGainDb > 0).toBe(true);
    expect(voice.highpassHz > 10).toBe(true);
    expect(voice.compressorRatio).toBe(1);
  });

  baseTest("the browser-stored switches round-trip and default to off", () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    expect(readAudioEnhanceMode(storage)).toEqual(off);
    writeAudioEnhanceMode(storage, { stableVolume: true, voiceBoost: false });
    expect(readAudioEnhanceMode(storage)).toEqual({ stableVolume: true, voiceBoost: false });
  });
});

describe("audio enhancer", () => {
  const test = (name: string, body: () => void | Promise<void>) => baseTest(name, () => { installWindow(); return body(); });

  test("does not touch the element until a stage is switched on", () => {
    let contexts = 0;
    const enhancer = createAudioEnhancer(video, { createContext: () => { contexts++; return new FakeContext("running") as unknown as AudioContext; } });
    enhancer.update(off, 0.5);
    expect(contexts).toBe(0);
    expect(enhancer.ownsVolume).toBe(false);
  });

  test("builds the graph in a running context, then owns the volume and keeps the chain when switched off", () => {
    const context = new FakeContext("running");
    let ready = 0;
    const enhancer = createAudioEnhancer(video, { createContext: () => context as unknown as AudioContext, onGraphReady: () => { ready++; } });
    enhancer.update({ stableVolume: true, voiceBoost: false }, 0.4);
    expect(enhancer.ownsVolume).toBe(true);
    expect(ready).toBe(1);
    expect(context.sources).toBe(1);
    expect(context.compressors[0]!.ratio.value).toBe(6);
    // The volume stage is the last gain node.
    expect(context.gains[context.gains.length - 1]!.gain.value).toBe(0.4);
    enhancer.update({ stableVolume: false, voiceBoost: false }, 0.8);
    expect(context.sources).toBe(1);
    expect(ready).toBe(1);
    expect(context.compressors[0]!.ratio.value).toBe(1);
    expect(context.gains[context.gains.length - 1]!.gain.value).toBe(0.8);
    expect(enhancer.ownsVolume).toBe(true);
  });

  test("a suspended context leaves the sound alone until the viewer interacts", async () => {
    const context = new FakeContext("suspended");
    const enhancer = createAudioEnhancer(video, { createContext: () => context as unknown as AudioContext });
    enhancer.update({ stableVolume: false, voiceBoost: true }, 1);
    expect(context.sources).toBe(0);
    expect(enhancer.ownsVolume).toBe(false);
    window.dispatchEvent(new Event("keydown"));
    await Promise.resolve();
    await Promise.resolve();
    expect(context.sources).toBe(1);
    expect(enhancer.ownsVolume).toBe(true);
    expect(context.biquads[1]!.gain.value > 0).toBe(true);
  });

  test("an element that cannot be wired stays unprocessed and is not retried", () => {
    const context = new FakeContext("running");
    context.throwOnSource = true;
    let created = 0;
    const enhancer = createAudioEnhancer(video, { createContext: () => { created++; return context as unknown as AudioContext; } });
    enhancer.update({ stableVolume: true, voiceBoost: false }, 1);
    enhancer.update({ stableVolume: true, voiceBoost: true }, 1);
    expect(enhancer.ownsVolume).toBe(false);
    expect(created).toBe(1);
  });
});
