import AVFoundation
import Combine
import UIKit

/// The synth builds its own short samples. A looping player and a rate unit
/// take care of the continuous sound, so no Swift code runs on the audio thread.
@MainActor
final class FlightAudio {
    private final class Mix {
        let engine = AVAudioEngine()
        let motor = AVAudioPlayerNode()
        let rate = AVAudioUnitVarispeed()
        let chime = AVAudioPlayerNode()
        let wash: AVAudioPCMBuffer
        var notes: [String: AVAudioPCMBuffer] = [:]

        init?() {
            guard let format = AVAudioFormat(standardFormatWithSampleRate: 44100, channels: 1),
                  let loop = Self.rotors(format) else { return nil }
            wash = loop
            engine.attach(motor)
            engine.attach(rate)
            engine.attach(chime)
            engine.connect(motor, to: rate, format: format)
            engine.connect(rate, to: engine.mainMixerNode, format: format)
            engine.connect(chime, to: engine.mainMixerNode, format: format)
            motor.volume = 0
            rate.rate = 0.82
            chime.volume = 0.17
        }

        // Integer cycle counts join the tonal components seamlessly. A slow
        // beat between blade pairs and band-limited air soften the motor note.
        static func rotors(_ format: AVAudioFormat) -> AVAudioPCMBuffer? {
            let n = Int(format.sampleRate)
            guard let clip = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(n)),
                  let dst = clip.floatChannelData?[0] else { return nil }
            clip.frameLength = AVAudioFrameCount(n)
            var seed: UInt32 = 27
            var low = 0.0, high = 0.0
            for i in 0..<n {
                let p = 2 * Double.pi * Double(i) / format.sampleRate
                seed = 1664525 &* seed &+ 1013904223
                let noise = Double(seed) / Double(UInt32.max) * 2 - 1
                low += (noise - low) * 0.17
                high += (noise - high) * 0.026
                let edge = min(1, Double(min(i, n - 1 - i)) / 640)
                let air = (low - high) * edge * (0.65 + 0.2 * sin(12 * p))
                let phase = 126 * p + 0.45 * sin(3 * p)
                let hum = 0.25 * sin(phase) + 0.12 * sin(131 * p)
                let blades = 0.16 * sin(2 * phase) + 0.06 * sin(389 * p)
                dst[i] = Float(air + hum + blades)
            }
            return clip
        }

        func sound(_ name: String) -> AVAudioPCMBuffer? {
            if let clip = notes[name] { return clip }
            // D major pentatonic. All cues can overlap the same engine bed.
            let pitches: [Double]
            switch name {
            case "ready":   pitches = [440]
            case "launch":  pitches = [293.66, 440, 587.33]
            case "order":   pitches = [659.25, 880]
            case "help":    pitches = [440, 369.99, 440]
            case "success": pitches = [587.33, 739.99, 880]
            case "pickup":  pitches = [369.99, 493.88]
            case "drop":    pitches = [880, 739.99, 587.33, 1174.66]
            case "ack":     pitches = [523.25, 659.25]
            case "tag":     pitches = [880, 587.33]
            case "finish":  pitches = [440, 587.33, 739.99, 880, 1174.66]
            default: return nil
            }
            let format = wash.format
            let stride = Int(format.sampleRate * (name == "finish" ? 0.105 : 0.072))
            let duration = Int(format.sampleRate * 0.36)
            let n = stride * (pitches.count - 1) + duration
            guard let clip = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(n)),
                  let dst = clip.floatChannelData?[0] else { return nil }
            clip.frameLength = AVAudioFrameCount(n)
            dst.update(repeating: 0, count: n)
            for (note, hz) in pitches.enumerated() {
                for i in 0..<duration {
                    let t = Double(i) / format.sampleRate
                    let p = 2 * Double.pi * hz * t
                    let envelope = min(1, t * 180) * exp(-13 * t) * min(1, Double(duration - i) / 450)
                    let tone = sin(p) + 0.22 * sin(2 * p) + 0.05 * sin(3 * p)
                    dst[note * stride + i] += Float(0.42 * envelope * tone)
                }
            }
            notes[name] = clip
            return clip
        }
    }

    private var mix: Mix?
    private var wanted = false
    private var interrupted = false
    private var suspended = false
    private var subscriptions = Set<AnyCancellable>()
    private let impact = UIImpactFeedbackGenerator(style: .light)

    init() {
        let center = NotificationCenter.default
        center.publisher(for: AVAudioSession.interruptionNotification)
            .sink { [weak self] notification in
                let info = notification.userInfo
                let code = info?[AVAudioSessionInterruptionTypeKey] as? UInt
                let options = info?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
                Task { @MainActor in
                    guard let self, let code, let kind = AVAudioSession.InterruptionType(rawValue: code) else { return }
                    if kind == .began {
                        self.interrupted = true
                        self.pause()
                    } else if kind == .ended {
                        self.interrupted = false
                        if AVAudioSession.InterruptionOptions(rawValue: options).contains(.shouldResume) {
                            self.playIfAvailable()
                        }
                    }
                }
            }.store(in: &subscriptions)
        center.publisher(for: AVAudioSession.mediaServicesWereResetNotification)
            .sink { [weak self] _ in
                Task { @MainActor in
                    self?.mix = nil
                    self?.interrupted = false
                    self?.playIfAvailable()
                }
            }.store(in: &subscriptions)
        center.publisher(for: UIApplication.willResignActiveNotification)
            .sink { [weak self] _ in
                Task { @MainActor in self?.suspended = true; self?.pause() }
            }.store(in: &subscriptions)
        center.publisher(for: UIApplication.didBecomeActiveNotification)
            .sink { [weak self] _ in
                Task { @MainActor in self?.suspended = false; self?.playIfAvailable() }
            }.store(in: &subscriptions)
    }

    func start() {
        wanted = true
        playIfAvailable()
    }

    private func playIfAvailable() {
        guard wanted, !suspended, !interrupted, mix?.engine.isRunning != true else { return }
        let session = AVAudioSession.sharedInstance()
        do {
            // Ambient mixes with other apps and observes the Ring/Silent switch.
            try session.setCategory(.ambient, mode: .default, options: [])
            try session.setActive(true)
            guard session.outputNumberOfChannels > 0 else { return }
            if mix == nil { mix = Mix() }
            guard let mix else { return }
            mix.motor.stop()
            mix.chime.stop()
            mix.motor.volume = 0
            mix.engine.prepare()
            try mix.engine.start()
            mix.motor.scheduleBuffer(mix.wash, at: nil, options: [.loops], completionHandler: nil)
            mix.motor.play()
            impact.prepare()
        } catch {
            pause()
        }
    }

    func tick(speed: Float, lift: Float) {
        guard let mix, mix.engine.isRunning, speed.isFinite, lift.isFinite else { return }
        let airspeed = min(1, max(0, speed / 68))
        let climb = max(-1, min(1, lift))
        let pitch: Float = 0.82 + 0.48 * airspeed + 0.14 * climb
        let volume: Float = 0.041 + 0.034 * airspeed + 0.016 * abs(climb)
        mix.rate.rate += (pitch - mix.rate.rate) * 0.12
        mix.motor.volume += (volume - mix.motor.volume) * 0.08
    }

    func cue(_ name: String) {
        guard wanted, !interrupted, !suspended else { return }
        if name == "finish" { mix?.motor.volume = 0 }
        if name == "finish" || name == "success" || name == "drop" {
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        } else if ["order", "tag", "launch", "help", "pickup", "ack"].contains(name) {
            impact.impactOccurred(intensity: name == "tag" ? 0.85 : 0.5)
            impact.prepare()
        }
        guard let mix, mix.engine.isRunning, let clip = mix.sound(name) else { return }
        mix.chime.scheduleBuffer(clip, at: nil, options: [.interrupts], completionHandler: nil)
        if !mix.chime.isPlaying { mix.chime.play() }
    }

    private func pause() {
        mix?.motor.stop()
        mix?.chime.stop()
        mix?.engine.stop()
    }

    func stop() {
        wanted = false
        pause()
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}
