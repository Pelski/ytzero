// Stable volume and Voice boost with the browser's Web Audio API. The video's
// sound is routed through one small chain:
//
//   video -> high-pass -> presence -> compressor -> make-up gain -> volume -> speakers
//
// A switch that is off leaves its stage neutral, so the chain stays in place: a
// media element can be wired into Web Audio only once. Once wired, the graph's
// volume stage owns the viewer's volume (the element itself stays at 1) so the
// compressor sees the signal at full level instead of an already-lowered one.

export interface AudioEnhanceMode {
  stableVolume: boolean;
  voiceBoost: boolean;
}

/** Browser-stored switches: machine-bound player preferences, never synced. */
export const STABLE_VOLUME_KEY = "ytzero.player.stableVolume";
export const VOICE_BOOST_KEY = "ytzero.player.voiceBoost";

export function readAudioEnhanceMode(storage: Pick<Storage, "getItem">): AudioEnhanceMode {
  return {
    stableVolume: storage.getItem(STABLE_VOLUME_KEY) === "1",
    voiceBoost: storage.getItem(VOICE_BOOST_KEY) === "1",
  };
}

export function writeAudioEnhanceMode(storage: Pick<Storage, "setItem">, mode: AudioEnhanceMode): void {
  storage.setItem(STABLE_VOLUME_KEY, mode.stableVolume ? "1" : "0");
  storage.setItem(VOICE_BOOST_KEY, mode.voiceBoost ? "1" : "0");
}

export interface EnhanceParameters {
  highpassHz: number;
  presenceGainDb: number;
  compressorThresholdDb: number;
  compressorKnee: number;
  compressorRatio: number;
  makeupGain: number;
}

/** Stage settings for a mode. A stage that is off is transparent (no filtering, ratio 1, gain 1). */
export function enhanceParameters(mode: AudioEnhanceMode): EnhanceParameters {
  return {
    // Voice boost: cut rumble below 150 Hz and lift the range where speech is clearest.
    highpassHz: mode.voiceBoost ? 150 : 10,
    presenceGainDb: mode.voiceBoost ? 7 : 0,
    // Stable volume: a high ratio squeezes loud parts toward the quiet ones.
    compressorThresholdDb: mode.stableVolume ? -32 : 0,
    compressorKnee: mode.stableVolume ? 24 : 0,
    compressorRatio: mode.stableVolume ? 6 : 1,
    makeupGain: mode.stableVolume ? 1.4 : 1,
  };
}

export interface AudioEnhancer {
  /** Apply the mode and the viewer's volume (0..1). The graph is built when a stage is first needed. */
  update(mode: AudioEnhanceMode, volume: number): void;
  /** True once the element's sound runs through the graph, which then owns the volume. */
  readonly ownsVolume: boolean;
  destroy(): void;
}

type ContextFactory = () => AudioContext | null;

const createBrowserContext: ContextFactory = () => {
  const Context: typeof AudioContext | undefined = Reflect.get(window, "AudioContext") ?? Reflect.get(window, "webkitAudioContext");
  return Context ? new Context() : null;
};

/**
 * Wires `video` into Web Audio on demand. Re-routing a playing element into a
 * suspended context silences it, and browsers keep contexts suspended until the
 * viewer has interacted with the page, so the graph is only built once the
 * context is actually running; until then the video plays unprocessed.
 */
export function createAudioEnhancer(
  video: HTMLMediaElement,
  options: { onGraphReady?: () => void; createContext?: ContextFactory } = {},
): AudioEnhancer {
  const createContext = options.createContext ?? createBrowserContext;
  let context: AudioContext | null = null;
  let nodes: {
    highpass: BiquadFilterNode;
    presence: BiquadFilterNode;
    compressor: DynamicsCompressorNode;
    makeup: GainNode;
    volume: GainNode;
  } | null = null;
  let mode: AudioEnhanceMode = { stableVolume: false, voiceBoost: false };
  let volume = 1;
  let failed = false;
  let waitingForGesture = false;

  const apply = () => {
    if (!context || !nodes) return;
    const parameters = enhanceParameters(mode);
    const at = context.currentTime;
    nodes.highpass.frequency.setValueAtTime(parameters.highpassHz, at);
    nodes.presence.gain.setValueAtTime(parameters.presenceGainDb, at);
    nodes.compressor.threshold.setValueAtTime(parameters.compressorThresholdDb, at);
    nodes.compressor.knee.setValueAtTime(parameters.compressorKnee, at);
    nodes.compressor.ratio.setValueAtTime(parameters.compressorRatio, at);
    nodes.makeup.gain.setValueAtTime(parameters.makeupGain, at);
    nodes.volume.gain.setValueAtTime(volume, at);
  };

  const build = () => {
    if (nodes || failed || !context || context.state !== "running") return;
    try {
      const source = context.createMediaElementSource(video);
      const highpass = context.createBiquadFilter();
      highpass.type = "highpass";
      const presence = context.createBiquadFilter();
      presence.type = "peaking";
      presence.frequency.value = 2800;
      presence.Q.value = 0.8;
      const compressor = context.createDynamicsCompressor();
      compressor.attack.value = 0.01;
      compressor.release.value = 0.3;
      const makeup = context.createGain();
      const volumeStage = context.createGain();
      source.connect(highpass).connect(presence).connect(compressor).connect(makeup).connect(volumeStage).connect(context.destination);
      nodes = { highpass, presence, compressor, makeup, volume: volumeStage };
    } catch {
      // The element is already wired elsewhere, or the sound is cross-origin: keep it unprocessed.
      failed = true;
      return;
    }
    apply();
    options.onGraphReady?.();
  };

  const onGesture = () => {
    window.removeEventListener("pointerdown", onGesture, true);
    window.removeEventListener("keydown", onGesture, true);
    waitingForGesture = false;
    void context?.resume().then(build, () => {});
  };

  const start = () => {
    if (nodes || failed || waitingForGesture) return;
    context ??= createContext();
    if (!context) {
      failed = true;
      return;
    }
    if (context.state === "running") {
      build();
      return;
    }
    waitingForGesture = true;
    window.addEventListener("pointerdown", onGesture, true);
    window.addEventListener("keydown", onGesture, true);
  };

  return {
    update(nextMode, nextVolume) {
      mode = nextMode;
      volume = nextVolume;
      if (nodes) apply();
      else if (mode.stableVolume || mode.voiceBoost) start();
    },
    get ownsVolume() { return nodes !== null; },
    destroy() {
      window.removeEventListener("pointerdown", onGesture, true);
      window.removeEventListener("keydown", onGesture, true);
      void context?.close().catch(() => {});
      context = null;
      nodes = null;
    },
  };
}
