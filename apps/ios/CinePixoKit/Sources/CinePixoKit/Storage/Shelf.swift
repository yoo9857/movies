import Foundation

/// Answers kept on disk, so a screen opens on what it showed last time and the app
/// still reads on a train. The system may empty it whenever it needs the room.
public actor Shelf {
    private let folder: URL
    private let limit: Int

    public init(folder: URL, limit: Int = 400) {
        self.folder = folder
        self.limit = limit
    }

    public struct Kept: Sendable {
        public let data: Data
        public let savedAt: Date
    }

    public func read(_ key: String) -> Kept? {
        let file = url(for: key)
        guard let data = try? Data(contentsOf: file),
              let savedAt = try? FileManager.default.attributesOfItem(atPath: file.path)[.modificationDate] as? Date
        else { return nil }
        return Kept(data: data, savedAt: savedAt)
    }

    public func write(_ data: Data, for key: String) {
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        // Atomic: an app closed half way through leaves the old answer, not half of the new one.
        try? data.write(to: url(for: key), options: .atomic)
    }

    public func remove(_ key: String) { try? FileManager.default.removeItem(at: url(for: key)) }

    /// Somebody signed out, or in: what is here was for somebody else.
    public func empty() { try? FileManager.default.removeItem(at: folder) }

    /// Drops the oldest past `limit`. Asked once, when the app goes to the background.
    public func tidy() {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.contentModificationDateKey])) ?? []
        guard files.count > limit else { return }
        let dated = files.map { ($0, (try? $0.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate ?? .distantPast) }
        for (file, _) in dated.sorted(by: { $0.1 > $1.1 }).dropFirst(limit) { try? FileManager.default.removeItem(at: file) }
    }

    private func url(for key: String) -> URL { folder.appendingPathComponent(Self.name(for: key)) }

    /// FNV-1a, twice from different starts. A file name has to be short and safe, not secret.
    static func name(for key: String) -> String {
        func hash(_ seed: UInt64) -> UInt64 { key.utf8.reduce(seed) { ($0 ^ UInt64($1)) &* 0x100_0000_01B3 } }
        return String(hash(0xCBF2_9CE4_8422_2325), radix: 16) + String(hash(0x9E37_79B9_7F4A_7C15), radix: 16) + ".json"
    }
}

/// One small file that must not be lost: the member's records and unsent changes.
public actor Document<Value: Codable & Sendable> {
    private let file: URL

    public init(file: URL) { self.file = file }

    public func load() -> Value? {
        guard let data = try? Data(contentsOf: file) else { return nil }
        return try? Wire.decoder().decode(Value.self, from: data)
    }

    public func save(_ value: Value?) throws {
        guard let value else {
            if FileManager.default.fileExists(atPath: file.path) { try FileManager.default.removeItem(at: file) }
            return
        }
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Wire.encoder().encode(value).write(to: file, options: .atomic)
    }
}
