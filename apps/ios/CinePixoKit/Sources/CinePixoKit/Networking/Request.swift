import Foundation

/// One call: where it goes and what comes back.
public struct Request<Response: Decodable & Sendable>: Sendable {
    public enum Method: String, Sendable { case get = "GET", post = "POST", put = "PUT", delete = "DELETE" }

    public let method: Method
    public let path: String
    public let query: [URLQueryItem]
    public let body: Data?

    init(_ method: Method = .get, _ path: String, query: [URLQueryItem] = [], body: (any Encodable & Sendable)? = nil) {
        self.method = method
        self.path = path
        self.query = query
        self.body = body.flatMap { try? Wire.encoder().encode($0) }
    }

    /// What the answer is kept under. Only reading is kept.
    public var cacheKey: String? {
        guard method == .get else { return nil }
        return ([path] + query.map { "\($0.name)=\($0.value ?? "")" }).joined(separator: "&")
    }
}

/// The answer to something that only had to succeed.
public struct Done: Codable, Sendable {}

/// `null` clears a field on the server and a missing one leaves it alone, so a
/// change to a record says which it means.
public struct RecordEdit: Codable, Equatable, Sendable {
    public var rating: Double??
    public var note: String??
    public var watchedOn: String??
    public var isPublic: Bool?

    public init(rating: Double?? = nil, note: String?? = nil, watchedOn: String?? = nil, isPublic: Bool? = nil) {
        self.rating = rating
        self.note = note
        self.watchedOn = watchedOn
        self.isPublic = isPublic
    }

    private enum Key: CodingKey { case rating, note, watchedOn, isPublic }

    public init(from decoder: any Decoder) throws {
        let box = try decoder.container(keyedBy: Key.self)
        func field<T: Decodable>(_ key: Key) throws -> T?? {
            guard box.contains(key) else { return .none }
            return .some(try box.decodeIfPresent(T.self, forKey: key))
        }
        rating = try field(.rating)
        note = try field(.note)
        watchedOn = try field(.watchedOn)
        isPublic = try box.decodeIfPresent(Bool.self, forKey: .isPublic)
    }

    public func encode(to encoder: any Encoder) throws {
        var box = encoder.container(keyedBy: Key.self)
        if let rating { try box.encode(rating, forKey: .rating) }
        if let note { try box.encode(note, forKey: .note) }
        if let watchedOn { try box.encode(watchedOn, forKey: .watchedOn) }
        try box.encodeIfPresent(isPublic, forKey: .isPublic)
    }

    /// This edit, then `later` on top of it.
    public func followed(by later: RecordEdit) -> RecordEdit {
        RecordEdit(
            rating: later.rating ?? rating, note: later.note ?? note,
            watchedOn: later.watchedOn ?? watchedOn, isPublic: later.isPublic ?? isPublic
        )
    }

    public func applied(to record: Record?, at now: Date) -> Record {
        var result = record ?? Record(updatedAt: now)
        if let rating { result.rating = rating }
        if let note { result.note = note }
        if let watchedOn { result.watchedOn = watchedOn }
        if let isPublic { result.isPublic = isPublic }
        result.updatedAt = now
        return result
    }
}

// MARK: - The calls

public extension Request where Response == AppConfig {
    static var config: Self { .init(.get, "/api/v1/app/config") }
}

public extension Request where Response == HomeScreen {
    static var home: Self { .init(.get, "/api/v1/app/home") }
}

/// What the library is narrowed to.
public struct FilmFilter: Hashable, Codable, Sendable {
    public var genre: String?
    public var decade: Int?
    public var sort: String

    public init(genre: String? = nil, decade: Int? = nil, sort: String = "fandom") {
        self.genre = genre
        self.decade = decade
        self.sort = sort
    }
}

public extension Request where Response == FilmPage {
    static func films(_ filter: FilmFilter, page: Int) -> Self {
        var query = [URLQueryItem(name: "sort", value: filter.sort), URLQueryItem(name: "page", value: String(page))]
        if let genre = filter.genre { query.append(.init(name: "genre", value: genre)) }
        if let decade = filter.decade { query.append(.init(name: "decade", value: String(decade))) }
        return .init(.get, "/api/v1/app/films", query: query)
    }
}

public extension Request where Response == FilmDetail {
    static func film(_ slug: String) -> Self { .init(.get, "/api/v1/app/films/\(slug)") }
}

public extension Request where Response == PersonDetail {
    static func person(_ slug: String) -> Self { .init(.get, "/api/v1/app/people/\(slug)") }
}

public extension Request where Response == ReviewPage {
    static func reviews(page: Int) -> Self { .init(.get, "/api/v1/app/reviews", query: [.init(name: "page", value: String(page))]) }
}

public extension Request where Response == ReviewDetail {
    static func review(_ slug: String) -> Self { .init(.get, "/api/v1/app/reviews/\(slug)") }
}

public extension Request where Response == SearchResults {
    static func search(_ text: String) -> Self { .init(.get, "/api/v1/app/search", query: [.init(name: "q", value: text)]) }
}

public extension Request where Response == RecordList {
    static var records: Self { .init(.get, "/api/v1/app/records") }
}

public extension Request where Response == Me {
    static var me: Self { .init(.get, "/api/v1/app/me") }
}

public extension Request where Response == BlockList {
    static var blocks: Self { .init(.get, "/api/v1/my/blocks") }
}

public extension Request where Response == HelpfulVote {
    static func helpful(_ slug: String, _ on: Bool) -> Self { .init(on ? .post : .delete, "/api/v1/reviews/\(slug)/helpful") }
}

public extension Request where Response == SignedIn {
    static func signIn(email: String, password: String, device: String) -> Self {
        .init(.post, "/api/v1/app/auth/login", body: ["email": email, "password": password, "device": device])
    }

    static func register(email: String, username: String, password: String, device: String) -> Self {
        .init(.post, "/api/v1/app/auth/register", body: ["email": email, "username": username, "password": password, "device": device])
    }
}

public extension Request where Response == Done {
    static var signOut: Self { .init(.post, "/api/v1/app/auth/logout") }

    static func deleteAccount(password: String) -> Self { .init(.delete, "/api/v1/my/account", body: ["password": password]) }

    static func updateProfile(name: String, bio: String) -> Self { .init(.put, "/api/v1/my/profile", body: ["displayName": name, "bio": bio]) }

    static func saveRecord(filmID: String, _ edit: RecordEdit) -> Self { .init(.put, "/api/v1/my/films/\(filmID)", body: edit) }

    static func deleteRecord(filmID: String) -> Self { .init(.delete, "/api/v1/my/films/\(filmID)") }

    static func block(_ username: String, _ on: Bool) -> Self { .init(on ? .put : .delete, "/api/v1/my/blocks/\(username)") }

    static func report(_ target: ReportTarget, _ id: String, reason: ReportReason, note: String) -> Self {
        .init(.post, "/api/v1/reports", body: ["targetType": target.rawValue, "target": id, "reason": reason.rawValue, "note": note])
    }
}
