import { translator } from "../i18n";
import { TvLiveBadge } from "./TvLiveBadge";
import { useVideoPress } from "../useVideoPress";
import { useVideoFocusMemory, type FocusAfterRemoval } from "../focus";
import { forwardRef, memo, useCallback, useEffect, useMemo, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { type FocusDestination, type TvView, focusTag } from "../tvTypes";
import type { Language, Video } from "../types";
import { colors, typography } from "../theme";
import { motion, useIncreasedContrast } from "../motion";
import { formatVideoCardMetadata } from "../videoMetadata";
import { formatVideoDuration } from "../duration";
import { TvChannelIdentity } from "./TvChannelIdentity";
import { nativeFocusLift, TvFocusLift } from "./TvFocusLift";
import { imageSourceWithHeaders } from "../imageSource";

type ImageSource = { uri: string; headers?: Record<string, string> };

type Props = {
  video: Video;
  width: number;
  portraitSource: ImageSource;
  fallbackSource: ImageSource;
  channelSource?: ImageSource;
  language: Language;
  nextFocusUp?: FocusDestination;
  nextFocusDown?: FocusDestination;
  /** Handlers receive the card's own video, so a list can share stable ones. */
  onFocusChange?: (id: string, focused: boolean) => void;
  /** Finds the card that inherits focus when this one leaves the list. */
  focusAfterRemoval?: FocusAfterRemoval;
  onLongPress?: (video: Video) => void;
  onPress: (video: Video) => void;
  viewsLabel: string;
};

const parallaxOff = { enabled: false };

/** The image and its shade stay mounted while focus moves between cards. */
const ShortArtwork = memo(function ShortArtwork({
  videoId,
  watched,
  portraitSource,
  fallbackSource,
  contrast,
}: {
  videoId: string;
  watched: number | null;
  portraitSource: ImageSource;
  fallbackSource: ImageSource;
  contrast: boolean;
}) {
  const [portraitFailed, setPortraitFailed] = useState(false);
  useEffect(() => setPortraitFailed(false), [portraitSource.uri, videoId]);
  const source = portraitFailed ? fallbackSource : portraitSource;
  return <>
    {source.uri ? (
      <Image
        source={imageSourceWithHeaders(source)}
        resizeMode="cover"
        style={[styles.image, watched === 1 && styles.imageWatched]}
        onError={!portraitFailed ? () => setPortraitFailed(true) : undefined}
      />
    ) : (
      <View style={[styles.image, styles.placeholder]}><Text style={styles.placeholderText}>YT Zero</Text></View>
    )}
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, contrast ? styles.shadeContrast : styles.shade]} />
  </>;
});

const ShortCopy = memo(function ShortCopy({ title, channelTitle, channelSource, metadata }: {
  title: string;
  channelTitle: string;
  channelSource?: ImageSource;
  metadata: string;
}) {
  return <View style={styles.copy}>
    <Text numberOfLines={3} style={styles.title}>{title}</Text>
    <TvChannelIdentity title={channelTitle} source={channelSource} size={20} textStyle={styles.channel} style={styles.channelRow} />
    {metadata ? <Text numberOfLines={1} style={styles.meta}>{metadata}</Text> : null}
  </View>;
});

const ShortOverlays = memo(function ShortOverlays({ language, liveStatus, duration, progress }: {
  language: Language;
  liveStatus: Video["live_status"];
  duration: string;
  progress: number;
}) {
  const progressStyle = useMemo(() => ({ width: `${progress}%` as `${number}%` }), [progress]);
  return <>
    {liveStatus === "live" ? <TvLiveBadge language={language} /> : null}
    {liveStatus !== "live" && duration ? <View style={styles.duration}><Text style={styles.durationText}>{duration}</Text></View> : null}
    {progress > 0 ? <View style={styles.progressTrack}><View style={[styles.progressFill, progressStyle]} /></View> : null}
  </>;
});

export const TvShortCard = memo(forwardRef<TvView, Props>(function TvShortCard(
  { video, width, portraitSource, fallbackSource, channelSource, language, nextFocusUp, nextFocusDown, onFocusChange, focusAfterRemoval, onLongPress, onPress, viewsLabel },
  ref,
) {
  const [target, remember] = useVideoFocusMemory(ref, video.video_id, focusAfterRemoval);
  const [focused, setFocused] = useState(false);
  const contrast = useIncreasedContrast();
  const press = useVideoPress(
    () => { remember(); onPress(video); },
    onLongPress ? () => { remember(); onLongPress(video); } : undefined,
  );
  const height = Math.round(width * 16 / 9);
  const metadata = useMemo(
    () => formatVideoCardMetadata(video, language, viewsLabel),
    [language, video, viewsLabel],
  );
  const duration = useMemo(() => formatVideoDuration(video.duration), [video.duration]);
  const progress = video.watch_position && video.watch_duration
    ? Math.max(0, Math.min(100, video.watch_position / video.watch_duration * 100))
    : 0;

  const changeFocus = useCallback((next: boolean) => {
    if (!nativeFocusLift) setFocused(next);
    onFocusChange?.(video.video_id, next);
  }, [onFocusChange, video.video_id]);

  const translated = useMemo(() => translator(language), [language]);
  const accessibilityLabel = useMemo(() => (
    `${video.title}. ${video.channel_title}${video.live_status === "live" ? `. ${translated("liveBadge")}` : ""}`
  ), [translated, video.channel_title, video.live_status, video.title]);
  const accessibilityActions = useMemo(
    () => onLongPress ? [{ name: "showMenu" as const, label: translated("videoActions") }] : undefined,
    [onLongPress, translated],
  );
  const handleFocus = useCallback(() => changeFocus(true), [changeFocus]);
  const { cancel: cancelPress, handlers } = press;
  const handleBlur = useCallback(() => { cancelPress(); changeFocus(false); }, [cancelPress, changeFocus]);
  const handleAccessibilityAction = useCallback((event: { nativeEvent: { actionName: string } }) => {
    if (event.nativeEvent.actionName === "showMenu") { remember(); onLongPress?.(video); }
  }, [onLongPress, remember, video]);

  return (
    <Pressable
      ref={target}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={handleAccessibilityAction}
      nextFocusUp={focusTag(nextFocusUp)}
      nextFocusDown={focusTag(nextFocusDown)}
      delayLongPress={520}
      onFocus={handleFocus}
      onBlur={handleBlur}
      {...handlers}
      tvParallaxProperties={parallaxOff}
      style={[styles.card, { width, height }]}
    >
      {({ pressed }) => (
        <TvFocusLift focused={focused} pressed={pressed} focusedScale={motion.cardScale} radius={24} style={{ width, height }}>
          <ShortArtwork videoId={video.video_id} watched={video.watched} portraitSource={portraitSource} fallbackSource={fallbackSource} contrast={contrast} />
          <ShortCopy title={video.title} channelTitle={video.channel_title} channelSource={channelSource} metadata={metadata} />
          <ShortOverlays language={language} liveStatus={video.live_status} duration={duration} progress={progress} />
        </TvFocusLift>
      )}
    </Pressable>
  );
}));

const styles = StyleSheet.create({
  card: { marginBottom: 30, borderRadius: 24, backgroundColor: "transparent" },
  // A native gradient: an SVG here was one CPU-drawn bitmap per card.
  shade: { experimental_backgroundImage: "linear-gradient(to bottom, rgba(0,0,0,0) 38%, rgba(0,0,0,0.78) 58%, rgba(0,0,0,0.94) 100%)" },
  shadeContrast: { experimental_backgroundImage: "linear-gradient(to bottom, rgba(0,0,0,0) 38%, rgba(0,0,0,0.92) 58%, rgba(0,0,0,0.94) 100%)" },
  image: { width: "100%", height: "100%", backgroundColor: colors.surface },
  imageWatched: { opacity: 0.58 },
  placeholder: { alignItems: "center", justifyContent: "center" },
  placeholderText: { color: colors.textMuted, fontSize: typography.caption.fontSize, fontWeight: "800" },
  copy: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 50, paddingBottom: 17 },
  title: { color: colors.white, fontSize: typography.caption.fontSize, lineHeight: typography.caption.lineHeight, fontWeight: "700", textShadowColor: "rgba(0,0,0,0.7)", textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
  meta: { color: "rgba(255,255,255,0.76)", fontSize: typography.caption.fontSize, lineHeight: typography.caption.lineHeight, fontWeight: "600", marginTop: 6 },
  channel: { color: "rgba(255,255,255,0.72)", fontSize: typography.caption.fontSize, lineHeight: typography.caption.lineHeight, fontWeight: "600" },
  channelRow: { marginTop: 4 },
  duration: { position: "absolute", right: 10, top: 12, paddingHorizontal: 7, paddingVertical: 4, borderRadius: 6, backgroundColor: "rgba(0,0,0,0.8)" },
  durationText: { color: colors.white, fontSize: typography.caption.fontSize, fontWeight: "800" },
  progressTrack: { position: "absolute", left: 0, right: 0, bottom: 0, height: 6, backgroundColor: "rgba(255,255,255,0.2)" },
  progressFill: { height: "100%", backgroundColor: colors.accentStrong },
});
