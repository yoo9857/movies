import Foundation

/// A review's markdown as blocks the app can lay out. It reads what the site's
/// editor writes (`components/review/ReviewBody.tsx`), and shows anything it does
/// not know as the text it is.
public enum ReviewText {
    public struct Picture: Hashable, Sendable {
        public let url: URL
        public let alt: String
    }

    public indirect enum Block: Hashable, Sendable {
        case heading(String, level: Int)
        case paragraph(String)
        case quote(String)
        case bullets([String])
        case numbers([String])
        /// Several in one paragraph stand side by side.
        case pictures([Picture])
        /// "*Photo: …*": a caption, not a sentence of the piece.
        case credit(String)
        /// A paragraph that was nothing but an address.
        case link(URL)
        case spoiler([Block])
        case trailer
        case rule
        case code(String)
    }

    /// A stretch of inline markdown, marked with `==` or not.
    public struct Run: Hashable, Sendable {
        public let markdown: String
        public let isMarked: Bool
    }

    public static func blocks(_ source: String, base: URL) -> [Block] {
        var out: [Block] = []
        var paragraph: [String] = []
        var spoiler: [String]?
        var code: [String]?

        func flush() {
            defer { paragraph = [] }
            if let block = read(paragraph, base: base) { out.append(contentsOf: block) }
        }

        for raw in source.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n") {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if spoiler != nil {
                if line == ":::" {
                    out.append(.spoiler(blocks(spoiler!.joined(separator: "\n"), base: base)))
                    spoiler = nil
                } else { spoiler!.append(raw) }
                continue
            }
            if code != nil {
                if line.hasPrefix("```") {
                    out.append(.code(code!.joined(separator: "\n")))
                    code = nil
                } else { code!.append(raw) }
                continue
            }
            if line.isEmpty { flush(); continue }
            if line.hasPrefix(":::") {
                flush()
                switch line.dropFirst(3).trimmingCharacters(in: .whitespaces).lowercased() {
                case "spoiler": spoiler = []
                case "trailer": out.append(.trailer)
                // Stills are numbered from a gallery the app does not have.
                default: break
                }
                continue
            }
            if line.hasPrefix("```") { flush(); code = []; continue }
            let marks = line.prefix(while: { $0 == "#" }).count
            if (1...6).contains(marks), line.dropFirst(marks).first == " " {
                flush()
                out.append(.heading(line.dropFirst(marks).trimmingCharacters(in: CharacterSet(charactersIn: "# ")), level: min(3, max(2, marks))))
                continue
            }
            if line.count >= 3, let mark = line.first, "-*_".contains(mark), line.allSatisfy({ $0 == mark || $0 == " " }) { flush(); out.append(.rule); continue }
            // A list or a quote may start right under a sentence.
            if let last = paragraph.last, kind(of: line) != .text, kind(of: line) != kind(of: last) { flush() }
            paragraph.append(line)
        }
        flush()
        // Left open: show what is inside as covered, never as plain text.
        if let spoiler { out.append(.spoiler(blocks(spoiler.joined(separator: "\n"), base: base))) }
        if let code { out.append(.code(code.joined(separator: "\n"))) }
        return out
    }

    private enum Kind { case text, bullet, number, quote }

    private static func kind(of line: String) -> Kind {
        if line.hasPrefix("- ") || line.hasPrefix("* ") || line.hasPrefix("+ ") { return .bullet }
        if line.hasPrefix(">") { return .quote }
        let digits = line.prefix(while: \.isNumber)
        return (1...3).contains(digits.count) && line.dropFirst(digits.count).hasPrefix(". ") ? .number : .text
    }

    private static func read(_ lines: [String], base: URL) -> [Block]? {
        guard let first = lines.first else { return nil }
        switch kind(of: first) {
        case .bullet: return [.bullets(items(lines, .bullet))]
        case .number: return [.numbers(items(lines, .number))]
        case .quote: return [.quote(lines.map { $0.drop(while: { $0 == ">" || $0 == " " }) }.joined(separator: " "))]
        case .text: break
        }
        let text = lines.joined(separator: " ")
        if lines.count == 1, let url = URL(string: text), let scheme = url.scheme, ["http", "https"].contains(scheme), !text.contains(" ") { return [.link(url)] }

        let (pictures, rest) = pull(picturesFrom: text, base: base)
        var out: [Block] = pictures.isEmpty ? [] : [.pictures(pictures)]
        if rest.hasPrefix("*Photo"), rest.hasSuffix("*"), !rest.hasPrefix("**") {
            out.append(.credit(String(rest.dropFirst().dropLast())))
        } else if !rest.isEmpty { out.append(.paragraph(rest)) }
        return out
    }

    /// Each item, with the lines that carry on from it.
    private static func items(_ lines: [String], _ wanted: Kind) -> [String] {
        lines.reduce(into: [String]()) { items, line in
            if kind(of: line) == wanted {
                items.append(line.drop(while: { $0 != " " }).trimmingCharacters(in: .whitespaces))
            } else if !items.isEmpty { items[items.count - 1] += " " + line }
        }
    }

    private static func pull(picturesFrom text: String, base: URL) -> ([Picture], String) {
        var pictures: [Picture] = []
        // The address ends at a space (a title follows it) or the closing bracket.
        let rest = text.replacing(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/) { match in
            if let url = URL(string: String(match.output.2), relativeTo: base)?.absoluteURL, url.scheme == "https" {
                pictures.append(Picture(url: url, alt: String(match.output.1)))
            }
            return ""
        }
        return (pictures, rest.trimmingCharacters(in: .whitespaces))
    }

    /// "the ==last shot== holds" → plain, marked, plain.
    public static func runs(_ text: String) -> [Run] {
        let parts = text.components(separatedBy: "==")
        // An odd mark out is a pair of equals signs, not half a highlight.
        guard parts.count > 1, parts.count % 2 == 1 else { return [Run(markdown: text, isMarked: false)] }
        return parts.enumerated().compactMap { $1.isEmpty ? nil : Run(markdown: $1, isMarked: $0 % 2 == 1) }
    }
}

/// When to say that a film has opened: nine in the morning, where the member is.
public enum ReleaseReminder {
    public static func fireDate(released: String?, now: Date = Date(), calendar: Calendar = .current) -> DateComponents? {
        guard let released, released.count == 10 else { return nil }
        let parts = released.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        let when = DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 9)
        guard let date = calendar.date(from: when), date > now else { return nil }
        return when
    }

    public static func identifier(_ slug: String) -> String { "release:\(slug)" }
}
