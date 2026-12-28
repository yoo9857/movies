import Foundation
import Testing
@testable import CinePixoKit

@Suite struct ClientTests {
    @Test func readingIsTriedAgainAndWritingIsNot() async throws {
        let stub = Stub([.status(503, "", [:]), .fail(.timedOut), .ok(page(["a"], of: 1))])
        #expect(try await client(stub).send(.films(FilmFilter(), page: 1)).films.count == 1)
        #expect(await stub.asked.count == 3)

        let writing = Stub([.status(503, "", [:]), .ok("{}")])
        await #expect(throws: APIError.unavailable(retryAfter: nil)) { try await client(writing).send(.block("bob", true)) }
        #expect(await writing.asked.count == 1)
    }

    @Test func givesUpAfterThree() async {
        let stub = Stub(Array(repeating: .fail(.timedOut), count: 5))
        await #expect(throws: APIError.timedOut) { try await client(stub).send(.home) }
        #expect(await stub.asked.count == 3)
    }

    @Test func offlineIsSaidAtOnce() async {
        let stub = Stub([])
        await #expect(throws: APIError.offline) { try await client(stub).send(.home) }
        #expect(await stub.asked.count == 1)
    }

    @Test func waitsAsLongAsItIsTold() {
        #expect(APIClient.wait(after: .tooManyRequests(retryAfter: 5), attempt: 1) == 5)
        #expect(APIClient.wait(after: .tooManyRequests(retryAfter: 60), attempt: 1) == nil)
        #expect(APIClient.wait(after: .tooManyRequests(retryAfter: nil), attempt: 1) == nil)
        #expect(APIClient.wait(after: .notFound, attempt: 1) == nil)
        #expect((1.0...1.34).contains(APIClient.wait(after: .timedOut, attempt: 2) ?? 0))
    }

    @Test func aWrongPasswordIsNotAnEndedSession() async {
        let answer = Stub.Answer.status(401, #"{"error":"Invalid email or password"}"#, [:])
        await #expect(throws: APIError.refused("Invalid email or password")) { try await client(Stub([answer])).send(.signIn(email: "a@b.c", password: "x", device: "iPhone")) }
        await #expect(throws: APIError.signedOut) { try await client(Stub([answer]), Tokens("cpx_1")).send(.me) }
    }

    @Test func passesOnTheServersReason() async {
        let invalid = #"{"error":"Validation failed","details":[{"path":"password","message":"Too small"}]}"#
        await #expect(throws: APIError.refused("Too small")) { try await client(Stub([.status(400, invalid, [:])])).send(.signOut) }
        await #expect(throws: APIError.unreadable) { try await client(Stub([.ok("<html>")])).send(.home) }
        await #expect(throws: APIError.notFound) { try await client(Stub([.status(404, #"{"error":"Film not found"}"#, [:])])).send(.film("x")) }
    }

    @Test func carriesTheTokenAndEscapesWhatIsTyped() async throws {
        let stub = Stub([.ok(#"{"films":[],"readAs":null,"people":[],"reviews":[]}"#)])
        _ = try await client(stub, Tokens("cpx_1")).send(.search("Fast & Furious + 7"))
        let sent = try #require(await stub.asked.first)
        #expect(sent.value(forHTTPHeaderField: "Authorization") == "Bearer cpx_1")
        #expect(sent.url?.absoluteString.hasSuffix("?q=Fast%20%26%20Furious%20%2B%207") == true)
    }
}
