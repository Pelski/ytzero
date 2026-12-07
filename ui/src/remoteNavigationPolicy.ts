/**
 * Key semantics of remote (D-pad) navigation: which keys mean what, how a text
 * field lets the user out, and what "Back" closes. Pure so the rules are testable
 * without a browser; the DOM controller supplies the facts.
 */
import type { Direction } from "./spatialNavigation";
import type { ShortcutBindings } from "./keyboardShortcuts";

type KeyEventLike = { key: string; code: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean };

export type RemoteKey =
  | { type: "direction"; direction: Direction; letter: boolean }
  | { type: "activate" }
  | { type: "options" }
  | { type: "back" };

const ARROWS: Record<string, Direction> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
const WASD: Record<string, Direction> = { KeyA: "left", KeyD: "right", KeyW: "up", KeyS: "down" };
const BACK_KEYS = new Set(["Escape", "Backspace", "BrowserBack", "GoBack"]);
const OPTIONS_CODE = "KeyX";

/**
 * Single-letter keys (W, A, S, D, X) that a configured player shortcut already owns.
 * Precedence rule: while a player is on screen its shortcuts win, because those keys
 * would otherwise be taken away from people who rebound or rely on them (S = screenshot
 * by default); on every other page there is no shortcut to protect and the letters navigate.
 */
export function reservedLetterCodes(bindings: ShortcutBindings, shortcutsActive: boolean): ReadonlySet<string> {
  const reserved = new Set<string>();
  if (!shortcutsActive) return reserved;
  const letters = new Set([...Object.keys(WASD), OPTIONS_CODE]);
  for (const chord of Object.values(bindings)) if (chord && letters.has(chord)) reserved.add(chord);
  return reserved;
}

/** Classify a key press; `null` means it is not a remote-navigation key (or carries a modifier). */
export function classifyRemoteKey(event: KeyEventLike, reserved: ReadonlySet<string> = new Set()): RemoteKey | null {
  if (event.ctrlKey || event.altKey || event.metaKey) return null;
  if (event.shiftKey) return event.key === "Enter" ? { type: "options" } : null;
  const arrow = ARROWS[event.key];
  if (arrow) return { type: "direction", direction: arrow, letter: false };
  if (event.key === "Enter" || event.key === " ") return { type: "activate" };
  if (BACK_KEYS.has(event.key)) return { type: "back" };
  if (event.key === "ContextMenu") return { type: "options" };
  if (reserved.has(event.code)) return null;
  const letter = WASD[event.code];
  if (letter) return { type: "direction", direction: letter, letter: true };
  return event.code === OPTIONS_CODE ? { type: "options" } : null;
}

/** Remote navigation only acts on a key outside editable fields; inside them every key is native. */
export function remoteKeyApplies(key: RemoteKey | null, editing: boolean): key is RemoteKey {
  return key !== null && !editing;
}

/**
 * While a field is being edited (text-like inputs, textarea, select, contenteditable) it owns the
 * keyboard: arrows, WASD, Backspace, Enter, Space and the rest keep their native behaviour. Escape
 * stops editing and leaves the field armed (focused, navigable); it runs after the field's own
 * handlers, so a search box first closes its suggestions.
 */
export function resolveTextFieldKey(key: string, handledByField: boolean): "native" | "arm" {
  return key === "Escape" && !handledByField ? "arm" : "native";
}

export type ArmedFieldAction = "edit" | "remote" | "block" | "native";

/**
 * A field reached by remote navigation is armed: it is focused, but typing has not started.
 * Enter or Space starts editing, remote keys keep navigating (Back goes back rather than
 * deleting a character), other printable keys are swallowed so nothing is typed by accident,
 * and the rest (Tab, Home, …) stay native.
 */
export function resolveArmedFieldKey(key: RemoteKey | null, printable: boolean): ArmedFieldAction {
  if (key?.type === "activate") return "edit";
  if (key) return "remote";
  return printable ? "block" : "native";
}

export type BackContext = {
  /** A dialog, popover or menu was open when the key went down. */
  layerOpen: boolean;
  /** Focus is on a secondary stop of a group (a card's action button). */
  focusInGroup: boolean;
  /** Something else (cinema mode, a player handler) already consumed the key. */
  handledByPage: boolean;
  fullscreen: boolean;
  canGoBack: boolean;
  atRoot: boolean;
};

export type BackAction = "none" | "close-layer" | "focus-group-primary" | "exit-fullscreen" | "history-back" | "go-home";

/**
 * What Back does, in priority order: the topmost overlay, a group's secondary focus, fullscreen,
 * then history. An open overlay always absorbs the key so Back never navigates behind it.
 */
export function resolveBack(context: BackContext): BackAction {
  if (context.layerOpen) return "close-layer";
  if (context.handledByPage) return "none";
  if (context.focusInGroup) return "focus-group-primary";
  if (context.fullscreen) return "exit-fullscreen";
  if (context.canGoBack) return "history-back";
  return context.atRoot ? "none" : "go-home";
}
