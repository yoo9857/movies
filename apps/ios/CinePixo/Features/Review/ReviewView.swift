import CinePixoKit
import SwiftUI

/// Long-form criticism, set to be read: one column, a serif, and nothing else on the page.
struct ReviewView: View {
    @Environment(AppModel.self) private var app
    @State private var review: Resource<ReviewDetail>
    @State private var progress: CGFloat = 0
    @State private var readsSpoilers = false
    @State private var isVoting = false

    init(slug: String, app: AppModel) { _review = State(initialValue: Resource(.review(slug), client: app.client, shelf: app.shelf)) }

    var body: some View {
        ResourceView(resource: review) { page($0) } waiting: { PageSkeleton() }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if let detail = review.value {
                    ToolbarItem(placement: .topBarTrailing) { ShareLink(item: detail.webUrl, subject: Text(detail.review.title)) }
                    if !detail.isOwn {
                        ToolbarItem(placement: .topBarTrailing) { ModerationMenu(target: .review, id: detail.review.slug, author: detail.review.author) }
                    }
                }
            }
            .overlay(alignment: .top) {
                if review.value != nil { Rectangle().fill(Theme.accent).frame(height: 2).scaleEffect(x: progress, anchor: .leading).accessibilityHidden(true) }
            }
    }

    private func page(_ detail: ReviewDetail) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                head(detail)
                if detail.review.spoilers == .full, !readsSpoilers {
                    guardSpoilers(detail.review)
                } else {
                    ReviewBody(blocks: ReviewText.blocks(detail.body, base: detail.webUrl))
                    foot(detail)
                }
            }
            .padding(.horizontal, Theme.margin)
            .padding(.vertical, 24)
            .frame(maxWidth: Theme.readable + 2 * Theme.margin)
            .frame(maxWidth: .infinity)
        }
        .refreshable { await review.refresh() }
        .onScrollGeometryChange(for: CGFloat.self) { shape in
            let length = shape.contentSize.height - shape.containerSize.height
            return length > 0 ? min(1, max(0, (shape.contentOffset.y / length * 200).rounded() / 200)) : 0
        } action: { progress = $1 }
    }

    private func head(_ detail: ReviewDetail) -> some View {
        let card = detail.review
        return VStack(alignment: .leading, spacing: 16) {
            NavigationLink(value: Place.film(card.film.slug)) {
                HStack(spacing: 14) {
                    Poster(title: card.film.title, year: card.film.year, url: card.film.poster, height: 90).frame(width: 54)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(card.film.title).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.accent)
                        Text([card.film.year.map(String.init), card.film.director].compactMap { $0 }.joined(separator: " · ")).font(.footnote).foregroundStyle(Theme.muted)
                    }
                    Spacer()
                    Image(systemName: "chevron.forward").font(.footnote).foregroundStyle(Theme.muted)
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isButton)
            Text(card.title).font(.display(.largeTitle, .bold)).foregroundStyle(Theme.ink).accessibilityAddTraits(.isHeader)
            HStack(spacing: 12) {
                Score(rating: card.rating, font: .title3.weight(.bold))
                BylineLabel(author: card.author)
            }
            Text([card.publishedAt?.formatted(date: .long, time: .omitted), "\(card.minutes) min read"].compactMap { $0 }.joined(separator: " · ")).font(.footnote).foregroundStyle(Theme.muted)
            if card.author.isHouseVoice {
                Text("This byline is a CinePixo house voice, not a person: a pen name with a set critical approach, written with AI.")
                    .font(.footnote)
                    .foregroundStyle(Theme.muted)
                    .padding(.leading, 12)
                    .overlay(alignment: .leading) { Rectangle().fill(Theme.line).frame(width: 2) }
            }
            if card.spoilers == .mild { Label("Minor spoilers", systemImage: "eye.trianglebadge.exclamationmark").font(.footnote).foregroundStyle(Theme.warning) }
            if let verdict = detail.verdict { Text(verdict).font(.system(.title3, design: .serif).italic()).foregroundStyle(Theme.ink).lineSpacing(4) }
            Rule()
        }
    }

    private func guardSpoilers(_ card: ReviewCard) -> some View {
        VStack(spacing: 14) {
            Image(systemName: "eye.slash").font(.largeTitle).foregroundStyle(Theme.warning).accessibilityHidden(true)
            Text("This review tells you how it ends").font(.display(.title3)).foregroundStyle(Theme.ink)
            Text("Come back once you've seen \(card.film.title), or read on now.").font(.subheadline).foregroundStyle(Theme.muted)
            Button("Read it anyway") { withAnimation { readsSpoilers = true } }.buttonStyle(.bordered)
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .padding(.vertical, 36)
    }

    private func foot(_ detail: ReviewDetail) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Rule()
            HStack {
                Text(detail.review.helpfulCount == 0 ? "Did this help?" : "\(Wording.count(detail.review.helpfulCount, "reader")) found this helpful").font(.subheadline).foregroundStyle(Theme.muted)
                Spacer()
                if !detail.isOwn {
                    Button(detail.votedHelpful ? "Helpful" : "Mark helpful", systemImage: detail.votedHelpful ? "hand.thumbsup.fill" : "hand.thumbsup") {
                        app.router.signedIn(app.session) { Task { await vote(!detail.votedHelpful) } }
                    }
                    .buttonStyle(.bordered)
                    .disabled(isVoting)
                    .sensoryFeedback(.success, trigger: detail.votedHelpful) { _, now in now }
                }
            }
        }
        .padding(.top, 12)
    }

    private func vote(_ on: Bool) async {
        guard let slug = review.value?.review.slug else { return }
        isVoting = true
        defer { isVoting = false }
        do {
            let answer = try await app.client.send(.helpful(slug, on))
            review.edit { $0 = $0.voted(answer) }
        } catch {
            if error == .signedOut { app.session.ended() } else { app.notice = error.message }
        }
    }
}

struct ReviewBody: View {
    let blocks: [ReviewText.Block]

    var body: some View {
        VStack(alignment: .leading, spacing: 20) { ForEach(Array(blocks.enumerated()), id: \.offset) { BlockView(block: $0.element) } }
    }
}

private struct BlockView: View {
    let block: ReviewText.Block

    var body: some View {
        switch block {
        case let .heading(text, level):
            Text(styled(text)).font(.display(level == 2 ? .title2 : .title3)).foregroundStyle(Theme.ink).padding(.top, 10).accessibilityAddTraits(.isHeader)
        case let .paragraph(text):
            Text(styled(text)).font(.system(.body, design: .serif)).lineSpacing(7).foregroundStyle(Theme.ink.opacity(0.93)).textSelection(.enabled)
        case let .quote(text):
            Text(styled(text)).font(.system(.title3, design: .serif).italic()).lineSpacing(5).foregroundStyle(Theme.ink)
                .padding(.leading, 18)
                .overlay(alignment: .leading) { Rectangle().fill(Theme.accent).frame(width: 3) }
        case let .bullets(items): list(items) { _ in "•" }
        case let .numbers(items): list(items) { "\($0 + 1)." }
        case let .pictures(pictures):
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 10) { ForEach(pictures, id: \.self) { picture($0).frame(minWidth: 240) } }
                VStack(spacing: 10) { ForEach(pictures, id: \.self) { picture($0) } }
            }
        case let .credit(text): Text(styled(text)).font(.caption).foregroundStyle(Theme.muted)
        case let .link(url): Link(destination: url) { Label(url.host() ?? url.absoluteString, systemImage: "arrow.up.forward.square") }.font(.subheadline)
        case let .spoiler(inside): Covered(blocks: inside)
        case .trailer: EmptyView()
        case .rule: Rule().padding(.vertical, 6)
        case let .code(text): ScrollView(.horizontal) { Text(text).font(.footnote.monospaced()).foregroundStyle(Theme.muted) }
        }
    }

    private func list(_ items: [String], mark: @escaping (Int) -> String) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(mark(index)).foregroundStyle(Theme.accent)
                    Text(styled(item)).foregroundStyle(Theme.ink.opacity(0.93))
                }
                .font(.system(.body, design: .serif))
            }
        }
    }

    private func picture(_ picture: ReviewText.Picture) -> some View {
        AsyncImage(url: picture.url) { image in image.resizable().scaledToFit() } placeholder: { Skeleton(corner: 0).aspectRatio(16 / 9, contentMode: .fit) }
            .accessibilityLabel(picture.alt.isEmpty ? "Picture" : picture.alt)
    }

    /// Inline markdown and `==marks==`. What does not parse is shown as written.
    private func styled(_ text: String) -> AttributedString {
        ReviewText.runs(text).reduce(into: AttributedString()) { whole, run in
            var part = (try? AttributedString(markdown: run.markdown, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace), baseURL: URL(string: "https://cinepixo.com"))) ?? AttributedString(run.markdown)
            if run.isMarked { part.backgroundColor = Theme.accent.opacity(0.24) }
            whole += part
        }
    }
}

/// A passage that gives something away, covered until it is asked for. VoiceOver
/// is not given what is underneath either.
private struct Covered: View {
    let blocks: [ReviewText.Block]
    @State private var isOpen = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Button(isOpen ? "Hide the spoiler" : "Spoiler. Show it", systemImage: isOpen ? "eye" : "eye.slash") { withAnimation(.snappy) { isOpen.toggle() } }
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Theme.warning)
                .frame(minHeight: 44)
            if isOpen { ReviewBody(blocks: blocks) }
        }
        .padding(.horizontal, 16)
        .padding(.bottom, isOpen ? 16 : 0)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(Theme.warning.opacity(0.4)) }
    }
}

/// Every review, newest first.
struct ReviewsView: View {
    @Environment(AppModel.self) private var app
    @State private var reviews: [ReviewCard] = []
    @State private var page = 0
    @State private var pages = 1
    @State private var error: APIError?
    @State private var isLoading = false

    init(app: AppModel) {}

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                ForEach(reviews.filter { !app.hidden.contains($0.author.username) }) { review in
                    ReviewRow(review: review).onAppear { if review.id == reviews.last?.id { Task { await more() } } }
                    Rule()
                }
                if isLoading { ProgressView().frame(maxWidth: .infinity).padding(30) }
                if let error { Failure(error: error) { await more() }.padding(.top, reviews.isEmpty ? 80 : 20) }
            }
            .padding(.horizontal, Theme.margin)
            .frame(maxWidth: Theme.readable + 2 * Theme.margin)
            .frame(maxWidth: .infinity)
        }
        .navigationTitle("Reviews")
        .task { if reviews.isEmpty { await more() } }
        .refreshable { await restart() }
    }

    private func restart() async {
        page = 0
        pages = 1
        await more()
    }

    private func more() async {
        guard !isLoading, page < pages else { return }
        isLoading = true
        error = nil
        defer { isLoading = false }
        do {
            let answer = try await app.client.send(.reviews(page: page + 1))
            var seen = page == 0 ? [] : Set(reviews.map(\.id))
            let fresh = answer.reviews.filter { seen.insert($0.id).inserted }
            reviews = page == 0 ? fresh : reviews + fresh
            page = answer.page
            pages = answer.pages
        } catch { if error != .cancelled { self.error = error } }
    }
}
