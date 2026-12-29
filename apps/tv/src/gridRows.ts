/** A labelled run of consecutive items. Counts add up to the number of items. */
export type GridSection = { label: string; count: number };

export type GridRow<T> = { key: string; label?: string; items: Array<{ item: T; index: number }> };

/**
 * Rows are keyed by position. Appending fills a partial last row and removing
 * an item moves one card per row; neither may remount the focused card's row.
 */
export function gridRows<T>(items: readonly T[], columns: number, sections?: readonly GridSection[]): GridRow<T>[] {
  const rows: GridRow<T>[] = [];
  const width = Math.max(1, Math.floor(columns));
  let start = 0;
  (sections ?? [{ label: "", count: items.length }]).forEach((section, sectionIndex) => {
    const end = Math.min(items.length, start + section.count);
    for (let index = start; index < end; index += width) {
      rows.push({
        key: `${sectionIndex}:${(index - start) / width}`,
        ...(index === start && section.label ? { label: section.label } : {}),
        items: items.slice(index, Math.min(end, index + width)).map((item, offset) => ({ item, index: index + offset })),
      });
    }
    start = end;
  });
  return rows;
}

/** True when nothing in the grid lies directly below this item, so Down leaves it. */
export function isGridBottom(index: number, count: number, columns: number, sections?: readonly GridSection[]): boolean {
  if (index < 0 || index >= count) return false;
  const width = Math.max(1, Math.floor(columns));
  const last = sections?.at(-1)?.count ?? count;
  const lastRow = (last - 1) % width + 1;
  const lastRowStart = count - lastRow;
  if (index >= lastRowStart) return true;
  const previous = last > width ? width : ((sections?.at(-2)?.count ?? 0) - 1) % width + 1;
  return index - (lastRowStart - previous) >= lastRow;
}
