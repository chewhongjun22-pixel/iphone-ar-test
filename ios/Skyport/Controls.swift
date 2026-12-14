import SwiftUI
import UIKit
import GameController
import Combine

/// Input to the virtual flight model only. The display link polls both axes
/// together so a touch on one gimbal never cancels a turn on the other.
@MainActor
final class Controls: ObservableObject {
    @Published private(set) var connected = false
    @Published fileprivate private(set) var resetID = 0
    private var leftTouch: SIMD2<Float>?
    private var rightTouch: SIMD2<Float>?
    private weak var device: GCController?
    private var ready = false
    private var notifications = Set<AnyCancellable>()

    init() {
        let center = NotificationCenter.default
        center.publisher(for: .GCControllerDidConnect)
            .merge(with: center.publisher(for: .GCControllerDidDisconnect))
            .merge(with: center.publisher(for: UIApplication.didBecomeActiveNotification))
            .sink { [weak self] _ in
                Task { @MainActor in self?.bindGamepad() }
            }.store(in: &notifications)
        center.publisher(for: UIApplication.willResignActiveNotification)
            .sink { [weak self] _ in
                Task { @MainActor in self?.reset() }
            }.store(in: &notifications)
        bindGamepad()
    }

    private func bindGamepad() {
        let list = GCController.controllers().filter { $0.extendedGamepad != nil }
        if let device, list.contains(where: { $0 === device }) { return }
        device = list.first
        connected = device != nil
        ready = false
    }

    /// Radial dead zone removes pad drift while keeping diagonal headings.
    /// Flight applies the same final response curve to both input sources.
    private func read(_ pad: GCControllerDirectionPad) -> SIMD2<Float> {
        let x = pad.xAxis.value, y = pad.yAxis.value
        let r = (x * x + y * y).squareRoot()
        guard r.isFinite, r > 0.115 else { return .zero }
        return SIMD2(x,y) * (min(1, (r - 0.115) / 0.885) / r)
    }

    var sticks: Sticks {
        var left = SIMD2<Float>.zero, right = SIMD2<Float>.zero
        if let controller = device?.extendedGamepad {
            let a = read(controller.leftThumbstick), b = read(controller.rightThumbstick)
            // A controller may be attached mid-flight with a stick deflected.
            // Require a neutral sample before accepting hardware input.
            if a == .zero && b == .zero { ready = true }
            if ready { left = a; right = b }
        }
        if let leftTouch { left = leftTouch }
        if let rightTouch { right = rightTouch }
        return Sticks(yaw: left.x, lift: left.y, strafe: right.x, forward: right.y)
    }

    fileprivate func touch(left: Bool, value: SIMD2<Float>?) {
        if left { leftTouch = value } else { rightTouch = value }
    }

    func reset() {
        leftTouch = nil
        rightTouch = nil
        ready = false
        resetID &+= 1
    }
}

struct Thumbsticks: View {
    @ObservedObject var controls: Controls
    var compact = false
    var diameter: CGFloat = 126

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            HStack(alignment: .bottom, spacing: 0) {
                gimbal(left: true)
                Spacer(minLength: 0)
                gimbal(left: false)
            }
        }
        .padding(.horizontal, compact ? 12 : 22)
        .padding(.bottom, compact ? 32 : 12)
        .onDisappear { controls.reset() }
    }

    private func gimbal(left: Bool) -> some View {
        VStack(spacing: 5) {
            Gimbal(left: left, controls: controls, resetID: controls.resetID)
                .frame(width: diameter, height: diameter)
                .contentShape(Circle())
                .accessibilityLabel(left ? "Turn and climb" : "Strafe and fly forward")
                .accessibilityHint("Drag and hold to move. Release to hover.")
                .accessibilityAddTraits(.allowsDirectInteraction)
            if !compact {
                Text(left ? "Turn  ·  Lift" : "Strafe  ·  Fly")
                .font(.system(size: 10, weight: .semibold, design: .rounded))
                .foregroundStyle(.white.opacity(0.94))
                .padding(.horizontal, 9)
                .padding(.vertical, 3)
                .background(.black.opacity(0.50), in: Capsule())
                .allowsHitTesting(false)
                .accessibilityHidden(true)
            }
        }
    }
}

/// A UIControl per thumb keeps independent touches captured as the fingers
/// travel outside the circles. UIKit also delivers cancellation on interruptions.
private struct Gimbal: UIViewRepresentable {
    let left: Bool
    let controls: Controls
    let resetID: Int

    func makeUIView(context: Context) -> AnalogPad {
        let pad = AnalogPad(frame: .zero)
        pad.resetID = resetID
        pad.output = { [weak controls] value in controls?.touch(left: left, value: value) }
        return pad
    }

    func updateUIView(_ pad: AnalogPad, context: Context) {
        if pad.resetID != resetID {
            pad.resetID = resetID
            pad.releaseThumb()
        }
    }
}

private final class AnalogPad: UIControl {
    var output: ((SIMD2<Float>?) -> Void)?
    var resetID = 0
    private var engaged = false
    private let knob = UIView()
    private let cap = CAGradientLayer()
    private let diameter: CGFloat = 40
    private var origin: CGPoint { CGPoint(x: bounds.midX, y: bounds.midY) }
    private var travel: CGFloat { max(1, (min(bounds.width, bounds.height) - diameter) / 2 - 4) }

    override init(frame: CGRect) {
        super.init(frame: frame)
        isOpaque = false
        backgroundColor = .clear
        contentMode = .redraw
        isMultipleTouchEnabled = false
        isExclusiveTouch = false
        knob.isUserInteractionEnabled = false
        knob.bounds = CGRect(x: 0, y: 0, width: diameter, height: diameter)
        knob.layer.shadowColor = UIColor.black.cgColor
        knob.layer.shadowOffset = CGSize(width: 0, height: 3)
        knob.layer.shadowRadius = 5
        knob.layer.shadowOpacity = 0.52
        cap.frame = knob.bounds
        cap.cornerRadius = diameter / 2
        cap.colors = [
            UIColor(red: 1, green: 0.70, blue: 0.49, alpha: 1).cgColor,
            UIColor(red: 0.97, green: 0.42, blue: 0.23, alpha: 1).cgColor
        ]
        cap.borderWidth = 1
        cap.borderColor = UIColor.white.withAlphaComponent(0.55).cgColor
        knob.layer.addSublayer(cap)
        let dimple = CAShapeLayer()
        dimple.path = UIBezierPath(ovalIn: knob.bounds.insetBy(dx: 8, dy: 8)).cgPath
        dimple.fillColor = UIColor.black.withAlphaComponent(0.10).cgColor
        dimple.strokeColor = UIColor.white.withAlphaComponent(0.38).cgColor
        dimple.lineWidth = 0.75
        knob.layer.addSublayer(dimple)
        addSubview(knob)
    }

    required init?(coder: NSCoder) { nil }

    override func layoutSubviews() {
        super.layoutSubviews()
        if !engaged { knob.center = origin }
    }

    override func draw(_ rect: CGRect) {
        guard let c = UIGraphicsGetCurrentContext() else { return }
        let outer = bounds.insetBy(dx: 1, dy: 1)
        c.setFillColor(UIColor(red: 0.028, green: 0.048, blue: 0.073, alpha: 0.66).cgColor)
        c.fillEllipse(in: outer)
        c.setStrokeColor(UIColor.white.withAlphaComponent(0.41).cgColor)
        c.setLineWidth(1)
        c.strokeEllipse(in: outer)
        c.setStrokeColor(UIColor.black.withAlphaComponent(0.34).cgColor)
        c.setLineWidth(4)
        c.strokeEllipse(in: outer.insetBy(dx: 3, dy: 3))
        c.translateBy(x: origin.x, y: origin.y)
        let r = outer.width / 2
        c.setLineWidth(0.75)
        c.setStrokeColor(UIColor.white.withAlphaComponent(0.32).cgColor)
        c.strokeEllipse(in: CGRect(x: -travel, y: -travel, width: travel * 2, height: travel * 2))
        for i in 0..<32 {
            let axis = i % 8 == 0
            c.setStrokeColor(UIColor.white.withAlphaComponent(axis ? 0.82 : 0.32).cgColor)
            c.setLineWidth(axis ? 1.5 : 0.75)
            c.move(to: CGPoint(x: 0, y: r - 5))
            c.addLine(to: CGPoint(x: 0, y: r - (axis ? 13 : 8)))
            c.strokePath()
            if axis {
                c.setStrokeColor(UIColor.white.withAlphaComponent(0.45).cgColor)
                c.setLineWidth(0.75)
                c.move(to: .zero)
                c.addLine(to: CGPoint(x: 0, y: r - 16))
                c.strokePath()
            }
            c.rotate(by: .pi / 16)
        }
    }

    override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
        hypot(point.x - origin.x, point.y - origin.y) <= min(bounds.width, bounds.height) / 2
    }

    override func beginTracking(_ touch: UITouch, with event: UIEvent?) -> Bool {
        engaged = true
        knob.layer.removeAllAnimations()
        move(touch)
        return true
    }

    override func continueTracking(_ touch: UITouch, with event: UIEvent?) -> Bool {
        guard engaged else { return false }
        move(touch)
        return true
    }

    private func move(_ touch: UITouch) {
        let point = touch.location(in: self)
        let dx = point.x - origin.x, dy = point.y - origin.y
        let divisor = max(travel, hypot(dx, dy))
        let x = dx / divisor, y = dy / divisor
        knob.center = CGPoint(x: origin.x + x * travel, y: origin.y + y * travel)
        output?(SIMD2(Float(x), Float(-y)))
    }

    override func endTracking(_ touch: UITouch?, with event: UIEvent?) { releaseThumb() }
    override func cancelTracking(with event: UIEvent?) { releaseThumb() }

    func releaseThumb() {
        guard engaged else { return }
        engaged = false
        output?(nil) // Immediately neutral. Only the visible knob has spring motion.
        if UIAccessibility.isReduceMotionEnabled {
            knob.center = origin
        } else {
            UIView.animate(withDuration: 0.22, delay: 0, usingSpringWithDamping: 0.72,
                           initialSpringVelocity: 0.5, options: [.allowUserInteraction, .beginFromCurrentState],
                           animations: { self.knob.center = self.origin }, completion: nil)
        }
    }
}
