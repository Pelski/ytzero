import type { WatchPlayerHandle } from "./playerHandle";

type CaptionTrack = { languageCode?: string; language_code?: string };
const code = (track: CaptionTrack) => (track.languageCode ?? track.language_code ?? "").replace(/_/g, "-").toLowerCase();
const pending = new WeakMap<WatchPlayerHandle, string>();

export function setIframeCaptions(player: WatchPlayerHandle, enabled: boolean, language: string): boolean {
  try {
    if (!player.setOption) return false;
    if (!enabled) { pending.delete(player); player.setOption("captions", "track", {}); return true; }
    pending.set(player, language);
    player.loadModule?.("captions");
    const tracks = player.getOption?.("captions", "tracklist");
    if (!Array.isArray(tracks) || !tracks.length) return false;
    const wanted = language.toLowerCase().replace(/_/g, "-");
    const selected = tracks.find((track) => code(track) === wanted)
      ?? tracks.find((track) => !wanted.startsWith("zh-") && code(track).split("-")[0] === wanted.split("-")[0])
      ?? tracks[0];
    player.setOption("captions", "track", selected);
    pending.delete(player);
    return true;
  } catch { return false; }
}

export function toggleIframeCaptions(player: WatchPlayerHandle, language: string): void {
  try {
    const track = player.getOption?.("captions", "track") as CaptionTrack | undefined;
    setIframeCaptions(player, !pending.has(player) && (!track || !code(track)), language);
  } catch {}
}

export function applyPendingIframeCaptions(player: WatchPlayerHandle): boolean | null {
  const language = pending.get(player);
  return language ? setIframeCaptions(player, true, language) : null;
}

/** Forget a caption request the current video never met, so the next video starts clean. */
export function clearPendingIframeCaptions(player: WatchPlayerHandle): void {
  pending.delete(player);
}
