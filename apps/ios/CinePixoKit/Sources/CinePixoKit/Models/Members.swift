import Foundation

/// What a member keeps about a film: a score, a line, a day, and who may see it.
public struct Record: Codable, Hashable, Sendable {
    public var rating: Double?
    public var note: String?
    /// "2026-12-27". Never shown to anybody else.
    public var watchedOn: String?
    public var isPublic: Bool
    public var updatedAt: Date

    public init(rating: Double? = nil, note: String? = nil, watchedOn: String? = nil, isPublic: Bool = true, updatedAt: Date = Date()) {
        self.rating = rating
        self.note = note
        self.watchedOn = watchedOn
        self.isPublic = isPublic
        self.updatedAt = updatedAt
    }
}

public struct FilmRecord: Codable, Hashable, Sendable, Identifiable {
    public let film: FilmCard
    public var record: Record
    public var id: String { film.id }

    public init(film: FilmCard, record: Record) {
        self.film = film
        self.record = record
    }
}

public struct RecordList: Codable, Hashable, Sendable {
    @Lossy public var records: [FilmRecord]
}

public struct Me: Codable, Hashable, Sendable {
    public let id: String
    public let username: String
    public let email: String
    public let name: String
    public let bio: String?
    public let avatar: URL?
    public let films: Int
    public let averageRating: Double?
    public let reviews: Int
}

public struct SignedIn: Codable, Sendable {
    public let token: String
}

public struct BlockedMember: Codable, Hashable, Sendable, Identifiable {
    public let username: String
    public let name: String
    public var id: String { username }
}

public struct BlockList: Codable, Sendable {
    public let members: [BlockedMember]
}

public enum ReportTarget: String, Codable, Sendable {
    case review = "REVIEW", filmLine = "FILM_LINE", member = "MEMBER"
}

public enum ReportReason: String, Codable, CaseIterable, Sendable, Identifiable {
    case spam = "SPAM", harassment = "HARASSMENT", hate = "HATE", sexual = "SEXUAL"
    case violence = "VIOLENCE", spoiler = "SPOILER", other = "OTHER"

    public var id: String { rawValue }
    public var label: String {
        switch self {
        case .spam: "Spam or promotion"
        case .harassment: "Harassment or bullying"
        case .hate: "Hate speech"
        case .sexual: "Sexual content"
        case .violence: "Violence or threats"
        case .spoiler: "Unmarked spoiler"
        case .other: "Something else"
        }
    }
}

public struct AppConfig: Codable, Hashable, Sendable {
    public let minimumBuild: Int
    public let storeUrl: URL?
    public let termsUrl: URL
    public let privacyUrl: URL
    public let editorialUrl: URL
    public let supportEmail: String
}
