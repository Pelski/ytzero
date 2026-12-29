import ExpoModulesCore
import UIKit

/// Focus that comes back to this container lands on the view that had it last.
/// Point a `nextFocus*` destination at it. It lives in UIKit so that moving
/// between cards costs no JavaScript.
public final class YtZeroFocusMemoryView: ExpoView {
  #if os(tvOS)
  private weak var lastFocused: UIView?

  public override var preferredFocusEnvironments: [UIFocusEnvironment] {
    if let view = lastFocused, view.isDescendant(of: self), view.canBecomeFocused { return [view] }
    return super.preferredFocusEnvironments
  }

  public override func didUpdateFocus(in context: UIFocusUpdateContext, with coordinator: UIFocusAnimationCoordinator) {
    super.didUpdateFocus(in: context, with: coordinator)
    if let view = context.nextFocusedItem as? UIView, view.isDescendant(of: self) { lastFocused = view }
  }
  #endif
}
