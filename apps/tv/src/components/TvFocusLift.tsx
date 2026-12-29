import type { ReactNode } from "react";
import { Animated, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { useTvScale } from "../motion";
import { colors } from "../theme";

export type TvFocusLiftProps = {
  children: ReactNode;
  /** Drives platforms without a native lift. */
  focused: boolean;
  focusedScale: number;
  pressed: boolean;
  radius: number;
  style?: StyleProp<ViewStyle>;
};

/** Whether the platform lifts the artwork itself, without a React render. */
export const nativeFocusLift = false;

/** Artwork that grows and gains a ring while its control has focus. */
export function TvFocusLift({ children, focused, focusedScale, pressed, radius, style }: TvFocusLiftProps) {
  const scale = useTvScale(focused, pressed, focusedScale);
  return <Animated.View renderToHardwareTextureAndroid style={[style, { transform: [{ scale }] }]}>
    <View style={[styles.frame, { borderRadius: radius }]}>
      {children}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.ring, { borderRadius: radius }, focused && styles.ringVisible]} />
    </View>
  </Animated.View>;
}

const styles = StyleSheet.create({
  frame: { flex: 1, overflow: "hidden", backgroundColor: colors.surface },
  ring: { borderWidth: 3, borderColor: "transparent" },
  ringVisible: { borderColor: colors.white },
});
