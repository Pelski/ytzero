type TargetRef<T> = (view: T | null) => void;

/** Mounted focus targets of one list, addressed by item ID. */
export class FocusTargets<T> {
  private readonly targets = new Map<string, T>();
  private readonly refs = new Map<string, { forward?: TargetRef<T>; ref: TargetRef<T> }>();

  register(id: string, target: T | null) {
    if (target === null) this.targets.delete(id);
    else this.targets.set(id, target);
  }

  get(id: string): T | null { return this.targets.get(id) ?? null; }

  /** A ref callback that stays the same between renders, so memoized cards do too. */
  refFor(id: string, forward?: TargetRef<T>): TargetRef<T> {
    let entry = this.refs.get(id);
    if (!entry || entry.forward !== forward) {
      entry = { forward, ref: (view) => { this.register(id, view); forward?.(view); } };
      this.refs.set(id, entry);
    }
    return entry.ref;
  }

  prune(ids: readonly string[]) {
    const current = new Set(ids);
    for (const id of this.refs.keys()) if (!current.has(id)) this.refs.delete(id);
  }

  /**
   * Where focus goes once this item has left the list: the item that takes its
   * place, else the one before it. Resolved late, because a card that moves to
   * another row is mounted again. Undefined when nothing else is in the list.
   */
  neighbour(ids: readonly string[], id: string): (() => T | null) | undefined {
    const index = ids.indexOf(id);
    if (index < 0 || ids.length < 2) return undefined;
    const candidates = [...ids.slice(index + 1), ...ids.slice(0, index).reverse()];
    return () => {
      for (const candidate of candidates) {
        const target = this.targets.get(candidate);
        if (target) return target;
      }
      return null;
    };
  }
}
