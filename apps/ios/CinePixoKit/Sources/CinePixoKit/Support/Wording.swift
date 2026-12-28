import Foundation

/// Scores are stored 0–10 in halves and shown as stars out of five.
public enum Stars {
    public static func text(_ rating: Double) -> String { String(format: "%.1f", locale: Locale(identifier: "en_US_POSIX"), rating / 2) }

    /// "4 and a half stars", for VoiceOver: "4.5" is read as a version number.
    public static func spoken(_ rating: Double) -> String {
        let halves = Int((rating).rounded())
        let whole = halves / 2
        switch (whole, halves % 2) {
        case (0, 0): return "No stars"
        case (0, _): return "Half a star"
        case (1, 0): return "1 star"
        case (_, 0): return "\(whole) stars"
        default: return "\(whole) and a half stars"
        }
    }

    /// The rating under a finger at `x` across `width` points of five stars:
    /// half a star at a time, and never less than half by touching the first.
    public static func rating(at x: Double, width: Double) -> Double {
        guard width > 0, x.isFinite else { return 1 }
        return min(10, max(1, (x / width * 10).rounded(.up)))
    }
}

public enum Wording {
    /// 127 → "2h 7m".
    public static func runtime(_ minutes: Int) -> String {
        let (hours, rest) = minutes.quotientAndRemainder(dividingBy: 60)
        return switch (hours, rest) {
        case (0, _): "\(rest)m"
        case (_, 0): "\(hours)h"
        default: "\(hours)h \(rest)m"
        }
    }

    public static func count(_ n: Int, _ one: String, _ many: String? = nil) -> String {
        "\(n.formatted(.number.locale(Locale(identifier: "en_US")))) \(n == 1 ? one : many ?? one + "s")"
    }

    /// "1940-04-25" → "25 April 1940"; "1940" stays what it is.
    public static func day(_ iso: String) -> String {
        guard let date = calendarDay(iso) else { return iso }
        return date.formatted(Date.FormatStyle(locale: Locale(identifier: "en_GB"), timeZone: .gmt).day().month(.wide).year())
    }

    /// Midnight UTC of "2027-03-19". Nil for a year alone.
    public static func calendarDay(_ iso: String) -> Date? {
        iso.count == 10 ? try? Date(iso, strategy: Date.ISO8601FormatStyle().year().month().day()) : nil
    }

    /// Today where the member is, as the server wants it.
    public static func today(_ now: Date = Date(), calendar: Calendar = .current) -> String {
        let d = calendar.dateComponents([.year, .month, .day], from: now)
        return String(format: "%04d-%02d-%02d", d.year!, d.month!, d.day!)
    }

    /// Life years beside a name: "1899–1980", "b. 1940".
    public static func lifeYears(birth: String?, death: String?) -> String? {
        switch (birth?.prefix(4), death?.prefix(4)) {
        case let (b?, d?): "\(b)–\(d)"
        case let (b?, nil): "b. \(b)"
        case let (nil, d?): "d. \(d)"
        default: nil
        }
    }
}

/// The server's own rules, applied before a round trip. It checks them again.
public enum SignUpRules {
    public static func email(_ text: String) -> String? {
        let parts = text.split(separator: "@", omittingEmptySubsequences: false)
        let fine = text.count <= 254 && parts.count == 2 && !parts[0].isEmpty && parts[1].contains(".")
            && !parts[1].hasPrefix(".") && !parts[1].hasSuffix(".") && !text.contains(where: \.isWhitespace)
        return fine ? nil : "That does not look like an email address"
    }

    public static func username(_ text: String) -> String? {
        if text.count < 3 { return "At least 3 characters" }
        if text.count > 30 { return "At most 30 characters" }
        let allowed = text.allSatisfy { $0.isASCII && ($0.isLowercase || $0.isNumber || $0 == "_") }
        return allowed ? nil : "Lowercase letters, numbers and _ only"
    }

    public static func password(_ text: String) -> String? {
        if text.count < 12 { return "At least 12 characters. A short sentence works well" }
        return text.count > 128 ? "At most 128 characters" : nil
    }

    public static let noteLimit = 200
}
