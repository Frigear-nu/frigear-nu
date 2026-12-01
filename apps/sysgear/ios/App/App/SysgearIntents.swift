import AppIntents
import CryptoKit
import Foundation
import Security

// Sysgear's actions in the Shortcuts app (App Intents, iOS 16+). iOS lets no app send or read texts on its own, so the
// two personal automations still do that, but they only pick these actions: no URLs, headers or JSON to type in, and
// the device token never leaves the app. The actions run in the background (the app does not open) and read the
// server and token from the Keychain item the app writes on pairing (`SysgearSms.setShortcutAccess`).

/// The pairing the actions use: written by the app (`setShortcutAccess`) when it pairs or starts, removed when it
/// forgets the pairing. Keychain, this device only, readable after the first unlock so a locked phone still reports.
struct ShortcutAccess: Codable {
    var server: String
    var token: String
    /// The phone's receive number, when the server knows it: the `to` of the texts the phone reports.
    var number: String?

    private static let service = "nu.frigear.sysgear.shortcuts"
    private static let account = "device"

    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
    }

    static func load() -> ShortcutAccess? {
        var request = query
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard SecItemCopyMatching(request as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
        return try? JSONDecoder().decode(ShortcutAccess.self, from: data)
    }

    func save() throws {
        let data = try JSONEncoder().encode(self)
        ShortcutAccess.clear()
        var item = ShortcutAccess.query
        item[kSecValueData as String] = data
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(item as CFDictionary, nil)
        guard status == errSecSuccess else { throw NSError(domain: NSOSStatusErrorDomain, code: Int(status)) }
    }

    static func clear() {
        SecItemDelete(query as CFDictionary)
    }
}

@available(iOS 16.0, *)
enum SysgearIntentError: Error, CustomLocalizedStringResourceConvertible {
    case notPaired
    case revoked
    case server(Int)

    var localizedStringResource: LocalizedStringResource {
        switch self {
        case .notPaired: return "This phone is not paired. Open Sysgear and pair it first."
        case .revoked: return "An admin revoked this phone. Open Sysgear and pair it again."
        case let .server(status): return "The Sysgear server answered \(status)."
        }
    }
}

/// One call to `/api/sms/device/*` with the phone's token.
@available(iOS 16.0, *)
private func deviceCall(_ path: String, body: [String: Any]) async throws -> Data {
    guard let access = ShortcutAccess.load(), let url = URL(string: access.server + path) else { throw SysgearIntentError.notPaired }
    var request = URLRequest(url: url, timeoutInterval: 20)
    request.httpMethod = "POST"
    request.setValue("Bearer \(access.token)", forHTTPHeaderField: "Authorization")
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    request.httpBody = try JSONSerialization.data(withJSONObject: body)
    let (data, response) = try await URLSession.shared.data(for: request)
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    if status == 401 { throw SysgearIntentError.revoked }
    guard (200 ..< 300).contains(status) else { throw SysgearIntentError.server(status) }
    return data
}

@available(iOS 16.0, *)
struct ReportTextIntent: AppIntent {
    static var title: LocalizedStringResource = "Report Text to Sysgear"
    static var description = IntentDescription("Hands a text this phone received to Sysgear, where it lands in the inbox. For the \"When I get a message\" automation.")
    static var openAppWhenRun = false

    @Parameter(title: "Sender")
    var sender: String

    @Parameter(title: "Content", inputOptions: String.IntentInputOptions(multiline: true))
    var content: String

    static var parameterSummary: some ParameterSummary {
        Summary("Report text from \(\.$sender) with \(\.$content)")
    }

    func perform() async throws -> some IntentResult {
        let receivedAt = Date()
        // The same text reported twice within a minute (a retried automation) is stored once.
        let minute = Int(receivedAt.timeIntervalSince1970 / 60)
        let digest = SHA256.hash(data: Data("\(sender)\n\(content)\n\(minute)".utf8)).map { String(format: "%02x", $0) }.joined()
        var body: [String: Any] = [
            "from": sender,
            "body": content,
            "externalId": "shortcut:\(digest.prefix(32))",
            "receivedAt": ISO8601DateFormatter().string(from: receivedAt),
        ]
        if let number = ShortcutAccess.load()?.number, !number.isEmpty { body["to"] = number }
        _ = try await deviceCall("/api/sms/device/inbound", body: body)
        return .result()
    }
}

/// A text Sysgear wants this phone to send: who to, what, and its id for "Mark Text Sent".
@available(iOS 16.0, *)
struct WaitingText: TransientAppEntity {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Waiting Text"

    @Property(title: "Message ID")
    var messageId: String

    @Property(title: "To")
    var to: String

    @Property(title: "Body")
    var body: String

    init() {
        messageId = ""
        to = ""
        body = ""
    }

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(to)", subtitle: "\(body)")
    }
}

@available(iOS 16.0, *)
struct GetWaitingTextsIntent: AppIntent {
    static var title: LocalizedStringResource = "Get Waiting Texts"
    static var description = IntentDescription("Takes the texts Sysgear has waiting for this phone. Send each with Send Message, then Mark Text Sent.")
    static var openAppWhenRun = false

    @Parameter(title: "Limit", default: 10, inclusiveRange: (1, 50))
    var limit: Int

    func perform() async throws -> some IntentResult & ReturnsValue<[WaitingText]> {
        struct Item: Decodable { let id: String; let to: String; let body: String }
        let data = try await deviceCall("/api/sms/device/outbox/claim", body: ["limit": limit])
        let items = try JSONDecoder().decode([Item].self, from: data)
        return .result(value: items.map { item in
            let text = WaitingText()
            text.messageId = item.id
            text.to = item.to
            text.body = item.body
            return text
        })
    }
}

@available(iOS 16.0, *)
struct MarkTextSentIntent: AppIntent {
    static var title: LocalizedStringResource = "Mark Text Sent"
    static var description = IntentDescription("Tells Sysgear a waiting text went out. Use the Message ID of Get Waiting Texts.")
    static var openAppWhenRun = false

    @Parameter(title: "Message ID")
    var messageId: String

    static var parameterSummary: some ParameterSummary {
        Summary("Mark \(\.$messageId) as sent")
    }

    func perform() async throws -> some IntentResult {
        let id = messageId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? messageId
        _ = try await deviceCall("/api/sms/device/outbox/\(id)/result", body: ["status": "sent"])
        return .result()
    }
}
