import Foundation

public enum SpoilerLevel: String, Codable, Sendable {
    case none = "NONE", mild = "MILD", full = "FULL"

    /// A level this build has not heard of is treated as the worst one.
    public init(from decoder: any Decoder) throws {
        self = SpoilerLevel(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .full
    }

    public var warning: String? {
        switch self {
        case .none: nil
        case .mild: "Minor spoilers"
        case .full: "Full spoilers"
        }
    }
}

public struct ReviewCard: Codable, Hashable, Sendable, Identifiable {
    public let slug: String
    public let title: String
    public let excerpt: String?
    public let rating: Double
    public let spoilers: SpoilerLevel
    public let publishedAt: Date?
    public let minutes: Int
    public let helpfulCount: Int
    public let author: Byline
    public let film: FilmCard
    public var id: String { slug }

    func counting(_ helpful: Int) -> ReviewCard {
        ReviewCard(slug: slug, title: title, excerpt: excerpt, rating: rating, spoilers: spoilers, publishedAt: publishedAt, minutes: minutes, helpfulCount: helpful, author: author, film: film)
    }
}

public struct ReviewDetail: Codable, Hashable, Sendable {
    public let review: ReviewCard
    public let verdict: String?
    /// Markdown as the site stores it; `ReviewText` reads it.
    public let body: String
    public let votedHelpful: Bool
    public let isOwn: Bool
    public let webUrl: URL

    /// The same review once a vote on it has been counted.
    public func voted(_ vote: HelpfulVote) -> ReviewDetail {
        ReviewDetail(review: review.counting(vote.helpfulCount), verdict: verdict, body: body, votedHelpful: vote.voted, isOwn: isOwn, webUrl: webUrl)
    }
}

public struct ReviewPage: Codable, Hashable, Sendable {
    @Lossy public var reviews: [ReviewCard]
    public let page: Int
    public let pages: Int
    public let total: Int
}

public struct HelpfulVote: Codable, Hashable, Sendable {
    public let helpfulCount: Int
    public let voted: Bool
}
