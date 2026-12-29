import { translator } from "../i18n";
import { TvLiveBadge } from "./TvLiveBadge";
import { useVideoPress } from "../useVideoPress";
import { useVideoFocusMemory, type FocusAfterRemoval } from "../focus";
import { forwardRef, memo, useCallback, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Language, Video } from "../types";
import { type FocusDestination, type TvView, focusTag } from "../tvTypes";
import { colors, typography } from "../theme";
import { motion } from "../motion";
import { formatVideoCardMetadata } from "../videoMetadata";
import { formatVideoDuration } from "../duration";
import { TvChannelIdentity } from "./TvChannelIdentity";
import { nativeFocusLift, TvFocusLift } from "./TvFocusLift";
import { TvArtwork } from "./TvArtwork";

type ImageSource = { uri: string; headers?: Record<string, string> };

type Props = {
  video: Video;
  width: number;
  thumbnailSource: ImageSource;
  channelSource?: ImageSource;
  nextFocusUp?: FocusDestination;
  nextFocusDown?: FocusDestination;
  language: Language;
  /** Handlers receive the card's own video, so a list can share stable ones. */
  onFocusChange?: (id: string, focused: boolean) => void;
  /** Finds the card that inherits focus when this one leaves the list. */
  focusAfterRemoval?: FocusAfterRemoval;
  onLongPress?: (video: Video) => void;
  onPress: (video: Video) => void;
  viewsLabel: string;
};

const parallaxOff = { enabled: false };

/** Keep image decoding and the native badge subtree out of focus-only renders. */
const VideoArtwork = memo(function VideoArtwork({
  source,
  language,
  liveStatus,
  duration,
  progress,
}: {
  source: ImageSource;
  language: Language;
  liveStatus: Video["live_status"];
  duration: string;
  progress: number;
}) {
  const progressStyle = useMemo(() => ({ width: `${progress}%` as `${number}%` }), [progress]);
  return <>
    <TvArtwork source={source} />
    {liveStatus === "live" ? <TvLiveBadge language={language} /> : null}
    {liveStatus !== "live" && duration ? <View style={styles.duration}><Text style={styles.durationText}>{duration}</Text></View> : null}
    {progress > 0 ? <View style={styles.progressTrack}><View style={[styles.progressFill, progressStyle]} /></View> : null}
  </>;
});

const VideoCopy = memo(function VideoCopy({ title, channelTitle, channelSource, metadata }: {
  title: string;
  channelTitle: string;
  channelSource?: ImageSource;
  metadata: string;
}) {
  return <View style={styles.copy}>
    <Text numberOfLines={2} style={styles.title}>{title}</Text>
    <TvChannelIdentity title={channelTitle} source={channelSource} style={styles.channel} />
    {metadata ? <Text numberOfLines={1} style={styles.meta}>{metadata}</Text> : null}
  </View>;
});

export const VideoCard = memo(forwardRef<TvView, Props>(function VideoCard(
  { video, width, thumbnailSource, channelSource, nextFocusUp, nextFocusDown, language, onFocusChange, focusAfterRemoval, onLongPress, onPress, viewsLabel },
  ref,
) {
  const [target, remember] = useVideoFocusMemory(ref, video.video_id, focusAfterRemoval);
  const [focused, setFocused] = useState(false);
  const press = useVideoPress(
    () => { remember(); onPress(video); },
    onLongPress ? () => { remember(); onLongPress(video); } : undefined,
  );
  const imageHeight = Math.round(width * 9 / 16);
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
      style={[styles.card, { width }]}
    >
      {({ pressed }) => <>
        <TvFocusLift focused={focused} pressed={pressed} focusedScale={motion.cardScale} radius={20} style={{ width, height: imageHeight }}>
          <VideoArtwork source={thumbnailSource} language={language} liveStatus={video.live_status} duration={duration} progress={progress} />
        </TvFocusLift>
        <VideoCopy title={video.title} channelTitle={video.channel_title} channelSource={channelSource} metadata={metadata} />
      </>}
    </Pressable>
  );
}));

const styles = StyleSheet.create({
  card: { marginBottom: 32, backgroundColor: "transparent", borderRadius: 20 },
  copy: { minHeight: 110, paddingHorizontal: 5, paddingTop: 14, paddingBottom: 4 },
  title: { color: colors.text, fontSize: 25, lineHeight: 32, fontWeight: "600" },
  meta: { color: colors.textMuted, fontSize: typography.caption.fontSize, lineHeight: typography.caption.lineHeight, marginTop: 6 },
  channel: { marginTop: 7 },
  duration: { position: "absolute", right: 9, bottom: 12, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: "rgba(0,0,0,0.78)" },
  durationText: { color: colors.white, fontSize: typography.caption.fontSize, fontWeight: "700" },
  progressTrack: { position: "absolute", left: 0, right: 0, bottom: 0, height: 6, backgroundColor: "rgba(255,255,255,0.24)" },
  progressFill: { height: "100%", backgroundColor: colors.accentStrong },
});
