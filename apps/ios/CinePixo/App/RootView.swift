import CinePixoKit
import SwiftUI

struct RootView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        @Bindable var router = app.router
        @Bindable var records = app.records
        @Bindable var session = app.session

        Group {
            if app.needsUpdate { UpdateView() } else { tabs }
        }
        .tint(Theme.accent)
        .environment(\.openURL, OpenURLAction { app.router.open($0) ? .handled : .systemAction })
        .overlay(alignment: .bottom) { NoticeView() }
        .sheet(isPresented: $router.isSigningIn, onDismiss: { app.router.dismissedSignIn() }) { SignInView() }
        .alert("That score wasn't saved", isPresented: $records.isRefused) {
            Button("OK") {}
        } message: { Text(records.refusal ?? "") }
        .alert("You've been signed out", isPresented: $session.wasEnded) {
            Button("Sign in") { router.isSigningIn = true }
            Button("Not now", role: .cancel) {}
        } message: { Text("Your session ended, here or on another device.") }
        .onChange(of: app.session.isSignedIn) { _, signedIn in
            if signedIn { Task { await app.loadBlocks() } } else { app.signedOut() }
        }
    }

    private var tabs: some View {
        @Bindable var router = app.router
        return TabView(selection: $router.selection) {
            Tab("Home", systemImage: "film.stack", value: AppTab.home) { stack($router.home) { HomeView(app: app) } }
            Tab("Films", systemImage: "square.grid.2x2", value: AppTab.films) { stack($router.films) { FilmsView(app: app) } }
            Tab("My films", systemImage: "star", value: AppTab.mine) { stack($router.mine) { MyFilmsView() } }
            Tab("Search", systemImage: "magnifyingglass", value: AppTab.search, role: .search) { stack($router.search) { SearchView(app: app) } }
        }
        .tabViewStyle(.sidebarAdaptable)
        .minimizingTabBar()
    }

    private func stack(_ path: Binding<[Place]>, @ViewBuilder root: () -> some View) -> some View {
        NavigationStack(path: path) {
            root()
                .screenBackground()
                .navigationDestination(for: Place.self) { place in
                    Group {
                        switch place {
                        case let .film(slug): FilmView(slug: slug, app: app)
                        case let .person(slug): PersonView(slug: slug, app: app)
                        case let .review(slug): ReviewView(slug: slug, app: app)
                        case .reviews: ReviewsView(app: app)
                        }
                    }
                    .screenBackground()
                }
        }
    }
}

private extension View {
    /// The tab bar gets out of the way of a long read, where the system can do that.
    @ViewBuilder func minimizingTabBar() -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) { tabBarMinimizeBehavior(.onScrollDown) } else { self }
        #else
        self
        #endif
    }
}

/// This build is older than the site still answers.
private struct UpdateView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.openURL) private var openURL

    var body: some View {
        ContentUnavailableView {
            Label("Time for an update", systemImage: "arrow.down.app")
        } description: {
            Text("This version of CinePixo can no longer talk to the site. The new one is a minute away.")
        } actions: {
            if let store = app.config?.storeUrl { Button("Update") { openURL(store) }.buttonStyle(.borderedProminent) }
        }
        .screenBackground()
    }
}

/// One line that says what just happened, then leaves.
private struct NoticeView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack {
            if let notice = app.notice {
                Text(notice)
                    .font(.subheadline.weight(.medium))
                    .padding(.horizontal, 18)
                    .padding(.vertical, 12)
                    .background(.regularMaterial, in: .capsule)
                    .overlay { Capsule().strokeBorder(Theme.line) }
                    .padding(.horizontal, Theme.margin)
                    .padding(.bottom, 70)
                    .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
                    .onTapGesture { app.notice = nil }
                    .task(id: notice) {
                        AccessibilityNotification.Announcement(notice).post()
                        try? await Task.sleep(for: .seconds(3))
                        if !Task.isCancelled { app.notice = nil }
                    }
            }
        }
        .animation(.snappy, value: app.notice)
    }
}
