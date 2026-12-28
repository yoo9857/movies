import Foundation

/// Who signed something. A house voice is a pen name written with AI, and every
/// place that prints one of these names prints that too.
public struct Byline: Codable, Hashable, Sendable {
    public let username: String
    public let name: String
    public let avatar: URL?
    public let isHouseVoice: Bool

    public init(username: String, name: String, avatar: URL? = nil, isHouseVoice: Bool = false) {
        self.username = username
        self.name = name
        self.avatar = avatar
        self.isHouseVoice = isHouseVoice
    }
}

public struct PersonHit: Codable, Hashable, Sendable, Identifiable {
    public let slug: String
    public let name: String
    public let image: URL?
    public var id: String { slug }
}

public struct FilmographyEntry: Codable, Hashable, Sendable, Identifiable {
    public let film: FilmCard
    public let roles: [String]
    public var id: String { film.id }
}

public struct Collaborator: Codable, Hashable, Sendable, Identifiable {
    public let slug: String
    public let name: String
    public let role: String
    public let films: Int
    public let first: Int?
    public let last: Int?
    public var id: String { slug }
}

public struct PersonDetail: Codable, Hashable, Sendable {
    public let slug: String
    public let name: String
    public let portrait: URL?
    public let portraitSource: Provenance?
    public let occupations: [String]
    /// "1940-04-25", or a year alone.
    public let birthDate: String?
    public let deathDate: String?
    public let birthPlace: String?
    public let bio: String?
    @Lossy public var films: [FilmographyEntry]
    @Lossy public var collaborators: [Collaborator]
    public let wikipediaUrl: URL?
    public let webUrl: URL
}

public struct SearchResults: Codable, Hashable, Sendable {
    @Lossy public var films: [FilmCard]
    /// Set when another spelling of what was typed is what matched.
    public let readAs: String?
    @Lossy public var people: [PersonHit]
    @Lossy public var reviews: [ReviewCard]
    public var isEmpty: Bool { films.isEmpty && people.isEmpty && reviews.isEmpty }
}
