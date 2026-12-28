import CinePixoKit
import SwiftUI

/// A score as it is printed: a star and a number.
struct Score: View {
    let rating: Double
    var font: Font = .footnote.weight(.semibold)

    var body: some View {
        HStack(spacing: 3) {
            Image(systemName: "star.fill").imageScale(.small)
            Text(Stars.text(rating)).monospacedDigit()
        }
        .font(font)
        .foregroundStyle(Theme.accent)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Stars.spoken(rating))
    }
}

/// Five stars to press or slide across, half a star at a time.
///
/// A press and a slide are separate gestures. One that began at a touch would also
/// catch a thumb on its way down the page, and leave a score nobody meant to give.
struct StarPicker: View {
    let rating: Double?
    var size: CGFloat = 40
    let choose: (Double) -> Void

    @State private var live: Double?
    @State private var width: CGFloat = 0
    @ScaledMetric private var scale: CGFloat = 1
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var shown: Double { live ?? rating ?? 0 }

    var body: some View {
        HStack(spacing: 6) {
            ForEach(1...5, id: \.self) { star in
                Image(systemName: symbol(star))
                    .resizable()
                    .scaledToFit()
                    .frame(width: size * min(scale, 1.3), height: size * min(scale, 1.3))
                    .foregroundStyle(shown >= Double(star * 2 - 1) ? Theme.accent : Theme.muted.opacity(0.45))
                    .scaleEffect(!reduceMotion && live != nil && Int((shown / 2).rounded(.up)) == star ? 1.14 : 1)
            }
        }
        .animation(.snappy(duration: 0.16), value: shown)
        .contentShape(.rect)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        .onTapGesture(coordinateSpace: .local) { choose(Stars.rating(at: $0.x, width: width)) }
        // Beside the page's own scrolling, not instead of it.
        .simultaneousGesture(
            DragGesture(minimumDistance: 10)
                .onChanged { drag in
                    // Once it has begun sideways it stays a score, however the thumb wanders.
                    guard live != nil || abs(drag.translation.width) > abs(drag.translation.height) else { return }
                    live = Stars.rating(at: drag.location.x, width: width)
                }
                .onEnded { _ in
                    if let live { choose(live) }
                    live = nil
                }
        )
        .sensoryFeedback(.selection, trigger: live) { _, new in new != nil }
        .sensoryFeedback(.impact(weight: .medium), trigger: rating)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Your score")
        .accessibilityValue(rating.map(Stars.spoken) ?? "Not scored")
        .accessibilityHint("Swipe up or down to change it by half a star")
        .accessibilityAdjustableAction { direction in
            let now = rating ?? 5
            choose(min(10, max(1, direction == .increment ? now + 1 : now - 1)))
        }
        .accessibilityIdentifier("star-picker")
    }

    private func symbol(_ star: Int) -> String {
        if shown >= Double(star * 2) { return "star.fill" }
        return shown >= Double(star * 2 - 1) ? "star.leadinghalf.filled" : "star"
    }
}
