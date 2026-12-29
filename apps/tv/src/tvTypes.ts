import type { ComponentProps, ComponentType, Ref } from "react";
import { findNodeHandle, TVFocusGuideView as NativeTVFocusGuideView, TVTextScrollView as NativeTVTextScrollView, type ScrollViewProps, type ViewInstance } from "react-native";

/**
 * A native view the focus engine can target. react-native-tvos adds
 * `requestTVFocus` to every `View` instance (TVFocusGuideView renders one),
 * but its generated typings since 0.88 no longer describe it.
 */
export type TvView = ViewInstance & { requestTVFocus(): void };

/** Where D-pad focus moves next: a native view, its node handle, or nowhere. */
export type FocusDestination = TvView | number | null;

/**
 * The node handle the `nextFocus*` props expect. Pressable converts a view the
 * same way; doing it here also covers plain views and keeps the props typed.
 */
export function focusTag(destination: FocusDestination | undefined): number | undefined {
  if (destination == null) return undefined;
  if (typeof destination === "number") return destination;
  return findNodeHandle(destination) ?? undefined;
}

/** The native view behind TVFocusGuideView, with its documented imperative method. */
export type TvFocusGuide = TvView & { setDestinations(destinations: FocusDestination[]): void };

/** TVFocusGuideView with the ref it forwards to its native view (missing from the 0.88 typings). */
export const TVFocusGuideView = NativeTVFocusGuideView as unknown as ComponentType<ComponentProps<typeof NativeTVFocusGuideView> & { ref?: Ref<TvView | null> }>;

type TVTextScrollViewProps = ScrollViewProps & { scrollDuration?: number; pageSize?: number; snapToStart?: boolean; snapToEnd?: boolean };
/** TVTextScrollView with its documented props (the 0.88 typings drop the inherited ScrollView props). */
export const TVTextScrollView = NativeTVTextScrollView as unknown as ComponentType<TVTextScrollViewProps>;
