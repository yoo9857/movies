import Foundation
import Testing
@testable import CinePixoKit
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// A network that answers from a script and remembers what it was asked.
actor Stub: Transport {
    enum Answer: Sendable { case ok(String), status(Int, String, [String: String]), fail(URLError.Code) }

    private var script: [Answer]
    private(set) var asked: [URLRequest] = []
    private var gate: CheckedContinuation<Void, Never>?
    private var held = false

    init(_ script: [Answer]) { self.script = script }

    func add(_ answers: Answer...) { script += answers }

    /// Holds the next request until `release`, to act while it is on its way.
    func hold() { held = true }
    func release() { held = false; gate?.resume(); gate = nil }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        asked.append(request)
        let answer = script.isEmpty ? Answer.fail(.notConnectedToInternet) : script.removeFirst()
        if held { await withCheckedContinuation { gate = $0 } }
        switch answer {
        case let .ok(body): return (Data(body.utf8), Self.response(request, 200, [:]))
        case let .status(code, body, headers): return (Data(body.utf8), Self.response(request, code, headers))
        case let .fail(code): throw URLError(code)
        }
    }

    private static func response(_ request: URLRequest, _ code: Int, _ headers: [String: String]) -> HTTPURLResponse {
        HTTPURLResponse(url: request.url!, statusCode: code, httpVersion: nil, headerFields: headers)!
    }

    var paths: [String] { asked.map { "\($0.httpMethod!) \($0.url!.path)" } }
}

final class Tokens: TokenStore, @unchecked Sendable {
    private let lock = NSLock()
    private var token: String?
    init(_ token: String? = nil) { self.token = token }
    func read() -> String? { lock.withLock { token } }
    func write(_ token: String?) { lock.withLock { self.token = token } }
}

func client(_ stub: Stub, _ tokens: Tokens = Tokens()) -> APIClient {
    APIClient(baseURL: URL(string: "https://cinepixo.com")!, transport: stub, tokens: tokens, sleep: { _ in })
}

func folder() -> URL { FileManager.default.temporaryDirectory.appendingPathComponent("cinepixo-tests-\(UUID().uuidString)") }

let heat = FilmCard(id: "m1", slug: "heat-1995", title: "Heat", year: 1995)
let ran = FilmCard(id: "m2", slug: "ran-1985", title: "Ran", year: 1985)

func page(_ ids: [String], of pages: Int, number: Int = 1) -> String {
    let films = ids.map { #"{"id":"\#($0)","slug":"\#($0)","title":"\#($0)","year":null,"opens":null,"released":null,"poster":null,"director":null,"genres":[],"score":null,"reviewCount":0}"# }
    return #"{"films":[\#(films.joined(separator: ","))],"page":\#(number),"pages":\#(pages),"total":9,"facets":null}"#
}

/// What the server really said, recorded from it.
func recorded(_ path: String) throws -> Data {
    let file = try #require(Bundle.module.url(forResource: "server", withExtension: "json", subdirectory: "Fixtures"))
    let all = try #require(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
    return try JSONSerialization.data(withJSONObject: try #require(all[path]))
}
