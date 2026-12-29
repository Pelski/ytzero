import { requireNativeViewManager } from "expo-modules-core";
import type { ComponentType } from "react";
import type { TvFocusMemoryProps } from "./TvFocusMemory";

export const nativeFocusMemory = true;
export const TvFocusMemory = requireNativeViewManager<TvFocusMemoryProps>("YtZeroPlayerControl", "YtZeroFocusMemoryView") as ComponentType<TvFocusMemoryProps>;
