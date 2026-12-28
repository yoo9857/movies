import Foundation
import Observation

/// One screen's worth of data: what was here last time at once, then what is there now.
///
/// It holds the rules every screen needs and none should write again. Something to
/// read beats an error, so a failed refresh keeps the old value and says it is old;
/// an error fills the screen only when there is nothing else to fill it with.
@MainActor @Observable
public final class Resource<Value: Codable & Sendable> {
    public private(set) var value: Value?
    public private(set) var error: APIError?
    public private(set) var isLoading = false
    /// When what is on screen was fetched, once a refresh has failed. Nil while it is current.
    public private(set) var staleSince: Date?

    @ObservationIgnored private let request: Request<Value>
    @ObservationIgnored private let client: APIClient
    @ObservationIgnored private let shelf: Shelf
    @ObservationIgnored private var loadedAt: Date?
    @ObservationIgnored private let now: () -> Date

    public init(_ request: Request<Value>, client: APIClient, shelf: Shelf, now: @escaping () -> Date = Date.init) {
        self.request = request
        self.client = client
        self.shelf = shelf
        self.now = now
    }

    /// Called whenever the screen appears. Does nothing while what it has is this fresh.
    public func load(ifOlderThan age: TimeInterval = 300) async {
        if let loadedAt, now().timeIntervalSince(loadedAt) < age { return }
        await refresh()
    }

    /// Pull to refresh, and "Try again".
    public func refresh() async {
        guard !isLoading else { return }
        isLoading = true
        defer { isLoading = false }
        let key = request.cacheKey ?? request.path

        var keptAt = loadedAt
        if value == nil, let kept = await shelf.read(key), let old = try? APIClient.read(Value.self, from: kept.data) {
            value = old
            keptAt = kept.savedAt
        }
        do {
            let data = try await client.data(for: request)
            value = try APIClient.read(Value.self, from: data)
            error = nil
            staleSince = nil
            loadedAt = now()
            await shelf.write(data, for: key)
        } catch {
            let failure = APIError(error)
            // Leaving a screen cancels its request, which is not news.
            if failure == .cancelled { return }
            self.error = failure
            if failure == .notFound {
                // Taken down: do not go on showing the copy.
                value = nil
                staleSince = nil
                await shelf.remove(key)
            } else {
                staleSince = value == nil ? nil : keptAt ?? now()
            }
        }
    }

    /// Changes what is shown without asking: a vote just cast, a member just blocked.
    public func edit(_ change: (inout Value) -> Void) {
        guard var changed = value else { return }
        change(&changed)
        value = changed
    }
}
