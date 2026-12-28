import Foundation
import Network
import Observation

/// Whether the phone has a network, and the moment it gets one back.
@MainActor @Observable
final class Connection {
    private(set) var isOffline = false
    @ObservationIgnored var onReturn: () -> Void = {}
    @ObservationIgnored private let monitor = NWPathMonitor()
    @ObservationIgnored private var isWatching = false

    func start() {
        guard !isWatching else { return }
        isWatching = true
        monitor.pathUpdateHandler = { [weak self] path in
            let offline = path.status == .unsatisfied
            Task { @MainActor [weak self] in self?.changed(offline) }
        }
        monitor.start(queue: DispatchQueue(label: "com.cinepixo.app.network"))
    }

    private func changed(_ offline: Bool) {
        let returned = isOffline && !offline
        isOffline = offline
        if returned { onReturn() }
    }
}
