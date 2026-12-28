import CinePixoKit
import SwiftUI

/// A poster in a row that scrolls sideways, with a line under it.
struct PosterCell: View {
    let film: FilmRef
    var caption: String?
    var score: Double?
    @ScaledMetric(relativeTo: .caption) private var width: CGFloat = 122

    var body: some View {
        NavigationLink(value: Place.film(film.slug)) {
            VStack(alignment: .leading, spacing: 7) {
                Poster(title: film.title, year: film.year, url: film.poster)
                Text(film.title).font(.caption.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(1)
                HStack(spacing: 6) {
                    if let score { Score(rating: score, font: .caption2.weight(.semibold)) }
                    if let line = caption ?? film.year.map(String.init) { Text(line).font(.caption2).foregroundStyle(Theme.muted).lineLimit(2, reservesSpace: caption != nil) }
                }
            }
            .frame(width: min(width, 170))
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }
}

/// A row of anything that scrolls sideways and stops on an edge.
struct Rail<Item: Identifiable, Cell: View>: View {
    let items: [Item]
    @ViewBuilder let cell: (Item) -> Cell

    var body: some View {
        ScrollView(.horizontal) {
            LazyHStack(alignment: .top, spacing: 14) { ForEach(items) { cell($0) } }
                .scrollTargetLayout()
        }
        .contentMargins(.horizontal, Theme.margin, for: .scrollContent)
        .scrollTargetBehavior(.viewAligned)
        .scrollIndicators(.hidden)
    }
}

struct Portrait: View {
    let name: String
    let url: URL?
    var size: CGFloat = 64

    private var initials: String { name.split(separator: " ").compactMap(\.first).prefix(2).map(String.init).joined() }

    var body: some View {
        RemoteImage(url: url, size: size) {
            ZStack {
                Theme.raised
                Text(initials).font(.system(size: size * 0.32, weight: .semibold, design: .serif)).foregroundStyle(Theme.accent)
            }
        }
        .frame(width: size, height: size)
        .clipShape(.circle)
        .accessibilityHidden(true)
    }
}

/// Who wrote it, and whether that is a person.
struct BylineLabel: View {
    let author: Byline

    var body: some View {
        HStack(spacing: 6) {
            Text(author.name).foregroundStyle(Theme.ink)
            if author.isHouseVoice {
                Text("AI house voice")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(Theme.muted)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .overlay { Capsule().strokeBorder(Theme.line) }
            }
        }
        .font(.footnote.weight(.medium))
        .accessibilityElement(children: .combine)
    }
}

/// A review in a list: ruled off from the next one, not boxed.
struct ReviewRow: View {
    let review: ReviewCard
    var showsFilm = true

    var body: some View {
        NavigationLink(value: Place.review(review.slug)) {
            HStack(alignment: .top, spacing: 14) {
                if showsFilm { Poster(title: review.film.title, year: review.film.year, url: review.film.poster, height: 100).frame(width: 62) }
                VStack(alignment: .leading, spacing: 6) {
                    if showsFilm { Text(review.film.title).eyebrow(Theme.accent) }
                    Text(review.title).font(.display(.headline)).foregroundStyle(Theme.ink).multilineTextAlignment(.leading)
                    HStack(spacing: 10) {
                        Score(rating: review.rating)
                        Text("\(review.minutes) min").font(.footnote).foregroundStyle(Theme.muted)
                        if let warning = review.spoilers.warning { Text(warning).font(.footnote).foregroundStyle(Theme.warning) }
                    }
                    BylineLabel(author: review.author)
                }
                Spacer(minLength: 0)
            }
            .padding(.vertical, 16)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }
}

/// A picture's or a text's source, in the size of a caption. The licences ask for it.
struct SourceLine: View {
    let lead: String
    let source: Provenance

    private var text: AttributedString {
        var line = AttributedString(lead)
        func add(_ words: String?, _ url: URL?) {
            guard let words, !words.isEmpty else { return }
            var part = AttributedString(words)
            part.link = url
            line += AttributedString(" · ") + part
        }
        add(source.credit, nil)
        add(source.license, source.licenseUrl)
        add(source.sourceUrl == nil ? nil : "Source", source.sourceUrl)
        return line
    }

    var body: some View { Text(text).font(.caption2).foregroundStyle(Theme.muted) }
}
