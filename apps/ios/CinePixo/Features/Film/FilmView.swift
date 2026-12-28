import CinePixoKit
import SwiftUI

struct FilmView: View {
    @Environment(AppModel.self) private var app
    @State private var film: Resource<FilmDetail>
    @State private var isEditing = false
    @State private var playing: Video?
    @State private var showsTitle = false

    init(slug: String, app: AppModel) { _film = State(initialValue: Resource(.film(slug), client: app.client, shelf: app.shelf)) }

    var body: some View {
        ResourceView(resource: film) { page($0) } waiting: { PageSkeleton() }
            .navigationTitle(showsTitle ? film.value?.film.title ?? "" : "")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if let detail = film.value {
                    ToolbarItem(placement: .topBarTrailing) { ShareLink(item: detail.webUrl, subject: Text(detail.film.title)) }
                }
            }
            .sheet(isPresented: $isEditing) { if let detail = film.value { RecordEditor(film: detail.film) } }
            .fullScreenCover(item: $playing) { VideoScreen(video: $0) }
    }

    private func page(_ detail: FilmDetail) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 34) {
                header(detail)
                Group {
                    if let opens = detail.film.opens { ahead(detail.film, opens) } else { mine(detail.film) }
                    if detail.trailer != nil || detail.freeFilm != nil { videos(detail) }
                    if let synopsis = detail.synopsis { story(synopsis, tagline: detail.tagline) }
                }
                .padding(.horizontal, Theme.margin)
                .frame(maxWidth: Theme.readable + 2 * Theme.margin, alignment: .leading)
                if !detail.cast.isEmpty { cast(detail.cast) }
                Group {
                    if !detail.crew.isEmpty { CreditRoll(crew: detail.crew) }
                    reviews(detail)
                    if detail.members.count > 0 || !detail.members.lines.isEmpty { MemberLines(film: film, members: detail.members) }
                    if !detail.topics.isEmpty { topics(detail.topics) }
                }
                .padding(.horizontal, Theme.margin)
                .frame(maxWidth: Theme.readable + 2 * Theme.margin, alignment: .leading)
                if !detail.related.isEmpty {
                    rail("From the same hands", detail.related.map { Linked(film: $0.film, reason: $0.reason) })
                }
                if !detail.similar.isEmpty { rail("More like this", detail.similar.map { Linked(film: $0, reason: nil) }) }
                sources(detail).padding(.horizontal, Theme.margin)
            }
            .padding(.bottom, 48)
        }
        .refreshable { await film.refresh() }
        .onScrollGeometryChange(for: Bool.self) { $0.contentOffset.y + $0.contentInsets.top > 250 } action: { _, past in
            withAnimation(.easeOut(duration: 0.15)) { showsTitle = past }
        }
        .ignoresSafeArea(edges: .top)
    }

    // MARK: Header

    private func header(_ detail: FilmDetail) -> some View {
        let card = detail.film
        let facts = [card.isOut ? card.year.map(String.init) : nil, detail.certification, detail.runtime.map(Wording.runtime), detail.countries.first].compactMap { $0 }
        return VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .bottom, spacing: 18) {
                Poster(title: card.title, year: card.year, url: card.poster, height: 210)
                    .frame(width: 128)
                    .shadow(color: .black.opacity(0.5), radius: 18, y: 8)
                VStack(alignment: .leading, spacing: 8) {
                    Text(card.title).font(.display(.title, .bold)).foregroundStyle(Theme.ink).minimumScaleFactor(0.7).accessibilityAddTraits(.isHeader)
                    if let original = detail.originalTitle { Text(original).font(.subheadline.italic()).foregroundStyle(Theme.muted) }
                    if let director = card.director { Text("Directed by \(director)").font(.subheadline).foregroundStyle(Theme.ink.opacity(0.85)) }
                    if let score = card.score {
                        HStack(spacing: 8) {
                            Score(rating: score, font: .title3.weight(.bold))
                            Text(Wording.count(card.reviewCount, "review")).font(.footnote).foregroundStyle(Theme.muted)
                        }
                    }
                }
            }
            if !facts.isEmpty { Text(facts.joined(separator: "  ·  ")).font(.footnote).foregroundStyle(Theme.muted) }
            if !card.genres.isEmpty {
                Flow { ForEach(card.genres.prefix(5), id: \.self) { genre in
                    Button(genre) {
                        app.browse = FilmFilter(genre: genre)
                        app.router.films = []
                        app.router.tab = .films
                    }
                    .font(.footnote)
                    .foregroundStyle(Theme.ink)
                    .padding(.horizontal, 12)
                    .frame(minHeight: 44)
                    .overlay { Capsule().strokeBorder(Theme.line) }
                    .buttonStyle(.plain)
                    .accessibilityHint("Shows films of this genre")
                } }
            }
        }
        .padding(.horizontal, Theme.margin)
        .padding(.top, 130)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(alignment: .top) {
            RemoteImage(url: card.poster, size: 160) { Theme.surface }
                .frame(height: 420)
                .blur(radius: 36, opaque: true)
                .overlay { LinearGradient(colors: [Theme.background.opacity(0.35), Theme.background], startPoint: .top, endPoint: .bottom) }
                .accessibilityHidden(true)
        }
    }

    // MARK: The member's part

    private func mine(_ card: FilmCard) -> some View {
        let record = app.records.record(for: card.id)
        return VStack(alignment: .leading, spacing: 14) {
            SectionHead("Seen it?") {
                if app.records.waiting.contains(card.id) {
                    Label("Will be sent", systemImage: "arrow.triangle.2.circlepath").font(.caption).foregroundStyle(Theme.muted)
                }
            }
            StarPicker(rating: record?.rating) { app.rate(card, RecordEdit(rating: .some($0))) }
            if let note = record?.note { Text("\u{201C}\(note)\u{201D}").font(.system(.body, design: .serif)).foregroundStyle(Theme.ink) }
            HStack(spacing: 12) {
                Button(record == nil ? "Add a line or a day" : "Edit", systemImage: "square.and.pencil") { app.router.signedIn(app.session) { isEditing = true } }
                    .buttonStyle(.bordered)
                if let day = record?.watchedOn { Text("Watched \(Wording.day(day))").font(.footnote).foregroundStyle(Theme.muted) }
            }
            .font(.subheadline)
        }
    }

    private func ahead(_ card: FilmCard, _ opens: String) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(opens).font(.display(.title2)).foregroundStyle(Theme.accent)
            Text("Scores and reviews start then.").font(.subheadline).foregroundStyle(Theme.muted)
            if ReleaseReminder.fireDate(released: card.released) != nil {
                let isSet = app.reminders.has(card)
                Button(isSet ? "You'll be reminded" : "Remind me", systemImage: isSet ? "bell.fill" : "bell") {
                    Task {
                        switch await app.reminders.toggle(card) {
                        case .set: app.notice = "We'll tell you on the morning it opens"
                        case .removed: app.notice = "Reminder removed"
                        case .notAllowed: app.notice = "Allow notifications for CinePixo in Settings"
                        case .noDay: break
                        }
                    }
                }
                .buttonStyle(.bordered)
                .sensoryFeedback(.success, trigger: isSet) { _, now in now }
            }
        }
    }

    // MARK: About it

    private func videos(_ detail: FilmDetail) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if let trailer = detail.trailer {
                Button { playing = trailer } label: { Label("Play the trailer", systemImage: "play.fill").frame(maxWidth: .infinity, minHeight: 44) }
                    .buttonStyle(.borderedProminent)
                    .foregroundStyle(Theme.background)
                if let source = trailer.source { SourceLine(lead: "Trailer", source: source) }
            }
            if let whole = detail.freeFilm {
                Button { playing = whole } label: { Label("Watch the whole film, free", systemImage: "film").frame(maxWidth: .infinity, minHeight: 44) }
                    .buttonStyle(.bordered)
                if let source = whole.source { SourceLine(lead: "Film", source: source) }
            }
        }
    }

    private func story(_ synopsis: Synopsis, tagline: String?) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionHead("Synopsis")
            if let tagline { Text(tagline).font(.system(.title3, design: .serif).italic()).foregroundStyle(Theme.ink) }
            Folding(text: synopsis.text)
            SourceLine(lead: "From Wikipedia", source: Provenance(credit: nil, license: synopsis.license, licenseUrl: nil, sourceUrl: synopsis.sourceUrl))
        }
    }

    private func cast(_ people: [Credit]) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            SectionHead("Cast").padding(.horizontal, Theme.margin)
            Rail(items: people.enumerated().map { Numbered(id: $0, value: $1) }) { person in
                let credit = person.value
                PersonLink(slug: credit.slug) {
                    VStack(spacing: 7) {
                        Portrait(name: credit.name, url: credit.image, size: 76)
                        Text(credit.name).font(.caption.weight(.semibold)).foregroundStyle(Theme.ink)
                        Text(credit.role ?? "").font(.caption2).foregroundStyle(Theme.muted)
                    }
                    .lineLimit(2, reservesSpace: true)
                    .multilineTextAlignment(.center)
                    .frame(width: 96)
                }
            }
        }
    }

    private func reviews(_ detail: FilmDetail) -> some View {
        let shown = detail.reviews.filter { !app.hidden.contains($0.author.username) }
        return VStack(alignment: .leading, spacing: 4) {
            SectionHead("Reviews")
            if shown.isEmpty {
                Text(detail.film.opens.map { "\($0). Reviews start then." } ?? "Nobody has written about this one yet.").font(.subheadline).foregroundStyle(Theme.muted).padding(.top, 8)
            }
            ForEach(shown) { review in
                ReviewRow(review: review, showsFilm: false)
                Rule()
            }
        }
    }

    private func topics(_ marks: [TopicMark]) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            SectionHead("What it's about")
            ForEach(marks, id: \.slug) { mark in
                VStack(alignment: .leading, spacing: 4) {
                    Text(mark.name).font(.display(.headline)).foregroundStyle(Theme.ink)
                    if let note = mark.note { Text(note).font(.subheadline).foregroundStyle(Theme.muted) }
                }
                .accessibilityElement(children: .combine)
            }
        }
    }

    private struct Linked: Identifiable {
        let film: FilmRef
        let reason: String?
        var id: String { film.slug }
    }

    private func rail(_ title: String, _ films: [Linked]) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            SectionHead(title).padding(.horizontal, Theme.margin)
            Rail(items: films) { PosterCell(film: $0.film, caption: $0.reason) }
        }
    }

    private func sources(_ detail: FilmDetail) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            if let poster = detail.posterSource { SourceLine(lead: "Poster", source: poster) }
            Text("Credits and facts from Wikidata (CC0).").font(.caption2).foregroundStyle(Theme.muted)
        }
    }
}

struct Numbered<Value>: Identifiable {
    let id: Int
    let value: Value
}

/// A name that leads to its page, when it is known whose it is.
struct PersonLink<Label: View>: View {
    let slug: String?
    @ViewBuilder var label: Label

    var body: some View {
        if let slug {
            NavigationLink(value: Place.person(slug)) { label }.buttonStyle(.plain).accessibilityElement(children: .combine).accessibilityAddTraits(.isButton)
        } else {
            label.accessibilityElement(children: .combine)
        }
    }
}

/// A long text, four lines of it until somebody wants the rest.
struct Folding: View {
    let text: String
    @State private var isOpen = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(text).font(.body).lineSpacing(4).foregroundStyle(Theme.ink.opacity(0.92)).lineLimit(isOpen ? nil : 5)
            if text.count > 240 {
                Button(isOpen ? "Less" : "Read on") { withAnimation(.snappy) { isOpen.toggle() } }.font(.subheadline.weight(.semibold)).buttonStyle(.words)
            }
        }
    }
}

/// The crew the way a film ends: the job on the left, the name on the right.
private struct CreditRoll: View {
    let crew: [Credit]
    private static let order = ["Director", "Screenplay", "Director of Photography", "Editor", "Original Music Composer", "Producer"]

    private var jobs: [(job: String, people: [Credit])] {
        let grouped = Dictionary(grouping: crew) { $0.role ?? "Crew" }
        return grouped.keys.sorted { (Self.order.firstIndex(of: $0) ?? 99, $0) < (Self.order.firstIndex(of: $1) ?? 99, $1) }.map { ($0, grouped[$0]!) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            SectionHead("Crew")
            Grid(alignment: .topLeading, horizontalSpacing: 18, verticalSpacing: 12) {
                ForEach(jobs, id: \.job) { row in
                    GridRow {
                        Text(row.job == "Original Music Composer" ? "Music" : row.job).font(.footnote).foregroundStyle(Theme.muted).gridColumnAlignment(.trailing).multilineTextAlignment(.trailing)
                        VStack(alignment: .leading, spacing: 6) {
                            ForEach(row.people, id: \.self) { person in
                                PersonLink(slug: person.slug) { Text(person.name).font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink) }
                            }
                        }
                    }
                }
            }
        }
    }
}

/// What members said in a line, with a way to say that one should not be here.
private struct MemberLines: View {
    @Environment(AppModel.self) private var app
    let film: Resource<FilmDetail>
    let members: MemberScore

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionHead("From members") {
                if let average = members.average {
                    HStack(spacing: 6) {
                        Score(rating: average)
                        Text(Wording.count(members.count, "score")).font(.footnote).foregroundStyle(Theme.muted)
                    }
                }
            }
            ForEach(members.lines.filter { !app.hidden.contains($0.author.username) }) { line in
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(line.note).font(.system(.body, design: .serif)).foregroundStyle(Theme.ink)
                        HStack(spacing: 10) {
                            if let rating = line.rating { Score(rating: rating) }
                            BylineLabel(author: line.author)
                        }
                    }
                    Spacer()
                    ModerationMenu(target: .filmLine, id: line.id, author: line.author)
                }
                .padding(.vertical, 6)
                Rule()
            }
        }
    }
}
