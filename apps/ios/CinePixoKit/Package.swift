// swift-tools-version: 6.0
import PackageDescription

// Everything the app knows and nothing it draws. It has no dependencies and no
// UIKit, so `swift test` runs it on a Mac, on Linux and on Windows.
let package = Package(
    name: "CinePixoKit",
    platforms: [.iOS(.v18), .macOS(.v15)],
    products: [.library(name: "CinePixoKit", targets: ["CinePixoKit"])],
    targets: [
        .target(name: "CinePixoKit"),
        .testTarget(name: "CinePixoKitTests", dependencies: ["CinePixoKit"], resources: [.copy("Fixtures")]),
    ]
)
