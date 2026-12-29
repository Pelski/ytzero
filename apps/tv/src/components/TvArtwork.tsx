import { useEffect, useState } from "react";
import { Image, StyleSheet, Text, View, type ImageURISource } from "react-native";
import { imageSourceWithHeaders } from "../imageSource";
import { colors } from "../theme";

/** A failed picture is asked for again: the instance fetches missing ones on demand. */
const retryDelays = [1500, 6000];

/** Fills its frame. A 4:3 YouTube thumbnail loses exactly its black bars. */
export function TvArtwork({ source, placeholderSize = 24 }: { source: ImageURISource; placeholderSize?: number }) {
  return source.uri ? <LoadedArtwork key={source.uri} source={source} placeholderSize={placeholderSize} /> : <Placeholder size={placeholderSize} />;
}

function LoadedArtwork({ source, placeholderSize }: { source: ImageURISource; placeholderSize: number }) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!failed || attempt >= retryDelays.length) return;
    const timer = setTimeout(() => { setAttempt(attempt + 1); setFailed(false); }, retryDelays[attempt]);
    return () => clearTimeout(timer);
  }, [attempt, failed]);
  if (failed) return <Placeholder size={placeholderSize} />;
  return <Image key={attempt} source={imageSourceWithHeaders(source)} resizeMode="cover" style={styles.fill} onError={() => setFailed(true)} />;
}

function Placeholder({ size }: { size: number }) {
  return <View style={[styles.fill, styles.placeholder]}><Text style={[styles.label, { fontSize: size }]}>YT Zero</Text></View>;
}

const styles = StyleSheet.create({
  fill: { width: "100%", height: "100%", backgroundColor: colors.surface },
  placeholder: { alignItems: "center", justifyContent: "center" },
  label: { color: colors.textMuted, fontWeight: "800" },
});
