import Foundation

// Normalised axes. Positive inputs mean right turn, climb, strafe right and fly forward.
struct Sticks {
    var yaw: Float = 0
    var lift: Float = 0
    var strafe: Float = 0
    var forward: Float = 0
    // Optional map-relative direction, converted by the local AR camera.
    var travel: SIMD2<Float>? = nil
}

// Shared with the web pilot. World metres are east, up and south.
private struct Checkpoint: Decodable {
    let name: String
    let x, y, z, radius, hold: Float
    let points: Int
    var center: SIMD3<Float> { SIMD3(x, y, z) }
}

private enum FlightResources {
    static func load<T: Decodable>(_ name: String, as type: T.Type) -> T? {
        #if os(iOS)
        guard let url = Bundle.main.url(forResource: name, withExtension: "json") else { return nil }
        #else
        // The portable tests run from the Skyport project directory.
        let url = URL(fileURLWithPath: "public/data/\(name).json")
        #endif
        guard let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(type, from: data)
    }

    static let routes = load("missions", as: [String: [Checkpoint]].self) ?? [:]
    static let terrain = BayTerrain()
}

/// Rasterise the OSM footprints once. Separate ceilings preserve the space
/// below elevated structures such as the SkyPark between the Sands towers.
private struct BayTerrain {
    private struct City: Decodable {
        struct Building: Decodable {
            let n: String?
            let p: [Float]
            let h: Float
            let m: Float?
        }
        let buildings: [Building]
    }

    private struct Column {
        var base: Float = 0
        var underside: Float = .infinity
        var roof: Float = 0
    }

    private static let cell: Float = 4
    private static let width = 780
    private static let depth = 694
    private var columns = Array(repeating: Column(), count: width * depth)
    private(set) var ready = false

    init() {
        guard let city = FlightResources.load("marina", as: City.self), !city.buildings.isEmpty else { return }
        for b in city.buildings {
            let isDome = b.n == "Flower Dome" || b.n == "Cloud Forest"
            stamp(b.p, height: isDome ? max(b.h, 40) : b.h, bottom: b.m ?? 0)
        }
        // Additional geometry placed by landmarks.js in open areas of the map.
        disc(-29, -233, radius: 40, height: 62)
        disc(404, -598, radius: 30, height: 167)
        disc(-562, -316, radius: 6, height: 10)
        for (x, z) in [(470, 267), (480, 190), (514, 181), (519, 259), (459, 219)] {
            disc(Float(x), Float(z), radius: 17, height: 50)
        }
        ready = true
    }

    // OSM uses north-positive coordinates. Translate to south-positive once.
    private static func gx(_ x: Float) -> Int { Int(floor(x / cell)) + width / 2 }
    private static func gz(_ z: Float) -> Int { Int(floor(z / cell)) + depth / 2 }

    private mutating func disc(_ x: Float, _ z: Float, radius: Float, height: Float) {
        for row in Self.gz(z - radius)...Self.gz(z + radius) {
            let dz = (Float(row - Self.depth / 2) + 0.5) * Self.cell - z
            for col in Self.gx(x - radius)...Self.gx(x + radius) {
                let dx = (Float(col - Self.width / 2) + 0.5) * Self.cell - x
                if dx * dx + dz * dz <= radius * radius {
                    let i = row * Self.width + col
                    columns[i].base = max(columns[i].base, height)
                }
            }
        }
    }

    private mutating func stamp(_ points: [Float], height: Float, bottom: Float) {
        guard points.count >= 6, points.count.isMultiple(of: 2) else { return }
        var start = Self.depth, end = -1
        for i in stride(from: 1, to: points.count, by: 2) {
            let row = Self.gz(-points[i])
            start = min(start, row)
            end = max(end, row)
        }
        var cuts = [Float]()
        guard start < Self.depth, end >= 0 else { return }
        for row in max(0, start)...min(Self.depth - 1, end) {
            let north = -(Float(row - Self.depth / 2) + 0.5) * Self.cell
            cuts.removeAll(keepingCapacity: true)
            var j = points.count - 2
            for i in stride(from: 0, to: points.count, by: 2) {
                let a = points[i + 1], b = points[j + 1]
                if (a > north) != (b > north) {
                    let t = (north - a) / (b - a)
                    cuts.append(points[i] + t * (points[j] - points[i]))
                }
                j = i
            }
            cuts.sort()
            for pair in 0..<(cuts.count / 2) {
                let first = max(0, Self.gx(cuts[pair * 2]))
                let last = min(Self.width - 1, Self.gx(cuts[pair * 2 + 1]))
                guard first <= last else { continue }
                for col in first...last {
                    let i = row * Self.width + col
                    if bottom > 8 {
                        columns[i].underside = min(columns[i].underside, bottom)
                        columns[i].roof = max(columns[i].roof, height)
                    } else {
                        columns[i].base = max(columns[i].base, height)
                    }
                }
            }
        }
    }

    func clearance(at p: SIMD3<Float>) -> (floor: Float, ceiling: Float) {
        var low: Float = 10
        var high: Float = 380
        // The world boundary is at least 38 m inside this grid.
        for row in Self.gz(p.z - 4)...Self.gz(p.z + 4) {
            for col in Self.gx(p.x - 4)...Self.gx(p.x + 4) {
                let c = columns[row * Self.width + col]
                low = max(low, c.base + 6)
                if c.roof > 0 {
                    if p.y < (c.underside + c.roof) / 2 && c.underside > c.base + 12 {
                        high = min(high, c.underside - 6)
                    } else {
                        low = max(low, c.roof + 6)
                    }
                }
            }
        }
        return (low, high)
    }
}

private func magnitude(_ delta: SIMD3<Float>) -> Float {
    (delta.x * delta.x + delta.y * delta.y + delta.z * delta.z).squareRoot()
}

// This solo route mirrors public/js/sprint.js. Gate centres, orientation and
// crossing tests all use simulated metres, independent of AR board placement.
struct SprintGate {
    static let radius: Float = 52
    let name: String
    let center: SIMD3<Float>
    private(set) var yaw: Float = 0

    private init(_ name: String, _ x: Float, _ y: Float, _ z: Float) {
        self.name = name
        center = SIMD3(x, y, z)
    }

    private(set) var ringRadius: Float = Self.radius
    static let bay: [SprintGate] = (BayCircuit.bundled?.gates ?? []).map { g in
        var gate = SprintGate(g.name, g.x, g.y, g.z)
        gate.yaw = g.yaw
        gate.ringRadius = g.radius
        return gate
    }
    static let circuit: [SprintGate] = {
        var gates = [
            SprintGate("Merlion bend", -520, 125, -284),
            SprintGate("Esplanade", -344, 135, -580),
            SprintGate("Helix Bridge", 117, 112, -431),
            SprintGate("Flyer turn", 375, 131, -475),
            SprintGate("Flower Dome", 730, 132, -165),
            SprintGate("Supertree Grove", 505, 117, 268),
            SprintGate("South curve", 117, 135, 405),
            SprintGate("Bay finish", -245, 125, 80)
        ]
        var previous = SIMD3<Float>(-245, 125, 80)
        for i in gates.indices {
            let delta = previous - gates[i].center
            gates[i].yaw = atan2(delta.x, delta.z)
            previous = gates[i].center
        }
        return gates
    }()

    // nil means the segment never touched the plane. A negative fraction
    // means it crossed outside the hoop. A valid crossing can be in either
    // direction, including the return pass after a miss.
    func crossing(from a: SIMD3<Float>, to b: SIMD3<Float>) -> Float? {
        let x = sin(yaw), z = cos(yaw)
        let start = a - center, end = b - center
        let before = start.x * x + start.z * z
        let after = end.x * x + end.z * z
        let crosses = before * after <= 0 && before != after
        guard crosses || abs(after) <= 0.000001 else { return nil }
        let fraction: Float = crosses ? before / (before - after) : 1
        let hit = start + (end - start) * fraction
        let lateral = hit.x * z - hit.z * x
        return lateral * lateral + hit.y * hit.y <= ringRadius * ringRadius ? fraction : -1
    }

    static func medal(seconds: Double, gentle: Bool) -> String {
        if seconds <= (gentle ? 89 : 55) { return "Gold" }
        if seconds <= (gentle ? 105 : 65) { return "Silver" }
        if seconds <= (gentle ? 138 : 85) { return "Bronze" }
        return "Finisher"
    }
}

final class Flight {
    func clearForCamera(_ p: SIMD3<Float>) -> Bool {
        guard abs(p.x) < 1525, abs(p.z) < 1355 else { return true }
        let c = clearance(at: p)
        return p.y >= c.floor && p.y <= c.ceiling
    }
    let mission: String
    let gentleSprint: Bool
    private(set) var sprintTime: Double = 0
    private(set) var sprintCountdown: Double = 0
    private(set) var sprintSplits: [Double] = []
    private(set) var missedGate = false
    var countdownDigit: Int { Int(max(0, sprintCountdown - 0.000001).rounded(.up)) }
    private var gates: [SprintGate] { mission == "race" ? SprintGate.bay : SprintGate.circuit }
    var currentGate: SprintGate? {
        guard timed, gates.indices.contains(stage) else { return nil }
        return gates[stage]
    }
    var followingGate: SprintGate? {
        guard timed, gates.indices.contains(stage + 1) else { return nil }
        return gates[stage + 1]
    }
    private var timed: Bool { mission == "sprint" || mission == "race" }
    var raceProgress: Float {
        guard mission == "race", let course = BayCircuit.bundled, let total = course.gates.last?.end else { return 0 }
        guard course.gates.indices.contains(stage) else { return 1 }
        let g = course.gates[stage]
        let dx = position.x - g.x, dz = position.z - g.z
        let x = sin(g.yaw), z = cos(g.yaw)
        let side = dx * z - dz * x
        let outside = max(0, hypot(side, position.y - g.y) - g.radius)
        let remaining = hypot(dx * x + dz * z, outside)
        return (g.end - min(g.leg, max(0.01, remaining))) / total
    }
    private(set) var position = SIMD3<Float>(-245, 125, 80)
    private(set) var yaw: Float = 0
    private(set) var roll: Float = 0
    private(set) var pitch: Float = 0
    private(set) var score = 0
    private(set) var stage = 0
    // An optional host waypoint temporarily takes priority without discarding
    // the current route, parcel or score. Clearing it resumes the same stage.
    var order: (text: String, point: SIMD3<Float>)?
    private var missionTitle = ""
    private var missionHint = ""
    private var missionTarget: SIMD3<Float>?
    private var missionProgress: Float = 0
    private(set) var title: String {
        get { order?.text ?? missionTitle }
        set { missionTitle = newValue }
    }
    private(set) var hint: String {
        get {
            guard let order else { return missionHint }
            return magnitude(order.point - position) <= 45
                ? "At the marker · hold position" : "C3 marker · get within 45 m"
        }
        set { missionHint = newValue }
    }
    private(set) var target: SIMD3<Float>? {
        get { order?.point ?? missionTarget }
        set { missionTarget = newValue }
    }
    private(set) var progress: Float {
        get {
            guard let order else { return missionProgress }
            return min(1, 45 / max(1, magnitude(order.point - position)))
        }
        set { missionProgress = newValue }
    }
    private(set) var finished = false
    private(set) var bot: SIMD3<Float>?
    private(set) var elapsed: Float = 0
    private(set) var isChaser = false
    var speed: Float { magnitude(velocity) }
    var stageCount: Int { timed ? gates.count : route.count }
    var radius: Float {
        if let currentGate { return currentGate.ringRadius }
        return order == nil && route.indices.contains(stage) ? route[stage].radius : 45
    }
    var cargo: Bool { mission == "delivery" && !stage.isMultiple(of: 2) && !finished }
    private(set) var handling: [Int] = []
    var averageHandling: Int {
        guard !handling.isEmpty else { return 0 }
        return Int((Float(handling.reduce(0, +)) / Float(handling.count)).rounded())
    }

    private let route: [Checkpoint]
    private var ready: Bool { mission == "race" ? BayCircuit.grid != nil : FlightResources.terrain.ready }
    private func clearance(at p: SIMD3<Float>) -> (floor: Float, ceiling: Float) {
        mission == "race" ? BayCircuit.clearance(at: p) : FlightResources.terrain.clearance(at: p)
    }
    private var velocity = SIMD3<Float>.zero
    private var turn: Float = 0
    private var aligning = false
    private var dwell: Float = 0
    private var entrySpeed: Float?
    private var hoverTravel: Float = 0
    private var breaks = 0
    private var warningUntil: Float = 0
    private var nextHint: Float = 0
    private var practiceScore = 0
    private var practiceTime: Float = 0
    private var nextCatch: Float = 0
    private var separated = true

    init(mission: String, gentle: Bool = false, lane: Float = 0) {
        self.mission = mission
        gentleSprint = (mission == "sprint" || mission == "race") && gentle
        route = mission == "race" || mission == "tour" ? [] : FlightResources.routes[mission] ?? []
        if mission == "tour" { return }
        guard ready, mission == "tag" || timed || !route.isEmpty else {
            title = "Map unavailable"
            hint = "Check the bundled city and mission files"
            return
        }
        if let gate = currentGate {
            if mission == "race", let course = BayCircuit.bundled {
                position = course.start.position + SIMD3(cos(gate.yaw), 0, -sin(gate.yaw)) * lane
            }
            sprintCountdown = 3
            yaw = gate.yaw
            briefGate(gate)
        } else if mission == "tag" {
            practice(dt: 0)
        } else if let first = route.first {
            let delta = first.center - position
            yaw = -atan2(delta.x, -delta.z)
            brief(first)
        }
    }

    // A tracking hold freezes the simulation. Remove stored momentum and
    // queued turns without consuming mission time, cargo or checkpoint dwell.
    func holdPosition() {
        velocity = .zero
        turn = 0
        aligning = false
        roll = 0
        pitch = 0
    }

    func step(dt: Float, input: Sticks, peers: [Pilot], me: Pilot?) {
        guard ready, dt.isFinite, dt > 0, !finished,
              mission == "tag" || timed || !route.isEmpty else { return }
        // Never try to catch up minutes of simulation after an interruption.
        let dt = min(dt, 0.1)
        if timed {
            race(dt, input)
            return
        }
        let count = max(1, Int(ceil(dt * 90)))
        for _ in 0..<count {
            let step = dt / Float(count)
            elapsed += step
            integrate(step, input)
        }
        if mission == "tag" {
            tag(dt: dt, peers: peers, me: me)
        } else {
            navigate(dt: dt)
        }
    }

    private func axis(_ value: Float) -> Float {
        guard value.isFinite else { return 0 }
        if gentleSprint {
            let t = max(0, min(1, (abs(value) - 0.10) / 0.90))
            return (value < 0 ? -1 : 1) * t * (0.55 + t * 0.45)
        }
        let t = max(0, min(1, (abs(value) - 0.05) / 0.95))
        return (value < 0 ? -1 : 1) * t * (0.64 + t * 0.36)
    }

    // A single tap turns the view towards the next landmark. The pilot
    // retains control of movement, and any yaw input cancels the turn.
    func face() {
        aligning = target != nil && !finished
    }

    private func integrate(_ dt: Float, _ input: Sticks) {
        let old = velocity
        if mission == "race" {
            flyRace(dt, input)
        } else {
            let yawRate: Float = gentleSprint ? 1.24 : 2.1
            let blend = 1 - exp((gentleSprint ? -9 : -11) * dt)
            let steering = axis(input.yaw)
            if steering != 0 || target == nil { aligning = false }
            if aligning, let target {
                let delta = target - position
                let angle = atan2(-delta.x, -delta.z) - yaw
                let shortest = atan2(sin(angle), cos(angle))
                turn = min(yawRate, max(-yawRate, shortest * 9))
                if abs(shortest) < 0.015 || delta.x * delta.x + delta.z * delta.z < 1 {
                    turn = 0
                    aligning = false
                }
            } else {
                turn += (-yawRate * steering - turn) * blend
            }
            yaw += turn * dt
            if yaw > .pi { yaw -= 2 * .pi }
            if yaw < -.pi { yaw += 2 * .pi }

            let forward = axis(input.forward), strafe = axis(input.strafe)
            let ratio: Float = (gentleSprint ? 42 : 68) / max(1, (forward * forward + strafe * strafe).squareRoot())
            let c = cos(yaw), s = sin(yaw)
            let lift: Float = (gentleSprint ? 21 : 32) * axis(input.lift)
            let desired = SIMD3<Float>((strafe * c - forward * s) * ratio, lift,
                                       (-strafe * s - forward * c) * ratio)
            let gain: Float = desired == .zero ? (gentleSprint ? 10 : 8) : (gentleSprint ? 4.8 : 7)
            velocity += (desired - velocity) * (1 - exp(-gain * dt))
            // Ease back to level when the sticks centre.
            let bank: Float = -0.38 * strafe + 0.09 * turn * forward
            roll += (bank - roll) * blend
            pitch += (-0.29 * forward - pitch) * blend

        }
        let move = mission == "race" ? (old + velocity) * 0.5 : velocity
        // Independent horizontal sweeps let pilots slide along walls and
        // climb out of corners. A substep covers less than a grid cell.
        for axis in [0, 2] where move[axis] != 0 {
            var next = position
            next[axis] += move[axis] * dt
            let edge: Float = axis == 0 ? 1520 : 1350
            if abs(next[axis]) <= edge {
                let space = clearance(at: next)
                if next.y >= space.floor && next.y <= space.ceiling {
                    position = next
                    continue
                }
            }
            if abs(velocity[axis]) > 2 { warningUntil = elapsed + 0.7 }
            velocity[axis] = 0
        }
        let space = clearance(at: position)
        let y = position.y + move.y * dt
        position.y = min(space.ceiling, max(space.floor, y))
        if y != position.y { velocity.y = 0 }
    }

    // Keep the touch response, yaw integration and acceleration bounds in
    // step with public/js/flight.js. AR and map views supply a rotated stick.
    private func flyRace(_ dt: Float, _ input: Sticks) {
        let soft = gentleSprint
        let speed: Float = soft ? 42 : 68, climb: Float = soft ? 21 : 32
        let yawRate: Float = soft ? 1.24 : 2.1
        func shape(_ n: Float) -> Float {
            guard n.isFinite else { return 0 }
            let dead: Float = soft ? 0.12 : 0.085
            let t = min(1, max(0, (abs(n) - dead) / (1 - dead)))
            let linear: Float = soft ? 0.35 : 0.44
            return (n < 0 ? -t : t) * (linear + (1 - linear) * t)
        }
        let steering = shape(input.yaw), lift = shape(input.lift)
        if steering != 0 || target == nil { aligning = false }
        if aligning, let target {
            let delta = position - target
            let diff = atan2(delta.x, delta.z) - yaw
            let angle = atan2(sin(diff), cos(diff))
            turn = min(yawRate, max(-yawRate, angle * 9))
            if abs(angle) < min(0.001, yawRate * dt) {
                yaw += angle
                turn = 0
                aligning = false
            } else {
                yaw += turn * dt
            }
        } else {
            let aim = -yawRate * steering
            let rate: Float = steering == 0 || aim * turn < 0 ? 24 : (soft ? 9 : 11)
            let change = (aim - turn) * (1 - exp(-rate * dt))
            yaw += aim * dt - change / rate
            turn += change
            if steering == 0 && abs(turn) < 0.0005 { turn = 0 }
        }
        yaw = atan2(sin(yaw), cos(yaw))
        let c = cos(yaw), s = sin(yaw)
        let x = input.travel?.x ?? (c * input.strafe - s * input.forward)
        let z = input.travel?.y ?? (-s * input.strafe - c * input.forward)
        let pressure = hypot(x, z)
        let k: Float = pressure == 0 ? 0 : shape(pressure) * speed / pressure
        let dx = x * k - velocity.x, dz = z * k - velocity.z
        let error = hypot(dx, dz)
        let braking = dx * velocity.x + dz * velocity.z < 0
        let hold: Float = soft ? 5.5 : 4.9
        let limit = speed * (k == 0 ? hold : braking ? 3.25 : soft ? 1.35 : 1.75)
        let response: Float = k == 0 ? (soft ? 15 : 13) : braking ? 9 : soft ? 4.8 : 6.1
        let gain: Float = error == 0 ? 0 : min(limit * dt / error, 1 - exp(-response * dt))
        let ax = dx * gain, az = dz * gain
        velocity.x += ax
        velocity.z += az
        if k == 0 && hypot(velocity.x, velocity.z) < 0.025 {
            velocity.x = 0; velocity.z = 0
        }
        let maxLift = climb * (velocity.y * lift < 0 ? 5.2 : lift == 0 ? 4 : 3) * dt
        let vertical = (climb * lift - velocity.y) * (1 - exp((lift == 0 ? -10 : -8) * dt))
        velocity.y += max(-maxLift, min(maxLift, vertical))
        if lift == 0 && abs(velocity.y) < 0.015 { velocity.y = 0 }
        let rate = max(0.0001, dt * speed)
        let tx = 0.108 * velocity.x / speed + 0.171 * ax / rate
        let tz = 0.108 * velocity.z / speed + 0.171 * az / rate
        let scale = min(1, 0.41 / max(0.0001, hypot(tx, tz)))
        let settle = 1 - exp(-11 * dt)
        // SceneKit applies the opposite tilt sign to the WebGL mesh.
        roll += (-(tx * c - tz * s) * scale - roll) * settle
        pitch += ((tx * s + tz * c) * scale - pitch) * settle
    }

    // Network prediction never awards a gate. The room owns the course,
    // clock and finish. Ease small corrections, snap on a new grid or resume.
    func follow(_ p: RacePilot, state: RaceSnapshot, now: Double, dt: Float,
                input: Sticks, snap: Bool) {
        guard mission == "race", p.valid else { return }
        let running = state.phase == .racing && !p.done
        let seconds = max(0, now - state.startAt) / 1000
        sprintCountdown = state.phase == .countdown ? max(0.001, (state.startAt - now) / 1000) : 0
        sprintTime = p.finish.map { Double($0) / 1000 } ?? (state.phase == .lobby ? 0 : seconds)
        elapsed = Float(sprintTime)
        stage = p.gate
        score = p.gate * 100
        progress = p.progress
        missedGate = p.missed
        target = currentGate?.center
        title = currentGate.map { "\(stage + 1)/\(stageCount) · \($0.name)" } ?? "Finish"
        hint = p.blocked ? "Climb or turn" : p.missed ? "Turn back through the gate" : ""
        let age = max(0, min(0.18, Float(now - state.now) / 1000))
        let delta = min(0.1, max(0, dt))
        if running && !snap && now - state.now < 1200 {
            let steps = max(1, Int(ceil(delta * 90)))
            for _ in 0..<steps { integrate(delta / Float(steps), input) }
        }
        let reset = snap || !running || magnitude(p.position - position) > 32
        let weight: Float = reset ? 1 : 1 - exp(-delta * 10)
        position += (p.position + p.velocity * (running ? age : 0) - position) * weight
        velocity += (p.velocity - velocity) * weight
        let angle = p.yaw + p.turn * age - yaw
        yaw += atan2(sin(angle), cos(angle)) * weight
        turn += (p.turn - turn) * weight
        roll += (-p.roll - roll) * weight
        pitch += (-p.pitch - pitch) * weight
        if reset { aligning = p.align }
    }

    // Rivals take different lines through the same gate, using the same
    // full-stick speed and acceleration limits as the player.
    func botInput(_ bot: BayCircuit.Bot, against player: Flight) -> Sticks {
        guard let g = currentGate, let length = BayCircuit.bundled?.gates.last?.end else { return Sticks() }
        let c = cos(g.yaw), s = sin(g.yaw)
        let dx = g.center.x + bot.offset * c - 9 * s - position.x
        let dz = g.center.z - bot.offset * s - 9 * c - position.z
        let bearing = atan2(-dx, -dz) - yaw
        let angle = atan2(sin(bearing), cos(bearing))
        let advantage = min(1, max(0, ((raceProgress - player.raceProgress) * length - 8) / 100))
        let bend: Float = stage < 3 ? 0.075 : bot.corner
        var pace: Float = stage < 3 ? 1 : gentleSprint ? bot.gentle : bot.cruise
        pace -= 0.22 * advantage + bend * min(1, abs(angle))
        if stage == stageCount - 1 { pace -= 0.045 }
        let travel = SIMD2<Float>(dx, dz) * (pace / max(0.001, hypot(dx, dz)))
        return Sticks(yaw: max(-1, min(1, -angle * 3.5)),
                      lift: max(-0.65, min(0.65, (g.center.y - position.y) * 0.08)), travel: travel)
    }

    private func briefGate(_ gate: SprintGate) {
        title = "\(stage + 1)/\(stageCount) · \(gate.name)"
        target = gate.center
        hint = stage == 0 ? "Hold forward to start" : "Tap to face the next gate"
        nextHint = 0
    }

    private func race(_ dt: Float, _ input: Sticks) {
        let wait = min(Double(dt), sprintCountdown)
        sprintCountdown -= wait
        if sprintCountdown < 0.000001 { sprintCountdown = 0 }
        let active = Double(dt) - wait
        guard active > 0.000001 else { return }
        let count = max(1, Int(ceil(Float(active) * 90)))
        let span = active / Double(count)
        for _ in 0..<count {
            guard let gate = currentGate else { break }
            let from = position, heading = yaw
            integrate(Float(span), input)
            if let portion = gate.crossing(from: from, to: position) {
                if portion < 0 {
                    missedGate = true
                } else {
                    let split = sprintTime + span * Double(portion)
                    sprintSplits.append(split)
                    missedGate = false
                    stage += 1
                    score += 100
                    progress = Float(stage) / Float(stageCount)
                    if let next = currentGate {
                        briefGate(next)
                    } else {
                        // End at the exact point of intersection, even when
                        // one display frame spans several integration steps.
                        position = from + (position - from) * portion
                        let delta = yaw - heading
                        yaw = heading + atan2(sin(delta), cos(delta)) * portion
                        sprintTime = split
                        elapsed = Float(split)
                        finished = true
                        target = nil
                        title = mission == "race" ? "Finish" : SprintGate.medal(seconds: split, gentle: gentleSprint)
                        hint = "Circuit complete"
                        holdPosition()
                        return
                    }
                }
            }
            sprintTime += span
            elapsed = Float(sprintTime)
        }
        guard let target, elapsed >= nextHint else { return }
        nextHint = elapsed + 0.1
        let delta = target - position
        if elapsed < warningUntil { hint = "Path blocked · climb or turn" }
        else if missedGate { hint = "Missed · turn and fly back through" }
        else if cos(atan2(-delta.x, -delta.z) - yaw) < 0.7 { hint = "Tap to face the next gate" }
        else {
            let climb = Int(abs(delta.y).rounded())
            let level = climb > 25 ? "\(delta.y > 0 ? "↑" : "↓") \(climb) m" : "Fly through"
            hint = "\(Int(magnitude(delta).rounded())) m · \(level)"
        }
    }

    private func brief(_ checkpoint: Checkpoint) {
        let verb = mission == "explore" ? "Scan" : (cargo ? "Deliver" : "Collect")
        title = "\(verb) · \(checkpoint.name)"
        target = checkpoint.center
        nextHint = 0
        guidance(checkpoint)
    }

    private func guidance(_ checkpoint: Checkpoint) {
        guard elapsed >= nextHint else { return }
        nextHint = elapsed + 0.1
        let delta = checkpoint.center - position
        let distance = Int(magnitude(delta).rounded())
        if elapsed < warningUntil {
            hint = "Path blocked · climb or turn"
        } else if Float(distance) <= checkpoint.radius {
            if speed > (mission == "explore" ? 25 : 12) {
                hint = "Release sticks to hover"
            } else {
                hint = mission == "explore" ? "Scanning landmark…" : (cargo ? "Unloading parcel…" : "Loading parcel…")
            }
        } else {
            let dy = Int(abs(delta.y).rounded())
            let vertical = dy > 10 ? "\(delta.y > 0 ? "↑" : "↓") \(dy) m" : "Level"
            hint = "\(stage + 1)/\(route.count) · \(distance) m · \(vertical)"
        }
    }

    private func navigate(dt: Float) {
        let checkpoint = route[stage]
        let slowEnough = speed <= (mission == "explore" ? 25 : 12)
        let distance = magnitude(checkpoint.center - position)
        let hovering = order == nil && distance <= checkpoint.radius && slowEnough
        if mission == "delivery" {
            if order != nil {
                entrySpeed = nil
                hoverTravel = 0
                breaks = 0
            } else {
                if distance > checkpoint.radius * 1.5 { entrySpeed = nil }
                if distance <= checkpoint.radius && entrySpeed == nil { entrySpeed = speed }
                if hovering { hoverTravel += dt * speed }
                else {
                    if dwell > 0.1 { breaks += 1 }
                    hoverTravel = 0
                }
            }
        }
        if hovering {
            dwell += dt
        } else {
            dwell = 0
        }
        progress = min(1, dwell / checkpoint.hold)
        if dwell >= checkpoint.hold {
            if mission == "delivery" {
                // The same 40/60 approach and hover breakdown as the web game.
                // Handling never reduces a student's completed delivery points.
                let landing = max(0, 1 - (entrySpeed ?? speed) / 68)
                let stability = max(0, 1 - hoverTravel / (dwell * 12))
                let mark = 40 * landing + 60 * stability - Float(breaks) * 8
                handling.append(Int(max(0, mark).rounded()))
                entrySpeed = nil
                hoverTravel = 0
                breaks = 0
            }
            score += checkpoint.points
            stage += 1
            dwell = 0
            if stage == route.count {
                finished = true
                target = nil
                title = mission == "explore" ? "Skyline explored" : "Parcels delivered"
                hint = "\(score) points · \(Int(elapsed)) s"
                velocity = .zero
                pitch = 0
                roll = 0
            } else {
                progress = 0
                brief(route[stage])
            }
        } else {
            guidance(checkpoint)
        }
    }

    private func tag(dt: Float, peers: [Pilot], me: Pilot?) {
        let others = peers.filter { $0.mission == "tag" && $0.id != me?.id }
        guard let me, !others.isEmpty else {
            practice(dt: dt)
            return
        }
        bot = nil
        // Only the relay designates the chaser and awards multiplayer points.
        isChaser = me.it
        score = me.score
        stage = me.stage
        let point: (Pilot) -> SIMD3<Float> = { SIMD3($0.x, $0.y, $0.z) }
        let nearest = others.min { magnitude(point($0) - position) < magnitude(point($1) - position) }
        let focus = me.it ? nearest : others.first(where: { $0.it })
        target = focus.map(point)
        guard let focus, let target = missionTarget else {
            title = "Air tag"
            hint = "Waiting for a chaser"
            progress = 0
            return
        }
        let distance = magnitude(target - position)
        progress = min(1, 45 / max(1, distance))
        title = me.it ? "Tag · \(focus.name)" : "Evade · \(focus.name)"
        if distance <= 45 {
            hint = "Inside 45 m · separate to rearm"
        } else {
            let verb = me.it ? "Close to 45 m" : "Stay beyond 45 m"
            hint = "\(verb) · \(Int(distance.rounded())) m"
        }
    }

    private func practice(dt: Float) {
        practiceTime += dt
        let t = practiceTime
        let ghost = SIMD3<Float>(-245 + 184 * sin(t * 0.16), 125 + 28 * sin(t * 0.29),
                                 -110 - 140 * cos(t * 0.16))
        bot = ghost
        target = ghost
        isChaser = true
        let distance = magnitude(ghost - position)
        if distance > 45 { separated = true }
        if order == nil && separated && t >= nextCatch && distance <= 45 {
            practiceScore += 100
            nextCatch = t + 4
            separated = false
        }
        score = practiceScore
        stage = practiceScore / 100
        title = "Practice · Tag the bot"
        progress = min(1, 45 / max(1, distance))
        if t < nextCatch {
            hint = "Tagged +100 · \(Int(ceil(nextCatch - t))) s cooldown"
        } else if !separated {
            hint = "Move 45 m away to rearm"
        } else {
            hint = "Get within 45 m · \(Int(distance.rounded())) m"
        }
    }
}
