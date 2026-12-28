import Foundation

/// Somewhere in the app that has an address on the web.
public enum Route: Hashable, Codable, Sendable {
    case film(slug: String)
    case person(slug: String)
    case review(slug: String)

    /// `https://cinepixo.com/movies/heat-1995` or `cinepixo://movies/heat-1995`.
    /// Anything else is nil, and belongs in a browser.
    public init?(url: URL) {
        var parts = url.pathComponents.filter { $0 != "/" }
        switch url.scheme?.lowercased() {
        case "https", "http":
            guard let host = url.host()?.lowercased(), ["cinepixo.com", "www.cinepixo.com"].contains(host) else { return nil }
        case "cinepixo":
            if let host = url.host() { parts.insert(host, at: 0) }
        default: return nil
        }
        guard parts.count == 2, Self.isSlug(parts[1]) else { return nil }
        switch parts[0] {
        case "movies": self = .film(slug: parts[1])
        case "people": self = .person(slug: parts[1])
        case "reviews": self = .review(slug: parts[1])
        default: return nil
        }
    }

    /// Everything that goes into a request path passes here, so nothing typed or
    /// linked can climb out of it.
    static func isSlug(_ text: String) -> Bool {
        (1...130).contains(text.utf8.count) && text.utf8.allSatisfy { (0x61...0x7A).contains($0) || (0x30...0x39).contains($0) || $0 == 0x2D }
    }
}
