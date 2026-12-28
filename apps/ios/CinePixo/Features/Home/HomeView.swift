import CinePixoKit
import SwiftUI

struct HomeView: View {
    @Environment(AppModel.self) private var app
    @State private var home: Resource<HomeScreen>

    init(app: AppModel) { _home = State(initialValue: Resource(.home, client: app.client, shelf: app.shelf)) }

    var body: some View {
        ResourceView(resource: home) { screen in
            let featured = screen.featured.filter { !app.hidden.contains($0.author.username) }
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 38) {
                    if !featured.isEmpty { Billboard(reviews: Array(featured.prefix(5))) }
                    rail("Now out", screen.nowOut) { PosterCell(film: $0.ref, score: $0.score) }
                    rail("Coming up", screen.comingUp, all: FilmFilter(sort: "upcoming")) { PosterCell(film: $0.ref, caption: $0.opens) }
                    if featured.count > 5 { latest(Array(featured.dropFirst(5))) }
                    rail("Top rated here", screen.topRated) { PosterCell(film: $0.ref, score: $0.score) }
                    if !screen.partnerships.isEmpty { partnerships(screen.partnerships) }
                }
                .padding(.bottom, 40)
            }
            .refreshable { await home.refresh() }
        } waiting: { HomeSkeleton() }
        .navigationTitle("CinePixo")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) { Text("Cine\(Text("Pixo").foregroundStyle(Theme.accent))").font(.display(.headline, .bold)).accessibilityLabel("CinePixo") }
            ToolbarItem(placement: .topBarTrailing) { AccountButton() }
        }
    }

    @ViewBuilder
    private func rail(_ title: String, _ films: [FilmCard], all: FilmFilter? = nil, cell: @escaping (FilmCard) -> PosterCell) -> some View {
        if !films.isEmpty {
            VStack(alignment: .leading, spacing: 14) {
                SectionHead(title) {
                    if let all {
                        Button("See all") {
                            app.browse = all
                            app.router.films = []
                            app.router.tab = .films
                        }
                        .font(.subheadline)
                        .buttonStyle(.words)
                        .accessibilityLabel("See all: \(title)")
                    }
                }
                .padding(.horizontal, Theme.margin)
                Rail(items: films, cell: cell)
            }
        }
    }

    private func latest(_ reviews: [ReviewCard]) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            SectionHead("Latest criticism") { NavigationLink("See all", value: Place.reviews).font(.subheadline).buttonStyle(.words).accessibilityLabel("See all reviews") }
            ForEach(reviews) { review in
                ReviewRow(review: review)
                Rule()
            }
        }
        .padding(.horizontal, Theme.margin)
        .frame(maxWidth: Theme.readable + 2 * Theme.margin)
    }

    private func partnerships(_ pairs: [Partnership]) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            SectionHead("They kept working together")
            ForEach(pairs, id: \.self) { PartnershipRow(pair: $0); Rule() }
        }
        .padding(.horizontal, Theme.margin)
        .frame(maxWidth: Theme.readable + 2 * Theme.margin)
    }
}

/// The newest criticism, on the film's own picture. Swiped, never moving by itself.
private struct Billboard: View {
    let reviews: [ReviewCard]
    @State private var current: String?
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(spacing: 12) {
            ScrollView(.horizontal) {
                // Not lazy: there are five at most, and a lazy row is only as tall as its first.
                HStack(alignment: .bottom, spacing: 0) {
                    ForEach(reviews) { review in
                        slide(review).containerRelativeFrame(.horizontal).id(review.slug)
                    }
                }
                .scrollTargetLayout()
            }
            .scrollTargetBehavior(.paging)
            .scrollPosition(id: $current)
            .scrollIndicators(.hidden)
            if reviews.count > 1 {
                HStack(spacing: 6) {
                    ForEach(reviews) { review in
                        let isCurrent = review.slug == (current ?? reviews.first?.slug)
                        Capsule().fill(isCurrent ? Theme.accent : Theme.line).frame(width: isCurrent ? 18 : 6, height: 6)
                    }
                }
                .animation(.snappy, value: current)
                .accessibilityHidden(true)
            }
        }
    }

    private func slide(_ review: ReviewCard) -> some View {
        NavigationLink(value: Place.review(review.slug)) {
            VStack(alignment: .leading, spacing: 10) {
                Text(review.film.title).eyebrow(Theme.accent)
                Text(review.title).font(.display(.title, .bold)).foregroundStyle(Theme.ink).multilineTextAlignment(.leading)
                if let excerpt = review.excerpt, !typeSize.isAccessibilitySize {
                    Text(excerpt).font(.subheadline).foregroundStyle(Theme.ink.opacity(0.8)).lineLimit(3).multilineTextAlignment(.leading)
                }
                HStack(spacing: 12) {
                    Score(rating: review.rating)
                    BylineLabel(author: review.author)
                }
            }
            .padding(.horizontal, Theme.margin)
            .padding(.top, 200)
            .frame(maxWidth: Theme.readable, alignment: .leading)
            .frame(maxWidth: .infinity, minHeight: 480, alignment: .bottomLeading)
            .background {
                RemoteImage(url: review.film.poster, size: 520) { Theme.surface }
                    .overlay { LinearGradient(stops: [.init(color: .clear, location: 0.2), .init(color: Theme.background.opacity(0.85), location: 0.68), .init(color: Theme.background, location: 1)], startPoint: .top, endPoint: .bottom) }
                    .accessibilityHidden(true)
            }
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }
}

private struct PartnershipRow: View {
    let pair: Partnership

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(pair.craft).eyebrow()
                    Text("\(pair.director.name) & \(pair.partner.name)").font(.display(.headline)).foregroundStyle(Theme.ink)
                }
                Spacer()
                Text("\(pair.count)").font(.display(.title, .bold)).foregroundStyle(Theme.accent).accessibilityLabel(Wording.count(pair.count, "film"))
            }
            Flow(spacing: 14, lineSpacing: 0) {
                ForEach(pair.films, id: \.slug) { film in
                    NavigationLink(value: Place.film(film.slug)) { Text(film.title).font(.footnote).underline(color: Theme.line) }.buttonStyle(WordsStyle(color: Theme.muted))
                }
            }
        }
        .padding(.vertical, 16)
    }
}

private struct HomeSkeleton: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 28) {
            Skeleton(corner: 0).frame(height: 440)
            HStack(spacing: 14) { ForEach(0..<4, id: \.self) { _ in Skeleton(corner: 8).frame(width: 122, height: 183) } }.padding(.leading, Theme.margin)
            Spacer()
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading")
    }
}
