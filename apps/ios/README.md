# CinePixo for iOS

SwiftUI, Swift 6 with complete concurrency checking, iOS 18 and later, no
third-party code. The app talks to `/api/v1/app/*` on the site.

```
apps/ios
├── project.yml        the Xcode project, as text (XcodeGen writes the .xcodeproj)
├── CinePixoKit/       everything the app knows: models, network, cache, sync, rules
│   └── Tests/         runs on a Mac, on Linux and on Windows
├── CinePixo/          everything it draws
│   ├── App/           start-up, tabs, links, reminders, connection
│   ├── Design/        colours, type, pictures, stars, the four states of a screen
│   └── Features/      one folder per screen
└── CinePixoUITests/   walks through every screen and keeps a picture of each
```

## Run it

```sh
brew install xcodegen
cd apps/ios && xcodegen generate && open CinePixo.xcodeproj
```

Or `bash setup.sh`, which checks the Mac, runs the logic tests, writes the project and
builds it for a simulator.

Pick a simulator and press Run. To run on a phone, or against a server on this Mac,
copy `Config/Local.example.xcconfig` to `Config/Local.xcconfig` and edit it.

The launch argument `-fixtures` answers every request from
`CinePixoKit/Tests/CinePixoKitTests/Fixtures/server.json`, which was recorded from
the server. UI tests use it; Release builds do not contain it.

## Test it

```sh
cd apps/ios/CinePixoKit && swift test          # logic, a few seconds, any platform
```

Screens are built and walked through by `.github/workflows/ios.yml` on every change
here. Its `screens` artifact holds a picture of each one, and the logs.

## Rules worth knowing before changing something

- **An installed app cannot be fixed from here.** A field in `lib/app-shapes.ts` may
  be added, never renamed or removed. `Lossy` lists drop a row they cannot read
  rather than the whole screen. When there is no other way, raise `IOS_MINIMUM_BUILD`
  on the server and every older build asks for an update.
- **A screen never invents its own error handling.** `Resource` loads, caches and
  retries; `ResourceView` draws waiting, failed, old and fine. Reading is tried
  three times, writing once.
- **A score is safe before it is sent.** `RecordStore` shows it, writes it to disk
  and sends it when it can. Changes say what a field should be, so sending one twice
  is harmless. A change the server refuses is put back, with the reason.
- **Being offline is not being signed out.** Only a 401 ends a session.
- **A house voice is labelled wherever its name is printed** (`BylineLabel`), and
  every credit and licence the server sends is shown (`SourceLine`).
- **Everything somebody else wrote has a `ModerationMenu`.** App Review looks for
  report, block and account deletion (guidelines 1.2 and 5.1.1(v)). Reports land in
  `/admin/reports`, and the app promises an answer within 24 hours.

## Release

1. An Apple Developer Program membership, an app record for `com.cinepixo.app`, and the
   team in `Config/Signing.xcconfig` (copy the example beside it).
2. On the server: `APPLE_APP_ID=<team>.com.cinepixo.app`, so that links open in the app.
3. Raise `CURRENT_PROJECT_VERSION` in `project.yml`, then Product → Archive → Distribute.
4. App Store Connect → App Privacy: email address, user ID and other user content,
   linked to the person, for app functionality, not for tracking. It must match
   `Resources/PrivacyInfo.xcprivacy`.
5. Give App Review an account that has a few films recorded, and say in the notes
   that reports and blocks are under "…" beside each review and line.
