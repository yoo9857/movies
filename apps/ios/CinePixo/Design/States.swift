import CinePixoKit
import SwiftUI

/// Draws a `Resource` in every state it can be in, so that no screen forgets one:
/// waiting, failed with nothing to show, failed with something old, and fine.
struct ResourceView<Value: Codable & Sendable, Content: View, Waiting: View>: View {
    let resource: Resource<Value>
    @ViewBuilder var content: (Value) -> Content
    @ViewBuilder var waiting: Waiting

    var body: some View {
        Group {
            if let value = resource.value {
                content(value).safeAreaInset(edge: .top, spacing: 0) { StaleNotice(since: resource.staleSince) }
            } else if let error = resource.error, !resource.isLoading {
                Failure(error: error) { await resource.refresh() }
            } else {
                waiting
            }
        }
        .task { await resource.load() }
    }
}

/// Something went wrong and there is nothing else to show.
struct Failure: View {
    let error: APIError
    let retry: @MainActor () async -> Void
    @State private var isTrying = false

    private var symbol: String {
        switch error {
        case .offline: "wifi.slash"
        case .notFound: "film"
        case .signedOut: "person.crop.circle.badge.xmark"
        default: "exclamationmark.triangle"
        }
    }

    var body: some View {
        ContentUnavailableView {
            Label(error.title, systemImage: symbol).font(.display(.title2))
        } description: {
            Text(error.message)
        } actions: {
            if error != .notFound {
                Button {
                    isTrying = true
                    Task { await retry(); isTrying = false }
                } label: {
                    if isTrying { ProgressView() } else { Text("Try again") }
                }
                .buttonStyle(.bordered)
                .disabled(isTrying)
            }
        }
        .frame(maxHeight: .infinity)
    }
}

/// "Offline: from 20 minutes ago." What is on screen is real, and not new.
struct StaleNotice: View {
    let since: Date?

    var body: some View {
        if let since {
            HStack(spacing: 6) {
                Image(systemName: "clock.arrow.circlepath")
                Text("Couldn't refresh. From \(since, format: .relative(presentation: .named)).")
            }
            .font(.caption)
            .foregroundStyle(Theme.muted)
            .padding(.vertical, 7)
            .frame(maxWidth: .infinity)
            .background(.ultraThinMaterial)
            .accessibilityElement(children: .combine)
        }
    }
}

/// The shape of what is coming, breathing slowly. Still when motion is reduced.
struct Skeleton: View {
    var corner: CGFloat = 6
    @State private var isBright = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        RoundedRectangle(cornerRadius: corner)
            .fill(Theme.surface)
            .opacity(isBright ? 1 : 0.55)
            .onAppear {
                guard !reduceMotion else { return }
                withAnimation(.easeInOut(duration: 0.9).repeatForever()) { isBright = true }
            }
            .accessibilityHidden(true)
    }
}

/// A film's page before it arrives.
struct PageSkeleton: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(alignment: .bottom, spacing: 16) {
                Skeleton(corner: 8).frame(width: 116, height: 174)
                VStack(alignment: .leading, spacing: 10) {
                    Skeleton().frame(height: 26)
                    Skeleton().frame(width: 130, height: 14)
                }
            }
            .padding(.top, 60)
            ForEach(0..<6, id: \.self) { Skeleton().frame(height: 14).padding(.trailing, $0 == 5 ? 120 : 0) }
            Spacer()
        }
        .padding(.horizontal, Theme.margin)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading")
    }
}
