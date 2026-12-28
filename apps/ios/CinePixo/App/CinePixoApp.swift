import CinePixoKit
import SwiftUI

@main
struct CinePixoApp: App {
    @State private var app = AppModel.live()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(app)
                .task { await app.start() }
                .onOpenURL { app.router.open($0) }
                .onChange(of: phase) { _, now in
                    switch now {
                    case .active: app.records.flush()
                    case .background: Task { await app.shelf.tidy() }
                    default: break
                    }
                }
        }
    }
}
