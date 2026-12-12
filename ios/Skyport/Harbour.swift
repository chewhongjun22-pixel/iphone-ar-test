import Foundation

/// Centripetal Catmull–Rom in the same east/south metres and at the same
/// arc-length resolution as public/js/waterfront.js. No flight state is read.
private struct HarbourLoop {
    typealias Point = SIMD2<Double>
    let speed: Double
    let offsets: [Double]
    let length: Double
    let samples: [Point]

    static let bay = HarbourLoop(5.3, [0.08, 0.43, 0.78], [
        [-492,-270], [-441,-433], [-294,-455], [-154,-345], [-153,-212],
        [-261,-73], [-305,104], [-406,285], [-487,213], [-548,35]
    ])
    static let channel = HarbourLoop(6.4, [0.03, 0.54], [
        [389,-414], [605,-422], [733,-737], [791,-646], [862,-361],
        [1127,-101], [1219,82], [1112,48], [812,-116], [565,-234], [377,-313]
    ])
    static let quay = HarbourLoop(3.3, [0.29], [
        [-1058,-408], [-1080,-350], [-1043,-282], [-940,-224], [-865,-233],
        [-923,-275], [-991,-350]
    ])

    private init(_ speed: Double, _ offsets: [Double], _ points: [Point]) {
        self.speed = speed
        self.offsets = offsets
        let count = points.count
        func curve(_ f: Double) -> Point {
            let u = f * Double(count)
            let i = Int(u)
            let a = points[(i + count - 1) % count], b = points[i % count]
            let c = points[(i + 1) % count], d = points[(i + 2) % count]
            let t0 = sqrt(hypot(a.x-b.x, a.y-b.y))
            let t1 = sqrt(hypot(b.x-c.x, b.y-c.y))
            let t2 = sqrt(hypot(c.x-d.x, c.y-d.y))
            let incoming: Point = (b-a)/t0 - (c-a)/(t0+t1)
            let outgoing: Point = (d-c)/t2 - (d-b)/(t1+t2)
            let start: Point = incoming * t1 + (c-b)
            let end: Point = outgoing * t1 + (c-b)
            let cubic: Point = (b-c)*2.0 + (start+end)
            let quadratic: Point = (c-b)*3.0 - start*2.0 - end
            let s = u - Double(i)
            let x: Point = quadratic + cubic*s
            return b + (start + x*s)*s
        }
        let divisions = 640
        var distances = [0.0]
        var previous = points[0]
        for i in 1...divisions {
            let next = curve(Double(i)/Double(divisions))
            let delta = next - previous
            distances.append(distances[i-1] + hypot(delta.x, delta.y))
            previous = next
        }
        let metres = distances[divisions]
        length = metres
        let segments = Int(ceil(metres / 1.5))
        var chain = [Point]()
        chain.reserveCapacity(segments+1)
        var j = 1
        for i in 0..<segments {
            let target = metres * Double(i) / Double(segments)
            while j < divisions && distances[j] < target { j += 1 }
            let f = (target - distances[j-1]) / (distances[j] - distances[j-1])
            chain.append(curve((Double(j-1) + f) / Double(divisions)))
        }
        chain.append(points[0])
        samples = chain
    }

    func at(_ distance: Double) -> Point {
        let cycles = distance / length
        let p = (cycles - floor(cycles)) * Double(samples.count - 1)
        let i = min(samples.count - 2, Int(p))
        return samples[i] + (samples[i+1] - samples[i]) * (p - Double(i))
    }
}

#if canImport(SceneKit) && canImport(UIKit)
import SceneKit
import UIKit

@MainActor
final class Harbour {
    private struct Launch {
        let boat: SCNNode
        let wake: SCNNode
        let loop: HarbourLoop
        let offset: Double
        let scale: Double
    }

    private var launches: [Launch] = []
    private var last: Double?
    private var runningTime: Double = 0
    private var still = false

    init(world: SCNNode) {
        // Twelve nodes, two shared meshes, no individual light sources.
        let hull = Self.hullGeometry(), foam = Self.wakeGeometry()
        for route in [HarbourLoop.bay, .channel, .quay] {
            for (i, offset) in route.offsets.enumerated() {
                let boat = SCNNode(geometry: hull), wake = SCNNode(geometry: foam)
                boat.name = "River launch"
                wake.name = "Stern wake"
                boat.castsShadow = false
                wake.castsShadow = false
                let scale = route.speed < 4 ? 0.72 : 1.02 + Double(i)*0.12
                boat.simdScale = SIMD3(repeating: Float(scale))
                world.addChildNode(boat)
                world.addChildNode(wake)
                launches.append(Launch(boat: boat, wake: wake, loop: route,
                                       offset: offset*route.length, scale: scale))
            }
        }
        still = UIAccessibility.isReduceMotionEnabled
        pose()
    }

    /// Accept monotonic seconds. Pause rather than skipping ahead on a long
    /// app interruption. Reduce Motion freezes the fleet and removes foam.
    func update(time: Double) {
        guard time.isFinite else { return }
        let delta = time - (last ?? time)
        if last != nil && delta >= 0 && delta < 1.0/24.0 { return }
        last = time
        let reduced = UIAccessibility.isReduceMotionEnabled
        if reduced && still { return }
        if !reduced && !still && delta > 0 && delta < 1 { runningTime += delta }
        still = reduced
        pose()
    }

    private func pose() {
        for ship in launches {
            let d = ship.offset + runningTime * ship.loop.speed
            let centre = ship.loop.at(d), ahead = ship.loop.at(d+1) - centre
            let phase = runningTime * 1.7 + ship.offset
            let bob = still ? 0.0 : 0.055*sin(phase)
            ship.boat.simdPosition = SIMD3(Float(centre.x), Float(0.35+bob), Float(centre.y))
            ship.boat.eulerAngles.y = Float(atan2(ahead.x, ahead.y))
            ship.wake.isHidden = still
            if still { continue }
            // Aim the ribbon down the previous stretch of the same loop,
            // keeping the stern attached while rounding a bend.
            let stern = centre - ahead * (7.25 * ship.scale / max(0.01, hypot(ahead.x, ahead.y)))
            let delta = stern - ship.loop.at(d - 30*ship.scale)
            let spread = ship.scale * (1 + 0.035*sin(phase*1.61))
            ship.wake.simdPosition = SIMD3(Float(stern.x), 0.54, Float(stern.y))
            ship.wake.eulerAngles.y = Float(atan2(delta.x, delta.y))
            ship.wake.simdScale = SIMD3(Float(spread), 1, Float(hypot(delta.x, delta.y)))
            ship.wake.opacity = CGFloat(0.75 + 0.12*sin(phase*2.4))
        }
    }

    // Baked per-face colours follow the same linear RGBA layout as Marina.bin.
    private struct Mesh {
        typealias P = SIMD3<Float>
        var vertices: [Float] = []
        var indices: [UInt16] = []

        mutating func face(_ a: P, _ b: P, _ c: P, _ d: P, _ rgb: P,
                           _ alpha: SIMD4<Float> = .init(repeating: 1)) {
            let start = UInt16(vertices.count/7)
            for (i, p) in [a,b,c,d].enumerated() {
                vertices.append(contentsOf: [p.x,p.y,p.z,rgb.x,rgb.y,rgb.z,alpha[i]])
            }
            indices.append(contentsOf: [start,start+1,start+2,start,start+2,start+3])
        }

        mutating func block(_ centre: P, _ size: P, _ colour: P) {
            let lo = centre - size*0.5, hi = centre + size*0.5
            let a = P(lo.x,hi.y,lo.z), b = P(lo.x,hi.y,hi.z)
            let c = P(hi.x,hi.y,hi.z), d = P(hi.x,hi.y,lo.z)
            let down = P(0,size.y,0)
            face(a,b,c,d,colour)
            face(a,a-down,b-down,b,colour*0.70)
            face(c,c-down,d-down,d,colour*0.58)
            face(b,b-down,c-down,c,colour*0.83)
            face(d,d-down,a-down,a,colour*0.63)
        }

        @MainActor
        func geometry(wake: Bool = false) -> SCNGeometry {
            let packed = vertices.withUnsafeBytes { Data($0) }
            func source(_ type: SCNGeometrySource.Semantic, _ count: Int, _ offset: Int) -> SCNGeometrySource {
                SCNGeometrySource(data: packed, semantic: type, vectorCount: vertices.count/7,
                                  usesFloatComponents: true, componentsPerVector: count,
                                  bytesPerComponent: 4, dataOffset: offset, dataStride: 28)
            }
            let faces = SCNGeometryElement(indices: indices, primitiveType: .triangles)
            let mesh = SCNGeometry(sources: [source(.vertex,3,0),source(.color,4,12)], elements: [faces])
            let mat = SCNMaterial()
            mat.lightingModel = .constant
            mat.diffuse.contents = UIColor.white
            mat.isDoubleSided = true
            if wake {
                mat.writesToDepthBuffer = false
                mat.blendMode = .alpha
                mat.transparencyMode = .aOne
            }
            mesh.materials = [mat]
            return mesh
        }
    }

    private static func hullGeometry() -> SCNGeometry {
        var mesh = Mesh()
        let deck: SIMD3<Float> = [0.46,0.26,0.13], wood: SIMD3<Float> = [0.08,0.16,0.18]
        let outline: [(Float,Float)] = [(-8.4,2.4),(-6.4,2.9),(4.7,2.9),(7.6,2),(9.2,0.07)]
        for i in 1..<outline.count {
            let (z,a) = outline[i-1], (w,b) = outline[i]
            mesh.face([-a,1.27,z],[-b,1.27,w],[b,1.27,w],[a,1.27,z],deck)
            for sign: Float in [-1,1] {
                let u = sign*a, v = sign*b
                mesh.face([u*0.8,-0.1,z],[u,1.27,z],[v,1.27,w],[v*0.8,-0.1,w],wood)
            }
        }
        mesh.face([-1.92,-0.1,-8.4],[-2.4,1.27,-8.4],[2.4,1.27,-8.4],[1.92,-0.1,-8.4],wood)
        let ivory: SIMD3<Float> = [0.75,0.68,0.53], glow: SIMD3<Float> = [1,0.69,0.34]
        mesh.block([0,1.57,-0.65],[4.86,0.61,11.5],ivory)
        mesh.block([0,2.55,-0.65],[4.65,1.42,11],glow)
        mesh.block([0,3.37,-0.65],[5.33,0.28,11.9],ivory)
        mesh.block([0,3.6,-0.65],[4.55,0.20,11.1],[0.39,0.10,0.05])
        mesh.block([0,3.87,1.9],[1.85,0.38,2.36],ivory)
        mesh.block([0,4.61,2.46],[0.13,1.53,0.13],ivory)
        mesh.block([0,5.45,2.46],[0.38,0.38,0.38],[1,0.93,0.82])
        for sign: Float in [-1,1] {
            mesh.block([sign*2.77,1.41,-0.4],[0.17,0.26,12.2],ivory)
            for i in 0...6 {
                mesh.block([sign*2.39,2.54,-6.15+Float(i)*1.83],[0.17,1.43,0.13],wood)
            }
        }
        return mesh.geometry()
    }

    private static func wakeGeometry() -> SCNGeometry {
        var foam = Mesh()
        let white: SIMD3<Float> = [0.56,0.79,0.83]
        for i in 0..<14 {
            let a = Float(i)/14, b = Float(i+1)/14
            let p = 2 + a*5 + 0.29*sin(a*30), q = 2 + b*5 + 0.29*sin(b*30)
            let start = (1-a)*0.66, end = (1-b)*0.66
            for sign: Float in [-1,1] {
                let x = p*sign, y = q*sign
                foam.face([x,0,-a],[y,0,-b],[y+sign*1.75,0,-b],[x+sign*1.75,0,-a],
                          white,[start,end,0,0])
                foam.face([x,0,-a],[y,0,-b],[y*0.45,0,-b],[x*0.45,0,-a],
                          white,[start,end,0,0])
            }
        }
        return foam.geometry(wake: true)
    }
}
#endif
