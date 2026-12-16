import Foundation

// Keep tour and flight camera math independent of SceneKit and AR tracking.
enum BayCamera {
    // UIKit points correspond to CSS pixels in the web map.
    static func turn(dx: Float, dy: Float) -> SIMD2<Float> {
        SIMD2(-0.006 * dx, 0.005 * dy)
    }

    static func turnWeight(dt: Float) -> Float {
        1 - exp(-6.3 * max(0, dt))
    }

    static func nearPlane(altitude: Float) -> Double {
        Double(min(24, max(1, (altitude - 315) * 0.04)))
    }

    static func angle(from: Float, to: Float, weight: Float) -> Float {
        let arc = atan2(sin(to - from), cos(to - from))
        return from + arc * weight
    }

    // Fit the full turn, including the near edge of the plinth. SceneKit
    // measures the field of view horizontally and aims at the model centre.
    static func overview(radius: Float, elevation: Float, aspect: Float, fov: Float) -> Float {
        let slope = tan(fov * .pi / 360)
        let depth = radius * cos(elevation)
        let width = radius / (0.95 * slope)
        let height = (radius * sin(elevation) + 74) * aspect / (0.91 * slope)
        return max(hypot(width, depth), height + depth)
    }
}

// scripts/bake.mjs writes these from the web renderer and simulator. All
// positions are simulated metres east/up/south, independent of ARKit anchors.
struct BayCircuit: Decodable {
    struct Point: Decodable {
        let x, y, z: Float
        var position: SIMD3<Float> { SIMD3(x, y, z) }
    }
    struct Gate: Decodable {
        let x, y, z, yaw, radius, leg, end: Float
        let name: String
    }
    struct Bot: Decodable {
        let name: String
        let seat: Int
        let lane, offset, cruise, gentle, corner: Float
    }
    struct Stop: Decodable {
        // The shared map tour specifies a footprint in city metres. SceneKit
        // uses a horizontal lens, while the web renderer uses a vertical lens.
        struct Frame: Decodable {
            let width, height, elevation: Float
            func distance(aspect: Float, fieldOfView: Float, zoom: Float) -> Float {
                let span = max(width, height * aspect)
                return max(12, span / (2 * tan(fieldOfView * .pi / 360) * zoom))
            }
        }
        let frame: Frame?
        let name: String
        let x, y, z, yaw: Float
        var center: SIMD3<Float> { SIMD3(x, y, z) }
    }
    struct Field: Decodable {
        let x0, y0, cell: Float
        let w, h: Int
        let bands: [[Float]]

        // Expand the nonzero spans once, outside the display link. Unlike a
        // single height raster this keeps space open under high bridges.
        func decode() -> [SIMD3<Float>]? {
            guard cell > 0, (1...2048).contains(w), (1...2048).contains(h),
                  bands.count == 3 else { return nil }
            var grid = [SIMD3<Float>](repeating: .zero, count: w * h)
            for (component, runs) in bands.enumerated() {
                guard runs.count.isMultiple(of: 3) else { return nil }
                for i in stride(from: 0, to: runs.count, by: 3) {
                    guard let first = Int(exactly: runs[i]), let end = Int(exactly: runs[i + 1]),
                          first >= 0, first < end, end <= grid.count else { return nil }
                    for j in first..<end { grid[j][component] = runs[i + 2] }
                }
            }
            return grid
        }
    }
    let start: Point
    let lanes: [Float]
    let colors: [UInt32]
    let gates: [Gate]
    let bots: [Bot]
    let protocolVersion: Int
    let stops: [Stop]
    let field: Field
    static let bundled: BayCircuit? = {
        #if os(iOS)
        guard let url = Bundle.main.url(forResource: "Circuit", withExtension: "json") else { return nil }
        #else
        let url = URL(fileURLWithPath: "ios/Skyport/Circuit.json")
        #endif
        guard let bytes = try? Data(contentsOf: url),
              let course = try? JSONDecoder().decode(BayCircuit.self, from: bytes),
              (course.gates.last?.end ?? 0) > 0, course.stops.count == 10,
              course.bots.map(\.seat) == [1, 2],
              course.lanes.count == 5, course.colors.count == 5 else { return nil }
        return course
    }()
    static let grid = bundled?.field.decode()
    static let gateCount = bundled?.gates.count ?? 0
    static let version = bundled?.protocolVersion ?? 0
    static func color(_ seat: Int) -> UInt32 {
        guard let c = bundled?.colors, c.indices.contains(seat) else { return 0xff803e }
        return c[seat]
    }
    static func clearance(at p: SIMD3<Float>) -> (floor: Float, ceiling: Float) {
        var low: Float = 10, high: Float = 380
        guard let f = bundled?.field, let grid else { return (low, high) }
        for dx in [-4, 0, 4] {
            let x = Int(floor((p.x + Float(dx) - f.x0) / f.cell))
            guard x >= 0, x < f.w else { continue }
            for dz in [-4, 0, 4] {
                let z = Int(floor((-p.z - Float(dz) - f.y0) / f.cell))
                guard z >= 0, z < f.h else { continue }
                let v = grid[z * f.w + x]
                low = max(low, v.x + 6)
                if v.z > 0 && p.y < (v.y + v.z) * 0.5 && v.y > v.x + 8 {
                    high = min(high, v.y - 6)
                } else {
                    low = max(low, v.z + 6)
                }
            }
        }
        return (low, high)
    }
}

// The app accepts results only from the room. These are deliberately
// Decodable, never used for the player's outbound control messages.
struct RacePilot: Decodable, Identifiable, Equatable {
    let id, name: String
    let seat: Int
    let online, ready, dnf: Bool
    let gate: Int
    let rank: Int?
    let finish: Int?
    let splits: [Int]
    let x, y, z, vx, vy, vz, yaw, pitch, roll, turn, progress: Float
    let align, blocked, missed: Bool
    var done: Bool { dnf || finish != nil }
    var position: SIMD3<Float> { SIMD3(x, y, z) }
    var velocity: SIMD3<Float> { SIMD3(vx, vy, vz) }
    var valid: Bool {
        (0..<5).contains(seat) && (0...BayCircuit.gateCount).contains(gate) && (0...1).contains(progress)
            && abs(x) <= 1530 && abs(z) <= 1360 && (0...390).contains(y) && splits.count == gate
    }
}

struct RaceSnapshot: Decodable {
    enum Phase: String, Decodable { case lobby, countdown, racing, results }
    let phase: Phase
    let heat: Int
    let now, startAt, endAt: Double
    let captain: String?
    let canStart: Bool
    let players: [RacePilot]
    var valid: Bool {
        (1...5).contains(players.count) && players.allSatisfy(\.valid)
            && Set(players.map(\.id)).count == players.count
            && Set(players.map(\.seat)).count == players.count
    }
}

struct RaceInvite: Equatable {
    static let alphabet = Array("ABCDEFGHJKLMNPQRSTUVWXYZ23456789")
    static func code() -> String { String((0..<6).map { _ in alphabet.randomElement()! }) }
    static func valid(_ s: String) -> Bool {
        s.utf8.count == 6 && s.utf8.allSatisfy { (65...90).contains($0) || (48...57).contains($0) }
    }
    let code, name: String
    let create: Bool
    let gentle: Bool
    var url: URL { URL(string: "https://chewhongjun.com/ar/?mission=race&room=" + code)! }
    var spectatorURL: URL { URL(string: "https://chewhongjun.com/c3/?room=" + code)! }
    var socketURL: URL { URL(string: "wss://chewhongjun.com/c3/live/" + code)! }

    init?(code: String, name: String, create: Bool, gentle: Bool) {
        let key = code.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        let label = String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(16))
        guard Self.valid(key), label.rangeOfCharacter(from: .alphanumerics) != nil else { return nil }
        self.code = key
        self.name = label
        self.create = create
        self.gentle = gentle
    }
}
