import Foundation

/// A proposed LAN room. The hangar must ask before applying the invitation.
/// Parsing never resolves an address, opens a socket or changes preferences.
struct RoomInvite: Identifiable {
    let id: UUID
    let host: String
    let room: String

    init?(url: URL) {
        let raw = url.absoluteString
        let prefix = "skyport-bay://join?"
        guard raw.utf8.count <= 320, raw.hasPrefix(prefix),
              raw.utf8.allSatisfy({ (33...126).contains($0) }) else { return nil }
        let fields = raw.dropFirst(prefix.count).split(separator: "&", omittingEmptySubsequences: false)
        guard fields.count == 2 else { return nil }
        var values = [String: String]()
        for field in fields {
            let pair = field.split(separator: "=", omittingEmptySubsequences: false)
            guard pair.count == 2, pair[0] == "host" || pair[0] == "room",
                  !pair[1].isEmpty, values[String(pair[0])] == nil else { return nil }
            values[String(pair[0])] = String(pair[1])
        }
        guard let code = values["room"], code.count <= 12,
              code.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }),
              let endpoint = values["host"], let host = Self.localEndpoint(endpoint) else { return nil }
        self.id = UUID()
        self.room = code.uppercased()
        self.host = host
    }

    private static func localEndpoint(_ endpoint: String) -> String? {
        // Some QR generators encode the colon. Accept exactly that one escape.
        let parts = endpoint.lowercased().split(separator: "%", omittingEmptySubsequences: false)
        let address: String
        if parts.count == 2, parts[1].hasPrefix("3a") {
            address = String(parts[0]) + ":" + String(parts[1].dropFirst(2))
        } else {
            guard parts.count == 1 else { return nil }
            address = String(parts[0])
        }
        let fields = address.split(separator: ":", omittingEmptySubsequences: false)
        guard fields.count == 2, fields[0].count <= 253,
              let port = UInt16(fields[1]), port > 0, String(port) == fields[1] else { return nil }
        let labels = fields[0].split(separator: ".", omittingEmptySubsequences: false)
        if labels.last == "local" {
            guard labels.count >= 2, labels.allSatisfy({ label in
                (1...63).contains(label.count) && label.first != "-" && label.last != "-"
                    && label.allSatisfy { $0.isLetter || $0.isNumber || $0 == "-" }
            }) else { return nil }
        } else {
            guard labels.count == 4 else { return nil }
            var octets = [UInt8]()
            for label in labels {
                guard let n = UInt8(label), String(n) == label else { return nil }
                octets.append(n)
            }
            guard octets[0] == 10 || (octets[0] == 192 && octets[1] == 168)
                    || (octets[0] == 172 && (16...31).contains(octets[1])) else { return nil }
        }
        return address
    }
}
