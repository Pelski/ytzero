import { type TvView } from "./tvTypes";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { requestTvFocus } from "./focus";
import { isGridBottom, type GridSection } from "./gridRows";
import { PaginationFocus } from "./paginationFocus";

export function usePaginationFocus(ids: readonly string[], columns: number, enabled: boolean, scope: string, sections?: readonly GridSection[]) {
  // `memory` is deliberately replaced with its scope, which it never reads;
  // React Compiler would treat that dependency as unnecessary.
  "use no memo";
  const memory = useMemo(() => new PaginationFocus<TvView>(), [scope]);
  const idsRef = useRef(ids);
  idsRef.current = ids;
  const buttonFocused = useRef(false);
  const [button, setButton] = useState<TvView | null>(null);
  const [up, setUp] = useState<TvView | null>(null);
  useEffect(() => () => memory.cancel(), [memory]);
  useEffect(() => { memory.prune(ids); }, [ids, memory]);

  const itemTarget = useCallback((id: string, forward?: (view: TvView | null) => void) => memory.refFor(id, forward), [memory]);
  const itemView = useCallback((id: string) => memory.get(id), [memory]);
  const focusAfterRemoval = useCallback((id: string) => memory.neighbour(idsRef.current, id), [memory]);
  const onItemFocus = useCallback((id: string, focused: boolean) => {
    if (focused) {
      memory.remember(id);
    }
  }, [memory]);

  const down = useCallback((index: number) => (
    enabled && isGridBottom(index, idsRef.current.length, columns, sections) ? button ?? undefined : undefined
  ), [button, columns, enabled, sections]);
  const onButtonFocus = useCallback(() => {
    buttonFocused.current = true;
    setUp(memory.target(idsRef.current));
  }, [memory]);
  const onButtonBlur = useCallback(() => { buttonFocused.current = false; }, []);
  const load = useCallback((request: (beforeAppend: () => Promise<void>) => Promise<void>) => memory.load(idsRef.current, async (target) => {
    if (!buttonFocused.current) return;
    await requestTvFocus(target);
    // Let UIKit finish positioning the existing card before rows are appended.
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }, request), [memory]);
  const destinations = useMemo(() => button ? [button] : undefined, [button]);

  return useMemo(() => ({
    itemTarget,
    itemView,
    focusAfterRemoval,
    onItemFocus,
    down,
    setButton,
    destinations,
    onButtonFocus,
    onButtonBlur,
    up: up ?? undefined,
    load,
  }), [destinations, down, focusAfterRemoval, itemTarget, itemView, load, onButtonBlur, onButtonFocus, onItemFocus, up]);
}
