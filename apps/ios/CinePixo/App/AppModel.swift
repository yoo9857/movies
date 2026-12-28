import CinePixoKit
import Observation
import OSLog
import UIKit

/// Everything the screens share, made once.
@MainActor @Observable
final class AppModel {
    let client: APIClient
    let shelf: Shelf
    let session: SessionStore
    let records: RecordStore
    let router = Router()
    let reminders = Reminders()
    let connection = Connection()

    private(set) var config: AppConfig?
    /// Members blocked on this phone, so that what was already loaded goes at once.
    private(set) var hidden: Set<String> = []
    /// What another screen asked the library to show.
    var browse: FilmFilter?
    /// One line at the bottom of the screen, for something that has just happened.
    var notice: String?

    @ObservationIgnored private let log = Logger(subsystem: "com.cinepixo.app", category: "app")

    init(baseURL: URL, transport: any Transport, tokens: any TokenStore, files: URL) {
        let device = UIDevice.current.model
        client = APIClient(baseURL: baseURL, transport: transport, tokens: tokens, userAgent: "CinePixo-iOS/\(Self.version) (\(Self.build))")
        shelf = Shelf(folder: .cachesDirectory.appending(path: "answers"))
        records = RecordStore(client: client, file: files.appending(path: "records.json"))
        session = SessionStore(client: client, tokens: tokens, shelf: shelf, records: records, device: device)
        // Before launching has finished, or a tap that opened the app is lost.
        reminders.listen { [router] in router.open($0) }
    }

    static let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
    static let build = Int(Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "") ?? 0

    static func live() -> AppModel {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-fixtures") { return .fixtures() }
        #endif
        let address = Bundle.main.object(forInfoDictionaryKey: "CinePixoBaseURL") as? String
        guard let baseURL = address.flatMap(URL.init(string:)), baseURL.host() != nil else {
            // A build without an address cannot do anything, and should not reach anybody.
            fatalError("CinePixoBaseURL is missing from Info.plist")
        }
        return AppModel(baseURL: baseURL, transport: URLSessionTransport(), tokens: Keychain(account: baseURL.host()!), files: .applicationSupportDirectory)
    }

    /// True once this build is too old to go on with.
    var needsUpdate: Bool { (config?.minimumBuild ?? 0) > Self.build }

    func start() async {
        connection.onReturn = { [weak self] in
            guard let self else { return }
            records.flush()
            Task { await self.session.refresh() }
        }
        connection.start()
        async let configured: Void = loadConfig()
        async let known: Void = session.refresh()
        async let recorded: Void = records.load()
        async let reminded: Void = reminders.load()
        _ = await (configured, known, recorded, reminded)
        await loadBlocks()
    }

    private func loadConfig() async {
        do { config = try await client.send(.config) } catch { log.info("No config: \(String(describing: error), privacy: .public)") }
    }

    func loadBlocks() async {
        guard session.isSignedIn, let list = try? await client.send(.blocks) else { return }
        hidden = Set(list.members.map(\.username))
    }

    func block(_ author: Byline) async {
        do {
            _ = try await client.send(.block(author.username, true))
            hidden.insert(author.username)
            // Kept answers still have them in it.
            await shelf.empty()
            notice = "You won't see \(author.name) again"
        } catch { notice = error.message }
    }

    func unblock(_ username: String) async throws(APIError) {
        _ = try await client.send(.block(username, false))
        hidden.remove(username)
        await shelf.empty()
    }

    /// A press on a star. Asks a visitor to sign in first, then does what they asked for.
    func rate(_ film: FilmCard, _ edit: RecordEdit) {
        router.signedIn(session) { [records] in records.edit(film, edit) }
    }

    func signedOut() { hidden = [] }
}

#if DEBUG
extension AppModel {
    /// The app over answers recorded from the server: for UI tests, screenshots and
    /// previews, where the network would make every run different.
    static func fixtures() -> AppModel {
        AppModel(baseURL: URL(string: "https://cinepixo.com")!, transport: FixtureTransport(), tokens: MemoryTokens(), files: .temporaryDirectory.appending(path: UUID().uuidString))
    }
}

private final class MemoryTokens: TokenStore, @unchecked Sendable {
    private let lock = NSLock()
    private var token: String?
    func read() -> String? { lock.withLock { token } }
    func write(_ token: String?) { lock.withLock { self.token = token } }
}

private struct FixtureTransport: Transport {
    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let url = request.url!
        let file = Bundle.main.url(forResource: "server", withExtension: "json")!
        let all = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as! [String: Any]
        let path = url.path.replacingOccurrences(of: "/api/v1/app/", with: "")
        // The recorded answers are few: a list is any list, a search any search.
        let answer = all[path] ?? all.first { $0.key.hasPrefix(path + "?") }?.value
        let body = try answer.map { try JSONSerialization.data(withJSONObject: $0) } ?? Data(#"{"error":"Not recorded"}"#.utf8)
        return (body, HTTPURLResponse(url: url, statusCode: answer == nil ? 404 : 200, httpVersion: nil, headerFields: nil)!)
    }
}
#endif
