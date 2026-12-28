import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Every way a request can end badly, told apart by what the reader can do about it.
public enum APIError: Error, Equatable, Sendable {
    case offline
    case timedOut
    /// 401: the session ended, here or on another device.
    case signedOut
    case notFound
    /// Any other 4xx, in the server's own words.
    case refused(String)
    case tooManyRequests(retryAfter: TimeInterval?)
    /// 5xx, or the site being deployed.
    case unavailable(retryAfter: TimeInterval?)
    /// The answer was not one this build understands.
    case unreadable
    case cancelled

    public var title: String {
        switch self {
        case .offline: "You're offline"
        case .timedOut: "That took too long"
        case .signedOut: "You've been signed out"
        case .notFound: "Not here any more"
        case .refused: "That didn't work"
        case .tooManyRequests: "One moment"
        case .unavailable: "CinePixo is catching its breath"
        case .unreadable: "Something changed"
        case .cancelled: "Stopped"
        }
    }

    public var message: String {
        switch self {
        case .offline: "Check your connection. What you've already opened is still here."
        case .timedOut: "The connection is slow. Try again in a moment."
        case .signedOut: "Sign in again to carry on."
        case .notFound: "It may have been moved or taken down."
        case let .refused(reason): reason
        case .tooManyRequests: "Too many requests in a row. Wait a few seconds and try again."
        case .unavailable: "The site is busy or being updated. Try again shortly."
        case .unreadable: "This version of the app can't read the answer. An update should fix it."
        case .cancelled: ""
        }
    }

    /// Whether the same request could go through later.
    public var isPassing: Bool {
        switch self {
        case .offline, .timedOut, .tooManyRequests, .unavailable, .cancelled: true
        case .signedOut, .notFound, .refused, .unreadable: false
        }
    }

    public init(_ error: any Error) {
        if let known = error as? APIError { self = known; return }
        if error is CancellationError { self = .cancelled; return }
        if error is DecodingError { self = .unreadable; return }
        switch (error as? URLError)?.code {
        case .cancelled: self = .cancelled
        case .timedOut: self = .timedOut
        case .notConnectedToInternet, .networkConnectionLost, .cannotConnectToHost, .cannotFindHost, .dnsLookupFailed,
             .dataNotAllowed, .internationalRoamingOff: self = .offline
        default: self = .unavailable(retryAfter: nil)
        }
    }
}
