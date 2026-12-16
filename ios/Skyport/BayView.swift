import SwiftUI
import UIKit
import SceneKit
import ARKit
import AVFoundation
import simd

/// The game clock belongs to the session. Neither SceneKit's renderer nor ARKit's
/// camera frame callback advances game time, even when the camera is interrupted.
@MainActor
struct BayView: UIViewRepresentable {
    let renderer: BayRenderer

    func makeCoordinator() -> BayRenderer { renderer }

    func makeUIView(context: Context) -> UIView {
        let host = UIView(frame: .zero)
        host.backgroundColor = UIColor(red: 0.05, green: 0.08, blue: 0.13, alpha: 1)
        renderer.mount(in: host)
        return host
    }

    func updateUIView(_ uiView: UIView, context: Context) {}

    static func dismantleUIView(_ uiView: UIView, coordinator: BayRenderer) {
        coordinator.stop()
    }
}

@MainActor
final class BayRenderer: NSObject, ObservableObject, ARSCNViewDelegate {
    enum Placement {
        case flat, scanning, preview, anchoring, placed, interrupted, unavailable
    }
    @Published private(set) var placement = Placement.flat
    @Published private(set) var message = ""
    var canFly: Bool { placement == .flat || placement == .placed }
    var canCancelMove: Bool { previousLayout != nil && !failed }

    private func transition(to state: Placement) {
        if placement != state { placement = state }
    }

    private weak var host: UIView?
    private let screen = SCNView(frame: .zero)
    private let scene = SCNScene()
    private let camera = SCNNode()
    private let world = SCNNode()
    private lazy var harbour = Harbour(world: world)
    private var aircraft = Models.drone(hex: 0xff803e)
    private var lane = 0
    private var rotors: [SCNNode] = []
    private var tour: BayCircuit.Stop?
    private var tourClock: Float = 0
    private var tourZoom: Float = 1
    private let tourPin = SCNNode()
    private let practice = Models.drone(hex: 0x6ae9ff, fleet: true)
    private let parcel = SCNNode()
    private let crate = SCNNode()
    private let cable = SCNNode()
    private var loaded = false
    private var cargoTransition: Float = 1
    private var swing = SIMD2<Float>.zero
    private var swingRate = SIMD2<Float>.zero
    private var previousPoint = SIMD3<Float>.zero
    private var travel = SIMD3<Float>.zero
    private var cameraSpeed: Float = 0
    private var reduceMotion = false
    private var nextPowerCheck: CFTimeInterval = 0
    private var coolUntil: CFTimeInterval = 0
    private let aim = SCNNode()
    private let beacon = SCNNode()
    private let marker = SCNNode()
    private let halo = SCNNode()
    private let sprintRing = SCNNode()
    private let nextRing = SCNNode()
    private let skyColor = UIColor(red: 0.70, green: 0.82, blue: 0.91, alpha: 1)
    private var remotes: [String: (node: SCNNode, chaser: Bool)] = [:]
    private var mode = "Chase"
    private var snap = true
    private var lastFrame: CFTimeInterval = 0
    private var heading: Float = 0
    private var orbitYaw: Float = 2.35
    private var orbitElevation: Float = 0.63
    private var orbitDistance: Float = 1430
    private var shownYaw: Float = 2.35
    private var shownElevation: Float = 0.63
    private var tourRange: Float = 0
    private var smoothedCenter = SIMD3<Float>.zero
    private var arm: Float = 0

    // Keep the real-world transform entirely outside of the gameplay model.
    // A tabletop can be turned or moved without changing any network positions.
    private var ar: ARSCNView?
    private var anchor: ARAnchor?
    private let reticle = SCNNode()
    private var preview: simd_float4x4?
    private var lastProbe: CFTimeInterval = 0
    private var placingSince: CFTimeInterval = 0
    private var arWidth: Float = 0.94
    private var arYaw: Float = 0
    private var previousLayout: (width: Float, yaw: Float)?
    private var requestingCamera = false
    private var startedAt: CFTimeInterval = 0
    private var interrupted = false
    private var failed = false
    private var reviewing = false
    private var lastCameraTimestamp: TimeInterval = -1
    private var lastCameraUpdate: CFTimeInterval = 0
    private let placementHint = "Aim at a well-lit table and move slowly."

    override init() {
        super.init()
        let lens = SCNCamera()
        lens.zNear = 1
        lens.zFar = 7600
        lens.projectionDirection = .horizontal
        lens.fieldOfView = 78
        camera.camera = lens
        scene.rootNode.addChildNode(camera)
        scene.background.contents = daySky()
        scene.fogColor = skyColor
        scene.fogStartDistance = 780
        scene.fogEndDistance = 2900
        scene.fogDensityExponent = 1.4
        scene.rootNode.addChildNode(world)

        // This underlay conceals the edge of the map in low flight. It never
        // enters the AR scene, so the tabletop stops at the actual map bounds.
        let water = primitive(SCNPlane(width: 12000, height: 12000),
                              color: UIColor(red: 0.21, green: 0.44, blue: 0.52, alpha: 1))
        water.eulerAngles.x = -.pi / 2
        water.position.y = -8
        scene.rootNode.addChildNode(water)
        world.addChildNode(Models.city())
        world.addChildNode(aircraft)
        rotors = aircraft.childNodes.filter { $0.name?.hasPrefix("Rotor ") == true }
        tourPin.isHidden = true
        world.addChildNode(tourPin)
        world.addChildNode(practice)
        practice.isHidden = true
        world.addChildNode(aim)
        world.addChildNode(marker)
        world.addChildNode(halo)
        aim.isHidden = true
        marker.isHidden = true
        halo.isHidden = true
        installLights()
        installMarkers()
        installParcel()
        installReticle()
        screen.scene = scene
        screen.pointOfView = camera
        adaptRendering(at: CACurrentMediaTime())
        screen.isPlaying = true
        let pan = UIPanGestureRecognizer(target: self, action: #selector(orbit(_:)))
        pan.maximumNumberOfTouches = 1
        screen.addGestureRecognizer(pan)
        screen.addGestureRecognizer(UIPinchGestureRecognizer(target: self, action: #selector(zoom(_:))))
        NotificationCenter.default.addObserver(self, selector: #selector(suspendSession),
                                               name: UIApplication.willResignActiveNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(resumeSession),
                                               name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    fileprivate func mount(in host: UIView) {
        self.host = host
        fit(screen, in: host)
        screen.isPlaying = true
        snap = true
        if mode == "AR" {
            Task { @MainActor [weak self] in self?.startAR() }
        }
    }

    private func fit(_ view: UIView, in parent: UIView) {
        view.frame = parent.bounds
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        parent.addSubview(view)
    }

    private func hint(_ text: String) {
        if message != text { message = text }
    }

    // SceneKit can draw fewer frames without changing the simulation clock.
    // Keep the lower setting briefly after recovery to avoid reallocating
    // the colour and depth buffers repeatedly around a thermal threshold.
    private func adaptRendering(at now: CFTimeInterval) {
        nextPowerCheck = now + 2
        let state = ProcessInfo.processInfo.thermalState
        if state == .serious || state == .critical { coolUntil = now + 15 }
        let warm = now < coolUntil
        let fps = warm ? 30 : 60
        let samples: SCNAntialiasingMode = warm || state == .fair ? .none : .multisampling2X
        let views: [SCNView?] = [screen, ar]
        for case let view? in views {
            if view.preferredFramesPerSecond != fps { view.preferredFramesPerSecond = fps }
            if view.antialiasingMode != samples { view.antialiasingMode = samples }
        }
    }

    func setView(_ mode: String) {
        guard ["Chase", "Cockpit", "Tabletop", "AR"].contains(mode) else { return }
        guard self.mode != mode else { return }
        self.mode = mode
        snap = true
        if mode == "AR" {
            transition(to: .scanning)
            startAR()
        } else {
            removeAR()
            transition(to: .flat)
            hint("")
        }
    }

    func recenter() {
        orbitYaw = 2.35
        orbitElevation = 0.63
        orbitDistance = 1430
        if let tour { visit(tour) }
        snap = true
        if mode == "AR" {
            // A retry replaces the tracking origin, not the user's chosen scale.
            startAR()
        }
    }

    func beginMove() {
        guard placement == .placed, anchor != nil else { return }
        // Keep the current anchor until the new placement is confirmed.
        previousLayout = (arWidth, arYaw)
        world.isHidden = true
        lastProbe = 0
        transition(to: .scanning)
        hint(placementHint)
    }

    func cancelMove() {
        guard let previousLayout else { return }
        arWidth = previousLayout.width
        arYaw = previousLayout.yaw
        self.previousLayout = nil
        reticle.isHidden = true
        preview = nil
        placingSince = CACurrentMediaTime()
        transition(to: .anchoring)
        hint("Restoring Marina Bay.")
    }

    func pauseForResults() {
        reviewing = true
        suspendSession()
    }

    func resumeAfterResults() {
        reviewing = false
        lastFrame = 0
        resumeSession()
    }

    func stop() {
        removeAR()
        host = nil
        screen.isPlaying = false
        screen.removeFromSuperview()
        for remote in remotes.values { remote.node.removeFromParentNode() }
        remotes.removeAll()
        loaded = false
        cargoTransition = 1
        parcel.isHidden = true
        snap = true
        lastFrame = 0
    }

    // Continue polling ARKit while the mission clock is stopped, so we can
    // acquire the first anchor and recover from a tracking interruption.
    func prepareFrame() -> Bool {
        guard host != nil, !reviewing else { return false }
        if let ar { updateAR(ar, now: CACurrentMediaTime()) }
        return canFly
    }

    func update(flight: Flight, peers: [Pilot], me: String) {
        guard host != nil else { return }
        let now = CACurrentMediaTime()
        let dt = Float(min(0.1, max(0, now - lastFrame)))
        lastFrame = now
        if now >= nextPowerCheck { adaptRendering(at: now) }
        reduceMotion = UIAccessibility.isReduceMotionEnabled
        if flight.mission == "tour" {
            updateTour(dt: dt)
            return
        }
        let point = flight.position
        // Use the observed displacement, so a wall that stops the aircraft
        // also stops the camera from anticipating the pilot's stick input.
        let oldTravel = travel
        if snap || dt < 0.001 || simd_length_squared(point - previousPoint) > 144 {
            travel = .zero
            cameraSpeed = 0
        } else {
            let measured = (point - previousPoint) / dt
            let bounded = measured * min(1, 76 / max(1, simd_length(measured)))
            travel += (bounded - travel) * (1 - exp(-dt * 8))
            cameraSpeed += (min(1, simd_length(travel) / 68) - cameraSpeed) * (1 - exp(-dt * 5))
        }
        previousPoint = point
        let isModel = mode == "Tabletop" || ar != nil
        let effective = mode == "AR" && ar == nil ? "Chase" : mode
        let racing = flight.mission == "race"
        let portrait = screen.bounds.height > screen.bounds.width
        let droneScale: Float = racing ? (isModel ? 1.12 : portrait ? 0.80 : 0.65) : (isModel ? 2.1 : 1)
        aircraft.simdPosition = point
        aircraft.simdScale = SIMD3(repeating: droneScale)
        aircraft.simdOrientation = yawRotation(flight.yaw)
            * simd_quatf(angle: flight.pitch, axis: [1, 0, 0])
            * simd_quatf(angle: flight.roll, axis: [0, 0, 1])
        aircraft.isHidden = effective == "Cockpit"
        for (i, prop) in rotors.enumerated() {
            let bank = flight.roll * (i.isMultiple(of: 2) ? 0.6 : -0.6)
            let lean = flight.pitch * (i < 2 ? 0.6 : -0.6)
            let rpm = 0.89 + 0.34 * cameraSpeed + travel.y * 0.009 + bank + lean
            prop.action(forKey: "spin")?.speed = CGFloat(max(0.35, min(1.82, rpm)))
        }
        let acceleration = snap ? SIMD3<Float>.zero : (travel - oldTravel) / max(0.001, dt)
        updateCargo(flight, acceleration: acceleration, scale: droneScale, dt: dt)
        halo.isHidden = !isModel
        halo.simdPosition = point
        halo.simdOrientation = yawRotation(flight.yaw)
        let ambientTime: Float = reduceMotion ? 0 : flight.elapsed
        harbour.update(time: Double(ambientTime))
        halo.simdScale = SIMD3(repeating: (racing ? 0.62 : 1) + 0.04 * sin(ambientTime * 4))

        practice.isHidden = flight.bot == nil
        if let bot = flight.bot {
            let delta = bot - practice.simdPosition
            practice.simdPosition = bot
            practice.simdScale = SIMD3(repeating: droneScale)
            if abs(delta.x) + abs(delta.z) > 0.001 {
                practice.simdOrientation = yawRotation(atan2(-delta.x, -delta.z))
            }
        }
        updatePeers(peers, me: me, scale: droneScale, dt: dt)
        // A race has an oriented vertical gate, not a spherical hover zone.
        // The gold gate is active. The cyan outline previews the next turn.
        func positionRing(_ node: SCNNode, _ gate: SprintGate?) {
            node.isHidden = gate == nil
            guard let gate else { return }
            node.simdPosition = gate.center
            node.simdScale = SIMD3(repeating: gate.ringRadius / SprintGate.radius)
            node.simdOrientation = yawRotation(gate.yaw)
        }
        positionRing(sprintRing, flight.currentGate)
        positionRing(nextRing, flight.followingGate)
        aim.isHidden = flight.target == nil || flight.currentGate != nil
        marker.isHidden = racing || flight.target == nil
        if let target = flight.target {
            aim.simdPosition = target
            let radius = flight.radius
            aim.simdScale = SIMD3(repeating: radius)
            aim.eulerAngles.y = ambientTime * 0.8
            marker.simdPosition = target + SIMD3(0, radius + 12 + 4 * sin(ambientTime * 3), 0)
            marker.eulerAngles.y = ambientTime * 1.8
            beacon.simdScale.y = target.y / radius
            beacon.simdPosition.y = -0.5 * target.y / radius
        }

        if ar == nil {
            frameCamera(flight, mode: effective, dt: dt)
            camera.camera?.zNear = BayCamera.nearPlane(altitude: camera.simdPosition.y)
        }
        snap = false
    }

    func setLane(_ seat: Int) {
        guard seat != lane else { return }
        lane = seat
        aircraft.removeFromParentNode()
        aircraft = Models.drone(hex: BayCircuit.color(seat))
        world.addChildNode(aircraft)
        rotors = aircraft.childNodes.filter { $0.name?.hasPrefix("Rotor ") == true }
    }

    func visit(_ stop: BayCircuit.Stop) {
        tour = stop
        let overview = stop.name == "Marina Bay"
        // Only a preset takes the shortest arc. A long drag keeps its sign.
        orbitYaw = BayCamera.angle(from: shownYaw, to: stop.yaw, weight: 1)
        tourZoom = 1
        orbitElevation = stop.frame?.elevation ?? (overview ? 0.805 : 0.57)
        orbitDistance = stop.name == "Raffles Place" ? 1030 : 670
        tourPin.isHidden = overview || (stop.frame != nil && ar == nil)
        tourPin.simdPosition = stop.center + SIMD3(0, 32, 0)
        aircraft.isHidden = true
        halo.isHidden = true
        // An AR tour selection highlights a landmark without moving the anchor.
    }

    // Orbit around the centre instead of taking a shortcut through the city.
    private func orbitArm(distance: Float, dt: Float) -> SIMD3<Float> {
        let k: Float = snap || reduceMotion ? 1 : BayCamera.turnWeight(dt: dt)
        shownYaw += (orbitYaw - shownYaw) * k
        shownElevation += (orbitElevation - shownElevation) * k
        let side = distance * cos(shownElevation)
        return SIMD3(side * sin(shownYaw), distance * sin(shownElevation), side * cos(shownYaw))
    }

    private func updateTour(dt: Float) {
        guard let tour else { return }
        if !reduceMotion { tourClock += dt }
        harbour.update(time: Double(tourClock))
        // Keep the locator on a full AR table without covering a close-up.
        tourPin.isHidden = tour.name == "Marina Bay" || (tour.frame != nil && ar == nil && tourZoom > 0.48)
        if ar != nil { return }
        let h = max(1, screen.bounds.height)
        let aspect = Float(screen.bounds.width / h)
        let scale = min(1.7, max(1, aspect * 0.87))
        let lens: Float = aspect < 1 ? 62 : 74
        let distance: Float
        if tour.name == "Marina Bay", let field = BayCircuit.bundled?.field {
            let radius = hypot(field.x0, field.y0) + 18
            distance = BayCamera.overview(radius: radius, elevation: orbitElevation,
                                          aspect: aspect, fov: lens) / tourZoom
        } else {
            distance = tour.frame?.distance(aspect: aspect, fieldOfView: lens, zoom: tourZoom)
                ?? (orbitDistance * scale)
        }
        let weight: Float = snap || reduceMotion ? 1 : 1 - exp(-dt * 6)
        smoothedCenter += (tour.center - smoothedCenter) * weight
        tourRange += (distance - tourRange) * weight
        camera.simdPosition = smoothedCenter + orbitArm(distance: tourRange, dt: dt)
        camera.camera?.projectionDirection = .horizontal
        camera.camera?.fieldOfView = CGFloat(lens)
        camera.camera?.zNear = BayCamera.nearPlane(altitude: camera.simdPosition.y)
        camera.camera?.zFar = 18000
        camera.simdLook(at: smoothedCenter)
        scene.fogStartDistance = CGFloat(max(700, tourRange - 450))
        scene.fogEndDistance = CGFloat(max(3000, tourRange + 2100))
        snap = false
    }

    // Take the inverse of the projected horizontal axes at the drone. This
    // keeps the right stick screen-relative after orbiting or turning the AR
    // board, including perspective, while leaving world coordinates untouched.
    func relativeStick(_ input: Sticks, at position: SIMD3<Float>) -> Sticks {
        guard mode == "Tabletop" || mode == "AR",
              let eye = mode == "AR" ? ar?.pointOfView : camera else { return input }
        let local = simd_inverse(eye.simdWorldTransform) * world.simdWorldTransform
        let p = local * SIMD4<Float>(position, 1)
        let right = input.strafe, up = input.forward
        let amount = min(1, hypot(right, up))
        let column = local.columns.0, other = local.columns.2
        let a = simd_normalize(SIMD3<Float>(column.x, column.y, column.z))
        let b = simd_normalize(SIMD3<Float>(other.x, other.y, other.z))
        let z = max(0.0001, -p.z)
        let ax = a.x + (p.x / z) * a.z, az = b.x + (p.x / z) * b.z
        let bx = a.y + (p.y / z) * a.z, bz = b.y + (p.y / z) * b.z
        var dir = SIMD2<Float>(az * up - bz * right, bx * right - ax * up)
        if p.z >= 0 || az * bx - ax * bz < 0.05 {
            dir = SIMD2<Float>(a.x * right + b.x * up, b.x * right - a.x * up)
        }
        var result = input
        result.travel = dir * (amount / max(0.00001, simd_length(dir)))
        return result
    }

    private func yawRotation(_ angle: Float) -> simd_quatf {
        simd_quatf(angle: angle, axis: [0, 1, 0])
    }

    private func updatePeers(_ peers: [Pilot], me: String, scale: Float, dt: Float) {
        let present = Set(peers.map(\.id))
        for id in Array(remotes.keys) where !present.contains(id) || id == me {
            remotes.removeValue(forKey: id)?.node.removeFromParentNode()
        }
        let weight = 1 - exp(-dt * 12)
        for p in peers where p.id != me {
            let dest = SIMD3<Float>(p.x, p.y, p.z)
            let orientation = yawRotation(p.yaw)
                * simd_quatf(angle: p.pitch ?? 0, axis: [1, 0, 0])
                * simd_quatf(angle: p.roll ?? 0, axis: [0, 0, 1])
            if remotes[p.id]?.chaser != p.it {
                remotes[p.id]?.node.removeFromParentNode()
                let accent = p.seat.map { BayCircuit.color($0) } ?? (p.it ? 0xff6278 : 0x6ae9ff)
                let node = Models.drone(hex: accent, fleet: true)
                node.simdPosition = dest
                node.simdOrientation = orientation
                world.addChildNode(node)
                remotes[p.id] = (node, p.it)
            }
            guard let node = remotes[p.id]?.node else { continue }
            let difference = dest - node.simdPosition
            let blend: Float = simd_length_squared(difference) > 40000 ? 1 : weight
            node.simdPosition += difference * blend
            node.simdOrientation = simd_slerp(node.simdOrientation, orientation, blend)
            node.simdScale = SIMD3(repeating: scale)
            // Non-contact racing. A very close pass never fills the player's view.
            if p.seat != nil {
                let separation = simd_length(node.simdPosition - aircraft.simdPosition)
                node.opacity = CGFloat(min(1, max(0.15, (separation - 4) / 9)))
            }
        }
    }

    private func frameCamera(_ f: Flight, mode: String, dt: Float) {
        let p = f.position
        let diff = f.yaw - heading
        heading += atan2(sin(diff), cos(diff)) * (snap || reduceMotion ? 1 : 1 - exp(-dt * 14))
        let forward = SIMD3<Float>(-sin(heading), 0, -cos(heading))
        let lens = camera.camera
        let speed: Float = reduceMotion ? 0 : cameraSpeed
        let portrait = screen.bounds.height > screen.bounds.width
        lens?.projectionDirection = portrait ? .vertical : .horizontal
        lens?.fieldOfView = CGFloat((portrait ? 67 : 76) + 6 * speed)
        switch mode {
        case "Tabletop":
            scene.fogStartDistance = 2850
            scene.fogEndDistance = 4900
            let focus = reduceMotion ? p : p + ((f.target ?? p) - p) * 0.28
            smoothedCenter += (focus - smoothedCenter) * (snap ? 1 : 1 - exp(-dt * 3))
            camera.simdPosition = smoothedCenter + orbitArm(distance: orbitDistance, dt: dt)
            lens?.fieldOfView = portrait ? 82 : 72
            camera.simdLook(at: smoothedCenter)
        case "Cockpit":
            scene.fogStartDistance = 780
            scene.fogEndDistance = 2900
            camera.simdPosition = p + SIMD3(0, 2, 0)
            let gain: Float = reduceMotion ? 0 : 1
            camera.simdOrientation = yawRotation(f.yaw)
                * simd_quatf(angle: -0.06 + f.pitch * 0.21 * gain, axis: [1, 0, 0])
                * simd_quatf(angle: f.roll * 0.36 * gain, axis: [0, 0, 1])
        default:
            scene.fogStartDistance = 780
            scene.fogEndDistance = 2900
            // Lead mostly sideways and upward. Reversing must not swing the
            // camera around the drone. Preserve world-up through every bank.
            let sideways = travel - forward * simd_dot(travel, forward)
            var lead = reduceMotion ? SIMD3<Float>.zero : sideways * 0.18
            lead.y = max(-4, min(4, lead.y))
            let offset = -forward * (79 + 8 * speed) + SIMD3(0, 26 + 2 * speed, 0)
            // Pull the camera in immediately on obstruction and ease it out
            // again as the pilot clears a building or passes under SkyPark.
            var clearance: Float = 1
            for i in 1...24 {
                if !f.clearForCamera(p + offset * (Float(i) / 24)) {
                    clearance = Float(i - 1) / 24
                    break
                }
            }
            if snap || clearance < arm {
                arm = clearance
            } else {
                arm += (clearance - arm) * (1 - exp(-dt * 4.2))
            }
            if arm < 0.32 { aircraft.isHidden = true }
            camera.simdPosition = p + offset * arm
            camera.simdLook(at: p + forward * 44 + SIMD3(0, 3, 0) + lead * arm)
        }
    }

    @objc private func orbit(_ gesture: UIPanGestureRecognizer) {
        guard mode == "Tabletop" else { return }
        if !snap && (gesture.state == .began || gesture.state == .cancelled) {
            orbitYaw = shownYaw
            orbitElevation = shownElevation
        }
        guard gesture.state != .cancelled else { return }
        let drag = gesture.translation(in: screen)
        let delta = BayCamera.turn(dx: Float(drag.x), dy: Float(drag.y))
        orbitYaw += delta.x
        orbitElevation = min(1.5, max(0.22, orbitElevation + delta.y))
        gesture.setTranslation(.zero, in: screen)
    }

    @objc private func zoom(_ gesture: UIPinchGestureRecognizer) {
        let factor = max(0.05, Float(gesture.scale))
        gesture.scale = 1
        if mode == "AR" { arWidth = min(2.8, max(0.3, arWidth * factor)) }
        if mode == "Tabletop" {
            if !snap && gesture.state == .began {
                orbitYaw = shownYaw
                orbitElevation = shownElevation
            }
            if tour?.name == "Marina Bay" {
                tourZoom = min(8, max(0.7, tourZoom * factor))
            } else if tour?.frame != nil {
                tourZoom = min(2.25, max(0.18, tourZoom * factor))
            } else {
                orbitDistance = min(tour == nil ? 2750 : 4900, max(250, orbitDistance / factor))
            }
        }
    }

    @objc private func rotate(_ gesture: UIRotationGestureRecognizer) {
        arYaw -= Float(gesture.rotation)
        gesture.rotation = 0
    }

    private func startAR() {
        guard mode == "AR", let host, !requestingCamera, !reviewing else { return }
        transition(to: .scanning)
        guard ARWorldTrackingConfiguration.isSupported else {
            transition(to: .unavailable)
            hint("AR unavailable on this device. Choose Chase or Tabletop.")
            return
        }
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: break
        case .notDetermined:
            hint("Allow camera access to place the bay.")
            requestingCamera = true
            AVCaptureDevice.requestAccess(for: .video) { [weak self] _ in
                Task { @MainActor [weak self] in
                    self?.requestingCamera = false
                    self?.startAR()
                }
            }
            return
        default:
            removeAR()
            transition(to: .unavailable)
            hint("Enable Camera in Settings to use AR, or switch to Chase.")
            return
        }
        guard UIApplication.shared.applicationState == .active else { return }
        removeAR()
        let view = ARSCNView(frame: host.bounds)
        let arScene = SCNScene()
        view.scene = arScene
        view.delegate = self
        view.automaticallyUpdatesLighting = false
        view.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(place(_:))))
        view.addGestureRecognizer(UIPinchGestureRecognizer(target: self, action: #selector(zoom(_:))))
        view.addGestureRecognizer(UIRotationGestureRecognizer(target: self, action: #selector(rotate(_:))))
        ar = view
        adaptRendering(at: CACurrentMediaTime())
        fit(view, in: host)
        arScene.rootNode.addChildNode(reticle)
        reticle.isHidden = true
        screen.isPlaying = false
        screen.isHidden = true
        world.removeFromParentNode()
        let config = ARWorldTrackingConfiguration()
        config.planeDetection = [.horizontal]
        config.isLightEstimationEnabled = false
        startedAt = CACurrentMediaTime()
        lastCameraTimestamp = -1
        lastCameraUpdate = startedAt
        failed = false
        interrupted = false
        view.session.run(config, options: [.resetTracking, .removeExistingAnchors])
        hint(placementHint)
    }

    // Draw the same footprint and orientation the placed miniature will have.
    // A horizontal hit is an estimate of a surface, not of its usable extent.
    private func installReticle() {
        let width: CGFloat = 1
        let depth: CGFloat = 2764.4 / 3116.2
        let cyan = UIColor(red: 0.32, green: 0.92, blue: 1, alpha: 1)
        for sign: Float in [-1, 1] {
            let edge = primitive(SCNBox(width: width, height: 0.003,
                                        length: 0.005, chamferRadius: 0), color: cyan)
            edge.position.z = sign * Float(depth) / 2
            reticle.addChildNode(edge)
            let side = primitive(SCNBox(width: 0.005, height: 0.003,
                                        length: depth, chamferRadius: 0), color: cyan)
            side.position.x = sign / 2
            reticle.addChildNode(side)
        }
        let disc = primitive(SCNTorus(ringRadius: 0.048, pipeRadius: 0.003), color: .white)
        let dot = primitive(SCNCylinder(radius: 0.009, height: 0.004), color: .white)
        reticle.addChildNode(disc)
        reticle.addChildNode(dot)
        let north = primitive(SCNPyramid(width: 0.042, height: 0.04, length: 0.007),
                              color: .systemOrange)
        north.eulerAngles.x = -.pi / 2
        north.position.z = -0.076
        reticle.addChildNode(north)
    }

    private func horizontalHit(in view: ARSCNView, at location: CGPoint) -> simd_float4x4? {
        guard let query = view.raycastQuery(from: location, allowing: .estimatedPlane, alignment: .horizontal),
              let result = view.session.raycast(query).first else { return nil }
        let hit = result.worldTransform.columns.3
        let distance = simd_length(SIMD3<Float>(hit.x, hit.y, hit.z) - query.origin)
        guard distance >= 0.16, distance <= 3.5 else { return nil }
        // Discard arbitrary changes to estimated-plane heading. Keep +Y aligned
        // to gravity and apply the pilot's rotation in the same basis every time.
        var transform = matrix_identity_float4x4
        transform.columns.3 = result.worldTransform.columns.3
        return transform
    }

    private func probe(_ view: ARSCNView, now: CFTimeInterval) {
        guard now - lastProbe >= 1.0 / 12.0 else { return }
        lastProbe = now
        preview = horizontalHit(in: view, at: CGPoint(x: view.bounds.midX, y: view.bounds.midY))
        guard let preview else {
            reticle.isHidden = true
            transition(to: .scanning)
            hint(placementHint)
            return
        }
        reticle.simdTransform = preview
        reticle.simdPosition.y += 0.004
        reticle.simdScale = SIMD3(repeating: arWidth)
        reticle.simdOrientation = yawRotation(arYaw)
        reticle.isHidden = false
        transition(to: .preview)
        let width = Int((arWidth * 100).rounded())
        let depth = Int((arWidth * 100 * 2764.4 / 3116.2).rounded())
        hint("Estimated surface · \(width) × \(depth) cm · Pinch to resize, tap to place.")
    }

    @objc private func place(_ gesture: UITapGestureRecognizer) {
        confirmPlacement()
    }

    func confirmPlacement() {
        // A stray tap during flight must never relocate the whole city.
        guard placement == .preview, !reviewing else { return }
        guard let ar, !failed, !interrupted, let frame = ar.session.currentFrame,
              case .normal = frame.camera.trackingState else { return }
        let now = CACurrentMediaTime()
        guard let transform = preview, !reticle.isHidden, now - lastProbe < 0.25 else {
            hint(placementHint)
            return
        }
        transition(to: .anchoring)
        previousLayout = nil
        world.removeFromParentNode()
        if let anchor { ar.session.remove(anchor: anchor) }
        let newAnchor = ARAnchor(name: "Marina Bay", transform: transform)
        anchor = newAnchor
        placingSince = now
        reticle.isHidden = true
        preview = nil
        ar.session.add(anchor: newAnchor)
        hint("Placing Marina Bay…")
    }

    private func holdTracking() {
        reticle.isHidden = true
        world.isHidden = true
        preview = nil
        snap = true
        transition(to: .interrupted)
    }

    private func updateAR(_ view: ARSCNView, now: CFTimeInterval) {
        guard !interrupted, !failed else { return }
        guard let frame = view.session.currentFrame else {
            holdTracking()
            if now - startedAt > 8 {
                hint("Camera unavailable. Retry or fly in Chase.")
            }
            return
        }
        // A stale .normal frame from a stopped camera is not proof of tracking.
        if lastCameraTimestamp != frame.timestamp {
            lastCameraTimestamp = frame.timestamp
            lastCameraUpdate = now
        } else if now - lastCameraUpdate > 0.55 || placement == .interrupted {
            holdTracking()
            if now - lastCameraUpdate > 0.55 { hint("Camera paused. Retry or fly in Chase.") }
            return
        }
        guard case .normal = frame.camera.trackingState else {
            holdTracking()
            switch frame.camera.trackingState {
            case .limited(.initializing): hint("Starting AR. Move slowly over the table.")
            case .limited(.insufficientFeatures): hint("Aim at a well-lit, textured surface.")
            case .limited(.excessiveMotion): hint("Move more slowly to resume tracking.")
            case .limited(.relocalizing): hint("Return to the original table or tap Retry.")
            default: hint("Tracking paused. Point back at the table.")
            }
            return
        }
        guard let anchor, previousLayout == nil else {
            probe(view, now: now)
            return
        }
        guard let base = view.node(for: anchor) else {
            if placement != .anchoring {
                placingSince = now
                transition(to: .anchoring)
                hint("Locating Marina Bay.")
            }
            world.isHidden = true
            if now - placingSince > 3 {
                view.session.remove(anchor: anchor)
                self.anchor = nil
                world.removeFromParentNode()
                transition(to: .scanning)
                hint(placementHint)
            }
            return
        }
        if world.parent !== base {
            world.removeFromParentNode()
            base.addChildNode(world)
            view.pointOfView?.camera?.zNear = 0.005
            view.pointOfView?.camera?.zFar = 25
        }
        world.simdScale = SIMD3(repeating: arWidth / 3116.2)
        world.simdOrientation = yawRotation(arYaw)
        world.simdPosition = [0, max(0.006, arWidth * 0.006), 0]
        world.isHidden = false
        transition(to: .placed)
        hint(now - placingSince < 2.5 ? "Bay placed. Pinch to resize, rotate to turn or choose Move." : "")
    }

    private func removeAR() {
        ar?.session.pause()
        ar?.delegate = nil
        ar?.removeFromSuperview()
        ar = nil
        anchor = nil
        previousLayout = nil
        reticle.removeFromParentNode()
        reticle.isHidden = true
        preview = nil
        lastProbe = 0
        interrupted = false
        failed = false
        world.isHidden = false
        world.simdTransform = matrix_identity_float4x4
        if world.parent !== scene.rootNode {
            world.removeFromParentNode()
            scene.rootNode.addChildNode(world)
        }
        screen.isHidden = false
        screen.isPlaying = true
    }

    @objc private func suspendSession() {
        if ar != nil, !failed {
            holdTracking()
            hint("Return to the table to resume.")
        }
        ar?.session.pause()
        ar?.isPlaying = false
        screen.isPlaying = false
    }

    @objc private func resumeSession() {
        guard host != nil, !reviewing else { return }
        if mode == "AR" {
            if ar == nil || failed {
                startAR()
            } else if let view = ar, let config = view.session.configuration {
                startedAt = CACurrentMediaTime()
                interrupted = false
                view.isPlaying = true
                view.session.run(config)
            }
        } else {
            screen.isPlaying = true
        }
        snap = true
    }

    nonisolated func session(_ session: ARSession, didFailWithError error: Error) {
        Task { @MainActor [weak self] in
            guard let self, self.ar?.session === session else { return }
            self.failed = true
            self.holdTracking()
            self.transition(to: .unavailable)
            self.hint("AR stopped. Retry or fly in Chase.")
        }
    }

    nonisolated func sessionWasInterrupted(_ session: ARSession) {
        Task { @MainActor [weak self] in
            guard let self, self.ar?.session === session else { return }
            self.interrupted = true
            self.holdTracking()
            self.hint("Camera interrupted. Return to the table to resume.")
        }
    }

    nonisolated func sessionShouldAttemptRelocalization(_ session: ARSession) -> Bool { true }

    nonisolated func sessionInterruptionEnded(_ session: ARSession) {
        Task { @MainActor [weak self] in
            guard let self, self.ar?.session === session else { return }
            self.interrupted = false
            self.startedAt = CACurrentMediaTime()
            self.hint("Point back at the original table or tap Retry.")
        }
    }

    private func primitive(_ mesh: SCNGeometry, color: UIColor) -> SCNNode {
        let material = SCNMaterial()
        material.diffuse.contents = color
        material.lightingModel = .constant
        material.isDoubleSided = true
        mesh.materials = [material]
        return SCNNode(geometry: mesh)
    }

    private func installLights() {
        for (kind, intensity, color, angle) in [
            (SCNLight.LightType.ambient, CGFloat(410), UIColor(red: 0.72, green: 0.83, blue: 1, alpha: 1), SCNVector3Zero),
            (.directional, CGFloat(780), UIColor(red: 1, green: 0.86, blue: 0.74, alpha: 1), SCNVector3(-0.93, -0.6, 0)),
            (.directional, CGFloat(450), UIColor(red: 0.56, green: 0.78, blue: 1, alpha: 1), SCNVector3(-0.29, 2.48, 0))
        ] {
            let light = SCNLight()
            light.type = kind
            light.intensity = intensity
            light.color = color
            let node = SCNNode()
            node.light = light
            node.eulerAngles = angle
            world.addChildNode(node)
        }
    }

    private func installMarkers() {
        let gold = UIColor(red: 1, green: 0.73, blue: 0.26, alpha: 1)
        let cyan = UIColor(red: 0.32, green: 0.9, blue: 1, alpha: 1)
        func ring(radius: CGFloat, pipe: CGFloat, color: UIColor) -> SCNNode {
            let mesh = SCNTorus(ringRadius: radius, pipeRadius: pipe)
            mesh.ringSegmentCount = 56
            mesh.pipeSegmentCount = 5
            return primitive(mesh, color: color)
        }
        let locator = ring(radius: 24, pipe: 2.3, color: .systemOrange)
        tourPin.addChildNode(locator)
        let dot = primitive(SCNSphere(radius: 7.5), color: .white)
        dot.position.y = 9
        tourPin.addChildNode(dot)
        let radius = CGFloat(SprintGate.radius)
        for node in [sprintRing, nextRing] {
            let active = node === sprintRing
            let rim = ring(radius: radius, pipe: active ? 2.6 : 1.25, color: active ? gold : cyan)
            rim.eulerAngles.x = .pi / 2
            node.addChildNode(rim)
            node.isHidden = true
            world.addChildNode(node)
        }
        // Eight white sections mark the active hoop even without colour cues.
        for i in 0..<8 {
            let angle = Float(i) * .pi / 4
            let stripe = primitive(SCNBox(width: 6.3, height: 8, length: 6, chamferRadius: 1), color: .white)
            stripe.simdPosition = SIMD3(cos(angle), sin(angle), 0) * SprintGate.radius
            stripe.eulerAngles.z = angle
            sprintRing.addChildNode(stripe)
        }
        aim.addChildNode(ring(radius: 1, pipe: 0.036, color: gold))
        let hoop = ring(radius: 1, pipe: 0.012, color: cyan)
        hoop.eulerAngles.x = .pi / 2
        aim.addChildNode(hoop)
        let stem = primitive(SCNCylinder(radius: 0.025, height: 1), color: gold)
        stem.opacity = 0.62
        beacon.addChildNode(stem)
        aim.addChildNode(beacon)
        let arrow = primitive(SCNPyramid(width: 20, height: 22, length: 20), color: gold)
        arrow.eulerAngles.x = .pi
        marker.addChildNode(arrow)
        halo.addChildNode(ring(radius: 35, pipe: 2.6, color: .white))
        let nose = primitive(SCNPyramid(width: 19, height: 16, length: 7), color: .systemOrange)
        nose.position.z = -36
        nose.eulerAngles.x = -.pi / 2
        halo.addChildNode(nose)
    }

    private func installParcel() {
        world.addChildNode(parcel)
        let package = primitive(SCNBox(width: 7, height: 5, length: 7, chamferRadius: 0.45),
                                color: UIColor(red: 1, green: 0.53, blue: 0.21, alpha: 1))
        let strap = primitive(SCNBox(width: 1.6, height: 5.12, length: 7.12, chamferRadius: 0.2), color: .white)
        let tether = primitive(SCNCylinder(radius: 0.25, height: 1), color: .lightGray)
        crate.addChildNode(package)
        crate.addChildNode(strap)
        cable.addChildNode(tether)
        parcel.addChildNode(crate)
        parcel.addChildNode(cable)
        parcel.isHidden = true
    }

    private func updateCargo(_ flight: Flight, acceleration: SIMD3<Float>, scale: Float, dt: Float) {
        if loaded != flight.cargo {
            loaded = flight.cargo
            cargoTransition = reduceMotion ? 1 : 0
            swing = .zero
            swingRate = .zero
            if !loaded && !reduceMotion {
                // Release at the last world-space attachment point. A SceneKit
                // action can finish even when the final delivery stops flight.
                let dropped = crate.clone()
                dropped.simdTransform = parcel.simdTransform * crate.simdTransform
                world.addChildNode(dropped)
                let settle = SCNAction.moveBy(x: 0, y: -11 * CGFloat(scale), z: 0, duration: 0.42)
                settle.timingMode = .easeIn
                let fade = SCNAction.sequence([.wait(duration: 0.18), .fadeOut(duration: 0.24)])
                dropped.runAction(.sequence([.group([settle, fade]), .removeFromParentNode()]))
            }
        }
        parcel.isHidden = !loaded
        guard loaded else { return }
        if reduceMotion {
            swing = .zero
            swingRate = .zero
            cargoTransition = 1
        } else {
            // A damped pendulum in world coordinates. Steering in place cannot
            // rotate the line of gravity. Constrain sideways travel to 0.32
            // times cable length even on an abrupt stop at a building.
            let desired = SIMD2<Float>(-acceleration.x, -acceleration.z) * 0.0018
            let force = desired * min(1, 0.26 / max(0.001, simd_length(desired)))
            let steps = max(1, Int(ceil(dt * 120)))
            let h = dt / Float(steps)
            for _ in 0..<steps {
                swingRate += ((force - swing) * 46 - swingRate * 6.2) * h
                swing += swingRate * h
                if simd_length_squared(swing) > 0.32 * 0.32 {
                    swing = simd_normalize(swing) * 0.32
                    swingRate = .zero
                }
            }
            cargoTransition = min(1, cargoTransition + dt * 2.5)
        }
        let lift = cargoTransition * cargoTransition * (3 - 2 * cargoTransition)
        let length = 14 - 6 * lift
        let down = SIMD3<Float>(swing.x, -sqrt(max(0, 1 - simd_length_squared(swing))), swing.y)
        parcel.simdPosition = flight.position
        parcel.simdScale = SIMD3(repeating: scale)
        parcel.simdOrientation = simd_quatf(from: SIMD3<Float>(0, -1, 0), to: down)
        crate.simdOrientation = yawRotation(flight.yaw)
        crate.simdPosition.y = -length
        cable.simdPosition.y = -0.5 * (length - 2.5)
        cable.simdScale.y = length - 2.5
    }

    // A seamless equirectangular daylight sky. With a 2:1 texture SceneKit uses
    // the view direction rather than stretching the horizon with the viewport.
    private func daySky() -> UIImage {
        let size = CGSize(width: 2048, height: 1024)
        let format = UIGraphicsImageRendererFormat()
        format.opaque = true
        format.scale = 1
        return UIGraphicsImageRenderer(size: size, format: format).image { image in
            let cg = image.cgContext
            let colors = [
                UIColor(red: 0.13, green: 0.37, blue: 0.65, alpha: 1).cgColor,
                UIColor(red: 0.34, green: 0.63, blue: 0.91, alpha: 1).cgColor,
                UIColor(red: 0.78, green: 0.87, blue: 0.95, alpha: 1).cgColor,
                skyColor.cgColor, skyColor.cgColor
            ] as CFArray
            let space = CGColorSpaceCreateDeviceRGB()
            if let gradient = CGGradient(colorsSpace: space, colors: colors, locations: [0, 0.35, 0.475, 0.51, 1]) {
                cg.drawLinearGradient(gradient, start: .zero, end: CGPoint(x: 0, y: size.height), options: [])
            }
            let sunlight = UIColor(red: 1, green: 0.95, blue: 0.84, alpha: 0.65)
            let glow = [sunlight.cgColor, sunlight.withAlphaComponent(0).cgColor] as CFArray
            let center = CGPoint(x: 760, y: 488)
            if let gradient = CGGradient(colorsSpace: space, colors: glow, locations: [0, 1]) {
                cg.drawRadialGradient(gradient, startCenter: center, startRadius: 0,
                                      endCenter: center, endRadius: 182, options: [])
            }
        }
    }
}
