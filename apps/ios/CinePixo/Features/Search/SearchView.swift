import CinePixoKit
import SwiftUI

struct SearchView: View {
    @Environment(AppModel.self) private var app
    @State private var search: SearchModel

    init(app: AppModel) { _search = State(initialValue: SearchModel(client: app.client)) }

    var body: some View {
        @Bindable var search = search
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 26) {
                if let results = search.results {
                    if results.isEmpty { ContentUnavailableView.search(text: search.text).padding(.top, 60) } else { found(results) }
                } else if let error = search.error {
                    Failure(error: error) {
                        search.retry()
                        await search.settle()
                    }
                    .padding(.top, 60)
                } else if search.isSearching {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 80)
                } else {
                    beforeTyping
                }
            }
            .padding(.horizontal, Theme.margin)
            .padding(.vertical, 12)
            .frame(maxWidth: Theme.readable + 2 * Theme.margin)
            .frame(maxWidth: .infinity)
            // What is there stays while the next answer is on its way, and says so.
            .opacity(search.isSearching && search.results != nil ? 0.55 : 1)
            .animation(.easeOut(duration: 0.15), value: search.isSearching)
        }
        .scrollDismissesKeyboard(.immediately)
        .navigationTitle("Search")
        .searchable(text: $search.text, prompt: "Films, people, reviews")
        .autocorrectionDisabled()
        .onSubmit(of: .search) { search.remember() }
    }

    @ViewBuilder
    private var beforeTyping: some View {
        if search.recent.isEmpty {
            ContentUnavailableView("Find a film", systemImage: "magnifyingglass", description: Text("By title, by who made it, or by a phrase you remember from a review. Spelling doesn't have to be perfect.")).padding(.top, 60)
        } else {
            VStack(alignment: .leading, spacing: 4) {
                SectionHead("Recent") { Button("Clear") { search.forget() }.font(.subheadline).buttonStyle(.words) }
                ForEach(search.recent, id: \.self) { words in
                    Button { search.text = words } label: {
                        HStack {
                            Image(systemName: "clock").foregroundStyle(Theme.muted)
                            Text(words).foregroundStyle(Theme.ink)
                            Spacer()
                        }
                        .frame(minHeight: 44)
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    Rule()
                }
            }
        }
    }

    @ViewBuilder
    private func found(_ results: SearchResults) -> some View {
        if let other = results.readAs { Text("Showing results for \u{201C}\(other)\u{201D}").font(.subheadline).foregroundStyle(Theme.muted) }
        if !results.people.isEmpty {
            Rail(items: results.people) { person in
                PersonLink(slug: person.slug) {
                    VStack(spacing: 7) {
                        Portrait(name: person.name, url: person.image, size: 68)
                        Text(person.name).font(.caption.weight(.medium)).foregroundStyle(Theme.ink).lineLimit(2, reservesSpace: true).multilineTextAlignment(.center)
                    }
                    .frame(width: 88)
                }
                .simultaneousGesture(TapGesture().onEnded { search.remember() })
            }
            .padding(.horizontal, -Theme.margin)
        }
        if !results.films.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                SectionHead("Films").padding(.bottom, 8)
                ForEach(results.films) { film in
                    FilmRow(film: film).simultaneousGesture(TapGesture().onEnded { search.remember() })
                    Rule()
                }
            }
        }
        let reviews = results.reviews.filter { !app.hidden.contains($0.author.username) }
        if !reviews.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                SectionHead("Reviews")
                ForEach(reviews) { review in
                    ReviewRow(review: review).simultaneousGesture(TapGesture().onEnded { search.remember() })
                    Rule()
                }
            }
        }
    }
}

/// A film in a list, with room for something at the end.
struct FilmRow<Trailing: View>: View {
    let film: FilmCard
    @ViewBuilder var trailing: Trailing

    init(film: FilmCard, @ViewBuilder trailing: () -> Trailing = { EmptyView() }) {
        self.film = film
        self.trailing = trailing()
    }

    var body: some View {
        NavigationLink(value: Place.film(film.slug)) {
            HStack(spacing: 14) {
                Poster(title: film.title, year: film.year, url: film.poster, height: 90).frame(width: 52)
                VStack(alignment: .leading, spacing: 4) {
                    Text(film.title).font(.display(.headline)).foregroundStyle(Theme.ink).multilineTextAlignment(.leading)
                    Text(film.opens ?? [film.year.map(String.init), film.director].compactMap { $0 }.joined(separator: " · "))
                        .font(.footnote)
                        .foregroundStyle(film.isOut ? Theme.muted : Theme.accent)
                        .lineLimit(2)
                }
                Spacer(minLength: 0)
                trailing
            }
            .padding(.vertical, 10)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }
}
