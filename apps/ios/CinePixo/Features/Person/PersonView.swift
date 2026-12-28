import CinePixoKit
import SwiftUI

struct PersonView: View {
    @State private var person: Resource<PersonDetail>
    @State private var job: String?

    init(slug: String, app: AppModel) { _person = State(initialValue: Resource(.person(slug), client: app.client, shelf: app.shelf)) }

    var body: some View {
        ResourceView(resource: person) { page($0) } waiting: { PageSkeleton() }
            .navigationTitle(person.value?.name ?? "")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { if let url = person.value?.webUrl { ToolbarItem(placement: .topBarTrailing) { ShareLink(item: url) } } }
    }

    private func page(_ detail: PersonDetail) -> some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 30) {
                header(detail)
                if let bio = detail.bio { Folding(text: bio) }
                if !detail.collaborators.isEmpty { collaborators(detail.collaborators) }
                filmography(detail)
                VStack(alignment: .leading, spacing: 6) {
                    if let source = detail.portraitSource { SourceLine(lead: "Photo", source: source) }
                    SourceLine(lead: "Facts from Wikidata (CC0)", source: Provenance(credit: nil, license: nil, licenseUrl: nil, sourceUrl: detail.wikipediaUrl))
                }
            }
            .padding(.horizontal, Theme.margin)
            .padding(.vertical, 20)
            .frame(maxWidth: Theme.readable + 2 * Theme.margin)
            .frame(maxWidth: .infinity)
        }
        .refreshable { await person.refresh() }
    }

    private func header(_ detail: PersonDetail) -> some View {
        HStack(alignment: .center, spacing: 20) {
            Portrait(name: detail.name, url: detail.portrait, size: 112)
            VStack(alignment: .leading, spacing: 6) {
                Text(detail.name).font(.display(.title, .bold)).foregroundStyle(Theme.ink).minimumScaleFactor(0.7).accessibilityAddTraits(.isHeader)
                if !detail.occupations.isEmpty { Text(detail.occupations.prefix(3).map(\.localizedCapitalized).joined(separator: ", ")).font(.subheadline).foregroundStyle(Theme.muted) }
                if let birth = detail.birthDate {
                    Text(["Born \(Wording.day(birth))", detail.birthPlace].compactMap { $0 }.joined(separator: ", ")).font(.footnote).foregroundStyle(Theme.muted)
                }
                if let death = detail.deathDate { Text("Died \(Wording.day(death))").font(.footnote).foregroundStyle(Theme.muted) }
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func collaborators(_ people: [Collaborator]) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            SectionHead("Works with")
            ForEach(people) { other in
                PersonLink(slug: other.slug) {
                    HStack(alignment: .firstTextBaseline) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(other.name).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink)
                            Text(other.role).font(.caption).foregroundStyle(Theme.muted)
                        }
                        Spacer()
                        Text(Wording.count(other.films, "film")).font(.footnote.monospacedDigit()).foregroundStyle(Theme.accent)
                    }
                    .padding(.vertical, 11)
                    .contentShape(.rect)
                }
                Rule()
            }
        }
    }

    /// What they did, most often first: "Director", and every character under "Acting".
    private static let jobs: Set<String> = ["Director", "Screenplay", "Director of Photography", "Editor", "Original Music Composer", "Producer"]

    private func filmography(_ detail: PersonDetail) -> some View {
        let kinds = Dictionary(grouping: detail.films.flatMap { Set($0.roles.map { Self.jobs.contains($0) ? $0 : "Acting" }) }) { $0 }.mapValues(\.count)
        let shown = detail.films.filter { entry in job.map { job in entry.roles.contains { job == "Acting" ? !Self.jobs.contains($0) : $0 == job } } ?? true }
        return LazyVStack(alignment: .leading, spacing: 4) {
            SectionHead("Films") { Text("\(shown.count)").font(.subheadline.monospacedDigit()).foregroundStyle(Theme.muted) }
            if kinds.count > 1 {
                ScrollView(.horizontal) {
                    HStack(spacing: 8) {
                        ForEach(kinds.sorted { ($0.value, $1.key) > ($1.value, $0.key) }, id: \.key) { kind in
                            let isOn = job == kind.key
                            Button("\(kind.key == "Original Music Composer" ? "Music" : kind.key)  \(kind.value)") { withAnimation(.snappy) { job = isOn ? nil : kind.key } }
                                .font(.footnote.weight(.medium))
                                .foregroundStyle(isOn ? Theme.background : Theme.ink)
                                .padding(.horizontal, 14)
                                .frame(minHeight: 40)
                                .background(isOn ? Theme.accent : Theme.surface, in: .capsule)
                                .buttonStyle(.plain)
                                .accessibilityAddTraits(isOn ? .isSelected : [])
                        }
                    }
                }
                .scrollIndicators(.hidden)
                .scrollClipDisabled()
                .padding(.vertical, 8)
            }
            ForEach(shown) { entry in
                NavigationLink(value: Place.film(entry.film.slug)) {
                    HStack(spacing: 14) {
                        Poster(title: entry.film.title, year: entry.film.year, url: entry.film.poster, height: 78).frame(width: 46)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(entry.film.title).font(.display(.subheadline)).foregroundStyle(Theme.ink)
                            Text(entry.roles.joined(separator: ", ")).font(.caption).foregroundStyle(Theme.muted).lineLimit(2)
                        }
                        .multilineTextAlignment(.leading)
                        Spacer()
                        VStack(alignment: .trailing, spacing: 3) {
                            if let year = entry.film.year { Text(verbatim: "\(year)").font(.footnote.monospacedDigit()).foregroundStyle(Theme.muted) }
                            if let score = entry.film.score { Score(rating: score, font: .caption.weight(.semibold)) }
                        }
                    }
                    .padding(.vertical, 9)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isButton)
                Rule()
            }
        }
    }
}
