import XCTest

/// Walks through the app over recorded answers and keeps a picture of every screen.
/// What it proves is small and worth having: each screen opens, and none is empty.
@MainActor
final class CinePixoUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() async throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-fixtures"]
        app.launch()
    }

    private func keep(_ name: String) {
        let picture = XCTAttachment(screenshot: app.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }

    private func tab(_ name: String) { app.tabBars.buttons[name].firstMatch.tap() }

    func testEveryTabHasSomethingInIt() throws {
        XCTAssertTrue(app.staticTexts["Coming up"].waitForExistence(timeout: 15) || app.staticTexts["Now out"].exists)
        // Posters come over the network, and are worth having in the picture.
        _ = XCTWaiter.wait(for: [expectation(description: "posters")], timeout: 4)
        keep("1-home")
        tab("Films")
        XCTAssertTrue(app.buttons.containing(NSPredicate(format: "label CONTAINS 'Shrek 5'")).firstMatch.waitForExistence(timeout: 10))
        keep("2-films")
        tab("My films")
        XCTAssertTrue(app.buttons["Sign in or join"].waitForExistence(timeout: 5))
        keep("3-my-films")
    }

    func testAnUpcomingFilmOffersAReminderAndNoStars() throws {
        app.open(URL(string: "cinepixo://movies/shrek-5-2027")!)
        XCTAssertTrue(app.staticTexts["Opens 30 June 2027"].waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["Remind me"].exists)
        XCTAssertFalse(app.otherElements["star-picker"].exists)
        keep("4-upcoming-film")
    }

    func testAStarAsksAVisitorToSignIn() throws {
        app.open(URL(string: "cinepixo://movies/heat-1995")!)
        let stars = app.descendants(matching: .any)["star-picker"].firstMatch
        XCTAssertTrue(stars.waitForExistence(timeout: 15))
        keep("5-film")
        stars.coordinate(withNormalizedOffset: CGVector(dx: 0.85, dy: 0.5)).tap()
        XCTAssertTrue(app.staticTexts["Welcome back"].waitForExistence(timeout: 5))
        keep("6-sign-in")
        // By identifier: the switch at the top says "Sign in" too.
        app.buttons["submit"].firstMatch.tap()
        let problem = app.staticTexts["That does not look like an email address"].waitForExistence(timeout: 5)
        keep("6b-sign-in-problem")
        XCTAssertTrue(problem, "On screen instead: \(app.staticTexts.allElementsBoundByIndex.map(\.label))")
    }

    func testAReviewReadsAndSaysWhoWroteIt() throws {
        app.open(URL(string: "cinepixo://reviews/power-in-a-whisper-blood-in-the-wallpaper")!)
        XCTAssertTrue(app.staticTexts["Power in a Whisper, Blood in the Wallpaper"].waitForExistence(timeout: 15))
        XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'AI house voice'")).firstMatch.exists)
        keep("7-review")
    }

    func testAPersonHasTheirFilms() throws {
        app.open(URL(string: "cinepixo://people/al-pacino")!)
        XCTAssertTrue(app.staticTexts["Films"].waitForExistence(timeout: 15))
        keep("8-person")
    }

    func testAccessibility() throws {
        XCTAssertTrue(app.staticTexts["Coming up"].waitForExistence(timeout: 15) || app.staticTexts["Now out"].exists)
        var problems: [String] = []
        try app.performAccessibilityAudit(for: [.hitRegion, .sufficientElementDescription, .trait]) { issue in
            problems.append("\(issue.compactDescription): '\(issue.element?.label ?? "no element")' \(issue.element?.frame.debugDescription ?? "")")
            return true
        }
        XCTAssertEqual(problems, [])
    }
}
