import UIKit
import Combine

/// One clock for local flight and display interpolation. The server continues
/// to run a shared heat while a pilot is placing the board or in the background.
@MainActor
final class BaySession: NSObject, ObservableObject {
    let ticket: BayTicket
    let renderer = BayRenderer()
    let controls = Controls()
    private let audio = FlightAudio()
    private(set) var flight: Flight
    private typealias Rival = (bot: BayCircuit.Bot, flight: Flight)
    private var rivals: [Rival] = []
    let link: RaceLink?
    let stops = BayCircuit.bundled?.stops ?? []
    @Published private(set) var stop = 0
    @Published private(set) var view = "Chase"
    @Published private(set) var hud = HUD()
    @Published private(set) var result: String?
    private var driver: CADisplayLink?
    private var last = 0.0
    private var refreshed = 0.0
    private var idle = false
    private var active = false
    private var playing = false
    private var generation = -1
    private var align = false
    private var staged = true
    private var lastGate = 0
    private var lastCount = 0
    private var lastWaiting = true

    struct HUD: Equatable {
        struct Line: Equatable {
            let name: String
            let seat: Int
            let progress: Float
        }
        var title = "", hint = "", position = "", time = ""
        var speed = 0, altitude = 0, countdown = 0
        var lines: [Line] = []
    }

    private static func makeRivals(_ ticket: BayTicket) -> [Rival] {
        guard ticket.mode == .race, ticket.invite == nil, let course = BayCircuit.bundled else { return [] }
        return course.bots.map { bot in
            (bot: bot, flight: Flight(mission: "race", gentle: ticket.gentle, lane: bot.lane))
        }
    }

    init(_ ticket: BayTicket) {
        self.ticket = ticket
        flight = Flight(mission: ticket.mode.rawValue, gentle: ticket.gentle)
        link = ticket.invite.map { RaceLink(invite: $0) }
        rivals = Self.makeRivals(ticket)
        super.init()
        link?.changed = { [weak self] in
            guard let self, let link = self.link else { return }
            if link.waiting != self.lastWaiting {
                self.controls.reset()
                self.align = false
                self.lastWaiting = link.waiting
            }
            self.objectWillChange.send()
        }
    }

    static func time(_ seconds: Double) -> String {
        let ticks = Int((max(0, seconds) * 100).rounded())
        return String(format: "%d:%02d.%02d", ticks / 6000, (ticks / 100) % 60, ticks % 100)
    }

    func start() {
        guard !active else { return }
        active = true
        idle = UIApplication.shared.isIdleTimerDisabled
        if ticket.mode == .tour { visit(0) }
        choose(ticket.ar ? "AR" : ticket.mode == .tour ? "Tabletop" : "Chase")
        resume()
    }
    func resume() {
        guard active, driver == nil, result == nil else { return }
        UIApplication.shared.isIdleTimerDisabled = true
        last = 0
        let timer = CADisplayLink(target: self, selector: #selector(step(_:)))
        timer.preferredFramesPerSecond = 60
        timer.add(to: .main, forMode: .common)
        driver = timer
    }
    func suspend(background: Bool) {
        guard active else { return }
        driver?.invalidate(); driver = nil
        link?.standBy()
        hold()
        if background { link?.pause() }
        UIApplication.shared.isIdleTimerDisabled = idle
    }
    func exit() {
        guard active else { return }
        suspend(background: false)
        active = false
        link?.leave()
        renderer.stop()
    }
    private func hold() {
        if playing {
            link?.control(Sticks(), force: true)
            controls.reset()
            flight.holdPosition()
            rivals.forEach { $0.flight.holdPosition() }
            if ticket.audio { audio.stop() }
        }
        playing = false
        align = false
    }
    func choose(_ name: String) {
        if view != name { controls.reset(); align = false }
        view = name
        renderer.setView(name)
    }
    func visit(_ index: Int) {
        guard !stops.isEmpty else { return }
        stop = (index + stops.count) % stops.count
        renderer.visit(stops[stop])
    }
    func face() {
        align = link != nil
        flight.face()
    }
    func restart() {
        guard link == nil else { return }
        result = nil
        flight = Flight(mission: "race", gentle: ticket.gentle)
        rivals = Self.makeRivals(ticket)
        hud = HUD(); staged = true; lastGate = 0; lastCount = 0
        renderer.resumeAfterResults()
        resume()
    }

    @objc private func step(_ frame: CADisplayLink) {
        let dt = Float(last == 0 ? 1.0 / 60 : min(0.1, max(0, frame.timestamp - last)))
        last = frame.timestamp
        guard renderer.prepareFrame() else { link?.standBy(); hold(); return }
        if ticket.mode == .tour {
            renderer.update(flight: flight, peers: [], me: "")
            return
        }
        // Opening after successful placement avoids marking an AR pilot
        // ready while the camera prompt or the coaching UI is still up.
        if let link { link.open() }
        let racing = !(link?.waiting ?? false)
        if !racing { hold() }
        else if !playing {
            playing = true
            if ticket.audio { audio.start() }
        }
        let input = racing ? renderer.relativeStick(controls.sticks, at: flight.position) : Sticks()
        var peers = [Pilot]()
        if let link {
            if let state = link.snapshot, let me = link.me, link.connected {
                let fresh = generation != link.generation
                if fresh {
                    generation = link.generation
                    renderer.setLane(me.seat)
                    lastGate = me.gate
                }
                if link.control(input, align: align) { align = false }
                flight.follow(me, state: state, now: link.now, dt: dt, input: input, snap: fresh)
                peers = state.players.compactMap { p in
                    guard p.id != link.id, !p.dnf else { return nil }
                    return Pilot(id: p.id, name: p.name, mission: "race", x: p.x, y: p.y, z: p.z,
                                 yaw: p.yaw, score: p.gate * 100, stage: p.gate, it: false,
                                 seat: p.seat, pitch: -p.pitch, roll: -p.roll)
                }
            }
        } else {
            if input.forward > 0.2 || (input.travel.map { hypot($0.x, $0.y) > 0.2 } ?? false) { staged = false }
            if !staged {
                for (bot, rival) in rivals {
                    let command = rival.botInput(bot, against: flight)
                    rival.step(dt: dt, input: command, peers: [], me: nil)
                }
                flight.step(dt: dt, input: input, peers: [], me: nil)
            }
            peers = rivals.map { bot, rival in
                let p = rival.position
                return Pilot(id: bot.name, name: bot.name, mission: "race", x: p.x, y: p.y, z: p.z,
                             yaw: rival.yaw, score: rival.score, stage: rival.stage, it: false,
                             seat: bot.seat, pitch: rival.pitch, roll: rival.roll)
            }
        }
        renderer.update(flight: flight, peers: peers, me: link?.id ?? "")
        if ticket.audio && playing {
            audio.tick(speed: flight.speed, lift: input.lift)
            if flight.countdownDigit != lastCount { audio.cue(flight.countdownDigit == 0 ? "launch" : "ready") }
            if flight.stage > lastGate { audio.cue("success") }
        }
        let finished = link == nil && (flight.finished || rivals.contains { $0.flight.finished })
        if frame.timestamp - refreshed >= 0.066 || finished || flight.countdownDigit != lastCount {
            refreshed = frame.timestamp
            updateHUD()
        }
        lastCount = flight.countdownDigit; lastGate = flight.stage
        if finished {
            let entries = [(name: "You", craft: flight)] + rivals.map { (name: $0.bot.name, craft: $0.flight) }
            let finishers = entries.filter { $0.craft.finished }.sorted { $0.craft.sprintTime < $1.craft.sprintTime }
            guard let first = finishers.first else { return }
            let tie = finishers.dropFirst().contains { $0.craft.sprintTime - first.craft.sprintTime < 0.001 }
            result = tie ? "Photo finish" : first.craft === flight ? "You won!" : "\(first.name) wins"
            hud.time = Self.time(first.craft.sprintTime)
            suspend(background: false)
            renderer.pauseForResults()
        }
    }

    private func updateHUD() {
        let me = link?.me
        let rival = link?.snapshot?.players.first { $0.id != me?.id && !$0.dnf }
        var next = HUD()
        next.title = flight.title
        next.time = Self.time(flight.sprintTime)
        next.speed = Int((flight.speed * 3.6).rounded())
        next.altitude = Int(flight.position.y.rounded())
        let progress = me?.progress ?? flight.raceProgress
        next.lines = [HUD.Line(name: "You", seat: me?.seat ?? 0, progress: progress)]
        if let rival {
            next.lines.append(HUD.Line(name: rival.name, seat: rival.seat, progress: rival.progress))
        }
        for (bot, craft) in rivals {
            let line = HUD.Line(name: bot.name, seat: bot.seat, progress: craft.raceProgress)
            next.lines.insert(line, at: bot.lane < 0 ? 0 : next.lines.count)
        }
        let waiting = link == nil && staged
        next.countdown = waiting ? 0 : flight.countdownDigit
        if waiting { next.hint = "Push the right stick up" }
        else if !flight.hint.isEmpty && (flight.missedGate || flight.hint.contains("Climb") || flight.hint.contains("blocked")) {
            next.hint = flight.hint
        }
        if let me, let state = link?.snapshot {
            next.position = "\(me.rank ?? 0) / \(state.players.count)"
        } else {
            let rank = 1 + next.lines.filter { $0.progress > progress }.count
            next.position = waiting ? "\(next.lines.count) pilots" : "\(rank) / \(next.lines.count)"
        }
        if next != hud { hud = next }
    }
}
