import Foundation
import Observation

/// Who is signed in, and the doors in and out.
@MainActor @Observable
public final class SessionStore {
    public enum State: Equatable, Sendable {
        case signedOut
        /// `nil` while we have a token and have not heard back about whose it is.
        case signedIn(Me?)
    }

    public private(set) var state: State
    /// Set when the session ended without the member asking, to say so once.
    public var wasEnded = false

    @ObservationIgnored private let client: APIClient
    @ObservationIgnored private let tokens: any TokenStore
    @ObservationIgnored private let shelf: Shelf
    @ObservationIgnored private let records: RecordStore
    @ObservationIgnored private let device: String
    private static let meKey = "session:me"

    public init(client: APIClient, tokens: any TokenStore, shelf: Shelf, records: RecordStore, device: String) {
        self.client = client
        self.tokens = tokens
        self.shelf = shelf
        self.records = records
        self.device = device
        state = tokens.read() == nil ? .signedOut : .signedIn(nil)
        records.onSignedOut = { [weak self] in self?.ended() }
    }

    public var isSignedIn: Bool { state != .signedOut }
    public var me: Me? { if case let .signedIn(me) = state { me } else { nil } }

    public func refresh() async {
        guard isSignedIn else { return }
        if me == nil, let kept = await shelf.read(Self.meKey), let known = try? APIClient.read(Me.self, from: kept.data), isSignedIn { state = .signedIn(known) }
        do {
            let data = try await client.data(for: .me)
            let me = try APIClient.read(Me.self, from: data)
            guard isSignedIn else { return }
            state = .signedIn(me)
            await shelf.write(data, for: Self.meKey)
        } catch {
            // Offline is not signed out: the token is still good.
            if APIError(error) == .signedOut { ended() }
        }
    }

    public func signIn(email: String, password: String) async throws(APIError) {
        // A token that is already dead would turn "wrong password" into "signed out".
        tokens.write(nil)
        try await enter(.signIn(email: email.trimmingCharacters(in: .whitespaces), password: password, device: device))
    }

    public func register(email: String, username: String, password: String) async throws(APIError) {
        tokens.write(nil)
        try await enter(.register(email: email.trimmingCharacters(in: .whitespaces), username: username, password: password, device: device))
    }

    private func enter(_ request: Request<SignedIn>) async throws(APIError) {
        let answer = try await client.send(request)
        tokens.write(answer.token)
        wasEnded = false
        // Every kept answer was a visitor's, without this member's marks on it.
        await shelf.empty()
        state = .signedIn(nil)
        await refresh()
        await records.load()
    }

    public func signOut() async {
        // Tell the server first, while there is a token to tell it with. If that fails
        // the row there expires by itself; the phone forgets either way.
        _ = try? await client.send(.signOut)
        await forget()
    }

    public func deleteAccount(password: String) async throws(APIError) {
        _ = try await client.send(.deleteAccount(password: password))
        await forget()
    }

    public func updateProfile(name: String, bio: String) async throws(APIError) {
        _ = try await client.send(.updateProfile(name: name, bio: bio))
        await refresh()
    }

    /// The server no longer knows this token.
    public func ended() {
        guard isSignedIn else { return }
        wasEnded = true
        Task { await forget() }
    }

    private func forget() async {
        tokens.write(nil)
        state = .signedOut
        await shelf.empty()
        await records.clear()
    }
}
