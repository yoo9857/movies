import Foundation
import Observation

/// The library, a page at a time.
@MainActor @Observable
public final class FilmBrowser {
    public private(set) var films: [FilmCard] = []
    public private(set) var facets: Facets?
    public private(set) var total = 0
    public private(set) var error: APIError?
    public private(set) var isLoading = false
    public var filter: FilmFilter { didSet { if filter != oldValue { restart() } } }

    @ObservationIgnored private var page = 0
    @ObservationIgnored private var pages = 1
    @ObservationIgnored private var task: Task<Void, Never>?
    @ObservationIgnored private let client: APIClient

    public init(client: APIClient, filter: FilmFilter = FilmFilter()) {
        self.client = client
        self.filter = filter
    }

    public var hasMore: Bool { page < pages }

    /// Asks for the next page once the reader is within a screen or so of the end.
    public func reached(_ film: FilmCard) {
        guard let index = films.lastIndex(where: { $0.id == film.id }), index >= films.count - 12 else { return }
        loadMore()
    }

    public func loadMore() {
        guard task == nil, hasMore else { return }
        isLoading = true
        task = Task { await load(filter, page: page + 1) }
    }

    /// A new filter, or pull to refresh. What is on screen stays until its replacement arrives.
    public func restart() {
        task?.cancel()
        task = nil
        page = 0
        pages = 1
        error = nil
        loadMore()
    }

    /// Pull to refresh, and "Try again": ends when the answer is here.
    public func refresh() async {
        restart()
        await settle()
    }

    /// Waits for whatever is on its way.
    public func settle() async { await task?.value }

    private func load(_ wanted: FilmFilter, page number: Int) async {
        let result: Result<FilmPage, APIError>
        do { result = .success(try await client.send(.films(wanted, page: number))) } catch { result = .failure(error) }
        // The filter changed while this was away; the request that replaced it is in charge.
        guard !Task.isCancelled, wanted == filter else { return }
        task = nil
        isLoading = false
        switch result {
        case let .success(answer):
            // A film can move a page while somebody scrolls, and a list with one id twice misbehaves.
            var seen = number == 1 ? [] : Set(films.map(\.id))
            let fresh = answer.films.filter { seen.insert($0.id).inserted }
            films = number == 1 ? fresh : films + fresh
            page = number
            pages = answer.pages
            total = answer.total
            facets = answer.facets ?? facets
            error = nil
        case .failure(.cancelled): break
        case let .failure(failure):
            error = failure
            if number == 1, !failure.isPassing { films = [] }
        }
    }
}
