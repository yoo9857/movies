#!/bin/bash
# Gets a Mac from a fresh checkout to an app that builds. Safe to run again.
set -euo pipefail
cd "$(dirname "$0")"

say() { printf '\n\033[1m%s\033[0m\n' "$1"; }
stop() { printf '\n\033[31m%s\033[0m\n' "$1" >&2; exit 1; }

[ "$(uname)" = Darwin ] || stop "This needs a Mac. On Windows or Linux only the logic tests run: cd CinePixoKit && swift test"
xcodebuild -version >/dev/null 2>&1 || stop "Install Xcode from the App Store, open it once, then: sudo xcode-select -s /Applications/Xcode.app"
major=$(xcodebuild -version | sed -n 's/^Xcode \([0-9]*\).*/\1/p')
[ "$major" -ge 16 ] || stop "Xcode 16 or later is needed. This Mac has $(xcodebuild -version | head -1)."
command -v brew >/dev/null || command -v xcodegen >/dev/null || stop "Install Homebrew from https://brew.sh, or XcodeGen by hand."
command -v xcodegen >/dev/null || { say "Installing XcodeGen"; brew install xcodegen; }

say "Logic tests"
(cd CinePixoKit && swift test)

say "Writing CinePixo.xcodeproj"
xcodegen generate

say "Building for the simulator"
xcodebuild build -project CinePixo.xcodeproj -scheme CinePixo -destination "generic/platform=iOS Simulator" CODE_SIGNING_ALLOWED=NO -quiet

say "Ready. Open it with: open $(pwd)/CinePixo.xcodeproj"
