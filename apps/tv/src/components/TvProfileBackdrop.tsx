import { memo } from "react";
import { StyleSheet, View } from "react-native";
import { useIncreasedContrast } from "../motion";
import { colors } from "../theme";

/** Quiet full-screen artwork keeps profile selection separate from the feed. */
export const TvProfileBackdrop = memo(function TvProfileBackdrop({ accent = colors.accentStrong }: { accent?: string }) {
  const contrast = useIncreasedContrast();
  // An avatar color is free text on the server; the gradient needs a hex color.
  const glow = /^#[0-9a-f]{6}$/i.test(accent) ? accent : colors.accentStrong;
  return <View accessible={false} pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }, !contrast && {
    experimental_backgroundImage: "radial-gradient(ellipse 70% 80% at 85% 100%, rgba(70,52,107,0.35) 0%, rgba(70,52,107,0) 100%), "
      + `radial-gradient(ellipse 65% 80% at 50% 48%, ${glow}3d 0%, ${glow}00 100%)`,
  }]} />;
});
