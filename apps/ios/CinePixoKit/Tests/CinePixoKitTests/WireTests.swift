import Foundation
import Testing
@testable import CinePixoKit

/// The app against answers recorded from the server (`scripts/record-fixtures` in
/// apps/ios/README.md says how). If a field moves there, this is where it shows.
@Suite struct WireTests {
    @Test func everyScreenReads() throws {
        let home = try APIClient.read(HomeScreen.self, from: recorded("home"))
        #expect(!home.featured.isEmpty)
        #expect(home.featured.allSatisfy { $0.author.isHouseVoice && $0.publishedAt != nil })

        let film = try APIClient.read(FilmDetail.self, from: recorded("films/heat-1995"))
        #expect(film.film.title == "Heat" && film.film.isOut && film.record == nil)
        #expect(film.cast.contains { $0.name == "Al Pacino" && $0.slug == "al-pacino" })
        #expect(film.crew.contains { $0.role == "Director" && $0.name == "Michael Mann" })

        let shrek = try APIClient.read(FilmDetail.self, from: recorded("films/shrek-5-2027"))
        #expect(shrek.film.opens == "Opens 30 June 2027" && !shrek.film.isOut)

        let pacino = try APIClient.read(PersonDetail.self, from: recorded("people/al-pacino"))
        #expect(!pacino.films.isEmpty)
        #expect(try !APIClient.read(SearchResults.self, from: recorded("search?q=heat")).isEmpty)
        #expect(try APIClient.read(FilmPage.self, from: recorded("films?sort=upcoming")).facets?.sorts.count == 5)
        #expect(try APIClient.read(AppConfig.self, from: recorded("config")).minimumBuild == 1)
        let reviews = try APIClient.read(ReviewPage.self, from: recorded("reviews")).reviews
        let review = try APIClient.read(ReviewDetail.self, from: recorded("reviews/\(#require(reviews.first).slug)"))
        #expect(ReviewText.blocks(review.body, base: review.webUrl).count > 3)
    }

    @Test func aRowItCannotReadCostsThatRow() throws {
        let json = page(["a", "b", "c"], of: 1).replacingOccurrences(of: #""id":"b""#, with: #""id":7"#)
        #expect(try APIClient.read(FilmPage.self, from: Data(json.utf8)).films.map(\.id) == ["a", "c"])
    }

    @Test func aListThatIsMissingIsEmpty() throws {
        #expect(try APIClient.read(HomeScreen.self, from: Data("{}".utf8)).nowOut.isEmpty)
    }

    @Test func aSpoilerLevelFromTheFutureIsTheWorstOne() throws {
        #expect(try JSONDecoder().decode([SpoilerLevel].self, from: Data(#"["NONE","EVERYTHING"]"#.utf8)) == [.none, .full])
    }

    @Test func anEditSaysClearOrLeaveAlone() throws {
        func json(_ edit: RecordEdit) throws -> String {
            let encoder = Wire.encoder()
            encoder.outputFormatting = .sortedKeys
            return String(decoding: try encoder.encode(edit), as: UTF8.self)
        }
        #expect(try json(RecordEdit(rating: .some(8))) == #"{"rating":8}"#)
        #expect(try json(RecordEdit(rating: .some(nil), isPublic: false)) == #"{"isPublic":false,"rating":null}"#)
        // And it survives being written to disk and read back.
        let edit = RecordEdit(rating: .some(nil), note: .some("x"))
        #expect(try Wire.decoder().decode(RecordEdit.self, from: Wire.encoder().encode(edit)) == edit)
        #expect(RecordEdit(rating: .some(8), note: .some("x")).followed(by: RecordEdit(rating: .some(nil))) == edit)
    }
}
