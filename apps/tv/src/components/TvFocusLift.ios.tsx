import { requireNativeViewManager } from "expo-modules-core";
import type { ViewProps } from "react-native";
import type { TvFocusLiftProps } from "./TvFocusLift";

const NativeFocusLift = requireNativeViewManager<ViewProps & Pick<TvFocusLiftProps, "focusedScale" | "pressed" | "radius">>("YtZeroPlayerControl", "YtZeroFocusLiftView");

export const nativeFocusLift = true;

/** UIKit animates the lift with its own focus update; `focused` is not needed. */
export function TvFocusLift({ focused: _focused, ...props }: TvFocusLiftProps) {
  return <NativeFocusLift {...props} />;
}
