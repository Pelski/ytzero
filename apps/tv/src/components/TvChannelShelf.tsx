import { forwardRef, memo, useCallback, type Ref } from "react";
import { Image, StyleSheet, Text, View, type ListRenderItemInfo } from "react-native";
import type { Channel } from "../types";
import { type FocusDestination, TVFocusGuideView, type TvView, focusTag } from "../tvTypes";
import { colors, screenPadding, typography } from "../theme";
import { TvHorizontalList } from "./TvHorizontalList";
import { TvControlSurface } from "./TvSurface";
import { TvPressable } from "./TvPressable";
import { TvLiveBadge } from "./TvLiveBadge";
import { imageSourceWithHeaders } from "../imageSource";

type Props = {
  title: string;
  liveLabel: string;
  channels: Channel[];
  firstItemRef?: Ref<TvView>;
  nextFocusUp?: FocusDestination;
  nextFocusDown?: FocusDestination;
  thumbnailSource: (thumbnail: string) => { uri: string; headers?: Record<string, string> };
  onOpen: (channel: Channel) => void;
};
const channelKey = (channel: Channel) => channel.channel_id;

export const TvChannelShelf = memo(function TvChannelShelf({ title, liveLabel, channels, firstItemRef, nextFocusUp, nextFocusDown, thumbnailSource, onOpen }: Props) {
  const renderChannel = useCallback(({ item: channel, index }: ListRenderItemInfo<Channel>) => (
    <ChannelItem
      ref={index === 0 ? firstItemRef : undefined}
      channel={channel}
      liveLabel={liveLabel}
      nextFocusUp={nextFocusUp}
      nextFocusDown={nextFocusDown}
      source={thumbnailSource(channel.thumbnail)}
      onOpen={onOpen}
    />
  ), [firstItemRef, liveLabel, nextFocusDown, nextFocusUp, onOpen, thumbnailSource]);
  if (channels.length === 0) return null;
  return (
    <TVFocusGuideView autoFocus style={styles.section}>
      <Text accessibilityRole="header" style={styles.heading}>{title}</Text>
      <TvHorizontalList
        data={channels}
        estimatedItemExtent={220}
        itemExtent={220}
        contentContainerStyle={styles.row}
        keyExtractor={channelKey}
        renderItem={renderChannel}
      />
    </TVFocusGuideView>
  );
});

const ChannelItem = memo(forwardRef<TvView, {
  channel: Channel;
  liveLabel: string;
  nextFocusUp?: FocusDestination;
  nextFocusDown?: FocusDestination;
  source: { uri: string; headers?: Record<string, string> };
  onOpen: (channel: Channel) => void;
}>(function ChannelItem({ channel, liveLabel, nextFocusUp, nextFocusDown, source, onOpen }, ref) {
  return (
    <TvPressable deferPress focusScale={1.045}
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={channel.is_live === 1 ? `${channel.title}. ${liveLabel}` : channel.title}
      nextFocusUp={focusTag(nextFocusUp)}
      nextFocusDown={focusTag(nextFocusDown)}
      onPress={() => onOpen(channel)}
      style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}
    >
      {({ focused }) => <>
        <TvControlSurface radius={24} focused={focused} filled={false} />
        <View style={styles.avatarWrap}>
          {source.uri ? <Image source={imageSourceWithHeaders(source)} style={styles.avatar} resizeMode="cover" /> : <View style={[styles.avatar, styles.placeholder]} />}
          {channel.is_live === 1 && <TvLiveBadge label={liveLabel} placement="avatar" />}
        </View>
        <Text numberOfLines={2} style={[styles.name, focused && styles.nameFocused]}>{channel.title}</Text>
        {channel.subscriber_count ? <Text numberOfLines={1} style={[styles.subscribers, focused && styles.subscribersFocused]}>{channel.subscriber_count}</Text> : null}
      </>}
    </TvPressable>
  );
}));

const styles = StyleSheet.create({
  // Runs off the screen edge instead of being cut at the page padding.
  section: { marginRight: -screenPadding, marginBottom: 28 },
  heading: { color: colors.text, fontSize: 27, lineHeight: 34, fontWeight: "700", marginBottom: 17, marginHorizontal: 20 },
  row: { gap: 20, paddingLeft: 20, paddingRight: 20 + screenPadding, paddingTop: 7, paddingBottom: 9 },
  item: { width: 200, minHeight: 240, alignItems: "center", paddingHorizontal: 12, paddingTop: 12, paddingBottom: 10, borderRadius: 24, backgroundColor: "transparent" },
  itemPressed: { opacity: 0.76 },
  avatarWrap: { width: 112, height: 112 },
  avatar: { width: 112, height: 112, borderRadius: 56, backgroundColor: colors.surfaceRaised },
  placeholder: { backgroundColor: colors.surfaceRaised },
  name: { color: colors.text, fontSize: typography.caption.fontSize, lineHeight: typography.caption.lineHeight, fontWeight: "600", textAlign: "center", marginTop: 12 },
  nameFocused: { color: colors.text },
  subscribers: { color: colors.textMuted, fontSize: typography.caption.fontSize, marginTop: 4 },
  subscribersFocused: { color: colors.text },
});
