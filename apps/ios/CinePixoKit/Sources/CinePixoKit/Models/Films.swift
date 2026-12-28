import Foundation

/// A film as a poster and a line under it.
public struct FilmRef: Codable, Hashable, Sendable, Identifiable {
    public let slug: String
    public let title: String
    public let year: Int?
    public let poster: URL?
    public var id: String { slug }

    public init(slug: String, title: String, year: Int? = nil, poster: URL? = nil) {
        self.slug = slug
        self.title = title
        self.year = year
        self.poster = poster
    }
}

/// A film in a list. Ratings are 0–10 in halves; `Stars` turns them into what is shown.
public struct FilmCard: Codable, Hashable, Sendable, Identifiable {
    public let id: String
    public let slug: String
    public let title: String
    public let year: Int?
    /// "Opens 19 March 2027" while the film is ahead of us, and nobody can have seen it.
    public let opens: String?
    /// "2027-03-19", or "2027" when that is all anybody has announced.
    public let released: String?
    public let poster: URL?
    public let director: String?
    public let genres: [String]
    public let score: Double?
    public let reviewCount: Int

    public var ref: FilmRef { FilmRef(slug: slug, title: title, year: year, poster: poster) }
    public var isOut: Bool { opens == nil }

    public init(
        id: String, slug: String, title: String, year: Int? = nil, opens: String? = nil, released: String? = nil,
        poster: URL? = nil, director: String? = nil, genres: [String] = [], score: Double? = nil, reviewCount: Int = 0
    ) {
        self.id = id
        self.slug = slug
        self.title = title
        self.year = year
        self.opens = opens
        self.released = released
        self.poster = poster
        self.director = director
        self.genres = genres
        self.score = score
        self.reviewCount = reviewCount
    }
}

/// Where a picture, a text or a video came from. Its licence asks for this wherever it is shown.
public struct Provenance: Codable, Hashable, Sendable {
    public let credit: String?
    public let license: String?
    public let licenseUrl: URL?
    public let sourceUrl: URL?

    public init(credit: String?, license: String?, licenseUrl: URL?, sourceUrl: URL?) {
        self.credit = credit
        self.license = license
        self.licenseUrl = licenseUrl
        self.sourceUrl = sourceUrl
    }
}

public struct Synopsis: Codable, Hashable, Sendable {
    public let text: String
    public let sourceUrl: URL?
    public let license: String?
}

/// A file of ours, or a YouTube id. Never both.
public struct Video: Codable, Hashable, Sendable, Identifiable {
    public let url: URL?
    public let youtube: String?
    public let source: Provenance?
    public var id: String { url?.absoluteString ?? youtube ?? "" }
}

public struct Credit: Codable, Hashable, Sendable {
    /// Nil when we know the name and not whose it is.
    public let slug: String?
    public let name: String
    /// The character for cast, the job for crew.
    public let role: String?
    public let image: URL?
}

public struct TopicMark: Codable, Hashable, Sendable {
    public let slug: String
    public let name: String
    public let kind: String
    public let note: String?
}

public struct MemberLine: Codable, Hashable, Sendable, Identifiable {
    public let id: String
    public let rating: Double?
    public let note: String
    public let author: Byline
}

public struct MemberScore: Codable, Hashable, Sendable {
    public let average: Double?
    public let count: Int
    @Lossy public var lines: [MemberLine]
}

public struct RelatedFilm: Codable, Hashable, Sendable {
    public let reason: String
    public let film: FilmRef
}

public struct FilmDetail: Codable, Hashable, Sendable {
    public let film: FilmCard
    public let originalTitle: String?
    public let tagline: String?
    public let runtime: Int?
    public let certification: String?
    public let countries: [String]
    public let synopsis: Synopsis?
    public let posterSource: Provenance?
    public let trailer: Video?
    public let freeFilm: Video?
    @Lossy public var cast: [Credit]
    @Lossy public var crew: [Credit]
    @Lossy public var topics: [TopicMark]
    @Lossy public var reviews: [ReviewCard]
    public let members: MemberScore
    public let record: Record?
    @Lossy public var related: [RelatedFilm]
    @Lossy public var similar: [FilmRef]
    public let webUrl: URL
}

public struct SortOption: Codable, Hashable, Sendable, Identifiable {
    public let key: String
    public let label: String
    public var id: String { key }
}

public struct Facets: Codable, Hashable, Sendable {
    public let genres: [String]
    public let decades: [Int]
    public let sorts: [SortOption]
}

public struct FilmPage: Codable, Hashable, Sendable {
    @Lossy public var films: [FilmCard]
    public let page: Int
    public let pages: Int
    public let total: Int
    /// Sent with the first page only.
    public let facets: Facets?
}

public struct Partnership: Codable, Hashable, Sendable {
    public struct Person: Codable, Hashable, Sendable {
        public let slug: String
        public let name: String
    }
    public struct Film: Codable, Hashable, Sendable {
        public let slug: String
        public let title: String
        public let year: Int?
    }
    public let craft: String
    public let director: Person
    public let partner: Person
    public let count: Int
    public let first: Int?
    public let last: Int?
    public let films: [Film]
}

public struct HomeScreen: Codable, Hashable, Sendable {
    @Lossy public var featured: [ReviewCard]
    @Lossy public var nowOut: [FilmCard]
    @Lossy public var comingUp: [FilmCard]
    @Lossy public var topRated: [FilmCard]
    @Lossy public var partnerships: [Partnership]
}
