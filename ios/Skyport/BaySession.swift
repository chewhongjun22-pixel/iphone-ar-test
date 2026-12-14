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
    private var kite: Flight?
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
        var title = "", hint = "", position = "", time = ""
        var speed = 0, altitude = 0, countdown = 0
        var progress: Float = 0
        var rival: Float = 0
        var seat = 0, rivalSeat = 1
    }

    init(_ ticket: BayTicket) {
        self.ticket = ticket
        flight = Flight(mission: ticket.mode.rawValue, gentle: ticket.gentle)
        link = ticket.invite.map { RaceLink(invite: $0) }
        if ticket.mode == .race && ticket.invite == nil {
            kite = Flight(mission: "race", gentle: ticket.gentle, lane: 21)
        }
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
            kite?.holdPosition()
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
        kite = Flight(mission: "race", gentle: ticket.gentle, lane: 21)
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
        } else if let kite {
            if input.forward > 0.2 || (input.travel.map { hypot($0.x, $0.y) > 0.2 } ?? false) { staged = false }
            if !staged {
                let command = kite.kiteInput(against: flight)
                flight.step(dt: dt, input: input, peers: [], me: nil)
                kite.step(dt: dt, input: command, peers: [], me: nil)
            }
            let p = kite.position
            peers = [Pilot(id: "kite", name: "Kite", mission: "race", x: p.x, y: p.y, z: p.z,
                           yaw: kite.yaw, score: kite.score, stage: kite.stage, it: false,
                           seat: 1, pitch: kite.pitch, roll: kite.roll)]
        }
        renderer.update(flight: flight, peers: peers, me: link?.id ?? "")
        if ticket.audio && playing {
            audio.tick(speed: flight.speed, lift: input.lift)
            if flight.countdownDigit != lastCount { audio.cue(flight.countdownDigit == 0 ? "launch" : "ready") }
            if flight.stage > lastGate { audio.cue("success") }
        }
        let finished = link == nil && (flight.finished || kite?.finished == true)
        if frame.timestamp - refreshed >= 0.066 || finished || flight.countdownDigit != lastCount {
            refreshed = frame.timestamp
            updateHUD()
        }
        lastCount = flight.countdownDigit; lastGate = flight.stage
        if finished, let kite {
            let mine = flight.finished ? flight.sprintTime : Double.infinity
            let theirs = kite.finished ? kite.sprintTime : Double.infinity
            result = abs(mine - theirs) < 0.001 ? "Photo finish" : mine < theirs ? "You won!" : "Kite won"
            hud.time = Self.time(min(mine, theirs))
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
        next.progress = me?.progress ?? flight.raceProgress
        next.rival = rival?.progress ?? kite?.raceProgress ?? 0
        next.seat = me?.seat ?? 0
        next.rivalSeat = rival?.seat ?? 1
        let waiting = link == nil && staged
        next.countdown = waiting ? 0 : flight.countdownDigit
        if waiting { next.hint = "Push forward to race Kite" }
        else if !flight.hint.isEmpty && (flight.missedGate || flight.hint.contains("Climb") || flight.hint.contains("blocked")) {
            next.hint = flight.hint
        }
        if let me, let state = link?.snapshot {
            next.position = "\(me.rank ?? 0) / \(state.players.count)"
        } else {
            next.position = next.progress >= next.rival ? "1 / 2" : "2 / 2"
        }
        if next != hud { hud = next }
    }
}
