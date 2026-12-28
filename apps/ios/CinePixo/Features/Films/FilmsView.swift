import CinePixoKit
import SwiftUI

/// The library: a wall of posters that goes on as long as anybody scrolls.
struct FilmsView: View {
    @Environment(AppModel.self) private var app
    @State private var browser: FilmBrowser

    init(app: AppModel) { _browser = State(initialValue: FilmBrowser(client: app.client, filter: app.browse ?? FilmFilter())) }

    private let columns = [GridItem(.adaptive(minimum: 104, maximum: 180), spacing: 12, alignment: .top)]

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 18, pinnedViews: []) {
                filters
                if browser.films.isEmpty, let error = browser.error {
                    Failure(error: error) { await browser.refresh() }.padding(.top, 60)
                } else if browser.films.isEmpty, !browser.isLoading, browser.total == 0, !browser.hasMore {
                    ContentUnavailableView("No films match", systemImage: "line.3.horizontal.decrease", description: Text("Try another genre or decade.")).padding(.top, 60)
                } else {
                    grid
                }
            }
            .padding(.horizontal, Theme.margin)
            .padding(.bottom, 40)
        }
        .refreshable { await browser.refresh() }
        .navigationTitle("Films")
        .toolbar { ToolbarItem(placement: .topBarTrailing) { AccountButton() } }
        .onAppear {
            if let wanted = app.browse {
                browser.filter = wanted
                app.browse = nil
            }
            if browser.films.isEmpty { browser.loadMore() }
        }
        .onChange(of: app.browse) { _, wanted in
            guard let wanted else { return }
            browser.filter = wanted
            app.browse = nil
        }
    }

    private var grid: some View {
        LazyVGrid(columns: columns, spacing: 18) {
            ForEach(browser.films) { film in
                NavigationLink(value: Place.film(film.slug)) {
                    VStack(alignment: .leading, spacing: 6) {
                        Poster(title: film.title, year: film.year, url: film.poster, height: 240)
                        Text(film.title).font(.caption.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(2, reservesSpace: true).multilineTextAlignment(.leading)
                        if browser.filter.sort == "upcoming", let opens = film.opens {
                            Text(opens).font(.caption2).foregroundStyle(Theme.accent).lineLimit(2, reservesSpace: true).multilineTextAlignment(.leading)
                        } else {
                            HStack(spacing: 6) {
                                if let score = film.score { Score(rating: score, font: .caption2.weight(.semibold)) }
                                if let year = film.year { Text(verbatim: "\(year)").font(.caption2).foregroundStyle(Theme.muted) }
                            }
                        }
                    }
                }
                .buttonStyle(.plain)
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isButton)
                .contextMenu { FilmMenu(film: film) }
                .onAppear { browser.reached(film) }
            }
            if browser.isLoading { ForEach(0..<(browser.films.isEmpty ? 12 : 3), id: \.self) { _ in Skeleton(corner: 8).aspectRatio(2 / 3, contentMode: .fit) } }
        }
        .overlay(alignment: .bottom) {
            // The next page failed: say so where the reader is, and keep the films.
            if let error = browser.error, !browser.films.isEmpty, !browser.isLoading {
                Button("\(error.title). Try again") { browser.loadMore() }.font(.footnote).buttonStyle(.bordered).offset(y: 44)
            }
        }
    }

    private var filters: some View {
        @Bindable var browser = browser
        return ScrollView(.horizontal) {
            HStack(spacing: 8) {
                Menu {
                    Picker("Order", selection: $browser.filter.sort) { ForEach(browser.facets?.sorts ?? []) { Text($0.label).tag($0.key) } }
                } label: { Chip(browser.facets?.sorts.first { $0.key == browser.filter.sort }?.label ?? "Order", isOn: browser.filter.sort != FilmFilter().sort) }
                Menu {
                    Picker("Genre", selection: $browser.filter.genre) {
                        Text("Every genre").tag(String?.none)
                        ForEach(browser.facets?.genres ?? [], id: \.self) { Text($0).tag(String?.some($0)) }
                    }
                } label: { Chip(browser.filter.genre ?? "Genre", isOn: browser.filter.genre != nil) }
                Menu {
                    Picker("Decade", selection: $browser.filter.decade) {
                        Text("Every decade").tag(Int?.none)
                        ForEach(browser.facets?.decades ?? [], id: \.self) { Text(verbatim: "\($0)s").tag(Int?.some($0)) }
                    }
                } label: { Chip(browser.filter.decade.map { "\($0)s" } ?? "Decade", isOn: browser.filter.decade != nil) }
                if browser.filter != FilmFilter() { Button("Clear") { browser.filter = FilmFilter() }.font(.subheadline).buttonStyle(.words) }
            }
        }
        .scrollIndicators(.hidden)
        .scrollClipDisabled()
        .sensoryFeedback(.selection, trigger: browser.filter)
    }
}

/// A filter that is a menu: its name, or what it is set to.
struct Chip: View {
    let label: String
    let isOn: Bool

    init(_ label: String, isOn: Bool) {
        self.label = label
        self.isOn = isOn
    }

    var body: some View {
        HStack(spacing: 5) {
            Text(label)
            Image(systemName: "chevron.down").imageScale(.small)
        }
        .font(.subheadline.weight(.medium))
        .foregroundStyle(isOn ? Theme.background : Theme.ink)
        .padding(.horizontal, 14)
        .frame(minHeight: 44)
        .background(isOn ? Theme.accent : Theme.surface, in: .capsule)
        .overlay { Capsule().strokeBorder(isOn ? .clear : Theme.line) }
    }
}

/// What a long press on a poster offers.
struct FilmMenu: View {
    @Environment(AppModel.self) private var app
    let film: FilmCard

    var body: some View {
        if film.isOut {
            if app.records.record(for: film.id) == nil {
                Button("Mark as seen", systemImage: "checkmark") { app.rate(film, RecordEdit(watchedOn: .some(Wording.today()))) }
            } else {
                Button("Remove from my films", systemImage: "minus.circle", role: .destructive) { app.records.remove(film.id) }
            }
        }
        ShareLink(item: URL(string: "https://cinepixo.com/movies/\(film.slug)")!)
    }
}
