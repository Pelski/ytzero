/**
 * Pure geometry and scope rules for D-pad (remote control) navigation.
 *
 * The DOM adapter in `remoteNavigationController.ts` turns focusable elements
 * into `NavItem`s; everything here works on plain rectangles so the selection
 * rules stay testable without a browser.
 */
export type Direction = "left" | "right" | "up" | "down";
export type Rect = { left: number; top: number; right: number; bottom: number };

/**
 * One focusable stop.
 * - `layer` is the id of the nearest open dialog/popover/menu around it (`null` = the page).
 * - `group` ties a stop to a composite widget such as a video card; only its `primary` stop is
 *   reachable with plain arrows, the others are entered with the options key.
 * - `parent` is the nearest enclosing stop. A stop with `enters` (the player) is a container: arrows
 *   step into the stops inside it and back out to it, judged by centers because they overlap it.
 */
export type NavItem = { id: string; rect: Rect; layer: string | null; group?: string | null; primary?: boolean; parent?: string | null; enters?: boolean };

/** Candidates may start this far behind the focused element's leading edge (sub-pixel and ragged-grid slack). */
const EDGE_TOLERANCE = 4;
const ORTHOGONAL_GAP_WEIGHT = 2.5;
const CENTER_OFFSET_WEIGHT = 0.35;

export const DIRECTIONS: readonly Direction[] = ["left", "right", "up", "down"];

const centerX = (rect: Rect) => (rect.left + rect.right) / 2;
const centerY = (rect: Rect) => (rect.top + rect.bottom) / 2;
const isHorizontal = (direction: Direction) => direction === "left" || direction === "right";

/**
 * How well `to` continues `from` in `direction`; lower is better, `null` when it lies elsewhere.
 * `center` mode only compares centers and is used for stops nested inside the focused widget,
 * whose rectangles overlap the focused one.
 */
export function directionalScore(from: Rect, to: Rect, direction: Direction, mode: "edge" | "center" = "edge"): number | null {
  const horizontal = isHorizontal(direction);
  const forward = direction === "right" || direction === "down" ? 1 : -1;
  const fromCenter = horizontal ? centerX(from) : centerY(from);
  const toCenter = horizontal ? centerX(to) : centerY(to);
  if ((toCenter - fromCenter) * forward <= 0) return null;

  const fromNear = horizontal ? (forward > 0 ? from.right : from.left) : (forward > 0 ? from.bottom : from.top);
  const toNear = horizontal ? (forward > 0 ? to.left : to.right) : (forward > 0 ? to.top : to.bottom);
  const toFar = horizontal ? (forward > 0 ? to.right : to.left) : (forward > 0 ? to.bottom : to.top);
  const behind = (fromNear - toNear) * forward; // > 0: candidate starts before the leading edge
  if (mode === "edge" && (behind > EDGE_TOLERANCE || (toFar - fromNear) * forward <= 0)) return null;

  const primaryGap = Math.max(0, (toNear - fromNear) * forward);
  const fromStart = horizontal ? from.top : from.left;
  const fromEnd = horizontal ? from.bottom : from.right;
  const toStart = horizontal ? to.top : to.left;
  const toEnd = horizontal ? to.bottom : to.right;
  const overlaps = Math.min(fromEnd, toEnd) > Math.max(fromStart, toStart);
  const orthogonalGap = overlaps ? 0 : Math.max(toStart - fromEnd, fromStart - toEnd);
  const centerOffset = Math.abs((toStart + toEnd) / 2 - (fromStart + fromEnd) / 2);
  return primaryGap + ORTHOGONAL_GAP_WEIGHT * orthogonalGap + CENTER_OFFSET_WEIGHT * centerOffset;
}

/** The best candidate in `direction`; ties keep input (DOM) order. */
export function pickNext<T extends { rect: Rect }>(from: Rect, direction: Direction, candidates: readonly T[], mode: "edge" | "center" = "edge"): T | null {
  let best: T | null = null;
  let bestScore = Infinity;
  for (const candidate of candidates) {
    const score = directionalScore(from, candidate.rect, direction, mode);
    if (score !== null && score < bestScore) { best = candidate; bestScore = score; }
  }
  return best;
}

/** The candidate closest to `from` regardless of direction (entering a scope, leaving a text field). */
export function pickNearest<T extends { rect: Rect }>(from: Rect, candidates: readonly T[]): T | null {
  let best: T | null = null;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    const distance = Math.hypot(centerX(candidate.rect) - centerX(from), centerY(candidate.rect) - centerY(from));
    if (distance < bestDistance) { best = candidate; bestDistance = distance; }
  }
  return best;
}

/** Open overlays are ordered bottom to top; the topmost one owns navigation. */
export function topmostLayer(openLayers: readonly string[]): string | null {
  return openLayers.length ? openLayers[openLayers.length - 1] : null;
}

/** Whether `item` sits inside `container` (through any number of enclosing stops). */
function isInside(items: readonly NavItem[], item: NavItem, container: NavItem): boolean {
  for (let parent = item.parent; parent; parent = items.find((candidate) => candidate.id === parent)?.parent) if (parent === container.id) return true;
  return false;
}

/** Stops reachable with plain arrows: ungrouped stops and each group's primary stop. */
const isDirectlyReachable = (item: NavItem) => !item.group || item.primary === true;

export type MoveRequest = {
  items: readonly NavItem[];
  /** Id of the focused stop, or null when focus is on the body or on something that is not a stop. */
  activeId: string | null;
  /** Rectangle of the focused element when it is not itself a stop (e.g. a hidden input), for entering the scope. */
  activeRect?: Rect | null;
  direction: Direction;
  openLayers: readonly string[];
};

/**
 * Which stop should receive focus. Navigation is trapped in the topmost layer; when focus
 * sits outside it, the nearest stop inside it is chosen. A stop nested in a group (focused
 * via the options key or Tab) moves among its group first and only then leaves it.
 */
export function resolveMove(request: MoveRequest): string | null {
  const scope = topmostLayer(request.openLayers);
  const pool = request.items.filter((item) => item.layer === scope);
  const active = request.activeId ? request.items.find((item) => item.id === request.activeId) ?? null : null;
  const reachable = pool.filter((item) => item.id !== active?.id && isDirectlyReachable(item) && !(active && isInside(request.items, item, active)));

  if (!active || active.layer !== scope) {
    const origin = active?.rect ?? request.activeRect ?? null;
    return (origin ? pickNearest(origin, reachable) : reachable[0] ?? null)?.id ?? null;
  }

  if (active.group && !active.primary) {
    const siblings = pool.filter((item) => item.group === active.group && item.id !== active.id);
    const inGroup = pickNext(active.rect, request.direction, siblings) ?? pickNext(active.rect, request.direction, siblings, "center");
    if (inGroup) return inGroup.id;
  }
  const container = active.parent ? request.items.find((item) => item.id === active.parent) : null;
  if (container?.enters) {
    const siblings = pool.filter((item) => item.parent === container.id && item.id !== active.id);
    const nested = pickNext(active.rect, request.direction, siblings) ?? pickNext(active.rect, request.direction, [container], "center");
    if (nested) return nested.id;
  }
  if (active.enters) {
    const inside = pool.filter((item) => isInside(request.items, item, active));
    const entered = pickNext(active.rect, request.direction, inside, "center");
    if (entered) return entered.id;
  }
  return pickNext(active.rect, request.direction, reachable)?.id ?? null;
}

/** First non-primary stop of the focused stop's group: where the options key leads. */
export function resolveGroupEntry(items: readonly NavItem[], activeId: string | null): string | null {
  const active = activeId ? items.find((item) => item.id === activeId) : null;
  if (!active?.group || !active.primary) return null;
  return items.find((item) => item.group === active.group && !item.primary && item.layer === active.layer)?.id ?? null;
}

/** The primary stop of the focused stop's group when focus is on one of its secondary stops. */
export function resolveGroupExit(items: readonly NavItem[], activeId: string | null): string | null {
  const active = activeId ? items.find((item) => item.id === activeId) : null;
  if (!active?.group || active.primary) return null;
  return items.find((item) => item.group === active.group && item.primary)?.id ?? null;
}
