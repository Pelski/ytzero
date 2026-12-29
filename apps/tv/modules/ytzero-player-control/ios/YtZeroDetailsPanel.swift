import AVFoundation
import ExpoModulesCore
import UIKit

struct PlayerDetails: Record {
  @Field var id = ""
  @Field var title = ""
  @Field var subtitle = ""
  @Field var description = ""
  @Field var openLabel = ""
}

#if os(tvOS)
/// Video details beside the running picture. It is presented by AVKit's own
/// controller, over the full screen, so playback neither pauses nor detaches.
final class YtZeroDetailsPanel: UIViewController {
  let videoId: String
  private let details: PlayerDetails
  private weak var player: AVPlayer?
  private let openPage: () -> Void
  private lazy var text = DetailsScrollView(label: label(details.description, style: .body, color: UIColor(white: 1, alpha: 0.9), lines: 0))
  private let button = UIButton(type: .system)

  init(details: PlayerDetails, player: AVPlayer, openPage: @escaping () -> Void) {
    videoId = details.id
    self.details = details
    self.player = player
    self.openPage = openPage
    super.init(nibName: nil, bundle: nil)
    modalPresentationStyle = .overFullScreen
    modalTransitionStyle = .crossDissolve
  }

  required init?(coder: NSCoder) { nil }

  override var preferredFocusEnvironments: [UIFocusEnvironment] {
    // Asked before the first layout, when the text has no height yet.
    view.layoutIfNeeded()
    return text.canBecomeFocused ? [text] : [button]
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    overrideUserInterfaceStyle = .dark
    view.accessibilityViewIsModal = true

    let panel = UIVisualEffectView(effect: UIBlurEffect(style: .dark))
    panel.layer.cornerRadius = 36
    panel.layer.cornerCurve = .continuous
    panel.clipsToBounds = true
    // The blur alone lets a bright picture wash out the text.
    panel.contentView.backgroundColor = UIColor(white: 0, alpha: 0.45)

    let title = label(details.title, style: .title3, color: .white, lines: 4)
    title.accessibilityTraits = .header
    let subtitle = label(details.subtitle, style: .caption1, color: UIColor(white: 1, alpha: 0.7), lines: 2)
    button.setTitle(details.openLabel, for: .normal)
    button.addTarget(self, action: #selector(open), for: .primaryActionTriggered)

    let stack = UIStackView(arrangedSubviews: [title, subtitle, text, button])
    stack.axis = .vertical
    stack.spacing = 24
    stack.setCustomSpacing(12, after: title)
    text.setContentHuggingPriority(.defaultLow, for: .vertical)
    for view in [title, subtitle, button] { view.setContentCompressionResistancePriority(.required, for: .vertical) }

    view.addSubview(panel)
    panel.contentView.addSubview(stack)
    panel.translatesAutoresizingMaskIntoConstraints = false
    stack.translatesAutoresizingMaskIntoConstraints = false
    NSLayoutConstraint.activate([
      panel.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -60),
      panel.topAnchor.constraint(equalTo: view.topAnchor, constant: 60),
      panel.bottomAnchor.constraint(equalTo: view.bottomAnchor, constant: -60),
      panel.widthAnchor.constraint(equalToConstant: 760),
      stack.leadingAnchor.constraint(equalTo: panel.contentView.leadingAnchor, constant: 44),
      stack.trailingAnchor.constraint(equalTo: panel.contentView.trailingAnchor, constant: -44),
      stack.topAnchor.constraint(equalTo: panel.contentView.topAnchor, constant: 44),
      stack.bottomAnchor.constraint(equalTo: panel.contentView.bottomAnchor, constant: -44)
    ])

    onPress(.menu, #selector(close))
    onPress(.playPause, #selector(togglePlayback))
  }

  /// Down reads on to the end of the description before it reaches the button.
  override func shouldUpdateFocus(in context: UIFocusUpdateContext) -> Bool {
    if context.previouslyFocusedItem === text, context.focusHeading.contains(.down), !text.isAtEnd { return false }
    return super.shouldUpdateFocus(in: context)
  }

  private func label(_ value: String, style: UIFont.TextStyle, color: UIColor, lines: Int) -> UILabel {
    let label = UILabel()
    label.text = value
    label.font = .preferredFont(forTextStyle: style)
    label.adjustsFontForContentSizeCategory = true
    label.textColor = color
    label.numberOfLines = lines
    return label
  }

  private func onPress(_ type: UIPress.PressType, _ action: Selector) {
    let tap = UITapGestureRecognizer(target: self, action: action)
    tap.allowedPressTypes = [NSNumber(value: type.rawValue)]
    tap.allowedTouchTypes = []
    view.addGestureRecognizer(tap)
  }

  @objc private func close() { dismiss(animated: true) }
  @objc private func open() { dismiss(animated: true, completion: openPage) }
  @objc private func togglePlayback() {
    guard let player else { return }
    if player.timeControlStatus == .paused { player.play() } else { player.pause() }
  }
}

/// Swipes scroll it like any focused scroll view; the direction buttons need help.
private final class DetailsScrollView: UIScrollView {
  init(label: UILabel) {
    super.init(frame: .zero)
    layer.cornerRadius = 18
    clipsToBounds = true
    panGestureRecognizer.allowedTouchTypes = [NSNumber(value: UITouch.TouchType.indirect.rawValue)]
    addSubview(label)
    label.translatesAutoresizingMaskIntoConstraints = false
    NSLayoutConstraint.activate([
      label.topAnchor.constraint(equalTo: contentLayoutGuide.topAnchor, constant: 16),
      label.bottomAnchor.constraint(equalTo: contentLayoutGuide.bottomAnchor, constant: -16),
      label.leadingAnchor.constraint(equalTo: contentLayoutGuide.leadingAnchor, constant: 16),
      label.trailingAnchor.constraint(equalTo: contentLayoutGuide.trailingAnchor, constant: -16),
      label.widthAnchor.constraint(equalTo: frameLayoutGuide.widthAnchor, constant: -32)
    ])
    isAccessibilityElement = true
    accessibilityLabel = label.text
  }

  required init?(coder: NSCoder) { nil }

  /// Only a description longer than the panel is worth stopping at.
  override var canBecomeFocused: Bool { maximumOffset > 1 }
  var isAtEnd: Bool { contentOffset.y >= maximumOffset - 1 }
  private var maximumOffset: CGFloat { max(0, contentSize.height - bounds.height) }

  override func didUpdateFocus(in context: UIFocusUpdateContext, with coordinator: UIFocusAnimationCoordinator) {
    super.didUpdateFocus(in: context, with: coordinator)
    let focused = isFocused
    coordinator.addCoordinatedAnimations { self.backgroundColor = focused ? UIColor(white: 1, alpha: 0.1) : .clear }
  }

  override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
    let page = bounds.height * 0.6
    if presses.contains(where: { $0.type == .downArrow }), !isAtEnd { scroll(by: page) }
    else if presses.contains(where: { $0.type == .upArrow }), contentOffset.y > 0 { scroll(by: -page) }
    else { super.pressesBegan(presses, with: event) }
  }

  private func scroll(by distance: CGFloat) {
    let offset = min(maximumOffset, max(0, contentOffset.y + distance))
    setContentOffset(CGPoint(x: 0, y: offset), animated: !UIAccessibility.isReduceMotionEnabled)
  }
}
#endif
