// The Stable volume / Voice boost switches. Kept apart from the Web Audio graph
// (playerAudioEnhance.ts) so the player can read them without loading the graph.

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

/** Whether any stage is on, i.e. whether the graph is needed at all. */
export function audioEnhanceActive(mode: AudioEnhanceMode): boolean {
  return mode.stableVolume || mode.voiceBoost;
}
