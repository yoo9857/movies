import CinePixoKit
import SwiftUI

struct SignInView: View {
    enum Mode: String, CaseIterable { case signIn = "Sign in", join = "Join" }
    private enum Field { case email, username, password }

    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var mode = Mode.signIn
    @State private var email = ""
    @State private var username = ""
    @State private var password = ""
    @State private var error: APIError?
    @State private var isWorking = false
    /// Mistakes are pointed out once somebody has tried, not while they type.
    @State private var hasTried = false
    @FocusState private var focus: Field?

    private var problems: [Field: String] {
        var found: [Field: String] = [:]
        found[.email] = SignUpRules.email(email.trimmingCharacters(in: .whitespaces))
        if mode == .join {
            found[.username] = SignUpRules.username(username)
            found[.password] = SignUpRules.password(password)
        } else if password.isEmpty { found[.password] = "Your password" }
        return found
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    Text(mode == .signIn ? "Welcome back" : "Keep what you've seen").font(.display(.largeTitle, .bold)).foregroundStyle(Theme.ink)
                    Picker("", selection: $mode) { ForEach(Mode.allCases, id: \.self) { Text($0.rawValue).tag($0) } }.pickerStyle(.segmented).labelsHidden()

                    field("Email", .email) {
                        TextField("you@example.com", text: $email).textContentType(.username).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.next)
                    }
                    if mode == .join {
                        field("Username", .username, hint: "Shown beside what you write. Lowercase letters, numbers and _.") {
                            TextField("sam_9", text: $username).textContentType(.nickname).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.next)
                                .onChange(of: username) { _, new in username = String(new.lowercased().prefix(30)) }
                        }
                    }
                    field("Password", .password, hint: mode == .join ? "At least 12 characters. Your phone can make one for you." : nil) {
                        SecureField("", text: $password).textContentType(mode == .join ? .newPassword : .password).submitLabel(.go).accessibilityLabel("Password")
                    }

                    if let error { Label(error.message, systemImage: "exclamationmark.circle").font(.subheadline).foregroundStyle(Theme.warning) }

                    Button(action: submit) {
                        ZStack {
                            Text(mode.rawValue).opacity(isWorking ? 0 : 1)
                            if isWorking { ProgressView().tint(Theme.background) }
                        }
                        .font(.headline)
                        .frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .buttonStyle(.borderedProminent)
                    .foregroundStyle(Theme.background)
                    .disabled(isWorking)
                    .accessibilityIdentifier("submit")

                    if mode == .join {
                        Text("By joining you agree to the [terms](https://cinepixo.com/terms), which have no tolerance for abuse, and the [privacy policy](https://cinepixo.com/privacy).").font(.footnote).foregroundStyle(Theme.muted)
                    }
                }
                .padding(24)
                .frame(maxWidth: 480)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .screenBackground()
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Not now") { dismiss() } } }
        }
        .onSubmit {
            switch focus {
            case .email: focus = mode == .join ? .username : .password
            case .username: focus = .password
            default: submit()
            }
        }
        .onChange(of: mode) { (error, hasTried) = (nil, false) }
        .interactiveDismissDisabled(isWorking)
    }

    private func field(_ name: String, _ which: Field, hint: String? = nil, @ViewBuilder input: () -> some View) -> some View {
        let problem = hasTried ? problems[which] : nil
        return VStack(alignment: .leading, spacing: 7) {
            Text(name).font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink)
            input()
                .focused($focus, equals: which)
                .padding(.horizontal, 14)
                .frame(minHeight: 50)
                .background(Theme.surface, in: .rect(cornerRadius: 10))
                .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(problem != nil ? Theme.warning : focus == which ? Theme.accent : Theme.line) }
            if let line = problem ?? hint { Text(line).font(.footnote).foregroundStyle(problem == nil ? Theme.muted : Theme.warning) }
        }
    }

    private func submit() {
        hasTried = true
        for field in [Field.email, .username, .password] where problems[field] != nil {
            focus = field
            return
        }
        focus = nil
        error = nil
        isWorking = true
        Task {
            defer { isWorking = false }
            do {
                switch mode {
                case .signIn: try await app.session.signIn(email: email, password: password)
                case .join: try await app.session.register(email: email, username: username, password: password)
                }
                app.router.didSignIn()
            } catch { self.error = APIError(error) }
        }
    }
}
