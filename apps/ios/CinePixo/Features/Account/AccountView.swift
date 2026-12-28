import CinePixoKit
import SwiftUI

/// The way in to an account, or to one.
struct AccountButton: View {
    @Environment(AppModel.self) private var app
    @State private var isOpen = false
    @State private var wantsSignIn = false

    var body: some View {
        Button { isOpen = true } label: {
            if let me = app.session.me { Portrait(name: me.name, url: me.avatar, size: 30) } else { Image(systemName: "person.crop.circle") }
        }
        .accessibilityLabel("Account")
        .accessibilityIdentifier("account")
        .sheet(isPresented: $isOpen) {
            // One sheet has to be gone before the next can come up.
            if wantsSignIn { app.router.isSigningIn = true }
            wantsSignIn = false
        } content: { AccountView { wantsSignIn = true } }
    }
}

struct AccountView: View {
    let signIn: () -> Void
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var isSigningOut = false

    var body: some View {
        NavigationStack {
            List {
                if let me = app.session.me { member(me) } else if app.session.isSignedIn {
                    Section { ProgressView() }
                } else {
                    Section {
                        Button("Sign in or join") {
                            signIn()
                            dismiss()
                        }
                    } footer: { Text("Reading needs no account. Keeping what you've seen does.") }
                }
                Section("CinePixo") {
                    Link("How reviews are written", destination: app.config?.editorialUrl ?? URL(string: "https://cinepixo.com/editorial")!)
                    Link("Terms", destination: app.config?.termsUrl ?? URL(string: "https://cinepixo.com/terms")!)
                    Link("Privacy", destination: app.config?.privacyUrl ?? URL(string: "https://cinepixo.com/privacy")!)
                    if let address = app.config?.supportEmail, let mail = URL(string: "mailto:\(address)") { Link("Write to us", destination: mail) }
                }
                Section {} footer: {
                    Text("Film facts come from Wikidata (CC0) and synopses from Wikipedia (CC BY-SA). Posters belong to their rights holders and are shown to identify the film.\n\nVersion \(AppModel.version) (\(AppModel.build))")
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("Account")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .confirmationDialog("Sign out?", isPresented: $isSigningOut, titleVisibility: .visible) {
                Button("Sign out", role: .destructive) {
                    dismiss()
                    Task { await app.session.signOut() }
                }
            } message: {
                if !app.records.waiting.isEmpty { Text("\(Wording.count(app.records.waiting.count, "change")) not sent yet will be lost.") }
            }
        }
        .task { await app.session.refresh() }
    }

    @ViewBuilder
    private func member(_ me: Me) -> some View {
        Section {
            HStack(spacing: 16) {
                Portrait(name: me.name, url: me.avatar, size: 62)
                VStack(alignment: .leading, spacing: 3) {
                    Text(me.name).font(.display(.title3)).foregroundStyle(Theme.ink)
                    Text("@\(me.username)").font(.subheadline).foregroundStyle(Theme.muted)
                    Text(me.email).font(.footnote).foregroundStyle(Theme.muted).privacySensitive()
                }
            }
            .padding(.vertical, 6)
            .accessibilityElement(children: .combine)
        }
        Section {
            NavigationLink("Name and biography") { ProfileEditor(me: me) }
            NavigationLink("Blocked members") { BlockedView() }
        }
        Section {
            Button("Sign out") { isSigningOut = true }
            NavigationLink { DeleteAccountView() } label: { Text("Delete account").foregroundStyle(Theme.warning) }
        }
    }
}

private struct ProfileEditor: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var bio: String
    @State private var error: APIError?
    @State private var isSaving = false

    init(me: Me) {
        _name = State(initialValue: me.name)
        _bio = State(initialValue: me.bio ?? "")
    }

    var body: some View {
        Form {
            Section("Name") { TextField("Name", text: $name).textContentType(.name).onChange(of: name) { _, new in name = String(new.prefix(50)) } }
            Section {
                TextField("What you watch, what you look for", text: $bio, axis: .vertical).lineLimit(3...8).onChange(of: bio) { _, new in bio = String(new.prefix(600)) }
            } header: { Text("Biography") } footer: { Text("Both are public, beside what you write.") }
            if let error { Section { Text(error.message).foregroundStyle(Theme.warning) } }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.background)
        .navigationTitle("Profile")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("Save") {
                    isSaving = true
                    Task {
                        defer { isSaving = false }
                        do {
                            try await app.session.updateProfile(name: name, bio: bio)
                            dismiss()
                        } catch { self.error = APIError(error) }
                    }
                }
                .disabled(isSaving)
            }
        }
    }
}

private struct BlockedView: View {
    @Environment(AppModel.self) private var app
    @State private var blocks: Resource<BlockList>?

    var body: some View {
        Group {
            if let blocks {
                ResourceView(resource: blocks) { list in
                    if list.members.isEmpty {
                        ContentUnavailableView("Nobody", systemImage: "hand.raised", description: Text("Members you block are listed here."))
                    } else {
                        List(list.members) { member in
                            HStack {
                                VStack(alignment: .leading) {
                                    Text(member.name)
                                    Text("@\(member.username)").font(.footnote).foregroundStyle(Theme.muted)
                                }
                                Spacer()
                                Button("Unblock") {
                                    Task {
                                        do {
                                            try await app.unblock(member.username)
                                            await blocks.refresh()
                                        } catch { app.notice = APIError(error).message }
                                    }
                                }
                                .buttonStyle(.bordered)
                            }
                        }
                        .scrollContentBackground(.hidden)
                    }
                } waiting: { ProgressView() }
            }
        }
        .screenBackground()
        .navigationTitle("Blocked members")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { if blocks == nil { blocks = Resource(.blocks, client: app.client, shelf: app.shelf) } }
    }
}

/// Closing an account, in the app, at once: what App Review asks for and what is owed anyway.
private struct DeleteAccountView: View {
    @Environment(AppModel.self) private var app
    @State private var password = ""
    @State private var error: APIError?
    @State private var isAsking = false
    @State private var isDeleting = false

    var body: some View {
        Form {
            Section {
                Text("This deletes your films, scores, reviews, votes and profile at once, here and on the website. It cannot be undone, and there is no copy to restore from.").foregroundStyle(Theme.ink)
            }
            Section {
                SecureField("Your password", text: $password).textContentType(.password)
            } footer: { if let error { Text(error.message).foregroundStyle(Theme.warning) } }
            Section {
                Button(role: .destructive) { isAsking = true } label: { if isDeleting { ProgressView() } else { Text("Delete my account") } }
                    .disabled(password.isEmpty || isDeleting)
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.background)
        .navigationTitle("Delete account")
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog("Delete your account for good?", isPresented: $isAsking, titleVisibility: .visible) {
            Button("Delete everything", role: .destructive) {
                isDeleting = true
                error = nil
                Task {
                    defer { isDeleting = false }
                    do {
                        try await app.session.deleteAccount(password: password)
                        app.notice = "Your account is gone"
                    } catch { self.error = APIError(error) }
                }
            }
        }
    }
}
