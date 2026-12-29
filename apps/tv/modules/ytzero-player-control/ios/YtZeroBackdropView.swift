import CoreImage.CIFilterBuiltins
import ImageIO
import UIKit
import ExpoModulesCore

struct BackdropSource: Record {
  @Field var uri = ""
  @Field var headers: [String: String]?
}

/// Everything that decides how a finished backdrop looks.
struct BackdropRequest: Equatable {
  struct Candidate: Equatable {
    let url: URL
    let headers: [String: String]
  }

  let candidates: [Candidate]
  let size: CGSize
  let shade: UIColor
  /// Blurs the lower part. Off when the system reduces transparency.
  let softened: Bool
  let contrast: Bool

  /// Authorization does not change the picture and must not reach a cache key.
  var cacheKey: NSString {
    "\(candidates.map(\.url.absoluteString))|\(size)|\(softened)|\(contrast)" as NSString
  }
}

/// Full-width artwork behind the reading plane.
///
/// Artwork, blur and shading are flattened off the main thread into one opaque
/// bitmap, so a full-screen backdrop costs a single layer per frame and a slide
/// change is one cross-fade that always runs to its end.
public final class YtZeroBackdropView: ExpoView {
  var source: BackdropSource?
  var fallback: BackdropSource?
  var shade = UIColor.black
  var softened = true
  var contrast = false

  private let picture = UIImageView()
  private var request: BackdropRequest?
  private var loading: Task<Void, Never>?

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    // Never clip this view: React Native then masks every UIImageView child with
    // the size it had at that moment. The bitmap already matches the bounds.
    isUserInteractionEnabled = false
    picture.contentMode = .scaleToFill
    addSubview(picture)
  }

  deinit { loading?.cancel() }

  public override func layoutSubviews() {
    super.layoutSubviews()
    picture.frame = bounds
    update()
  }

  func update() {
    let candidates = [source, fallback].compactMap { source -> BackdropRequest.Candidate? in
      guard let source, let url = URL(string: source.uri), url.host != nil else { return nil }
      return .init(url: url, headers: source.headers ?? [:])
    }
    let size = CGSize(width: bounds.width.rounded(), height: bounds.height.rounded())
    guard !candidates.isEmpty, size.width > 0, size.height > 0 else { return }
    let next = BackdropRequest(candidates: candidates, size: size, shade: shade, softened: softened, contrast: contrast)
    guard next != request else { return }
    request = next
    loading?.cancel()
    if let ready = BackdropRenderer.cached(next) {
      // Returning to a screen shows its artwork at once; only a change fades.
      show(ready, fading: picture.image != nil)
      return
    }
    loading = Task { [weak self] in
      guard let image = await BackdropRenderer.image(for: next), !Task.isCancelled else { return }
      self?.show(image, fading: true)
    }
  }

  private func show(_ image: UIImage, fading: Bool) {
    if fading && !UIAccessibility.isReduceMotionEnabled {
      let transition = CATransition()
      transition.type = .fade
      transition.duration = 0.65
      transition.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
      picture.layer.add(transition, forKey: "artwork")
    }
    picture.image = image
  }
}

private enum BackdropRenderer {
  /// The slides of one carousel. The system empties it under memory pressure.
  private static let cache: NSCache<NSString, UIImage> = {
    let cache = NSCache<NSString, UIImage>()
    cache.countLimit = 6
    return cache
  }()
  private static let imageContext = CIContext(options: [.cacheIntermediates: false])

  static func cached(_ request: BackdropRequest) -> UIImage? { cache.object(forKey: request.cacheKey) }

  static func image(for request: BackdropRequest) async -> UIImage? {
    for candidate in request.candidates {
      var download = URLRequest(url: candidate.url)
      for (name, value) in candidate.headers { download.setValue(value, forHTTPHeaderField: name) }
      guard let (data, response) = try? await URLSession.shared.data(for: download),
            let status = (response as? HTTPURLResponse)?.statusCode, 200..<300 ~= status,
            let artwork = decode(data, width: request.size.width) else {
        if Task.isCancelled { return nil }
        continue
      }
      guard !Task.isCancelled else { return nil }
      let image = render(artwork, request)
      cache.setObject(image, forKey: request.cacheKey)
      return image
    }
    return nil
  }

  private static func decode(_ data: Data, width: CGFloat) -> CGImage? {
    guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
    return CGImageSourceCreateThumbnailAtIndex(source, 0, [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: width,
    ] as CFDictionary)
  }

  /// One pixel per point: the artwork is at most 1280 pixels wide and shaded, so
  /// a denser bitmap would only cost memory.
  private static func render(_ artwork: CGImage, _ request: BackdropRequest) -> UIImage {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    format.preferredRange = .standard
    let bounds = CGRect(origin: .zero, size: request.size)
    return UIGraphicsImageRenderer(size: request.size, format: format).image { renderer in
      let context = renderer.cgContext
      request.shade.setFill()
      context.fill(bounds)
      let cover = coverRect(for: CGSize(width: artwork.width, height: artwork.height), in: bounds)
      UIImage(cgImage: artwork).draw(in: cover)
      if request.softened, let blurred = blur(artwork) {
        context.saveGState()
        context.beginTransparencyLayer(in: bounds, auxiliaryInfo: nil)
        UIImage(cgImage: blurred).draw(in: cover)
        context.setBlendMode(.destinationIn)
        fade(context, bounds, .black, [(0, 0), (0.42, 0), (0.76, 1), (1, 1)], vertical: true)
        context.endTransparencyLayer()
        context.restoreGState()
      }
      if request.contrast {
        UIColor(white: 0, alpha: 0.45).setFill()
        context.fill(bounds)
      }
      fade(context, bounds, request.shade, [(0, 0.94), (0.4, 0.7), (0.75, 0.08), (1, 0.08)], vertical: false)
      fade(context, bounds, request.shade, [(0, 0.1), (0.45, 0.08), (0.8, 0.62), (1, 1)], vertical: true)
    }
  }

  private static func coverRect(for size: CGSize, in bounds: CGRect) -> CGRect {
    let scale = max(bounds.width / size.width, bounds.height / size.height)
    let covered = CGSize(width: size.width * scale, height: size.height * scale)
    return CGRect(x: bounds.midX - covered.width / 2, y: bounds.midY - covered.height / 2, width: covered.width, height: covered.height)
  }

  private static func blur(_ artwork: CGImage) -> CGImage? {
    let width: CGFloat = 480
    let input = CIImage(cgImage: artwork)
    let scale = min(1, width / input.extent.width)
    let small = input.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
    let filter = CIFilter.gaussianBlur()
    filter.inputImage = small.clampedToExtent()
    filter.radius = 15
    return filter.outputImage.flatMap { imageContext.createCGImage($0, from: small.extent.integral) }
  }

  private static func fade(_ context: CGContext, _ bounds: CGRect, _ color: UIColor, _ stops: [(CGFloat, CGFloat)], vertical: Bool) {
    let colors = stops.map { color.withAlphaComponent($0.1).cgColor }
    guard let gradient = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB), colors: colors as CFArray, locations: stops.map(\.0)) else { return }
    let end = vertical ? CGPoint(x: bounds.minX, y: bounds.maxY) : CGPoint(x: bounds.maxX, y: bounds.minY)
    context.drawLinearGradient(gradient, start: bounds.origin, end: end, options: [])
  }
}
