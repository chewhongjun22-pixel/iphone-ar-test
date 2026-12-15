// Opt-in integration test. Run only against your own Skyport deployment.
// This exercises the production Swift client, without requiring a camera.
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// Same minimal stand-in used by the other standalone Flight tests.
struct Pilot: Codable, Identifiable {
    let id, name, mission: String
    let x, y, z, yaw: Float
    let score, stage: Int
    let it: Bool
}

private struct Failure: Error, CustomStringConvertible {
    let description: String
    init(_ text: String) { description = text }
}

@main @MainActor
struct CloudRace {
    static var now: Double { ProcessInfo.processInfo.systemUptime }

    static func waitFor(_ step: String, links: [RaceLink], seconds: Double = 16,
                        _ passed: () -> Bool) async throws {
        let until = now + seconds
        while !passed() {
            if now > until || links.contains(where: { $0.stopped }) {
                throw Failure(step + " failed. " + links.map(\.notice).joined(separator: " "))
            }
            try await Task.sleep(nanoseconds: 50_000_000)
        }
    }

    static func observe(_ address: URL) async throws -> [RacePilot] {
        let ws = URLSession.shared.webSocketTask(with: address)
        ws.resume()
        defer { ws.cancel(with: .normalClosure, reason: nil) }
        try await ws.send(.string(#"{"type":"join","v":\#(BayCircuit.version),"role":"watch"}"#))
        for _ in 0..<2 {
            if case let .string(text) = try await ws.receive(),
               let state = try? JSONDecoder().decode(RaceSnapshot.self, from: Data(text.utf8)),
               state.valid, state.phase == .results { return state.players }
        }
        throw Failure("Spectator did not receive final standings.")
    }

    static func main() async throws {
        guard CommandLine.arguments.dropFirst().first == "--live" else {
            throw Failure("Pass --live to test a fresh race room on the production Worker.")
        }
        guard let circuit = BayCircuit.bundled else { throw Failure("Missing Circuit.json") }
        let code = RaceInvite.code()
        let links = (0..<5).map { i in
            RaceLink(invite: RaceInvite(code: code, name: "Swift \(i + 1)", create: i == 0, gentle: false)!)
        }
        let lead = links[0]
        defer { links.forEach { $0.leave() } }
        lead.open()
        try await waitFor("Create", links: [lead]) { lead.me != nil }
        guard lead.lead else { throw Failure("Creator did not receive lead privileges.") }
        links.dropFirst().forEach { $0.open() }
        try await waitFor("Join", links: links) {
            links.allSatisfy { $0.snapshot?.players.count == 5 }
        }
        guard Set(links.compactMap { $0.me?.seat }).count == 5 else { throw Failure("Duplicate seat.") }
        let extra = RaceLink(invite: RaceInvite(code: code, name: "Overflow", create: false, gentle: false)!)
        extra.open()
        try await waitFor("Seat limit", links: links) { extra.stopped }
        guard extra.notice.contains("five") else { throw Failure(extra.notice) }
        let last = links[4], oldID = last.id
        last.pause()
        try await waitFor("Pause", links: [lead]) {
            lead.snapshot?.players.contains { $0.id == oldID && !$0.online } == true
        }
        last.open()
        try await waitFor("Resume", links: links) { last.connected && last.me?.online == true }
        guard last.id == oldID else { throw Failure("Resuming changed a seat.") }
        print("PASS: five Swift pilots, sixth refused, paused seat recovered.")
        last.ready()
        try await waitFor("Ready before tracking interruption", links: links) { last.me?.ready == true }
        last.standBy()
        try await waitFor("Tracking interruption", links: links) { last.me?.ready == false }
        for link in links { link.ready() }
        try await waitFor("Ready", links: links) { lead.snapshot?.canStart == true }
        lead.ready()
        try await waitFor("Launch", links: links) {
            links.allSatisfy { $0.snapshot?.phase == .countdown }
        }
        last.standBy()
        try await waitFor("Lost tracking during countdown", links: links) {
            links.allSatisfy { $0.snapshot?.phase == .lobby && $0.me?.ready == false }
        }
        guard last.id == oldID else { throw Failure("Standby changed a seat.") }
        print("PASS: tracking interruption cancelled the countdown and reset all ready checks.")
        for link in links { link.ready() }
        try await waitFor("Second grid", links: links) { lead.snapshot?.canStart == true }
        lead.ready()
        try await waitFor("Relaunch", links: links) {
            links.allSatisfy { $0.snapshot?.phase == .countdown }
        }

        let deadline = now + 105
        let local = Flight(mission: "race", gentle: false)
        var moving = Set<String>(), observed = Set<Int>()
        var first = true
        while now < deadline && !links.allSatisfy({ $0.snapshot?.phase == .results }) {
            for (i, link) in links.enumerated() {
                guard let p = link.me, let state = link.snapshot, !p.done else { continue }
                let gate = circuit.gates[p.gate]
                let dx = gate.x - 14 * sin(gate.yaw) - p.x
                let dz = gate.z - 14 * cos(gate.yaw) - p.z
                let divisor = max(0.001, hypot(dx, dz) / (1 - Float(i) * 0.034))
                let stick = Sticks(lift: max(-1, min(1, (gate.y - p.y) / 22)), forward: 1,
                                   travel: SIMD2(dx / divisor, dz / divisor))
                link.control(stick)
                if abs(p.vx) + abs(p.vz) > 5 { moving.insert(p.id) }
                if i == 0 {
                    observed.insert(p.gate)
                    local.follow(p, state: state, now: link.now, dt: 0.075, input: stick, snap: first)
                    first = false
                    guard local.stage == p.gate, local.position.x.isFinite else {
                        throw Failure("The local flight lost its authoritative position.")
                    }
                }
            }
            try await Task.sleep(nanoseconds: 75_000_000)
        }
        guard moving.count == 5, observed.count == circuit.gates.count,
              let rows = lead.snapshot?.players, rows.count == 5, lead.snapshot?.phase == .results,
              rows.allSatisfy({ $0.gate == circuit.gates.count && $0.splits.count == $0.gate && $0.finish != nil && !$0.dnf }),
              links.allSatisfy({ $0.snapshot?.players == rows }) else {
            throw Failure("The five pilots did not finish with identical results. Gates " +
                          String(describing: lead.snapshot?.players.map(\.gate)))
        }
        let board = try await observe(lead.invite.socketURL)
        guard board == rows else { throw Failure("C3 differs from the pilot displays.") }
        print("PASS: five \(circuit.gates.count)-gate Swift finishes agree with C3.", rows.compactMap(\.finish))
        lead.ready()
        try await waitFor("Rematch", links: links) {
            links.allSatisfy { $0.snapshot?.heat == 2 && $0.me?.gate == 0 && $0.me?.ready == false }
        }
        links.forEach { $0.leave() }
        try await Task.sleep(nanoseconds: 500_000_000)
        print("PASS: new heat and clean departure.")
    }
}
