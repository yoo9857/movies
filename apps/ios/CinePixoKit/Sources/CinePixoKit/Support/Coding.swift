import Foundation

/// A list that drops the rows it cannot read. One film with a field this build
/// does not expect should cost that film, not the screen it is on.
@propertyWrapper
public struct Lossy<Element: Codable & Sendable>: Codable, Sendable {
    public var wrappedValue: [Element]

    public init(wrappedValue: [Element]) { self.wrappedValue = wrappedValue }

    private struct Anything: Decodable {}

    public init(from decoder: any Decoder) throws {
        var list = try decoder.unkeyedContainer()
        var rows: [Element] = []
        while !list.isAtEnd {
            let before = list.currentIndex
            if let row = try? list.decode(Element.self) { rows.append(row) }
            // A failed decode does not move on by itself.
            if list.currentIndex == before { _ = try list.decode(Anything.self) }
        }
        wrappedValue = rows
    }

    public func encode(to encoder: any Encoder) throws { try wrappedValue.encode(to: encoder) }
}

extension Lossy: Equatable where Element: Equatable {}
extension Lossy: Hashable where Element: Hashable {}

extension KeyedDecodingContainer {
    /// A list an older cache or server never had is an empty one.
    public func decode<E>(_ type: Lossy<E>.Type, forKey key: Key) throws -> Lossy<E> {
        try decodeIfPresent(type, forKey: key) ?? Lossy(wrappedValue: [])
    }
}

public enum Wire {
    public static func decoder() -> JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let text = try decoder.singleValueContainer().decode(String.self)
            guard let date = date(text) else {
                throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Not a date: \(text)"))
            }
            return date
        }
        return decoder
    }

    public static func encoder() -> JSONEncoder {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .custom { date, encoder in
            var box = encoder.singleValueContainer()
            try box.encode(date.formatted(.iso8601(includingFractionalSeconds: true)))
        }
        return encoder
    }

    /// "2026-12-28T01:55:19.281Z", with or without the fraction.
    public static func date(_ text: String) -> Date? {
        (try? Date(text, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
            ?? (try? Date(text, strategy: Date.ISO8601FormatStyle()))
    }
}

extension FormatStyle where Self == Date.ISO8601FormatStyle {
    static func iso8601(includingFractionalSeconds: Bool) -> Self { .init(includingFractionalSeconds: includingFractionalSeconds) }
}
