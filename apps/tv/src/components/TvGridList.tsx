import { Fragment, forwardRef, useCallback, useLayoutEffect, useMemo, useState, type ForwardedRef, type ReactElement, type RefAttributes } from "react";
import { Animated, FlatList, StyleSheet, Text, View, type FlatListProps, type ListRenderItem, type ListRenderItemInfo, type StyleProp, type ViewStyle } from "react-native";
import { gridRows, type GridRow, type GridSection } from "../gridRows";
import { colors } from "../theme";
import { TVFocusGuideView, type TvView } from "../tvTypes";

export type TvGridListRef<T> = FlatList<GridRow<T>>;
type Props<T> = Omit<FlatListProps<GridRow<T>>, "data" | "renderItem" | "keyExtractor" | "numColumns" | "columnWrapperStyle"> & {
  data: T[];
  columns: number;
  rowStyle?: StyleProp<ViewStyle>;
  keyExtractor: (item: T, index: number) => string;
  renderItem: ListRenderItem<T>;
  /** Labelled groups; each starts a new row. Needs `itemView` to keep short rows reachable. */
  sections?: readonly GridSection[];
  itemView?: (item: T) => TvView | null;
};
const AnimatedFlatList = Animated.createAnimatedComponent(FlatList) as unknown as typeof FlatList;

/** Down or Up through the empty end of a short row must land in that row, not skip it. */
function RowEnd<T>({ item, itemView }: { item: T; itemView: (item: T) => TvView | null }) {
  const [target, setTarget] = useState<TvView | null>(null);
  useLayoutEffect(() => { setTarget(itemView(item)); }, [item, itemView]);
  return <TVFocusGuideView destinations={target ? [target] : undefined} style={styles.rowEnd} />;
}

/** FlatList's numColumns keys concatenate every item ID in a row, which remounts
 * the focused card whenever its row changes. `gridRows` keys rows by position,
 * and cards keep their own ID, so existing targets survive appends and removals. */
export const TvGridList = forwardRef(function TvGridList<T>(
  { data, columns, rowStyle, keyExtractor, renderItem, sections, itemView, ...props }: Props<T>,
  ref: ForwardedRef<TvGridListRef<T>>,
) {
  const rows = useMemo(() => gridRows(data, columns, sections), [columns, data, sections]);
  const rowKey = useCallback((row: GridRow<T>) => row.key, []);
  const renderRow = useCallback(({ item: row, separators }: ListRenderItemInfo<GridRow<T>>) => {
    const last = row.items.at(-1)!;
    const cards = <View style={[styles.row, rowStyle]}>
      {row.items.map(({ item, index }) => (
        <Fragment key={keyExtractor(item, index)}>{renderItem({ item, index, separators })}</Fragment>
      ))}
      {sections && itemView && row.items.length < columns ? <RowEnd key="end" item={last.item} itemView={itemView} /> : null}
    </View>;
    // One element type for every row, so a row that gains a label keeps its cards.
    return <View>{row.label ? <Text key="label" accessibilityRole="header" style={styles.label}>{row.label}</Text> : null}<Fragment key="cards">{cards}</Fragment></View>;
  }, [columns, itemView, keyExtractor, renderItem, rowStyle, sections]);
  return <AnimatedFlatList
    {...props}
    ref={ref}
    data={rows}
    keyExtractor={rowKey}
    renderItem={renderRow}
  />;
}) as <T>(props: Props<T> & RefAttributes<TvGridListRef<T>>) => ReactElement;

const styles = StyleSheet.create({
  row: { flexDirection: "row" },
  rowEnd: { flex: 1 },
  label: { color: colors.text, fontSize: 27, lineHeight: 34, fontWeight: "700", marginHorizontal: 5, marginTop: 4, marginBottom: 20 },
});
