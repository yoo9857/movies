import CinePixoKit
import Foundation
import Observation

enum AppTab: Hashable { case home, films, search, mine }

/// Anywhere a screen can lead. `Route` is the part of it that has a web address.
enum Place: Hashable {
    case film(String)
    case person(String)
    case review(String)
    case reviews

    init(_ route: Route) {
        switch route {
        case let .film(slug): self = .film(slug)
        case let .person(slug): self = .person(slug)
        case let .review(slug): self = .review(slug)
        }
    }
}

/// Which tab is showing, and how deep each one is.
@MainActor @Observable
final class Router {
    var tab = AppTab.home
    var home: [Place] = []
    var films: [Place] = []
    var search: [Place] = []
    var mine: [Place] = []

    /// The sign-in sheet, and what to do once somebody has signed in through it.
    var isSigningIn = false
    @ObservationIgnored private var afterSignIn: (@MainActor () -> Void)?
    @ObservationIgnored private var didSucceed = false

    /// Pressing the tab that is already open goes back to its first screen.
    var selection: AppTab {
        get { tab }
        set {
            if newValue == tab { pop(newValue) }
            tab = newValue
        }
    }

    private func pop(_ tab: AppTab) {
        switch tab {
        case .home: home = []
        case .films: films = []
        case .search: search = []
        case .mine: mine = []
        }
    }

    func push(_ place: Place) {
        switch tab {
        case .home: home.append(place)
        case .films: films.append(place)
        case .search: search.append(place)
        case .mine: mine.append(place)
        }
    }

    /// A link from outside, or inside a review. False when it is not one of ours.
    @discardableResult
    func open(_ url: URL) -> Bool {
        guard let route = Route(url: url) else { return false }
        push(Place(route))
        return true
    }

    func signedIn(_ session: SessionStore, _ action: @escaping @MainActor () -> Void) {
        if session.isSignedIn { return action() }
        afterSignIn = action
        isSigningIn = true
    }

    func didSignIn() {
        didSucceed = true
        isSigningIn = false
    }

    /// Called once the sheet is off the screen. What was waiting may open a sheet
    /// of its own, and the system drops one that is asked for while another is up.
    func dismissedSignIn() {
        let next = didSucceed ? afterSignIn : nil
        afterSignIn = nil
        didSucceed = false
        next?()
    }
}
