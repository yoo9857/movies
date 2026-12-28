import SwiftUI

/// The house look, the same as the site's (`globals.css`): a dark room, projector
/// gold, hairlines instead of boxes, headlines in a serif.
enum Theme {
    static let background = Color(hex: 0x0B0B0F)
    static let surface = Color(hex: 0x14141B)
    static let raised = Color(hex: 0x1C1C26)
    static let ink = Color(hex: 0xECEBE8)
    static let muted = Color(hex: 0x9B99A3)
    static let accent = Color(hex: 0xE8B34B)
    static let line = Color(hex: 0x26262F)
    static let warning = Color(hex: 0xC96F6F)

    static let margin: CGFloat = 20
    /// Wide enough for a phone, and no wider than reads well on an iPad.
    static let readable: CGFloat = 680
}

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }
}

extension Font {
    /// Headlines. Built on text styles, so they grow with the reader's setting.
    static func display(_ style: Font.TextStyle, _ weight: Font.Weight = .semibold) -> Font { .system(style, design: .serif, weight: weight) }
}

extension View {
    func screenBackground() -> some View {
        frame(maxWidth: .infinity, maxHeight: .infinity).background(Theme.background.ignoresSafeArea())
    }

    /// Small capitals over a section or beside a name.
    func eyebrow(_ color: Color = Theme.muted) -> some View {
        font(.caption2.weight(.semibold)).tracking(1.2).textCase(.uppercase).foregroundStyle(color)
    }
}

/// Words that can be pressed. They look as small as they read, and are as big to a
/// thumb as anything else: 44 points, the least Apple asks for.
struct WordsStyle: ButtonStyle {
    var color = Theme.accent

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(color)
            .opacity(configuration.isPressed ? 0.5 : 1)
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(.rect)
    }
}

extension ButtonStyle where Self == WordsStyle {
    static var words: WordsStyle { WordsStyle() }
}

/// A hairline: how this app says "next".
struct Rule: View {
    var body: some View { Rectangle().fill(Theme.line).frame(height: 1).accessibilityHidden(true) }
}

/// A section's name, with the three holes of the reel in the logo.
struct SectionHead<Trailing: View>: View {
    let title: String
    @ViewBuilder var trailing: Trailing

    init(_ title: String, @ViewBuilder trailing: () -> Trailing = { EmptyView() }) {
        self.title = title
        self.trailing = trailing()
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            HStack(spacing: 3) {
                ForEach(0..<3, id: \.self) { Circle().fill(Theme.accent.opacity(1 - Double($0) * 0.3)).frame(width: 5, height: 5) }
            }
            .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 5 }
            .accessibilityHidden(true)
            Text(title).font(.display(.title3)).foregroundStyle(Theme.ink).accessibilityAddTraits(.isHeader)
            Spacer(minLength: 8)
            trailing
        }
    }
}

/// Lays chips out in lines, as words are.
struct Flow: Layout {
    var spacing: CGFloat = 8
    /// Between lines. The same as between chips unless said otherwise.
    var lineSpacing: CGFloat?

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = arrange(subviews, width: proposal.width ?? .infinity)
        return CGSize(width: proposal.width ?? rows.map(\.width).max() ?? 0, height: rows.last.map { $0.y + $0.height } ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for row in arrange(subviews, width: bounds.width) {
            for (index, x) in row.items {
                subviews[index].place(at: CGPoint(x: bounds.minX + x, y: bounds.minY + row.y), proposal: ProposedViewSize(width: bounds.width, height: nil))
            }
        }
    }

    private struct Row { var y: CGFloat; var height: CGFloat = 0; var width: CGFloat = 0; var items: [(Int, CGFloat)] = [] }

    private func arrange(_ subviews: Subviews, width: CGFloat) -> [Row] {
        var rows = [Row(y: 0)]
        for index in subviews.indices {
            let size = subviews[index].sizeThatFits(ProposedViewSize(width: width, height: nil))
            var row = rows[rows.count - 1]
            if !row.items.isEmpty, row.width + spacing + size.width > width {
                rows.append(Row(y: row.y + row.height + (lineSpacing ?? spacing)))
                row = rows[rows.count - 1]
            }
            let x = row.items.isEmpty ? 0 : row.width + spacing
            row.items.append((index, x))
            row.width = x + size.width
            row.height = max(row.height, size.height)
            rows[rows.count - 1] = row
        }
        return rows
    }
}
