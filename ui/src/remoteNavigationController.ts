/**
 * DOM adapter for remote (D-pad) navigation: arrow keys and WASD move focus between the
 * focusable elements of the active scope, Enter activates, and Back closes the topmost
 * overlay, leaves fullscreen or goes back in history. The rules live in `spatialNavigation.ts`
 * and `remoteNavigationPolicy.ts`; this file only reads the page and applies the result.
 *
 * Markup contract (all optional):
 * - `data-remote-focusable`  make a non-interactive element a stop (tabindex -1 is enough).
 * - `data-remote-skip`       never a stop (a duplicate link that Tab may still reach).
 * - `data-remote-group` / `data-remote-primary`  one stop per composite widget (video card); the
 *   other focusables inside are entered with the options key (X, Menu, Shift+Enter).
 * - `data-remote-player`     the player surface: Left/Right seek, Enter plays or pauses.
 * - `data-remote-start`      region that receives focus first when nothing is focused.
 * - `data-remote-layer`      a full-screen overlay that traps navigation like a dialog.
 * - `data-remote-native-keys` the region owns the arrow keys itself (Shorts).
 * - `data-remote-close`      the control that closes a custom modal on Back.
 */
import { shortcutKeyboardEventInit, type ShortcutAction, type ShortcutBindings } from "./keyboardShortcuts";
import { classifyRemoteKey, remoteKeyApplies, reservedLetterCodes, resolveBack, resolveTextFieldKey } from "./remoteNavigationPolicy";
import { readRemoteNavigationEnabled, subscribeRemoteNavigationEnabled } from "./remoteNavigationMode";
import {
  pickNearest,
  resolveGroupEntry,
  resolveGroupExit,
  resolveMove,
  topmostLayer,
  type Direction,
  type NavItem,
  type Rect,
} from "./spatialNavigation";

const LAYER_SELECTOR = '[role="dialog"], [role="alertdialog"], [aria-modal="true"], .ui-floating-popover__content, [data-remote-layer]';
const STOP_SELECTOR = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex], [contenteditable=""], [contenteditable="true"], [data-remote-focusable]';
const NATIVE_KEYS_SELECTOR = "[data-remote-native-keys]";
const PLAYER_SELECTOR = "[data-remote-player]";
const SCROLL_STEP = 0.8;
const LAZY_LOAD_WAIT_MS = 1500;
const LAZY_POLL_MS = 100;

/** Inputs that are not typed into: they navigate like buttons (a range slider keeps Left/Right). */
const NON_TEXT_INPUTS = new Set(["button", "submit", "reset", "checkbox", "radio", "range", "file", "color", "image", "hidden"]);
const NATIVE_ACTIVATION = 'button, a[href], input, select, textarea, summary, [contenteditable=""], [contenteditable="true"]';
const CLICKABLE_ROLES = '[data-remote-focusable], [role="button"], [role="link"], [role="menuitem"], [role="option"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"]';

export type RemoteNavigationHost = {
  /** Go back in history (-1) or to a path. */
  navigate: (to: number | string) => void;
  bindings: () => ShortcutBindings;
};

type Snapshot = {
  items: NavItem[];
  elements: Map<string, HTMLElement>;
  ids: Map<Element, string>;
  openLayers: string[];
  layerElements: Map<string, HTMLElement>;
};

function isVisible(element: Element): boolean {
  if (typeof element.checkVisibility === "function") return element.checkVisibility({ checkVisibilityCSS: true });
  return element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden";
}

function isLayerOpen(element: HTMLElement): boolean {
  return element.getAttribute("data-state") !== "closed" && !element.closest("[inert]") && isVisible(element);
}

function isStop(element: HTMLElement): boolean {
  if (element.hasAttribute("data-remote-skip") || element.closest("[inert]")) return false;
  if (element.matches(":disabled") || element.getAttribute("aria-disabled") === "true") return false;
  if (element.tabIndex < 0 && !element.hasAttribute("data-remote-focusable")) return false;
  return isVisible(element);
}

/** Visually hidden inputs (checkbox, radio) are navigated by the label that draws them. */
function stopRect(element: HTMLElement): Rect | null {
  let box = element.getBoundingClientRect();
  if (box.width * box.height < 4) box = (element.closest("label") ?? element.parentElement)?.getBoundingClientRect() ?? box;
  return box.width * box.height < 4 ? null : box;
}

function snapshot(): Snapshot {
  const layerElements = new Map<string, HTMLElement>();
  const layerIds = new Map<Element, string>();
  for (const element of document.querySelectorAll<HTMLElement>(LAYER_SELECTOR)) {
    if (!isLayerOpen(element)) continue;
    const id = `layer-${layerIds.size}`;
    layerIds.set(element, id);
    layerElements.set(id, element);
  }
  const items: NavItem[] = [];
  const elements = new Map<string, HTMLElement>();
  const ids = new Map<Element, string>();
  const groupIds = new Map<Element, string>();
  for (const element of document.querySelectorAll<HTMLElement>(STOP_SELECTOR)) {
    if (!isStop(element)) continue;
    let layerElement = element.closest(LAYER_SELECTOR);
    while (layerElement && !layerIds.has(layerElement)) {
      if (layerElement.getAttribute("data-state") === "closed") break;
      layerElement = layerElement.parentElement?.closest(LAYER_SELECTOR) ?? null;
    }
    if (layerElement && !layerIds.has(layerElement)) continue;
    const rect = stopRect(element);
    if (!rect) continue;
    const groupElement = element.closest("[data-remote-group]");
    if (groupElement && !groupIds.has(groupElement)) groupIds.set(groupElement, `group-${groupIds.size}`);
    const id = `stop-${items.length}`;
    ids.set(element, id);
    elements.set(id, element);
    let parentElement = element.parentElement;
    while (parentElement && !ids.has(parentElement)) parentElement = parentElement.parentElement;
    items.push({
      id, rect, layer: layerElement ? layerIds.get(layerElement) ?? null : null,
      group: groupElement ? groupIds.get(groupElement) : null,
      primary: element.hasAttribute("data-remote-primary"),
      parent: parentElement ? ids.get(parentElement) ?? null : null,
      enters: element.hasAttribute("data-remote-player"),
    });
  }
  // A group without a visible primary stop would be unreachable; expose its stops directly.
  const withPrimary = new Set(items.filter((item) => item.group && item.primary).map((item) => item.group));
  for (const item of items) if (item.group && !withPrimary.has(item.group)) item.group = null;
  return { items, elements, ids, openLayers: [...layerElements.keys()], layerElements };
}

/** Whether focus is in something the user types into or picks from natively; it owns every key. */
function isEditing(element: Element | null): boolean {
  if (!(element instanceof HTMLElement)) return false;
  if (element instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(element.type);
  return element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement || element.isContentEditable;
}

function isSlider(element: Element): boolean {
  return (element instanceof HTMLInputElement && element.type === "range") || element.getAttribute("role") === "slider";
}

function canScroll(scroller: Element, direction: Direction): boolean {
  const vertical = direction === "up" || direction === "down";
  const position = vertical ? scroller.scrollTop : scroller.scrollLeft;
  const max = vertical ? scroller.scrollHeight - scroller.clientHeight : scroller.scrollWidth - scroller.clientWidth;
  return direction === "up" || direction === "left" ? position > 1 : position < max - 1;
}

/**
 * The container the page would scroll to reveal more content in `direction`: the nearest
 * scrollable ancestor, else the document unless focus lives in fixed chrome (sidebar, top bar) or an overlay.
 */
function scrollerFor(from: Element, direction: Direction): Element | null {
  const vertical = direction === "up" || direction === "down";
  for (let element = from.parentElement; element && element !== document.body && element !== document.documentElement; element = element.parentElement) {
    const style = getComputedStyle(element);
    if (style.position === "fixed" || style.position === "sticky") return null;
    const overflow = vertical ? style.overflowY : style.overflowX;
    const overflows = vertical ? element.scrollHeight > element.clientHeight + 1 : element.scrollWidth > element.clientWidth + 1;
    if ((overflow === "auto" || overflow === "scroll") && overflows) return canScroll(element, direction) ? element : null;
    if (element.matches(LAYER_SELECTOR)) return null; // an overlay never scrolls the page behind it
  }
  const root = document.scrollingElement ?? document.documentElement;
  return canScroll(root, direction) ? root : null;
}

function sleep(ms: number): Promise<void> { return new Promise((resolve) => window.setTimeout(resolve, ms)); }

export function startRemoteNavigation(host: RemoteNavigationHost): () => void {
  let token = 0;
  let layerOpenAtKeyDown = false;

  const playerPresent = () => document.querySelector(PLAYER_SELECTOR) !== null;
  const reserved = () => reservedLetterCodes(host.bindings(), playerPresent());

  const focusStop = (element: HTMLElement) => {
    element.focus({ preventScroll: true });
    element.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const dispatchAction = (action: ShortcutAction, target: Element): boolean => {
    const init = shortcutKeyboardEventInit(host.bindings()[action]);
    return init ? !target.dispatchEvent(new KeyboardEvent("keydown", init)) : false;
  };

  const initialStop = (shot: Snapshot): HTMLElement | null => {
    const scope = topmostLayer(shot.openLayers);
    const pool = shot.items.filter((item) => item.layer === scope && (!item.group || item.primary));
    const inViewport = (item: NavItem) => item.rect.bottom > 0 && item.rect.top < window.innerHeight && item.rect.right > 0 && item.rect.left < window.innerWidth;
    const start = scope === null ? pool.filter((item) => shot.elements.get(item.id)?.closest("[data-remote-start]")) : [];
    const pick = [start, pool].flatMap((list) => [list.filter(inViewport)[0], list[0]]).find(Boolean);
    return pick ? shot.elements.get(pick.id) ?? null : null;
  };

  const activeStop = (shot: Snapshot) => {
    for (let element: Element | null = document.activeElement; element && element !== document.body; element = element.parentElement) {
      const id = shot.ids.get(element);
      if (id) return { id, rect: undefined as Rect | undefined };
    }
    const element = document.activeElement;
    return { id: null, rect: element && element !== document.body ? element.getBoundingClientRect() : undefined };
  };

  const pickTarget = (direction: Direction): HTMLElement | null => {
    const shot = snapshot();
    const current = activeStop(shot);
    if (!current.id && !current.rect) return initialStop(shot);
    const id = resolveMove({ items: shot.items, activeId: current.id, activeRect: current.rect, direction, openLayers: shot.openLayers });
    return id ? shot.elements.get(id) ?? null : null;
  };

  /** No stop in that direction: reveal more content (lazy grids load on scroll) and keep looking. */
  const continueBeyondEdge = async (direction: Direction, origin: Element, mine: number) => {
    const scroller = scrollerFor(origin, direction);
    if (!scroller) return;
    const vertical = direction === "up" || direction === "down";
    const sign = direction === "down" || direction === "right" ? 1 : -1;
    const deadline = performance.now() + LAZY_LOAD_WAIT_MS;
    while (mine === token && performance.now() < deadline) {
      if (canScroll(scroller, direction)) {
        const step = (vertical ? window.innerHeight : window.innerWidth) * SCROLL_STEP * sign;
        if (scroller === document.scrollingElement || scroller === document.documentElement) window.scrollBy(vertical ? { top: step } : { left: step });
        else scroller.scrollBy(vertical ? { top: step } : { left: step });
      }
      await sleep(LAZY_POLL_MS);
      if (mine !== token || !origin.isConnected) return;
      const target = pickTarget(direction);
      if (target) { focusStop(target); return; }
    }
  };

  const move = (direction: Direction) => {
    const mine = ++token;
    const origin = document.activeElement ?? document.body;
    const target = pickTarget(direction);
    if (target) focusStop(target);
    else if (origin !== document.body) void continueBeyondEdge(direction, origin, mine);
  };

  /** Escape out of a field: focus the nearest stop (the search button next to the box), else just blur. */
  const leaveTextField = (element: HTMLElement) => {
    const shot = snapshot();
    const id = shot.ids.get(element);
    const rect = shot.items.find((candidate) => candidate.id === id)?.rect ?? element.getBoundingClientRect();
    const scope = topmostLayer(shot.openLayers);
    const pool = shot.items.filter((candidate) => candidate.layer === scope && candidate.id !== id && (!candidate.group || candidate.primary));
    const target = shot.elements.get(pickNearest(rect, pool)?.id ?? "");
    if (target) focusStop(target);
    else element.blur();
  };

  const enterOrLeaveGroup = () => {
    const shot = snapshot();
    const current = activeStop(shot);
    const entry = resolveGroupEntry(shot.items, current.id);
    const target = entry ?? resolveGroupExit(shot.items, current.id);
    const element = target ? shot.elements.get(target) : null;
    if (element) focusStop(element);
  };

  const closeTopLayer = () => {
    const shot = snapshot();
    const layer = shot.layerElements.get(topmostLayer(shot.openLayers) ?? "");
    layer?.querySelector<HTMLElement>("[data-remote-close]")?.click();
  };

  const nativeKeysRegion = () => document.querySelector(NATIVE_KEYS_SELECTOR) !== null;

  /** Focus is on the player itself or on its non-interactive surface (the video), not on one of its controls. */
  const onPlayerSurface = (target: Element) => target.matches(PLAYER_SELECTOR) || (target.closest(PLAYER_SELECTOR) !== null && !(target instanceof HTMLElement && isStop(target)));

  const handleDirection = (event: KeyboardEvent, direction: Direction, letter: boolean, target: Element) => {
    const onPlayer = onPlayerSurface(target);
    if (!onPlayer && !letter && isSlider(target) && (direction === "left" || direction === "right")) return; // the slider adjusts itself
    event.preventDefault();
    event.stopPropagation();
    if (onPlayer && (direction === "left" || direction === "right")) {
      dispatchAction(direction === "left" ? "seekBack" : "seekForward", target);
      return;
    }
    move(direction);
  };

  const onKeyDownCapture = (event: KeyboardEvent) => {
    if (!event.isTrusted || event.isComposing) return;
    token += 1;
    layerOpenAtKeyDown = snapshot().openLayers.length > 0;
    if (event.defaultPrevented) return;
    const target = document.activeElement ?? document.body;
    const key = classifyRemoteKey(event, reserved());
    if (!remoteKeyApplies(key, isEditing(target)) || nativeKeysRegion()) return;

    if (key.type === "direction") handleDirection(event, key.direction, key.letter, target);
    else if (key.type === "options") {
      event.preventDefault();
      event.stopPropagation();
      enterOrLeaveGroup();
    } else if (key.type === "activate" && onPlayerSurface(target)) {
      event.preventDefault();
      event.stopPropagation();
      dispatchAction("togglePlay", target);
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!event.isTrusted || event.isComposing) return;
    const target = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (isEditing(target)) {
      // Typing owns the keyboard; Escape is the one way out, after the field's own handlers ran.
      if (target?.isConnected && resolveTextFieldKey(event.key, event.defaultPrevented) === "leave") {
        event.preventDefault();
        leaveTextField(target);
      }
      return;
    }
    const key = classifyRemoteKey(event);
    if (!key || nativeKeysRegion()) return;

    if (key.type === "back") {
      if (event.key === "Escape" && layerOpenAtKeyDown) { if (!event.defaultPrevented) closeTopLayer(); return; }
      let handled = event.defaultPrevented;
      if (layerOpenAtKeyDown) {
        event.preventDefault();
        (target ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
        closeTopLayer();
      } else if (!handled && event.key !== "Escape") handled = dispatchAction("close", target ?? document.body);
      const shot = snapshot();
      const action = resolveBack({
        layerOpen: layerOpenAtKeyDown,
        focusInGroup: Boolean(resolveGroupExit(shot.items, activeStop(shot).id)),
        handledByPage: handled,
        fullscreen: document.fullscreenElement !== null,
        canGoBack: ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0,
        atRoot: window.location.pathname === "/",
      });
      if (action === "none" || action === "close-layer") return;
      event.preventDefault();
      if (action === "focus-group-primary") enterOrLeaveGroup();
      else if (action === "exit-fullscreen") void document.exitFullscreen?.();
      else if (action === "history-back") host.navigate(-1);
      else host.navigate("/");
    } else if (key.type === "activate" && target && !event.defaultPrevented) {
      const native = target.matches(NATIVE_ACTIVATION);
      const checkable = target instanceof HTMLInputElement && (target.type === "checkbox" || target.type === "radio");
      const link = target instanceof HTMLAnchorElement && event.key === " ";
      if ((!native && target.matches(CLICKABLE_ROLES)) || link || (checkable && event.key === "Enter")) {
        event.preventDefault();
        target.click();
      }
    }
  };

  /** Handlers exist only while the preference is on, so switching it off restores stock behaviour exactly. */
  let detach: (() => void) | null = null;
  const apply = () => {
    const enabled = readRemoteNavigationEnabled();
    if (enabled && !detach) {
      window.addEventListener("keydown", onKeyDownCapture, true);
      window.addEventListener("keydown", onKeyDown);
      document.documentElement.dataset.remoteNav = "on";
      detach = () => {
        window.removeEventListener("keydown", onKeyDownCapture, true);
        window.removeEventListener("keydown", onKeyDown);
        delete document.documentElement.dataset.remoteNav;
      };
    } else if (!enabled && detach) {
      detach();
      detach = null;
    }
  };

  const unsubscribe = subscribeRemoteNavigationEnabled(apply);
  apply();
  return () => { unsubscribe(); detach?.(); detach = null; };
}
