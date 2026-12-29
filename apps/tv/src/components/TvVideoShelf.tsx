import { memo, useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View, type ListRenderItemInfo } from "react-native";
import type { Language, Video } from "../types";
import { type FocusDestination, TVFocusGuideView, type TvView } from "../tvTypes";
import { colors, screenPadding } from "../theme";
import { VideoCard } from "./VideoCard";
import { TvHorizontalList } from "./TvHorizontalList";
import { FocusTargets } from "../focusTargets";

type Props = {
  title: string;
  videos: Video[];
  cardWidth: number;
  firstItemRef?: (target: TvView | null) => void;
  language: Language;
  nextFocusUp?: FocusDestination;
  nextFocusDown?: FocusDestination;
  thumbnailSource: (thumbnail: string) => { uri: string; headers?: Record<string, string> };
  onOpen: (video: Video) => void;
  onLongPress: (video: Video) => void;
  viewsLabel: string;
  /** The page padding to bleed through, so a row runs off the screen edge instead of being cut before it. */
  gutter?: number;
};
const videoKey = (video: Video) => video.video_id;

export const TvVideoShelf = memo(function TvVideoShelf({ title, videos, cardWidth, firstItemRef, language, nextFocusUp, nextFocusDown, thumbnailSource, onOpen, onLongPress, viewsLabel, gutter = screenPadding }: Props) {
  const [targets] = useState(() => new FocusTargets<TvView>());
  const ids = useRef<string[]>([]);
  useEffect(() => {
    ids.current = videos.map(videoKey);
    targets.prune(ids.current);
  }, [targets, videos]);
  const focusAfterRemoval = useCallback((id: string) => targets.neighbour(ids.current, id), [targets]);
  const renderVideo = useCallback(({ item: video, index }: ListRenderItemInfo<Video>) => (
    <VideoCard
      ref={targets.refFor(video.video_id, index === 0 ? firstItemRef : undefined)}
      focusAfterRemoval={focusAfterRemoval}
      video={video}
      width={cardWidth}
      language={language}
      thumbnailSource={thumbnailSource(video.thumbnail)}
      channelSource={thumbnailSource(video.channel_thumbnail ?? "")}
      nextFocusUp={nextFocusUp}
      nextFocusDown={nextFocusDown}
      onLongPress={onLongPress}
      onPress={onOpen}
      viewsLabel={viewsLabel}
    />
  ), [cardWidth, firstItemRef, focusAfterRemoval, language, nextFocusDown, nextFocusUp, onLongPress, onOpen, targets, thumbnailSource, viewsLabel]);
  if (videos.length === 0) return null;
  return (
    <TVFocusGuideView autoFocus style={[styles.section, { marginRight: -gutter }]}>
      <Text accessibilityRole="header" style={styles.heading}>{title}</Text>
      <TvHorizontalList
        data={videos}
        estimatedItemExtent={cardWidth + 26}
        itemExtent={cardWidth + 26}
        contentContainerStyle={[styles.row, { paddingRight: 20 + gutter }]}
        keyExtractor={videoKey}
        renderItem={renderVideo}
      />
    </TVFocusGuideView>
  );
});

const styles = StyleSheet.create({
  section: { marginBottom: 20 },
  heading: { color: colors.text, fontSize: 27, lineHeight: 34, fontWeight: "700", marginBottom: 17, marginHorizontal: 20 },
  row: { gap: 26, paddingHorizontal: 20, paddingTop: 7, paddingBottom: 2 },
});
