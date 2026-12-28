import Foundation
import Observation

/// The member's own films, kept on the phone and sent when there is a connection.
///
/// A press on a star shows at once, whatever the network is doing. The change is
/// written to disk before it is sent, so closing the app on the underground loses
/// nothing. Changes to one film are folded into one, and each says what the field
/// should be rather than how it moved, so sending one twice is harmless.
@MainActor @Observable
public final class RecordStore {
    enum Change: Codable, Equatable, Sendable {
        case edit(RecordEdit)
        case remove
    }

    struct Saved: Codable, Sendable {
        var records: [String: FilmRecord]
        var waiting: [String: Change]
    }

    public private(set) var records: [String: FilmRecord] = [:]
    /// Films with a change the server has not taken yet.
    public private(set) var waiting: Set<String> = []
    /// The last change the server refused, in words. Cleared by showing it.
    public var refusal: String?
    /// For an alert, which wants to know whether to show and says when it is done.
    public var isRefused: Bool {
        get { refusal != nil }
        set { if !newValue { refusal = nil } }
    }
    public private(set) var error: APIError?
    public private(set) var isLoading = false
    public private(set) var hasLoaded = false

    @ObservationIgnored private var changes: [String: Change] = [:] { didSet { waiting = Set(changes.keys) } }
    @ObservationIgnored private var sending: Task<Void, Never>?
    /// What each film looked like before a change, to go back to if it is refused.
    @ObservationIgnored private var before: [String: FilmRecord?] = [:]
    /// Goes up when somebody else signs in, so an answer meant for the last member is dropped.
    @ObservationIgnored private var era = 0
    @ObservationIgnored private let client: APIClient
    @ObservationIgnored private let document: Document<SavedRecords>
    @ObservationIgnored private let now: () -> Date
    @ObservationIgnored public var onSignedOut: () -> Void = {}

    public init(client: APIClient, file: URL, now: @escaping () -> Date = Date.init) {
        self.client = client
        document = Document(file: file)
        self.now = now
    }

    /// Newest first.
    public var list: [FilmRecord] { records.values.sorted { ($0.record.updatedAt, $0.id) > ($1.record.updatedAt, $1.id) } }

    public func record(for filmID: String) -> Record? { records[filmID]?.record }

    /// Reads what is on the phone, sends what is waiting, then asks the server.
    public func load() async {
        if !hasLoaded, let saved = await document.load()?.value {
            // A star pressed while the file was being read wins over the file.
            records = saved.records.merging(records) { _, pressed in pressed }
            changes = saved.waiting.merging(changes) { _, pressed in pressed }
        }
        hasLoaded = true
        guard client.hasToken, !isLoading else { return }
        isLoading = true
        defer { isLoading = false }
        await send()
        let asked = era
        do {
            let answer = try await client.send(.records)
            guard asked == era else { return }
            var fresh = Dictionary(answer.records.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            // The server has not heard about these yet, so the phone knows better.
            for id in changes.keys { fresh[id] = records[id] }
            records = fresh
            error = nil
            await save()
        } catch {
            guard asked == era else { return }
            if error == .signedOut { onSignedOut() }
            if error != .cancelled { self.error = error }
        }
    }

    public func edit(_ film: FilmCard, _ edit: RecordEdit) {
        remember(film.id)
        records[film.id] = FilmRecord(film: film, record: edit.applied(to: records[film.id]?.record, at: now()))
        if case let .edit(earlier) = changes[film.id] { changes[film.id] = .edit(earlier.followed(by: edit)) } else { changes[film.id] = .edit(edit) }
        flush()
    }

    public func remove(_ filmID: String) {
        guard records[filmID] != nil else { return }
        remember(filmID)
        records[filmID] = nil
        changes[filmID] = .remove
        flush()
    }

    private func remember(_ filmID: String) { if before[filmID] == nil { before[filmID] = .some(records[filmID]) } }

    /// Sends what is waiting. Called after a change, and when the network comes back.
    public func flush() {
        let previous = sending
        sending = Task {
            await previous?.value
            await save()
            await send()
        }
    }

    public func settle() async { await sending?.value }

    private func send() async {
        guard client.hasToken else { return }
        let started = era
        for (id, change) in changes {
            do {
                switch change {
                case let .edit(edit): _ = try await client.send(.saveRecord(filmID: id, edit))
                case .remove: _ = try await client.send(.deleteRecord(filmID: id))
                }
                guard started == era else { return }
                // Changed again while this was on its way: that one is still waiting.
                if changes[id] == change {
                    changes[id] = nil
                    before[id] = nil
                }
            } catch {
                guard started == era else { return }
                if error == .signedOut { return onSignedOut() }
                // No connection for one is no connection for the rest.
                if error.isPassing { break }
                guard changes[id] == change else { continue }
                refusal = error.message
                changes[id] = nil
                if let old = before.removeValue(forKey: id) { records[id] = old }
            }
        }
        await save()
    }

    private func save() async { try? await document.save(SavedRecords(value: Saved(records: records, waiting: changes))) }

    /// Signed out, or the account deleted. Nothing of theirs stays on the phone.
    public func clear() async {
        era += 1
        sending?.cancel()
        sending = nil
        records = [:]
        changes = [:]
        before = [:]
        error = nil
        refusal = nil
        try? await document.save(nil)
    }
}

/// Keeps `RecordStore.Saved` out of the package's public face.
struct SavedRecords: Codable, Sendable { let value: RecordStore.Saved }
