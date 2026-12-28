import Foundation
import Observation

/// Search as it is typed: one request per pause, and only the last one counts.
@MainActor @Observable
public final class SearchModel {
    public var text = "" { didSet { if text != oldValue { typed() } } }
    public private(set) var results: SearchResults?
    public private(set) var error: APIError?
    public private(set) var isSearching = false
    public private(set) var recent: [String]

    @ObservationIgnored private var task: Task<Void, Never>?
    @ObservationIgnored private let client: APIClient
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let pause: Duration
    private static let key = "recentSearches"

    public init(client: APIClient, defaults: UserDefaults = .standard, pause: Duration = .milliseconds(280)) {
        self.client = client
        self.defaults = defaults
        self.pause = pause
        recent = defaults.stringArray(forKey: Self.key) ?? []
    }

    private var query: String { String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(100)) }

    private func typed() {
        task?.cancel()
        let wanted = query
        guard !wanted.isEmpty else {
            results = nil
            error = nil
            isSearching = false
            return
        }
        isSearching = true
        task = Task {
            try? await Task.sleep(for: pause)
            if !Task.isCancelled { await run(wanted) }
        }
    }

    public func retry() {
        task?.cancel()
        isSearching = true
        task = Task { [query] in await run(query) }
    }

    public func settle() async { await task?.value }

    private func run(_ wanted: String) async {
        let result: Result<SearchResults, APIError>
        do { result = .success(try await client.send(.search(wanted))) } catch { result = .failure(error) }
        guard !Task.isCancelled, wanted == query else { return }
        isSearching = false
        switch result {
        case let .success(found): (results, error) = (found, nil)
        case .failure(.cancelled): break
        case let .failure(failure): (results, error) = (nil, failure)
        }
    }

    /// Something was opened from the results, so these words are worth offering again.
    public func remember() {
        guard !query.isEmpty else { return }
        recent = Array(([query] + recent.filter { $0.caseInsensitiveCompare(query) != .orderedSame }).prefix(8))
        defaults.set(recent, forKey: Self.key)
    }

    public func forget() {
        recent = []
        defaults.removeObject(forKey: Self.key)
    }
}
