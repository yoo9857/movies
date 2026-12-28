import CinePixoKit
import SwiftUI

/// "This should not be here", and "I don't want to see this person": on everything
/// that somebody other than the reader wrote.
struct ModerationMenu: View {
    @Environment(AppModel.self) private var app
    let target: ReportTarget
    let id: String
    let author: Byline
    @State private var isReporting = false
    @State private var isBlocking = false

    var body: some View {
        if app.session.me?.username != author.username {
            Menu("More", systemImage: "ellipsis") {
                Button("Report", systemImage: "flag") { isReporting = true }
                Button("Block \(author.name)", systemImage: "hand.raised", role: .destructive) { app.router.signedIn(app.session) { isBlocking = true } }
            }
            .labelStyle(.iconOnly)
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(.rect)
            .sheet(isPresented: $isReporting) { ReportSheet(target: target, id: id, author: author) }
            .confirmationDialog("Block \(author.name)?", isPresented: $isBlocking, titleVisibility: .visible) {
                Button("Block", role: .destructive) { Task { await app.block(author) } }
            } message: { Text("You won't see their reviews or lines. They aren't told. You can undo it in your account.") }
        }
    }
}

struct ReportSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    let target: ReportTarget
    let id: String
    let author: Byline
    @State private var reason: ReportReason?
    @State private var note = ""
    @State private var isSending = false
    @State private var error: APIError?

    var body: some View {
        NavigationStack {
            Form {
                Section("What's wrong with it?") {
                    Picker("Reason", selection: $reason) { ForEach(ReportReason.allCases) { Text($0.label).tag(ReportReason?.some($0)) } }.pickerStyle(.inline).labelsHidden()
                }
                Section {
                    TextField("Anything we should know (optional)", text: $note, axis: .vertical).lineLimit(2...6)
                        .onChange(of: note) { _, new in if new.count > 500 { note = String(new.prefix(500)) } }
                } footer: { Text("An editor looks at every report within 24 hours. \(author.name) isn't told who sent it.") }
                if let error { Section { Text(error.message).foregroundStyle(Theme.warning) } }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("Report")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    if isSending { ProgressView() } else { Button("Send") { Task { await send() } }.disabled(reason == nil) }
                }
            }
        }
        .presentationDetents([.large])
    }

    private func send() async {
        guard let reason else { return }
        isSending = true
        defer { isSending = false }
        do {
            _ = try await app.client.send(.report(target, id, reason: reason, note: note))
            app.notice = "Thank you. We'll look at it today"
            dismiss()
        } catch { self.error = error }
    }
}
