#if canImport(Security)
import Foundation
import Security

/// The session token, in the keychain: encrypted, out of backups to other devices,
/// and readable only after the phone has been unlocked once.
public struct Keychain: TokenStore {
    private let account: String

    public init(account: String) { self.account = account }

    private var item: [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: "com.cinepixo.app.session", kSecAttrAccount: account]
    }

    public func read() -> String? {
        var query = item
        query[kSecReturnData] = true
        query[kSecMatchLimit] = kSecMatchLimitOne
        var found: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    public func write(_ token: String?) {
        SecItemDelete(item as CFDictionary)
        guard let token else { return }
        var new = item
        new[kSecValueData] = Data(token.utf8)
        new[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(new as CFDictionary, nil)
    }
}
#endif
