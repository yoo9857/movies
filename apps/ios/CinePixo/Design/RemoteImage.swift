import ImageIO
import SwiftUI
import UIKit

/// Pictures from the network, decoded once at the size they are shown.
///
/// A poster is 780 pixels wide and a grid shows thirty at a third of that. Decoding
/// each in full costs ten times the memory and drops frames while scrolling, so the
/// system is asked for a thumbnail, off the main thread.
actor ImagePipeline {
    static let shared = ImagePipeline()

    // NSCache is safe from any thread, and empties itself when memory runs short.
    private nonisolated(unsafe) let memory = NSCache<NSString, UIImage>()
    private var running: [String: Task<UIImage?, Never>] = [:]
    private let session: URLSession

    private init() {
        let settings = URLSessionConfiguration.default
        settings.urlCache = URLCache(memoryCapacity: 0, diskCapacity: 300_000_000, directory: .cachesDirectory.appending(path: "pictures"))
        // Every upload gets a new address, so a picture at an address never changes.
        settings.requestCachePolicy = .returnCacheDataElseLoad
        settings.httpCookieAcceptPolicy = .never
        settings.timeoutIntervalForRequest = 20
        session = URLSession(configuration: settings)
        memory.totalCostLimit = 120_000_000
    }

    private static nonisolated func key(_ url: URL, _ pixels: Int) -> String { "\(pixels)|\(url.absoluteString)" }

    /// What is ready now, so that a picture already seen does not blink.
    nonisolated func ready(_ url: URL, pixels: Int) -> UIImage? { memory.object(forKey: Self.key(url, pixels) as NSString) }

    func image(_ url: URL, pixels: Int) async -> UIImage? {
        if let image = ready(url, pixels: pixels) { return image }
        let key = Self.key(url, pixels)
        if let task = running[key] { return await task.value }
        let task = Task.detached(priority: .userInitiated) { [session] () -> UIImage? in
            guard let (data, response) = try? await session.data(from: url), (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
            return Self.decode(data, pixels: pixels)
        }
        running[key] = task
        let image = await task.value
        running[key] = nil
        if let image {
            let cost = Int(image.size.width * image.size.height * image.scale * image.scale) * 4
            memory.setObject(image, forKey: key as NSString, cost: cost)
        }
        return image
    }

    private static nonisolated func decode(_ data: Data, pixels: Int) -> UIImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: pixels,
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary).map { UIImage(cgImage: $0) }
    }
}

/// Fills its frame with a picture, and with `placeholder` until there is one or when there is none.
struct RemoteImage<Placeholder: View>: View {
    let url: URL?
    /// The longer side, in points, at which it will be shown.
    let size: CGFloat
    @ViewBuilder var placeholder: Placeholder

    @Environment(\.displayScale) private var scale
    @State private var image: UIImage?

    /// In steps, so that a grid a few points wider does not decode everything again.
    private var pixels: Int { Int((size * scale / 160).rounded(.up)) * 160 }

    var body: some View {
        let shown = image ?? url.flatMap { ImagePipeline.shared.ready($0, pixels: pixels) }
        Color.clear
            .overlay {
                if let shown { Image(uiImage: shown).resizable().scaledToFill().transition(.opacity) } else { placeholder }
            }
            .clipped()
            .task(id: url) {
                image = nil
                guard let url else { return }
                let loaded = await ImagePipeline.shared.image(url, pixels: pixels)
                guard !Task.isCancelled else { return }
                withAnimation(.easeOut(duration: 0.2)) { image = loaded }
            }
    }
}

/// A film's poster at 2:3, or the house card with its name when we have none.
struct Poster: View {
    let title: String
    let year: Int?
    let url: URL?
    /// The height it will be shown at, which decides how finely it is decoded.
    var height: CGFloat = 200

    var body: some View {
        Color.clear
            .aspectRatio(2 / 3, contentMode: .fit)
            .overlay {
                RemoteImage(url: url, size: height) {
                    ZStack(alignment: .bottomLeading) {
                        LinearGradient(colors: [Theme.raised, Theme.surface], startPoint: .top, endPoint: .bottom)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(title).font(.system(size: 13, weight: .semibold, design: .serif)).foregroundStyle(Theme.ink).lineLimit(4).minimumScaleFactor(0.7)
                            if let year { Text(verbatim: "\(year)").font(.system(size: 10).monospacedDigit()).foregroundStyle(Theme.muted) }
                        }
                        .padding(9)
                    }
                }
            }
            .clipShape(.rect(cornerRadius: 8))
            .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(.white.opacity(0.08)) }
            .accessibilityHidden(true)
    }
}
