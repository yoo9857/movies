import CinePixoKit
import SwiftUI

/// What the member has seen. Works without a connection: it is their list, and it is on their phone.
struct MyFilmsView: View {
    enum Order: String, CaseIterable, Identifiable {
        case recent = "Recently changed", watched = "Day watched", score = "Your score", title = "Title"
        var id: Self { self }
    }

    @Environment(AppModel.self) private var app
    @AppStorage("myFilmsOrder") private var order = Order.recent
    @State private var editing: FilmCard?

    private var list: [FilmRecord] {
        let all = app.records.list
        return switch order {
        case .recent: all
        case .watched: all.sorted { ($0.record.watchedOn ?? "") > ($1.record.watchedOn ?? "") }
        case .score: all.sorted { ($0.record.rating ?? -1) > ($1.record.rating ?? -1) }
        case .title: all.sorted { $0.film.title.localizedStandardCompare($1.film.title) == .orderedAscending }
        }
    }

    var body: some View {
        Group {
            if !app.session.isSignedIn {
                ContentUnavailableView {
                    Label("Remember what you've seen", systemImage: "star").font(.display(.title2))
                } description: {
                    Text("One press on a star keeps a film here, with a line about it if you like. It works offline too.")
                } actions: {
                    Button("Sign in or join") { app.router.isSigningIn = true }.buttonStyle(.borderedProminent).foregroundStyle(Theme.background)
                }
            } else if app.records.records.isEmpty {
                if app.records.isLoading || !app.records.hasLoaded { ProgressView() } else if let error = app.records.error {
                    Failure(error: error) { await app.records.load() }
                } else {
                    ContentUnavailableView {
                        Label("Nothing yet", systemImage: "star").font(.display(.title2))
                    } description: { Text("Find a film you've seen and press a star.") } actions: {
                        Button("Find a film") { app.router.tab = .search }.buttonStyle(.bordered)
                    }
                }
            } else {
                films
            }
        }
        .navigationTitle("My films")
        .toolbar {
            if !app.records.records.isEmpty {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu("Order", systemImage: "arrow.up.arrow.down") { Picker("Order", selection: $order) { ForEach(Order.allCases) { Text($0.rawValue).tag($0) } } }
                }
            }
            ToolbarItem(placement: .topBarTrailing) { AccountButton() }
        }
        .sheet(item: $editing) { RecordEditor(film: $0) }
    }

    private var films: some View {
        List {
            Section {
                ForEach(list) { entry in
                    VStack(alignment: .leading, spacing: 0) {
                        FilmRow(film: entry.film) {
                            VStack(alignment: .trailing, spacing: 5) {
                                if let rating = entry.record.rating { Score(rating: rating) }
                                if !entry.record.isPublic { Image(systemName: "lock.fill").font(.caption2).foregroundStyle(Theme.muted).accessibilityLabel("Only you") }
                                if app.records.waiting.contains(entry.id) { Image(systemName: "arrow.triangle.2.circlepath").font(.caption2).foregroundStyle(Theme.muted).accessibilityLabel("Waiting to be sent") }
                            }
                        }
                        if let note = entry.record.note { Text(note).font(.system(.subheadline, design: .serif)).foregroundStyle(Theme.ink.opacity(0.85)).padding(.bottom, 10) }
                    }
                    .swipeActions(edge: .trailing) {
                        Button("Remove", systemImage: "trash", role: .destructive) { withAnimation { app.records.remove(entry.id) } }
                        Button("Edit", systemImage: "square.and.pencil") { editing = entry.film }.tint(Theme.raised)
                    }
                    .listRowBackground(Color.clear)
                    .listRowSeparatorTint(Theme.line)
                    .listRowInsets(EdgeInsets(top: 0, leading: Theme.margin, bottom: 0, trailing: Theme.margin))
                }
            } header: {
                Text(summary).font(.footnote).foregroundStyle(Theme.muted).textCase(nil)
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .refreshable { await app.records.load() }
    }

    private var summary: String {
        let ratings = app.records.records.values.compactMap(\.record.rating)
        let films = Wording.count(app.records.records.count, "film")
        return ratings.isEmpty ? films : "\(films) · \(Stars.text(ratings.reduce(0, +) / Double(ratings.count))) on average"
    }
}

/// The score, the line, the day, and who sees it.
struct RecordEditor: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    let film: FilmCard

    @State private var rating: Double?
    @State private var note = ""
    @State private var hasDay = false
    @State private var day = Date()
    @State private var isPublic = true
    @State private var isRemoving = false
    @State private var original: Record?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    VStack(alignment: .leading, spacing: 14) {
                        Text(film.title).font(.display(.title3)).foregroundStyle(Theme.ink)
                        HStack {
                            StarPicker(rating: rating, size: 36) { rating = $0 }
                            Spacer()
                            if rating != nil { Button("Clear") { rating = nil }.font(.footnote).buttonStyle(.borderless) }
                        }
                    }
                    .padding(.vertical, 6)
                }
                Section {
                    TextField("A line about it", text: $note, axis: .vertical).lineLimit(2...5)
                        .onChange(of: note) { _, new in if new.count > SignUpRules.noteLimit { note = String(new.prefix(SignUpRules.noteLimit)) } }
                } footer: { Text("\(SignUpRules.noteLimit - note.count) characters left. No links.").monospacedDigit() }
                Section {
                    Toggle("I remember the day", isOn: $hasDay.animation())
                    if hasDay { DatePicker("Watched", selection: $day, in: ...Date(), displayedComponents: .date) }
                } footer: { Text("Only you ever see the day.") }
                Section {
                    Toggle("Show on the film's page", isOn: $isPublic)
                } footer: { Text(isPublic ? "Your score and line appear with your name." : "Only you can see this.") }
                if original != nil {
                    Section { Button("Remove from my films", role: .destructive) { isRemoving = true } }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("Your record")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Save", action: save).disabled(edit == RecordEdit()) }
            }
            .confirmationDialog("Remove \(film.title)?", isPresented: $isRemoving, titleVisibility: .visible) {
                Button("Remove", role: .destructive) {
                    app.records.remove(film.id)
                    dismiss()
                }
            } message: { Text("Your score and line go with it.") }
        }
        .onAppear(perform: fill)
        .interactiveDismissDisabled(edit != RecordEdit())
    }

    private func fill() {
        original = app.records.record(for: film.id)
        guard let original else { return }
        rating = original.rating
        note = original.note ?? ""
        isPublic = original.isPublic
        if let watched = original.watchedOn, let date = Self.localDay(watched) { (hasDay, day) = (true, date) }
    }

    /// The day as the calendar on this phone has it, not midnight in Greenwich.
    private static func localDay(_ iso: String) -> Date? {
        let parts = iso.split(separator: "-").compactMap { Int($0) }
        return parts.count == 3 ? Calendar.current.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12)) : nil
    }

    /// Only what has changed, so that a phone that was offline does not put an old line back.
    private var edit: RecordEdit {
        let line = note.trimmingCharacters(in: .whitespacesAndNewlines)
        let words = line.isEmpty ? nil : line
        let watched = hasDay ? Wording.today(day) : nil
        return RecordEdit(
            rating: rating == original?.rating ? nil : .some(rating),
            note: words == original?.note ? nil : .some(words),
            watchedOn: watched == original?.watchedOn ? nil : .some(watched),
            isPublic: isPublic == (original?.isPublic ?? true) ? nil : isPublic
        )
    }

    private func save() {
        app.records.edit(film, edit)
        dismiss()
    }
}
