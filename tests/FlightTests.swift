// From Skyport/ run:
// swiftc -O ios/Skyport/Flight.swift ios/Skyport/Circuit.swift tests/FlightTests.swift -o flight-tests
// ./flight-tests
import Foundation

// The app provides this type in Live.swift. Tests deliberately run without a network or Apple SDK.
struct Pilot: Codable, Identifiable {
    let id, name, mission: String
    let x, y, z, yaw: Float
    let score, stage: Int
    let it: Bool
}

private func tick(_ game: Flight, seconds: Float, _ input: Sticks, hz: Int = 60) {
    for _ in 0..<Int((seconds * Float(hz)).rounded()) {
        game.step(dt: 1 / Float(hz), input: input, peers: [], me: nil)
    }
}

private func verifyFlight() {
    let game = Flight(mission: "tag")
    precondition(game.bot != nil && game.position == SIMD3<Float>(-245, 125, 80))
    tick(game, seconds: 1, Sticks())
    precondition(game.position == SIMD3<Float>(-245, 125, 80))
    tick(game, seconds: 1, Sticks(strafe: 1, forward: 1))
    precondition(game.roll < 0 && game.pitch < 0 && game.speed <= 68.01)
    precondition(game.position.x > -245 && game.position.z < 80)
    tick(game, seconds: 1, Sticks())
    precondition(game.speed < 0.1 && abs(game.pitch) < 0.001)
    tick(game, seconds: 1, Sticks(yaw: 1))
    precondition(game.yaw < 0)
    tick(game, seconds: 20, Sticks(lift: 1))
    precondition(game.position.y == 380)
    tick(game, seconds: 50, Sticks(forward: 1))
    precondition(abs(game.position.x) <= 1520 && abs(game.position.z) <= 1350)
    tick(game, seconds: 20, Sticks(lift: -1))
    precondition(game.position.y >= 10 && game.position.y <= 320)
    game.step(dt: .nan, input: Sticks(), peers: [], me: nil)
    game.step(dt: .infinity, input: Sticks(), peers: [], me: nil)
    tick(game, seconds: 1, Sticks(yaw: .nan, lift: .infinity))
    precondition(game.position.y.isFinite && game.yaw.isFinite)

    let tower = Flight(mission: "tag")
    tick(tower, seconds: 0.5, Sticks(forward: 1))
    tick(tower, seconds: 1, Sticks())
    tick(tower, seconds: 9, Sticks(strafe: 1))
    precondition(tower.position.x > 60 && tower.position.x < 140, "The Sands tower must block low flights")
    tick(tower, seconds: 5, Sticks(lift: 1))
    tick(tower, seconds: 3, Sticks(strafe: 1))
    precondition(tower.position.x > 200, "Climbing above the tower must allow passage")

    for hz in [30, 60, 120] {
        let hover = Flight(mission: "tag")
        tick(hover, seconds: 3, Sticks(forward: 1), hz: hz)
        tick(hover, seconds: 2, Sticks(), hz: hz)
        precondition(abs(hover.position.z + 123) < 1, "Velocity should be frame-rate independent")
    }
    let assigned = Flight(mission: "explore")
    let original = assigned.target
    assigned.order = ("C3 gathering point", SIMD3<Float>(-90, 125, 80))
    assigned.face()
    tick(assigned, seconds: 3, Sticks())
    precondition(abs(assigned.yaw + .pi / 2) < 0.02)
    precondition(assigned.title == "C3 gathering point" && assigned.radius == 45)
    assigned.order = nil
    precondition(assigned.target == original && assigned.stage == 0)
    print("PASS · sticks, auto-hover, collisions, boundaries, timing")
}

// Complete each route using normal controls, never editing the position, score or progress.
private func complete(_ mission: String, count: Int) {
    let game = Flight(mission: mission)
    precondition(game.stageCount == count)
    var observedCargo = false
    for _ in 0..<12000 {
        guard let target = game.target else { break }
        let delta = target - game.position
        let c = cos(game.yaw), s = sin(game.yaw)
        let input = Sticks(lift: delta.y / 20, strafe: (delta.x * c - delta.z * s) / 40,
                           forward: (-delta.x * s - delta.z * c) / 40)
        game.step(dt: 1 / 60, input: input, peers: [], me: nil)
        observedCargo = observedCargo || game.cargo
        precondition((0...1).contains(game.progress))
        precondition(game.cargo == (mission == "delivery" && game.stage % 2 == 1))
    }
    precondition(game.finished, "\(mission) stopped at \(game.stage) \(game.position) · \(game.hint)")
    precondition(game.stage == count && game.score == 500 && game.target == nil)
    precondition(observedCargo == (mission == "delivery"))
    precondition(game.handling.count == (mission == "delivery" ? count : 0))
    precondition(game.handling.allSatisfy { (0...100).contains($0) })
    if mission == "delivery" { precondition((1...100).contains(game.averageHandling)) }
    tick(game, seconds: 3, Sticks())
    precondition(game.score == 500 && game.progress == 1 && game.speed == 0)
    print("PASS · \(mission) · \(game.stage) checkpoints in \(Int(game.elapsed)) s · \(game.score) points")
}

private func verifyTrackingHold() {
    let game = Flight(mission: "explore")
    tick(game, seconds: 0.4, Sticks(yaw: 1, lift: 1, strafe: 0.7, forward: 0.6))
    game.face()
    precondition(game.speed > 1 && game.roll != 0 && game.pitch != 0)
    let pose = game.position, angle = game.yaw, elapsed = game.elapsed
    let goal = game.target
    game.holdPosition()
    game.holdPosition()
    precondition(game.speed == 0 && game.roll == 0 && game.pitch == 0)
    precondition(game.elapsed == elapsed && game.position == pose && game.yaw == angle)
    precondition(game.target == goal && game.stage == 0 && game.score == 0)
    tick(game, seconds: 1, Sticks())
    precondition(game.position == pose && game.yaw == angle, "No drift or queued turns after AR resumes")
    tick(game, seconds: 0.4, Sticks(forward: 1))
    precondition(game.position != pose)
    print("PASS - tracking hold and neutral resume")
}

private func verifySprint() {
    let forward = Sticks(forward: 1)
    let launch = Flight(mission: "sprint")
    let start = launch.position, heading = launch.yaw
    for digit in [3, 2, 1] {
        precondition(launch.countdownDigit == digit)
        tick(launch, seconds: 1, Sticks(yaw: 1, lift: 1, forward: 1))
        launch.holdPosition()
        precondition(launch.position == start && launch.yaw == heading && launch.sprintTime == 0)
    }
    precondition(launch.countdownDigit == 0 && launch.stageCount == 8)
    let irregular = Flight(mission: "sprint")
    for _ in 0..<39 { irregular.step(dt: 0.077, input: forward, peers: [], me: nil) }
    precondition(abs(irregular.sprintTime - 0.003) < 0.00001)
    let miss = Flight(mission: "sprint")
    for _ in 0..<900 where !miss.missedGate {
        miss.step(dt: 1 / 60, input: Sticks(strafe: 0.4, forward: 1), peers: [], me: nil)
    }
    precondition(miss.missedGate && miss.score == 0 && miss.stage == 0)
    miss.face()
    for _ in 0..<600 where miss.stage == 0 {
        miss.step(dt: 1 / 60, input: forward, peers: [], me: nil)
    }
    precondition(miss.score == 100 && !miss.missedGate)
    let first = SprintGate.circuit[0]
    let through = SIMD3<Float>(sin(first.yaw), 0, cos(first.yaw))
    let inside = first.center + through * 8
    precondition(first.crossing(from: inside, to: inside) == nil)
    let fraction = first.crossing(from: inside, to: first.center - through * 24)
    precondition(abs((fraction ?? -1) - 0.25) < 0.001)
    for gentle in [false, true] {
        for hz in [30, 60, 120] {
            let race = Flight(mission: "sprint", gentle: gentle)
            let dt: Float = 1 / Float(hz)
            for _ in 0..<(hz * 125) {
                let before = race.stage
                race.step(dt: dt, input: forward, peers: [], me: nil)
                if race.stage != before {
                    precondition(race.stage == before + 1 && race.score == race.stage * 100)
                    precondition(race.sprintSplits.count == race.stage && !race.missedGate)
                    if race.finished { break }
                    race.face()
                }
            }
            precondition(race.finished && race.score == 800 && race.title == "Gold")
            precondition(abs(race.sprintTime - (gentle ? 83.5 : 51.6)) < 0.3)
            precondition(race.sprintSplits.last == race.sprintTime && race.progress == 1)
            let time = race.sprintTime, endpoint = race.position
            race.step(dt: dt, input: forward, peers: [], me: nil)
            precondition(race.sprintTime == time && race.position == endpoint && race.target == nil)
            print("PASS - Bay Sprint gentle=\(gentle) \(hz) Hz, \(time) seconds")
        }
        precondition(SprintGate.medal(seconds: gentle ? 89 : 55, gentle: gentle) == "Gold")
        precondition(SprintGate.medal(seconds: gentle ? 105 : 65, gentle: gentle) == "Silver")
        precondition(SprintGate.medal(seconds: gentle ? 138 : 85, gentle: gentle) == "Bronze")
        precondition(SprintGate.medal(seconds: 150, gentle: gentle) == "Finisher")
    }
}

private func verifyTag() {
    let game = Flight(mission: "tag")
    for _ in 0..<900 {
        guard let ghost = game.bot else { preconditionFailure("Expected a practice bot") }
        let delta = ghost - game.position
        let input = Sticks(lift: delta.y / 20, strafe: delta.x / 40, forward: -delta.z / 40)
        game.step(dt: 1 / 60, input: input, peers: [], me: nil)
    }
    precondition(game.score == 100, "Holding contact must not farm tags")
    let a = Pilot(id: "A", name: "Avery", mission: "tag", x: 0, y: 125, z: 0, yaw: 0, score: 0, stage: 0, it: true)
    let b = Pilot(id: "B", name: "Bailey", mission: "tag", x: 15, y: 125, z: 0, yaw: 0, score: 200, stage: 2, it: false)
    game.step(dt: 0.1, input: Sticks(), peers: [a, b], me: a)
    precondition(game.bot == nil && game.score == 0 && game.isChaser)
    precondition(game.target == SIMD3<Float>(15, 125, 0))
    game.step(dt: 0.1, input: Sticks(), peers: [a], me: b)
    precondition(game.score == 200 && game.stage == 2 && !game.isChaser)
    precondition(game.target == SIMD3<Float>(0, 125, 0))
    game.step(dt: 0.1, input: Sticks(), peers: [], me: b)
    precondition(game.bot != nil && game.score == 100)
    print("PASS · practice catches, separation, relay authority and role handoff")
}

private func verifyBayRace() {
    guard let course = BayCircuit.bundled else { preconditionFailure("Missing Circuit.json") }
    precondition(BayCircuit.grid?.count == 539760)
    precondition(BayCircuit.gateCount == 12 && BayCircuit.version == 2 && course.stops.last?.name == "Fullerton Bay")
    precondition(course.bots.map(\.name) == ["Kite", "Echo"])
    precondition(course.bots.map(\.lane) == [21, -21])
    precondition(Set((0...2).map(BayCircuit.color)).count == 3)
    precondition(course.stops.compactMap(\.frame).count == 5)
    guard let home = course.stops.first else { preconditionFailure("Missing Marina Bay") }
    precondition(home.name == "Marina Bay" && abs(home.yaw + 2.064) < 0.0001)
    let radius = hypot(course.field.x0, course.field.y0) + 18
    let drag = BayCamera.turn(dx: 100, dy: 60)
    precondition(abs(drag.x + 0.6) < 0.0001 && abs(drag.y - 0.3) < 0.0001)
    for rate in [30, 60, 120] {
        let k = BayCamera.turnWeight(dt: 1 / Float(rate))
        var shown: Float = 0
        for _ in 0..<(rate / 2) { shown += (drag.x - shown) * k }
        precondition(abs(shown - drag.x * (1 - exp(-3.15))) < 0.0001)
    }
    for (w, h) in [(Float(320), Float(568)), (390, 744), (844, 390), (1440, 900)] {
        let fov: Float = w < h ? 62 : 74
        let tangent = tan(fov * .pi / 360)
        for rise: Float in [0.22, 0.805, 1.5] {
            let arm = BayCamera.overview(radius: radius, elevation: rise, aspect: w / h, fov: fov)
            for degree in 0..<360 {
                let angle = Float(degree) * .pi / 180
                let depth = arm - radius * sin(angle) * cos(rise)
                precondition(abs(radius * cos(angle)) < depth * tangent)
                precondition(abs(radius * sin(angle) * sin(rise)) + 74 < depth * tangent * h / w)
            }
        }
    }
    let seam = BayCamera.angle(from: 3.12, to: -3.12, weight: 0.5)
    precondition(abs(seam - .pi) < 0.0001)
    precondition(BayCamera.nearPlane(altitude: 295) == 1 && BayCamera.nearPlane(altitude: 1300) == 24)
    print("PASS · shared overview, full orbit, heading seam and depth range")
    guard let fountain = course.stops.first(where: { $0.name == "Merlion Park" })?.frame else {
        preconditionFailure("Missing Merlion camera frame")
    }
    let portrait = fountain.distance(aspect: 0.5, fieldOfView: 62, zoom: 1)
    let landscape = fountain.distance(aspect: 2, fieldOfView: 74, zoom: 1)
    precondition(portrait > 14 && portrait < 19 && landscape > 29 && landscape < 32)
    precondition(fountain.distance(aspect: 0.5, fieldOfView: 62, zoom: 2.25) == 12)
    precondition(RaceInvite(code: "aB2345", name: "Pilot", create: false, gentle: false)?.code == "AB2345")
    precondition(RaceInvite(code: "a/b#cd", name: "Pilot", create: false, gentle: false) == nil)
    for gentle in [false, true] {
        let f = Flight(mission: "race", gentle: gentle)
        let start = f.position
        tick(f, seconds: 3, Sticks(forward: 1))
        precondition(f.position == start && f.countdownDigit == 0)
        tick(f, seconds: 0.75, Sticks(yaw: -0.3, lift: 0.36, strafe: 0.25, forward: 0.95))
        tick(f, seconds: 0.45, Sticks(yaw: 0.1, lift: -0.6, strafe: 0.1, forward: -0.65))
        tick(f, seconds: 0.7, Sticks())
        // Reference trace from public/js/flight.js, 60 Hz and the same grid.
        let ref: SIMD3<Float> = gentle ? [-590.9054, 110.8289, -112.1404] : [-573.1009, 110.6003, -112.6038]
        let e = f.position - ref
        print("Control trace", gentle, f.position, f.speed, f.yaw)
        precondition(abs(e.x) + abs(e.y) + abs(e.z) < 0.015)
        precondition(abs(f.yaw - (gentle ? -1.2433241 : -1.1352642)) < 0.0001 && f.speed == 0)
        for hz in [30, 60, 120] {
            let player = Flight(mission: "race", gentle: gentle)
            let rivals = course.bots.map { Flight(mission: "race", gentle: gentle, lane: $0.lane) }
            for _ in 0..<(hz * 110) {
                for (profile, rival) in zip(course.bots, rivals) where !rival.finished {
                    rival.step(dt: 1 / Float(hz), input: rival.botInput(profile, against: player), peers: [], me: nil)
                }
                if let gate = player.currentGate {
                    let dx = gate.center.x - 14 * sin(gate.yaw) - player.position.x
                    let dz = gate.center.z - 14 * cos(gate.yaw) - player.position.z
                    let lift = max(-1, min(1, (gate.center.y - player.position.y) / 22))
                    let stick = Sticks(lift: lift, travel: SIMD2(dx, dz) / max(0.001, hypot(dx, dz)))
                    player.step(dt: 1 / Float(hz), input: stick, peers: [], me: nil)
                }
                if player.finished && rivals.allSatisfy(\.finished) { break }
            }
            for craft in [player] + rivals {
                precondition(craft.finished && craft.stage == course.gates.count && craft.sprintSplits.count == craft.stage)
                precondition(craft.raceProgress == 1)
            }
            precondition(rivals.allSatisfy { $0.sprintTime > player.sprintTime })
            print("PASS · \(hz) Hz gentle=\(gentle)", ([player] + rivals).map(\.sprintTime))
        }
    }
    print("PASS · \(course.gates.count)-gate Bay Circuit, WebGL physics parity, standard and gentle three-pilot races")
}

@main
struct FlightTests {
    static func main() {
        verifyFlight()
        verifyTrackingHold()
        verifySprint()
        verifyBayRace()
        complete("explore", count: 5)
        complete("delivery", count: 4)
        verifyTag()
    }
}
