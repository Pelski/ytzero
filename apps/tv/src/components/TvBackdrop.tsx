import { useEffect, useRef, useState } from "react";
import { Animated, Image, StyleSheet, useAnimatedValue, View, type ImageURISource, type StyleProp, type ViewStyle } from "react-native";
import { colors } from "../theme";
import { useIncreasedContrast, useReducedMotion } from "../motion";
import { imageSourceWithHeaders } from "../imageSource";

/** Artwork stays behind the reading/focus plane; gradients darken the text area. */
export function TvBackdrop({ source, fallbackSource, style }: { source: ImageURISource; fallbackSource?: ImageURISource; style?: StyleProp<ViewStyle> }) {
  const contrast = useIncreasedContrast();
  const [failedUri, setFailedUri] = useState<string | undefined>();
  return (
    <View pointerEvents="none" accessible={false} style={[styles.backdrop, style]}>
      <BackdropArtwork source={failedUri === source.uri && fallbackSource ? fallbackSource : source}
        onError={() => setFailedUri(source.uri)} />
      {contrast ? <View style={[StyleSheet.absoluteFill, styles.contrast]} /> : null}
      <View style={[StyleSheet.absoluteFill, styles.shade]} />
    </View>
  );
}

function BackdropArtwork({ source, onError }: { source: ImageURISource; onError: () => void }) {
  const [displayed, setDisplayed] = useState<ImageURISource | null>(null);
  return <>
    {displayed ? <ArtworkLayer key={displayed.uri} source={displayed} /> : null}
    {source.uri !== displayed?.uri ? <ArtworkLayer key={source.uri} source={source} onError={onError} onReady={() => setDisplayed(source)} /> : null}
  </>;
}

/** Only artwork fades; the glass controls never inherit animated opacity. */
function ArtworkLayer({ source, onError, onReady }: { source: ImageURISource; onError?: () => void; onReady?: () => void }) {
  const reduced = useReducedMotion();
  const opacity = useAnimatedValue(onReady ? 0 : 1);
  const animation = useRef<Animated.CompositeAnimation | null>(null);
  useEffect(() => () => animation.current?.stop(), []);
  const fadeIn = () => {
    if (!onReady) return;
    animation.current?.stop();
    animation.current = Animated.timing(opacity, { toValue: 1, duration: reduced ? 0 : 650, useNativeDriver: true, isInteraction: false });
    animation.current.start(({ finished }) => { if (finished) onReady(); });
  };
  return <Animated.View style={[StyleSheet.absoluteFill, { opacity }]}>
    <Image source={imageSourceWithHeaders(source)} style={StyleSheet.absoluteFill} resizeMode="cover" onLoad={fadeIn} onError={onError} />
  </Animated.View>;
}

const styles = StyleSheet.create({
  backdrop: { position: "absolute", top: 0, left: 0, right: 0, overflow: "hidden", backgroundColor: colors.background },
  contrast: { backgroundColor: "rgba(0,0,0,0.45)" },
  shade: {
    experimental_backgroundImage: "linear-gradient(to right, rgba(5,5,6,0.94) 0%, rgba(5,5,6,0.7) 40%, rgba(5,5,6,0.08) 75%, rgba(5,5,6,0.08) 100%), "
      + "linear-gradient(to bottom, rgba(5,5,6,0.1) 0%, rgba(5,5,6,0.08) 45%, rgba(5,5,6,0.62) 80%, rgb(5,5,6) 100%)",
  },
});
