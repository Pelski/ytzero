import { requireNativeViewManager } from "expo-modules-core";
import { StyleSheet, type ImageURISource, type StyleProp, type ViewProps, type ViewStyle } from "react-native";
import { colors } from "../theme";
import { useIncreasedContrast, useReducedTransparency } from "../motion";

type NativeProps = ViewProps & {
  source: ImageURISource;
  fallback?: ImageURISource;
  shade: string;
  softened: boolean;
  contrast: boolean;
};
const NativeBackdrop = requireNativeViewManager<NativeProps>("YtZeroPlayerControl", "YtZeroBackdropView");

/** Artwork stays behind the reading/focus plane. The native view flattens the
 * picture, its blur and its shading into one layer and fades between slides. */
export function TvBackdrop({ source, fallbackSource, style }: { source: ImageURISource; fallbackSource?: ImageURISource; style?: StyleProp<ViewStyle> }) {
  const contrast = useIncreasedContrast();
  const opaque = useReducedTransparency();
  return <NativeBackdrop pointerEvents="none" accessible={false} style={[styles.backdrop, style]}
    source={source} fallback={fallbackSource} shade={colors.background} softened={!opaque} contrast={contrast} />;
}

const styles = StyleSheet.create({
  backdrop: { position: "absolute", top: 0, left: 0, right: 0, backgroundColor: colors.background },
});
