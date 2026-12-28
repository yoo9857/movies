import CinePixoKit
import Foundation
import Observation
// Its classes are safe to pass between threads, and not marked so.
@preconcurrency import UserNotifications

/// "Tell me when it opens": a notification this phone sends itself on the day.
/// Nothing about it leaves the phone.
@MainActor @Observable
final class Reminders {
    enum Outcome { case set, removed, notAllowed, noDay }

    private(set) var films: Set<String> = []

    @ObservationIgnored private var taps: NotificationTaps?

    func listen(_ open: @escaping @MainActor @Sendable (URL) -> Void) {
        taps = NotificationTaps(open: open)
        UNUserNotificationCenter.current().delegate = taps
    }

    func load() async {
        films = Set(await UNUserNotificationCenter.current().pendingNotificationRequests().map(\.identifier))
    }

    func has(_ film: FilmCard) -> Bool { films.contains(ReleaseReminder.identifier(film.slug)) }

    func toggle(_ film: FilmCard) async -> Outcome {
        let id = ReleaseReminder.identifier(film.slug)
        if films.remove(id) != nil {
            UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [id])
            return .removed
        }
        guard let when = ReleaseReminder.fireDate(released: film.released) else { return .noDay }
        // Asked here and not at launch: this is the one moment it is clear what for.
        guard (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])) == true else { return .notAllowed }
        let content = UNMutableNotificationContent()
        content.title = "\(film.title) opens today"
        content.body = "Seen it? Leave a score while it's fresh."
        content.sound = .default
        content.userInfo = ["url": "cinepixo://movies/\(film.slug)"]
        let trigger = UNCalendarNotificationTrigger(dateMatching: when, repeats: false)
        guard (try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))) != nil else { return .notAllowed }
        films.insert(id)
        return .set
    }
}

/// Opens the film a notification was about. The system calls it on a thread of its
/// own choosing, so it touches nothing but the closure it was given.
private final class NotificationTaps: NSObject, UNUserNotificationCenterDelegate {
    private let open: @MainActor @Sendable (URL) -> Void

    init(open: @escaping @MainActor @Sendable (URL) -> Void) { self.open = open }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        if let url = (response.notification.request.content.userInfo["url"] as? String).flatMap(URL.init(string:)) {
            Task { @MainActor [open] in open(url) }
        }
        completionHandler()
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .sound])
    }
}
