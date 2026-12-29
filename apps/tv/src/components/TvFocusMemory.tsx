import { type ComponentType, type Ref } from "react";
import { View, type ViewProps } from "react-native";
import type { TvView } from "../tvTypes";

export type TvFocusMemoryProps = ViewProps & { ref?: Ref<TvView | null> };

/** Whether the container itself is a focus destination that remembers its last focused view. */
export const nativeFocusMemory: boolean = false;
export const TvFocusMemory = View as unknown as ComponentType<TvFocusMemoryProps>;
