import AVKit
import CinePixoKit
import SwiftUI
import WebKit

/// A trailer or a whole film, full screen: our own file in the system's player,
/// or YouTube's in theirs.
struct VideoScreen: View {
    let video: Video
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ZStack(alignment: .topLeading) {
            Color.black.ignoresSafeArea()
            if let url = video.url {
                FilePlayer(url: url).ignoresSafeArea()
            } else if let key = video.youtube, key.wholeMatch(of: /[A-Za-z0-9_-]{6,20}/) != nil {
                YouTubePlayer(key: key)
            } else {
                ContentUnavailableView("This video can't be played", systemImage: "play.slash").frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            Button("Close", systemImage: "xmark") { dismiss() }
                .labelStyle(.iconOnly)
                .font(.headline)
                .frame(width: 44, height: 44)
                .background(.ultraThinMaterial, in: .circle)
                .foregroundStyle(.white)
                .padding()
        }
        .statusBarHidden()
    }
}

private struct FilePlayer: View {
    @State private var player: AVPlayer

    init(url: URL) { _player = State(initialValue: AVPlayer(url: url)) }

    var body: some View {
        VideoPlayer(player: player)
            .onAppear {
                // Playing a film is a choice; the silent switch is about ringing.
                try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
                player.play()
            }
            .onDisappear {
                player.pause()
                try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            }
    }
}

/// YouTube's own embedded player, which is the way its terms allow. It is loaded
/// only once somebody asks for the trailer, and keeps nothing afterwards.
private struct YouTubePlayer: UIViewRepresentable {
    let key: String

    func makeUIView(context: Context) -> WKWebView {
        let settings = WKWebViewConfiguration()
        settings.allowsInlineMediaPlayback = true
        settings.mediaTypesRequiringUserActionForPlayback = []
        settings.websiteDataStore = .nonPersistent()
        let view = WKWebView(frame: .zero, configuration: settings)
        view.isOpaque = false
        view.backgroundColor = .black
        view.scrollView.isScrollEnabled = false
        view.navigationDelegate = context.coordinator
        // YouTube refuses a player that does not say which site it is on.
        let page = """
        <!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="strict-origin-when-cross-origin">
        <style>html,body{margin:0;height:100%;background:#000}iframe{border:0;width:100%;height:100%}</style>
        <iframe src="https://www.youtube-nocookie.com/embed/\(key)?autoplay=1&playsinline=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>
        """
        view.loadHTMLString(page, baseURL: URL(string: "https://cinepixo.com"))
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) { view.loadHTMLString("", baseURL: nil) }

    func makeCoordinator() -> Coordinator { Coordinator() }

    /// A link inside the player opens outside it.
    final class Coordinator: NSObject, WKNavigationDelegate {
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard action.navigationType == .linkActivated, let url = action.request.url else { return .allow }
            await UIApplication.shared.open(url)
            return .cancel
        }
    }
}
