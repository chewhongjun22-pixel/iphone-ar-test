import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The room receives normalized game controls, never a camera image, map
/// anchor or claimed position. A seat credential lives only in this session.
@MainActor
final class RaceLink {
    let invite: RaceInvite
    private(set) var snapshot: RaceSnapshot?
    private(set) var id = ""
    private(set) var connected = false
    private(set) var stopped = false
    private(set) var notice = "Connecting…"
    private(set) var generation = 0
    var changed: (() -> Void)?
    var me: RacePilot? { snapshot?.players.first { $0.id == id } }
    var lead: Bool { !id.isEmpty && snapshot?.captain == id }
    var waiting: Bool {
        !connected || snapshot == nil || snapshot?.phase == .lobby || snapshot?.phase == .results || me?.done == true
    }
    private var socket: URLSessionWebSocketTask?
    private var resumeToken: String?
    private var reader, retry, heartbeat: Task<Void, Never>?
    private var tries = 0
    private var seq = 0
    private var sending = false
    private var lastInput = -Double.infinity
    private var lastStandBy = -Double.infinity
    private var lastSeen = 0.0
    private var offset = 0.0
    private var rtt: Double?
    private var uptime: Double { ProcessInfo.processInfo.systemUptime }
    var now: Double { uptime * 1000 + offset }

    init(invite: RaceInvite) { self.invite = invite }

    deinit {
        reader?.cancel()
        heartbeat?.cancel()
        retry?.cancel()
        socket?.cancel(with: .goingAway, reason: nil)
    }

    func open() {
        guard !stopped, socket == nil, retry == nil else { return }
        var request = URLRequest(url: invite.socketURL, timeoutInterval: 10)
        request.setValue("https://chewhongjun.com", forHTTPHeaderField: "Origin")
        let ws = URLSession.shared.webSocketTask(with: request)
        ws.maximumMessageSize = 65536
        socket = ws
        lastSeen = uptime
        ws.resume()
        var hello: [String: Any] = ["type": "join", "v": BayCircuit.version, "role": "pilot", "name": invite.name,
                                    "gentle": invite.gentle, "create": invite.create && resumeToken == nil]
        if let resumeToken { hello["resume"] = resumeToken }
        send(hello)
        reader = Task { [weak self] in
            while !Task.isCancelled {
                do {
                    let message = try await ws.receive()
                    guard self?.socket === ws else { return }
                    if case .string(let text) = message { self?.receive(Data(text.utf8)) }
                } catch {
                    self?.lost(ws)
                    return
                }
            }
        }
        heartbeat = Task { [weak self] in
            while !Task.isCancelled {
                do { try await Task.sleep(nanoseconds: 3_000_000_000) } catch { return }
                guard let self, self.socket === ws else { return }
                if self.uptime - self.lastSeen > 10 { self.lost(ws); return }
                if self.connected { self.ping() }
            }
        }
    }

    private func ping() { send(["type": "ping", "at": uptime * 1000]) }

    private func receive(_ data: Data) {
        guard let msg = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let type = msg["type"] as? String else { return }
        lastSeen = uptime
        switch type {
        case "welcome":
            guard let token = msg["resume"] as? String, let key = msg["id"] as? String else {
                fail("Room update required. Reopen Race to join again.")
                return
            }
            id = key; resumeToken = token
            tries = 0; rtt = nil; connected = true; generation += 1
            snapshot = nil; notice = ""
            ping()
        case "state":
            guard connected, let state = try? JSONDecoder().decode(RaceSnapshot.self, from: data),
                  state.valid, state.players.contains(where: { $0.id == id }) else {
                fail("Cannot read this race. Rejoin with the code.")
                return
            }
            if state.heat != snapshot?.heat { generation += 1 }
            if rtt == nil { offset = state.now - uptime * 1000 }
            snapshot = state
            if me?.ready != true { lastStandBy = -Double.infinity }
            notice = ""
        case "pong":
            guard let echo = msg["echo"] as? Double, let server = msg["now"] as? Double else { return }
            let dt = uptime * 1000 - echo
            if dt >= 0 && dt < 4000 && dt < (rtt ?? 4000) * 1.5 {
                offset = server + dt * 0.5 - uptime * 1000
                rtt = dt
            }
            return
        case "error":
            let reason = msg["message"] as? String ?? "Room unavailable."
            if msg["fatal"] as? Bool == true { fail(reason); return }
            notice = reason
        default: return
        }
        changed?()
    }

    private func send(_ message: [String: Any], input: Bool = false) {
        guard let ws = socket, let bytes = try? JSONSerialization.data(withJSONObject: message),
              let text = String(data: bytes, encoding: .utf8) else { return }
        if input { sending = true }
        Task { [weak self] in
            do { try await ws.send(.string(text)) }
            catch { self?.lost(ws) }
            if input, self?.socket === ws { self?.sending = false }
        }
    }

    func ready() {
        guard connected, let s = snapshot, let me else { return }
        if lead && s.phase == .results { send(["type": "rematch"]) }
        else if lead && s.canStart { send(["type": "start"]) }
        else if s.phase == .lobby { send(["type": "ready", "ready": !me.ready]) }
    }

    // AR placement can be lost while the other pilots are getting ready.
    // Avoid launching a heat from a stale ready check on an obscured phone.
    func standBy() {
        guard connected, let phase = snapshot?.phase, phase == .lobby || phase == .countdown,
              me?.ready == true,
              uptime - lastStandBy > 1 else { return }
        lastStandBy = uptime
        send(["type": "ready", "ready": false])
    }

    @discardableResult
    func control(_ stick: Sticks, align: Bool = false, force: Bool = false) -> Bool {
        guard connected, let s = snapshot, let me, !me.done,
              s.phase == .countdown || s.phase == .racing, now - s.now < 1200,
              !sending || force, force || align || uptime - lastInput >= 0.07 else { return false }
        func axis(_ n: Float) -> Float { n.isFinite ? min(1, max(-1, n)) : 0 }
        seq += 1
        lastInput = uptime
        var message: [String: Any] = ["type": "input", "heat": s.heat, "seq": seq,
                                      "yaw": axis(stick.yaw), "lift": axis(stick.lift),
                                      "forward": axis(stick.forward), "strafe": axis(stick.strafe),
                                      "align": align]
        if let value = stick.travel { message["travel"] = ["x": axis(value.x), "z": axis(value.y)] }
        send(message, input: true)
        return true
    }

    private func clear() {
        reader?.cancel(); reader = nil
        heartbeat?.cancel(); heartbeat = nil
        retry?.cancel(); retry = nil
        socket?.cancel(with: .goingAway, reason: nil); socket = nil
        connected = false; sending = false
    }

    private func lost(_ ws: URLSessionWebSocketTask) {
        guard socket === ws, !stopped else { return }
        if ws.closeCode.rawValue == 4001 { fail("Your seat is open in another window."); return }
        clear()
        tries += 1
        guard tries <= 7 else { fail("Connection lost. Check your network and rejoin."); return }
        notice = "Reconnecting · controls held"
        changed?()
        let wait = UInt64(min(4, 0.3 * pow(2.0, Double(tries))) * 1_000_000_000)
        retry = Task { [weak self] in
            do { try await Task.sleep(nanoseconds: wait) } catch { return }
            self?.retry = nil
            self?.open()
        }
    }

    private func fail(_ reason: String) {
        stopped = true
        clear()
        notice = reason
        changed?()
    }

    func pause() {
        guard !stopped else { return }
        clear()
        notice = "Reconnecting…"
        changed?()
    }

    func leave() {
        stopped = true
        if connected, let ws = socket {
            socket = nil
            Task {
                try? await ws.send(.string("{\"type\":\"leave\"}"))
                ws.cancel(with: .normalClosure, reason: nil)
            }
        }
        clear()
        resumeToken = nil
    }
}
