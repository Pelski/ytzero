import UIKit
import ExpoModulesCore

/// Focus treatment for artwork: lift, ring, shadow and a small parallax shift.
///
/// UIKit's own focus update drives it, so the animation never waits for
/// JavaScript and no list row renders again when focus moves. Stacking uses
/// `zPosition`: a React `zIndex` changes the native child order, and Fabric then
/// detaches and re-attaches every later card in the list.
public final class YtZeroFocusLiftView: ExpoView {
  var radius: CGFloat = 0 {
    didSet {
      guard radius != oldValue else { return }
      content.layer.cornerRadius = radius
      ring.layer.cornerRadius = radius
      updateShadowPath()
    }
  }
  var focusedScale: CGFloat = 1
  var pressed = false {
    didSet {
      guard pressed != oldValue else { return }
      UIView.animate(withDuration: 0.14, delay: 0, options: [.beginFromCurrentState, .allowUserInteraction]) { self.applyScale() }
    }
  }

  private let lift = UIView()
  private let shadow = UIView()
  private let content = UIView()
  private let ring = UIView()
  private var lifted = false
  private weak var raised: UIView?

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    lift.isUserInteractionEnabled = false
    shadow.layer.shadowColor = UIColor.black.cgColor
    shadow.layer.shadowOpacity = 0.9
    shadow.layer.shadowRadius = 32
    shadow.layer.shadowOffset = CGSize(width: 0, height: 18)
    content.clipsToBounds = true
    ring.layer.borderColor = UIColor.white.cgColor
    ring.layer.borderWidth = 3
    // Fully transparent layers are skipped by the compositor, so a card at rest
    // costs its picture and nothing else.
    shadow.alpha = 0
    ring.alpha = 0
    for view in [shadow, content, ring] { lift.addSubview(view) }
    addSubview(lift)
  }

  public override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    content.insertSubview(childComponentView, at: index)
  }

  public override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    childComponentView.removeFromSuperview()
  }

  public override func layoutSubviews() {
    super.layoutSubviews()
    guard lift.bounds.size != bounds.size else { return }
    // `frame` is undefined while the lift is scaled.
    lift.bounds = CGRect(origin: .zero, size: bounds.size)
    lift.center = CGPoint(x: bounds.midX, y: bounds.midY)
    for view in [shadow, content, ring] { view.frame = lift.bounds }
    updateShadowPath()
  }

  /// An explicit path keeps the shadow out of an offscreen pass.
  private func updateShadowPath() {
    shadow.layer.shadowPath = UIBezierPath(roundedRect: shadow.bounds, cornerRadius: radius).cgPath
  }

  public override func didMoveToWindow() {
    super.didMoveToWindow()
    let center = NotificationCenter.default
    center.removeObserver(self, name: UIFocusSystem.didUpdateNotification, object: nil)
    guard window != nil else {
      setLifted(nil, with: nil)
      return
    }
    center.addObserver(self, selector: #selector(focusDidUpdate(_:)), name: UIFocusSystem.didUpdateNotification, object: nil)
    setLifted(owner(of: UIFocusSystem.focusSystem(for: self)?.focusedItem as? UIView), with: nil)
  }

  @objc private func focusDidUpdate(_ notification: Notification) {
    guard let context = notification.userInfo?[UIFocusSystem.focusUpdateContextUserInfoKey] as? UIFocusUpdateContext else { return }
    let coordinator = notification.userInfo?[UIFocusSystem.animationCoordinatorUserInfoKey] as? UIFocusAnimationCoordinator
    setLifted(owner(of: context.nextFocusedItem as? UIView), with: coordinator)
  }

  /// The focused control, when this artwork belongs to it.
  private func owner(of focused: UIView?) -> UIView? {
    guard let focused, isDescendant(of: focused) else { return nil }
    return focused
  }

  private func setLifted(_ owner: UIView?, with coordinator: UIFocusAnimationCoordinator?) {
    guard lifted != (owner != nil) else { return }
    lifted = owner != nil
    if let owner {
      raised = owner
      owner.layer.zPosition = 1
    }
    let changes = {
      self.applyScale()
      self.shadow.alpha = self.lifted ? 1 : 0
      self.ring.alpha = self.lifted ? 1 : 0
      self.applyParallax()
    }
    // Stay above the neighbours until the artwork has settled back.
    let settle = { [weak self] in
      guard let self, !self.lifted else { return }
      self.raised?.layer.zPosition = 0
      self.raised = nil
    }
    guard let coordinator else {
      UIView.performWithoutAnimation(changes)
      settle()
      return
    }
    if lifted {
      coordinator.addCoordinatedFocusingAnimations({ _ in changes() }, completion: nil)
    } else {
      coordinator.addCoordinatedUnfocusingAnimations({ _ in changes() }, completion: settle)
    }
  }

  private func applyScale() {
    let still = UIAccessibility.isReduceMotionEnabled
    let scale = (lifted && !still ? focusedScale : 1) * (pressed && !still ? 0.97 : 1)
    lift.transform = CGAffineTransform(scaleX: scale, y: scale)
  }

  /// Follows the finger on the remote. Only the artwork shifts: moving the whole
  /// control would drag its text across subpixel positions.
  private func applyParallax() {
    lift.motionEffects.forEach(lift.removeMotionEffect)
    guard lifted, !UIAccessibility.isReduceMotionEnabled else { return }
    let distance: CGFloat = 7
    let axes: [(String, UIInterpolatingMotionEffect.EffectType)] = [
      ("center.x", .tiltAlongHorizontalAxis), ("center.y", .tiltAlongVerticalAxis),
    ]
    for (keyPath, type) in axes {
      let effect = UIInterpolatingMotionEffect(keyPath: keyPath, type: type)
      effect.minimumRelativeValue = -distance
      effect.maximumRelativeValue = distance
      lift.addMotionEffect(effect)
    }
  }
}
