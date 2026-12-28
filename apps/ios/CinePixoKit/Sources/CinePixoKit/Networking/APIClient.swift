import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The one thing between the app and the network, so tests can stand in for it.
public protocol Transport: Sendable {
    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse)
}

public struct URLSessionTransport: Transport {
    private let session: URLSession

    public init() {
        let settings = URLSessionConfiguration.ephemeral
        settings.timeoutIntervalForRequest = 15
        settings.timeoutIntervalForResource = 40
        // Sessions are tokens. A cookie would be a second, weaker way to be signed in.
        settings.httpCookieAcceptPolicy = .never
        settings.httpShouldSetCookies = false
        settings.urlCache = nil
        session = URLSession(configuration: settings)
    }

    public func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw APIError.unreadable }
        return (data, http)
    }
}

/// Where the session token lives: the keychain in the app, memory in tests.
public protocol TokenStore: Sendable {
    func read() -> String?
    func write(_ token: String?)
}

/// Sends requests, turns what goes wrong into an `APIError`, and tries again when
/// trying again is safe and likely to work.
public final class APIClient: Sendable {
    public let baseURL: URL
    private let transport: any Transport
    private let tokens: any TokenStore
    private let userAgent: String
    private let sleep: @Sendable (TimeInterval) async throws -> Void

    /// Reading is tried three times; writing once, because a write that timed out
    /// may have happened. The records store repeats those itself, which is safe there.
    static let attempts = 3
    /// Waiting longer than this for a server that says when is worse than saying so.
    static let longestWait: TimeInterval = 8

    public init(
        baseURL: URL, transport: any Transport = URLSessionTransport(), tokens: any TokenStore, userAgent: String = "CinePixo-iOS",
        sleep: @escaping @Sendable (TimeInterval) async throws -> Void = { try await Task.sleep(for: .seconds($0)) }
    ) {
        self.baseURL = baseURL
        self.transport = transport
        self.tokens = tokens
        self.userAgent = userAgent
        self.sleep = sleep
    }

    public var hasToken: Bool { tokens.read() != nil }

    public func send<R>(_ request: Request<R>) async throws(APIError) -> R {
        try Self.read(R.self, from: await data(for: request))
    }

    static func read<R: Decodable>(_ type: R.Type, from data: Data) throws(APIError) -> R {
        do { return try Wire.decoder().decode(type, from: data) } catch { throw .unreadable }
    }

    /// The answer as it came, for whoever wants to keep it.
    public func data<R>(for request: Request<R>) async throws(APIError) -> Data {
        var attempt = 1
        while true {
            do {
                return try await once(request)
            } catch {
                let failure = APIError(error)
                guard request.method == .get, attempt < Self.attempts, let wait = Self.wait(after: failure, attempt: attempt) else { throw failure }
                do { try await sleep(wait) } catch { throw .cancelled }
                attempt += 1
            }
        }
    }

    /// How long before the next try. Nil when there should not be one.
    static func wait(after error: APIError, attempt: Int) -> TimeInterval? {
        switch error {
        case let .unavailable(after?), let .tooManyRequests(after?): after <= longestWait ? after : nil
        // Up to a third more, so that everybody the site turned away does not come back at once.
        case .unavailable, .timedOut: 0.5 * pow(2, Double(attempt - 1)) * Double.random(in: 1...1.33)
        default: nil
        }
    }

    private func once<R>(_ request: Request<R>) async throws -> Data {
        guard var parts = URLComponents(url: baseURL, resolvingAgainstBaseURL: false) else { throw APIError.unreadable }
        parts.path = request.path
        if !request.query.isEmpty { parts.queryItems = request.query }
        // URLComponents leaves "+" alone, and the server reads it as a space.
        parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        guard let url = parts.url else { throw APIError.unreadable }

        var message = URLRequest(url: url)
        message.httpMethod = request.method.rawValue
        message.setValue("application/json", forHTTPHeaderField: "Accept")
        message.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        if let body = request.body {
            message.httpBody = body
            message.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        if let token = tokens.read() { message.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }

        let (data, response) = try await transport.send(message)
        if (200..<300).contains(response.statusCode) { return data }
        throw Self.failure(response, data, signedIn: tokens.read() != nil)
    }

    private struct Problem: Decodable {
        struct Detail: Decodable { let message: String }
        let error: String
        let details: [Detail]?
    }

    static func failure(_ response: HTTPURLResponse, _ data: Data, signedIn: Bool) -> APIError {
        let problem = try? JSONDecoder().decode(Problem.self, from: data)
        let reason = problem?.details?.first?.message ?? problem?.error
        let after = response.value(forHTTPHeaderField: "Retry-After").flatMap(TimeInterval.init)
        switch response.statusCode {
        // Without a token a 401 is a wrong password, and the server says so.
        case 401 where signedIn || reason == nil: return .signedOut
        case 404 where reason == nil || response.url?.path.contains("/app/") == true: return .notFound
        case 429: return .tooManyRequests(retryAfter: after)
        case 500...: return .unavailable(retryAfter: after)
        default: return .refused(reason ?? "The site refused that.")
        }
    }
}
