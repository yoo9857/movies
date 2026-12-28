import Foundation
import Testing
@testable import CinePixoKit

@MainActor @Suite struct StoreTests {
    // MARK: Resource

    @Test func showsWhatItHadWhenTheNetworkIsGone() async {
        let shelf = Shelf(folder: folder())
        let stub = Stub([.ok(page(["a"], of: 1))])
        let request = Request<FilmPage>.films(FilmFilter(), page: 1)
        await Resource(request, client: client(stub), shelf: shelf).load()

        let later = Resource(request, client: client(Stub([])), shelf: shelf)
        await later.load()
        #expect(later.value?.films.count == 1 && later.error == .offline && later.staleSince != nil)
    }

    @Test func fillsTheScreenWithAnErrorOnlyWhenThereIsNothingElse() async {
        let resource = Resource(Request<FilmPage>.films(FilmFilter(), page: 1), client: client(Stub([])), shelf: Shelf(folder: folder()))
        await resource.load()
        #expect(resource.value == nil && resource.error == .offline && resource.staleSince == nil && !resource.isLoading)
    }

    @Test func forgetsWhatWasTakenDown() async {
        let shelf = Shelf(folder: folder())
        let stub = Stub([.ok(page(["a"], of: 1)), .status(404, "", [:])])
        let resource = Resource(Request<FilmPage>.films(FilmFilter(), page: 1), client: client(stub), shelf: shelf)
        await resource.load()
        await resource.refresh()
        #expect(resource.value == nil && resource.error == .notFound)
        #expect(await shelf.read(Request<FilmPage>.films(FilmFilter(), page: 1).cacheKey!) == nil)
    }

    @Test func doesNotAskAgainWhileItIsFresh() async {
        let stub = Stub([.ok(page(["a"], of: 1)), .ok(page(["b"], of: 1))])
        var clock = Date(timeIntervalSince1970: 0)
        let resource = Resource(Request<FilmPage>.films(FilmFilter(), page: 1), client: client(stub), shelf: Shelf(folder: folder()), now: { clock })
        await resource.load()
        await resource.load()
        #expect(await stub.asked.count == 1)
        clock += 301
        await resource.load()
        #expect(resource.value?.films.first?.id == "b")
    }

    @Test func keepsTheShelfToItsSize() async {
        let shelf = Shelf(folder: folder(), limit: 3)
        for i in 1...6 { await shelf.write(Data("\(i)".utf8), for: "k\(i)") }
        await shelf.tidy()
        var left = 0
        for i in 1...6 where await shelf.read("k\(i)") != nil { left += 1 }
        #expect(left == 3)
    }

    // MARK: Browsing and search

    @Test func addsPagesWithoutRepeatingAFilm() async {
        let stub = Stub([.ok(page(["a", "b"], of: 2)), .ok(page(["b", "c"], of: 2, number: 2))])
        let browser = FilmBrowser(client: client(stub))
        browser.loadMore()
        await browser.settle()
        browser.loadMore()
        await browser.settle()
        #expect(browser.films.map(\.id) == ["a", "b", "c"] && !browser.hasMore && !browser.isLoading)
    }

    @Test func aNewFilterReplacesAPageOnItsWay() async {
        let stub = Stub([.ok(page(["old"], of: 1)), .ok(page(["new"], of: 1))])
        await stub.hold()
        let browser = FilmBrowser(client: client(stub))
        browser.loadMore()
        while await stub.asked.isEmpty { await Task.yield() }
        browser.filter.genre = "Crime"
        await stub.release()
        await browser.settle()
        #expect(browser.films.map(\.id) == ["new"])
    }

    @Test func keepsWhatItHasWhenTheNextPageFails() async {
        let stub = Stub([.ok(page(["a"], of: 2))])
        let browser = FilmBrowser(client: client(stub))
        browser.loadMore()
        await browser.settle()
        browser.loadMore()
        await browser.settle()
        #expect(browser.films.count == 1 && browser.error == .offline && browser.hasMore)
    }

    @Test func searchesOnceForAWordTypedInOneGo() async throws {
        let defaults = try #require(UserDefaults(suiteName: "cinepixo-\(UUID().uuidString)"))
        let stub = Stub([.ok(#"{"films":[],"readAs":"heat","people":[],"reviews":[]}"#)])
        let search = SearchModel(client: client(stub), defaults: defaults, pause: .milliseconds(30))
        for text in ["h", "he", "hea", "heat "] { search.text = text }
        await search.settle()
        #expect(await stub.asked.count == 1)
        #expect(search.results?.readAs == "heat" && !search.isSearching)
        search.remember()
        search.text = "HEAT"
        search.remember()
        #expect(search.recent == ["HEAT"])
        search.text = "  "
        #expect(search.results == nil && !search.isSearching)
    }

    // MARK: Records

    @Test func aStarPressedOfflineIsKeptAndSentLater() async throws {
        let file = folder().appendingPathComponent("records.json")
        let offline = RecordStore(client: client(Stub([]), Tokens("cpx_1")), file: file)
        offline.edit(heat, RecordEdit(rating: .some(9)))
        offline.edit(heat, RecordEdit(note: .some("The street gunfight.")))
        await offline.settle()
        #expect(offline.record(for: "m1")?.rating == 9 && offline.waiting == ["m1"] && offline.refusal == nil)

        // The app was closed. Next time there is a connection.
        let stub = Stub([.ok("{}"), .ok(#"{"records":[]}"#)])
        let later = RecordStore(client: client(stub, Tokens("cpx_1")), file: file)
        await later.load()
        #expect(await stub.paths == ["PUT /api/v1/my/films/m1", "GET /api/v1/app/records"])
        let body = try #require(await stub.asked.first?.httpBody)
        #expect(try Wire.decoder().decode(RecordEdit.self, from: body) == RecordEdit(rating: .some(9), note: .some("The street gunfight.")))
        #expect(later.waiting.isEmpty)
    }

    @Test func aRefusedChangeGoesBackAndSaysWhy() async {
        let stub = Stub([.status(409, #"{"error":"This film is not out yet."}"#, [:])])
        let store = RecordStore(client: client(stub, Tokens("cpx_1")), file: folder().appendingPathComponent("r.json"))
        store.edit(heat, RecordEdit(rating: .some(9)))
        #expect(store.record(for: "m1")?.rating == 9)
        await store.settle()
        #expect(store.record(for: "m1") == nil && store.refusal == "This film is not out yet." && store.waiting.isEmpty)
    }

    @Test func oneRefusalDoesNotHoldUpTheRest() async {
        let store = RecordStore(client: client(Stub([.status(400, "", [:]), .ok("{}")]), Tokens("cpx_1")), file: folder().appendingPathComponent("r.json"))
        store.edit(heat, RecordEdit(rating: .some(9)))
        store.edit(ran, RecordEdit(rating: .some(10)))
        await store.settle()
        #expect(store.waiting.isEmpty && store.records.count == 1 && store.refusal != nil)
    }

    @Test func theServersListDoesNotUndoWhatIsStillWaiting() async {
        // The edit cannot be sent, the list can be read: the star must stay.
        let stub = Stub([.fail(.notConnectedToInternet), .fail(.notConnectedToInternet), .ok(#"{"records":[]}"#)])
        let store = RecordStore(client: client(stub, Tokens("cpx_1")), file: folder().appendingPathComponent("r.json"))
        store.edit(heat, RecordEdit(rating: .some(9)))
        await store.settle()
        await store.load()
        #expect(store.record(for: "m1")?.rating == 9 && store.waiting == ["m1"])
    }

    @Test func removingAndSigningOutLeaveNothing() async {
        let file = folder().appendingPathComponent("r.json")
        let store = RecordStore(client: client(Stub([.ok("{}"), .ok("{}")]), Tokens("cpx_1")), file: file)
        store.edit(heat, RecordEdit(rating: .some(9)))
        await store.settle()
        store.remove("m1")
        #expect(store.list.isEmpty)
        await store.settle()
        await store.clear()
        #expect(!FileManager.default.fileExists(atPath: file.path))
    }

    // MARK: Session

    private func session(_ stub: Stub, _ tokens: Tokens) -> (SessionStore, RecordStore) {
        let api = client(stub, tokens)
        let records = RecordStore(client: api, file: folder().appendingPathComponent("r.json"))
        return (SessionStore(client: api, tokens: tokens, shelf: Shelf(folder: folder()), records: records, device: "iPhone"), records)
    }

    private let me = #"{"id":"u1","username":"sam","email":"s@example.com","name":"Sam","bio":null,"avatar":null,"films":1,"averageRating":9,"reviews":0}"#

    @Test func signsInAndOut() async throws {
        let tokens = Tokens()
        let stub = Stub([.ok(#"{"token":"cpx_new"}"#), .ok(me), .ok(#"{"records":[]}"#), .fail(.notConnectedToInternet)])
        let (session, _) = session(stub, tokens)
        try await session.signIn(email: " s@example.com ", password: "correct horse battery")
        #expect(session.me?.username == "sam" && tokens.read() == "cpx_new")
        // Offline, and still signed out on this phone.
        await session.signOut()
        #expect(!session.isSignedIn && tokens.read() == nil && !session.wasEnded)
    }

    @Test func beingOfflineIsNotBeingSignedOut() async {
        let tokens = Tokens("cpx_1")
        let (session, _) = session(Stub([]), tokens)
        await session.refresh()
        #expect(session.isSignedIn && session.me == nil && tokens.read() == "cpx_1")
    }

    @Test func aSessionEndedElsewhereEndsHere() async {
        let tokens = Tokens("cpx_1")
        let (session, records) = session(Stub([.status(401, #"{"error":"Authentication required"}"#, [:])]), tokens)
        records.edit(heat, RecordEdit(rating: .some(9)))
        await records.settle()
        while tokens.read() != nil { await Task.yield() }
        #expect(!session.isSignedIn && session.wasEnded)
    }

    @Test func aWrongPasswordDoesNotDeleteAnything() async {
        let tokens = Tokens("cpx_1")
        let (session, _) = session(Stub([.status(403, #"{"error":"That password is not right"}"#, [:])]), tokens)
        await #expect(throws: APIError.refused("That password is not right")) { try await session.deleteAccount(password: "x") }
        #expect(session.isSignedIn && tokens.read() == "cpx_1")
    }
}
