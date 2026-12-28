import Foundation
import Testing
@testable import CinePixoKit

@Suite struct WordingTests {
    @Test func stars() {
        #expect(Stars.text(9) == "4.5")
        #expect([0, 1, 2, 3, 9, 10].map(Stars.spoken) == ["No stars", "Half a star", "1 star", "1 and a half stars", "4 and a half stars", "5 stars"])
        // A finger off either end, and in the middle of the third star.
        #expect([-20, 0, 45, 90, 400].map { Stars.rating(at: $0, width: 100) } == [1, 1, 5, 9, 10])
        #expect(Stars.rating(at: 5, width: 0) == 1)
    }

    @Test func daysAndLengths() {
        #expect(Wording.runtime(127) == "2h 7m" && Wording.runtime(120) == "2h" && Wording.runtime(45) == "45m")
        #expect(Wording.day("1940-04-25") == "25 April 1940" && Wording.day("1940") == "1940")
        #expect(Wording.count(1, "film") == "1 film" && Wording.count(1200, "film") == "1,200 films")
        #expect(Wording.lifeYears(birth: "1899-08-13", death: "1980") == "1899–1980")
        #expect(Wording.lifeYears(birth: "1940-04-25", death: nil) == "b. 1940" && Wording.lifeYears(birth: nil, death: nil) == nil)
        var seoul = Calendar(identifier: .gregorian)
        seoul.timeZone = TimeZone(secondsFromGMT: 9 * 3600)!
        // 20:00 UTC is already tomorrow in Seoul.
        #expect(Wording.today(Date(timeIntervalSince1970: 1_798_401_600 - 4 * 3600), calendar: seoul) == "2026-12-28")
    }

    @Test func signUpRulesMatchTheServers() {
        #expect(SignUpRules.email("sam@example.com") == nil)
        for bad in ["", "sam", "sam@", "@example.com", "sam@example", "s am@example.com", "a@b@c.d", "a@.com"] { #expect(SignUpRules.email(bad) != nil, "\(bad)") }
        #expect(SignUpRules.username("sam_9") == nil)
        for bad in ["sa", "Sam", "sam-9", "sám", String(repeating: "a", count: 31)] { #expect(SignUpRules.username(bad) != nil, "\(bad)") }
        #expect(SignUpRules.password("elevenchars") != nil && SignUpRules.password("twelve chars") == nil)
    }

    @Test func opensOnlyWhatIsOurs() {
        func route(_ s: String) -> Route? { URL(string: s).flatMap(Route.init) }
        #expect(route("https://cinepixo.com/movies/heat-1995") == .film(slug: "heat-1995"))
        #expect(route("https://www.cinepixo.com/reviews/a-b?x=1#y") == .review(slug: "a-b"))
        #expect(route("cinepixo://people/al-pacino") == .person(slug: "al-pacino"))
        for other in ["https://evil.example/movies/heat-1995", "https://cinepixo.com/movies", "https://cinepixo.com/movies/heat-1995.md", "https://cinepixo.com/movies/../admin",
                      "https://cinepixo.com/movies/%2e%2e", "https://cinepixo.com/blog/x", "javascript:alert(1)"] { #expect(route(other) == nil, "\(other)") }
    }

    @Test func remindsOnTheMorningOfADayThatIsKnown() {
        let now = Date(timeIntervalSince1970: 1_798_329_600) // 27 December 2026
        #expect(ReleaseReminder.fireDate(released: "2027-03-19", now: now) == DateComponents(year: 2027, month: 3, day: 19, hour: 9))
        #expect(ReleaseReminder.fireDate(released: "2027", now: now) == nil)
        #expect(ReleaseReminder.fireDate(released: "2020-01-05", now: now) == nil)
        #expect(ReleaseReminder.fireDate(released: nil, now: now) == nil)
    }
}

@Suite struct ReviewTextTests {
    let base = URL(string: "https://cinepixo.com")!
    func blocks(_ s: String) -> [ReviewText.Block] { ReviewText.blocks(s, base: base) }

    @Test func readsWhatTheEditorWrites() {
        #expect(blocks("One line\nand its end.\n\n## A turn\n> held\n> long\n\n- a\n- b\n  more\n\n1. x\n2. y\n\n---") == [
            .paragraph("One line and its end."), .heading("A turn", level: 2), .quote("held long"), .bullets(["a", "b more"]), .numbers(["x", "y"]), .rule,
        ])
    }

    @Test func coversASpoilerEvenWhenItIsLeftOpen() {
        #expect(blocks("a\n:::spoiler\nHe **dies**.\n:::\nb") == [.paragraph("a"), .spoiler([.paragraph("He **dies**.")]), .paragraph("b")])
        #expect(blocks(":::spoiler\nHe dies.") == [.spoiler([.paragraph("He dies.")])])
    }

    @Test func setsPicturesSideBySideWithTheirCredit() {
        let pair = blocks("![one](/uploads/1.webp) ![two](https://cdn.example/2.webp \"t\")\n\n*Photo: A. Person · CC BY 4.0*")
        #expect(pair == [
            .pictures([.init(url: URL(string: "https://cinepixo.com/uploads/1.webp")!, alt: "one"), .init(url: URL(string: "https://cdn.example/2.webp")!, alt: "two")]),
            .credit("Photo: A. Person · CC BY 4.0"),
        ])
        #expect(blocks("![x](javascript:alert) after") == [.paragraph("after")])
    }

    @Test func knowsALinkFromASentence() {
        #expect(blocks("https://youtu.be/abc") == [.link(URL(string: "https://youtu.be/abc")!)])
        #expect(blocks("See https://youtu.be/abc") == [.paragraph("See https://youtu.be/abc")])
        #expect(blocks(":::trailer\n:::still 2") == [.trailer])
    }

    @Test func marksPairsOnly() {
        #expect(ReviewText.runs("the ==last shot== holds") == [.init(markdown: "the ", isMarked: false), .init(markdown: "last shot", isMarked: true), .init(markdown: " holds", isMarked: false)])
        #expect(ReviewText.runs("a == b") == [.init(markdown: "a == b", isMarked: false)])
    }

    @Test func neverFailsOnAnything() {
        for odd in ["", "\n\n", "#", "######## x", ":::", "```\ncode", "> ", "- ", "1.", "![", "==", "***"] { _ = blocks(odd) }
        #expect(blocks("```\na\n\nb\n```") == [.code("a\n\nb")])
    }
}
