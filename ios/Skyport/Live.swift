import Foundation
import Combine

struct Pilot: Codable, Identifiable, Equatable {
    let id, name, mission: String
    let x, y, z, yaw: Float
    let score, stage: Int
    let it: Bool
    var cooldown: Int? = nil
    var seat: Int? = nil
    var pitch: Float? = nil
    var roll: Float? = nil
}

struct Assignment: Codable, Identifiable, Equatable {
    let id, text, unitId: String
    let x, y, z: Float
    let ack: Bool
}

struct TeamRound: Codable, Equatable {
    let phase: String
    let remaining, score: Int
    let result: String
}

// Only the relay allocates player IDs, assigns the chaser and scores team rounds.
// All coordinates below refer to the shared simulation, never the phone's AR pose.
@MainActor
final class Live: ObservableObject {
    @Published private(set) var players: [Pilot] = []
    @Published private(set) var id = ""
    @Published private(set) var status = "Offline"
    @Published private(set) var order: Assignment?
    @Published private(set) var round: TeamRound?

    private struct Connection {
        let url: URL
        let join: Data
    }

    private struct Pose: Encodable {
        let type = "pose"
        let seq: Int
        let x, y, z, yaw: Float
        let score, stage: Int
    }

    private struct Packet: Decodable {
        struct Report: Decodable { let unitId: String }
        struct Receipt: Decodable {
            let kind, unitId, orderId: String?
            let points: Int?
        }
        let type: String
        let id, message: String?
        let resume: String?
        let players: [Pilot]?
        let orders: [Assignment]?
        let reports: [Report]?
        let log: [Receipt]?
        let round: TeamRound?
    }

    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()
    private var connection: Connection?
    private var resumeToken: String?
    private var socket: URLSessionWebSocketTask?
    private var reader: Task<Void, Never>?
    private var watchdog: Task<Void, Never>?
    private var retry: Task<Void, Never>?
    private var backoff = 0.5
    private var lastPacket = 0.0
    private var nextPose = 0.0
    private var sequence = 0
    private var poseInFlight = false
    private var helpOpen = false
    private var noticeUntil = 0.0
    private var now: TimeInterval { ProcessInfo.processInfo.systemUptime }

    deinit {
        reader?.cancel()
        watchdog?.cancel()
        retry?.cancel()
        socket?.cancel(with: .goingAway, reason: nil)
    }

    // A web address copied from the event dashboard is also a valid host.
    // Do not forward query parameters, fragments or embedded credentials.
    private static func endpoint(_ input: String) -> URL? {
        let bare = !input.contains("://")
        guard var parts = URLComponents(string: bare ? "ws://" + input : input),
              let host = parts.host, !host.isEmpty,
              host.rangeOfCharacter(from: .whitespacesAndNewlines) == nil,
              parts.user == nil, parts.password == nil else { return nil }
        switch parts.scheme?.lowercased() {
        case "ws", "http": parts.scheme = "ws"
        case "wss", "https": parts.scheme = "wss"
        default: return nil
        }
        if let port = parts.port, !(1...65535).contains(port) { return nil }
        if bare && parts.port == nil { parts.port = 8080 }
        parts.path = "/live"
        parts.query = nil
        parts.fragment = nil
        return parts.url
    }

    func join(server: String, room: String, name: String, mission: String) {
        leave()
        let host = server.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !host.isEmpty else { return }
        guard let url = Self.endpoint(host) else { status = "Invalid host"; return }
        let code = room.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard code.range(of: "^[A-Z0-9_-]{1,12}$", options: .regularExpression) != nil else {
            status = "Invalid room"
            return
        }
        guard ["explore", "delivery", "tag"].contains(mission) else {
            status = "Invalid mission"
            return
        }
        let nickname = String(decoding: name.utf8.prefix(160), as: UTF8.self)
        let join = ["type": "join", "role": "pilot", "room": code, "name": nickname, "mission": mission]
        guard let payload = try? encoder.encode(join) else { return }
        connection = Connection(url: url, join: payload)
        connect()
    }

    func leave() {
        connection = nil
        resumeToken = nil
        pause()
    }

    // Returning from a short iOS interruption may reclaim the same pilot.
    // The relay expires the ticket. Leaving the mission always discards it.
    func pause() {
        retry?.cancel()
        retry = nil
        backoff = 0.5
        disconnect()
        status = "Offline"
    }

    func resume() -> Bool {
        guard connection != nil else { return false }
        connect()
        return true
    }

    private func disconnect() {
        reader?.cancel()
        reader = nil
        watchdog?.cancel()
        watchdog = nil
        socket?.cancel(with: .goingAway, reason: nil)
        socket = nil
        nextPose = 0
        sequence = 0
        poseInFlight = false
        helpOpen = false
        noticeUntil = 0
        id = ""
        players = []
        order = nil
        round = nil
    }

    private func connect() {
        guard let connection, socket == nil else { return }
        status = "Connecting"
        let task = URLSession.shared.webSocketTask(with: connection.url)
        task.maximumMessageSize = 256 * 1024
        socket = task
        lastPacket = now
        task.resume()
        var payload = connection.join
        if let token = resumeToken,
           var request = try? decoder.decode([String: String].self, from: payload) {
            request["resume"] = token
            payload = (try? encoder.encode(request)) ?? payload
        }
        let hello = payload
        reader = Task { [weak self] in
            do {
                try await task.send(.data(hello))
                while !Task.isCancelled {
                    let message = try await task.receive()
                    // A late result from an old room must never affect a new flight.
                    guard let self, self.socket === task else { return }
                    let bytes: Data
                    switch message {
                    case .data(let data): bytes = data
                    case .string(let text): bytes = Data(text.utf8)
                    @unknown default: continue
                    }
                    let packet = try self.decoder.decode(Packet.self, from: bytes)
                    self.receive(packet)
                }
            } catch {
                self?.reconnect(task)
            }
        }
        // State is broadcast ten times a second. Check liveness even when a
        // Wi-Fi handover leaves a socket open without a close notification.
        watchdog = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 1_000_000_000)
                guard !Task.isCancelled, let self, self.socket === task else { return }
                if self.now - self.lastPacket > (self.id.isEmpty ? 12 : 4) {
                    self.reconnect(task)
                    return
                }
            }
        }
    }

    private func reconnect(_ task: URLSessionWebSocketTask) {
        guard socket === task, connection != nil else { return }
        disconnect()
        status = "Reconnecting"
        let delay = backoff + Double.random(in: 0...0.4)
        backoff = min(8, backoff * 2)
        retry = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
            guard !Task.isCancelled else { return }
            self?.connect()
        }
    }

    private func receive(_ packet: Packet) {
        switch packet.type {
        case "welcome":
            guard let assigned = packet.id, !assigned.isEmpty else { return }
            id = assigned
            resumeToken = packet.resume
            lastPacket = now
            status = "Live"
        case "state":
            guard !id.isEmpty, let roster = packet.players else { return }
            lastPacket = now
            backoff = 0.5
            if players != roster { players = roster }
            let current = packet.orders?.first { $0.unitId == id }
            if current == nil, let old = order {
                let receipt = packet.log?.first { $0.unitId == id && $0.orderId == old.id }
                switch receipt?.kind {
                case "arrival": notice(receipt?.points == 25 ? "Arrival +25" : "Arrived")
                case "clear": notice("C3 cancelled")
                default: notice("Resume flight")
                }
            }
            if order != current { order = current }
            if round != packet.round { round = packet.round }
            let pending = packet.reports?.contains { $0.unitId == id } ?? false
            if helpOpen && !pending {
                notice("C3 acknowledged")
            } else if now >= noticeUntil {
                let summary = pending ? "Help requested" : "Live"
                if status != summary { status = summary }
            }
            helpOpen = pending
        case "error":
            let message = packet.message ?? "Room unavailable"
            if id.isEmpty, resumeToken != nil,
               message == "Pilot still connected. Retry in a moment.", let socket {
                reconnect(socket)
                return
            }
            // An explicit join rejection requires a different host or room.
            // An expired order during flight leaves the connection intact.
            if id.isEmpty { leave() }
            notice(message)
        default: break
        }
    }

    private func notice(_ message: String) {
        status = message
        noticeUntil = now + 3
    }

    func send(flight: Flight) {
        // Sample the latest simulated pose. Never build a queue of old positions
        // when Wi-Fi is congested or the renderer runs faster than the relay.
        guard !id.isEmpty, !poseInFlight else { return }
        let t = now
        guard t >= nextPose else { return }
        let p = flight.position
        sequence += 1
        let pose = Pose(seq: sequence, x: p.x, y: p.y, z: p.z, yaw: flight.yaw,
                        score: flight.score, stage: flight.stage)
        nextPose = t + 0.1
        write(pose, isPose: true)
    }

    func acknowledge() {
        guard let order, !order.ack else { return }
        write(["type": "ack", "orderId": order.id])
    }

    func help() {
        guard !helpOpen else { return }
        write(["type": "report"])
    }

    private func write<T: Encodable>(_ value: T, isPose: Bool = false) {
        guard let socket, !id.isEmpty, let bytes = try? encoder.encode(value) else { return }
        if isPose { poseInFlight = true }
        Task { [weak self] in
            guard self?.socket === socket else { return }
            do {
                try await socket.send(.data(bytes))
                if isPose, self?.socket === socket { self?.poseInFlight = false }
            } catch {
                self?.reconnect(socket)
            }
        }
    }
}
