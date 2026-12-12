// swiftc ios/Skyport/RoomInvite.swift tests/InviteTests.swift -o /tmp/skyport-invite-tests
import Foundation

@main
struct InviteTests {
    static func main() {
        let prefix = "skyport-bay://join?"
        func parse(_ raw: String) -> RoomInvite? {
            guard let url = URL(string: raw) else { return nil }
            return RoomInvite(url: url)
        }
        let accepted = [
            "192.168.1.20:8080", "10.0.5.9:1", "172.16.0.2:65535",
            "172.31.252.10:443", "Hangar-7.local:8080", "pilot.hall.local:8080"
        ]
        for host in accepted {
            let invite = parse(prefix + "host=" + host + "&room=BAY27")
            precondition(invite?.host == host.lowercased() && invite?.room == "BAY27", host)
        }
        let escaped = parse(prefix + "room=bay-27_a&host=hangar.local%3A8080")
        precondition(escaped?.host == "hangar.local:8080" && escaped?.room == "BAY-27_A")
        let blocked = [
            "127.0.0.1:8080", "169.254.1.2:80", "172.15.1.1:80", "172.32.1.1:80",
            "192.169.1.2:80", "10.4.4.999:80", "010.1.2.3:80", "10.1.2:80",
            "10.1.2.3", "10.1.2.3:", "10.1.2.3:0", "10.1.2.3:0080", "10.1.2.3:65536",
            "10.1.2.3:+80", "10.1.2.3:80/live", "10.1.2.3:80@host.local:80", "[::1]:80",
            "10.1.2.3%253A80", "host%2Elocal:80", ".local:80", "bad..local:80",
            "-host.local:80", "host-.local:80", "host.local.:80", "host.local.example:80",
            "example.org:443", "user@host.local:80", "http://host.local:80"
        ]
        for host in blocked {
            precondition(parse(prefix + "host=" + host + "&room=BAY27") == nil, host)
        }
        let query = "host=10.0.0.2:8080&room=BAY27"
        let malformed = [
            "other://join?" + query, "skyport-bay://join/?" + query,
            "skyport-bay://user@join?" + query, "skyport-bay://join:80?" + query,
            prefix + query + "#fragment", prefix + query + "&", prefix + query + "&room=NEXT",
            prefix + query + "&host=10.8.8.8:80", prefix + query + "&key=abc",
            prefix + "room=BAY27", prefix + "host=10.0.0.2:8080&room=",
            prefix + query + "%2E", prefix + query + "12345678", prefix + query + "/abc"
        ]
        for url in malformed { precondition(parse(url) == nil, url) }
        print("PASS: LAN invites, address boundaries, malformed links and duplicate fields")
    }
}
