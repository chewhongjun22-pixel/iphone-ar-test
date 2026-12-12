import SwiftUI
import UIKit
import Combine
import simd

@main
struct SkyportApp: App {
    var body: some Scene {
        WindowGroup {
            Hangar()
                .preferredColorScheme(.dark)
                .statusBarHidden()
                .persistentSystemOverlays(.hidden)
        }
    }
}

private let coral = Color(red: 1, green: 0.51, blue: 0.32)
private let night = Color(red: 0.043, green: 0.064, blue: 0.10)
private let ice = Color(red: 0.56, green: 0.85, blue: 1)

private struct Discovery: Identifiable {
    var id: String { place }
    let place, symbol, fact: String
    static let route = [
        Discovery(place: "ArtScience Museum", symbol: "drop.fill", fact: "The lotus-shaped roof collects rainwater for bathrooms and gardens."),
        Discovery(place: "Merlion Park", symbol: "fish.fill", fact: "The Merlion’s fish body recalls Singapore’s roots as a fishing village."),
        Discovery(place: "Singapore Flyer", symbol: "circle.hexagongrid.fill", fact: "The wheel reaches 165 metres, roughly the height of 42 storeys."),
        Discovery(place: "Supertree Grove", symbol: "sun.max.fill", fact: "Solar cells on some canopies help light the Supertrees at night."),
        Discovery(place: "Sands SkyPark", symbol: "water.waves", fact: "The rooftop pool stretches 150 metres across the SkyPark.")
    ]
}

private enum Mission: String, CaseIterable, Identifiable {
    case explore, delivery, tag, sprint
    var id: String { rawValue }
    var name: String {
        switch self {
        case .explore: return "Explore"
        case .delivery: return "Delivery"
        case .tag: return "Air tag"
        case .sprint: return "Bay Sprint"
        }
    }
    var symbol: String {
        switch self {
        case .explore: return "viewfinder"
        case .delivery: return "shippingbox"
        case .tag: return "figure.run"
        case .sprint: return "stopwatch"
        }
    }
    var brief: String {
        switch self {
        case .explore: return "Scan five landmarks. Fly into each ring and release the sticks to hover."
        case .delivery: return "Pick up two parcels and deliver them to CBD rooftops. Hover to load or unload."
        case .tag: return "Chase a pilot within 45 m to pass the tag. Fly apart before tagging again. Solo flights get a practice drone."
        case .sprint: return "Fly through eight gold rings at speed. The cyan ring shows the next turn. Tap Face goal to line up."
        }
    }
}

private enum SprintRecord {
    static func key(_ gentle: Bool) -> String {
        gentle ? "sprint.v1.gentle.time" : "sprint.v1.standard.time"
    }
    static func best(_ gentle: Bool) -> Double? {
        let seconds = UserDefaults.standard.double(forKey: key(gentle))
        guard seconds.isFinite, seconds > 0, seconds < 1_000_000_000 else { return nil }
        return seconds
    }
    static func clock(_ seconds: Double) -> String {
        let ticks = Int((seconds * 100).rounded())
        return String(format: "%d:%02d.%02d", ticks / 6000, ticks / 100 % 60, ticks % 100)
    }
}

private struct Ticket: Identifiable {
    let id = UUID()
    let name: String
    let host: String
    let room: String
    let mode: Mission
    let ar: Bool
    let audio: Bool
    let gentle: Bool
    let coach: Bool
}

@MainActor
private struct Hangar: View {
    @AppStorage("room") private var room = "BAY27"
    @AppStorage("host") private var host = ""
    @AppStorage("audio") private var audio = true
    @AppStorage("gentle") private var gentle = false
    @AppStorage("coach") private var coach = true
    @AppStorage("stamps") private var stamps = 0
    @State private var pilot = "Pilot \(Int.random(in: 100...999))"
    @State private var mode = Mission.explore
    @State private var ar = false
    @State private var ticket: Ticket?
    @State private var roomInvite: RoomInvite?
    @State private var setup = false
    private var valid: Bool {
        if mode == .sprint { return true }
        let code = room.uppercased()
        return !pilot.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
          (host.isEmpty || code.range(of: "^[A-Z0-9_-]{1,12}$", options: .regularExpression) != nil)
    }

    var body: some View {
        ZStack {
            night.ignoresSafeArea()
            if let ticket {
                Cockpit(ticket: ticket) { self.ticket = nil }
                    .id(ticket.id)
            } else {
                lobby
            }
        }.tint(coral)
        .onOpenURL { url in
            // An invite cannot interrupt or redirect a flight in progress.
            guard ticket == nil, !setup, let offer = RoomInvite(url: url) else { return }
            roomInvite = offer
        }
        .alert(item: $roomInvite) { offer in
            Alert(title: Text("Use room \(offer.room)?"),
                  message: Text("Check that \(offer.host) matches the event display. Your callsign and simulated flight are shared when you start flying."),
                  primaryButton: .default(Text("Review settings")) {
                      if mode == .sprint { mode = .explore }
                      host = offer.host
                      room = offer.room
                      setup = true
                  },
                  secondaryButton: .cancel())
        }
    }

    private var lobby: some View {
        ZStack {
            GeometryReader { g in
                if let city = UIImage(named: "Bay.png") {
                    Image(uiImage: city).resizable().scaledToFill()
                        .frame(width: g.size.width, height: g.size.height, alignment: .trailing)
                        .clipped()
                }
            }.ignoresSafeArea()
            LinearGradient(colors: [night, night.opacity(0.93), night.opacity(0.36), night.opacity(0.06)],
                           startPoint: .leading, endPoint: .trailing)
                .ignoresSafeArea()
            VStack(alignment: .leading, spacing: 9) {
                HStack {
                    Image(systemName: "location.north.fill").foregroundStyle(night)
                        .frame(width: 29, height: 29).background(coral, in: RoundedRectangle(cornerRadius: 9))
                    Text("Skyport").font(.title3.weight(.bold))
                    Text("Singapore").font(.caption.weight(.medium)).foregroundStyle(.white.opacity(0.72))
                    Spacer()
                    Button { audio.toggle() } label: {
                        Image(systemName: audio ? "speaker.wave.2.fill" : "speaker.slash.fill")
                            .frame(width: 38, height: 38)
                    }.accessibilityLabel("Sound")
                    Button { setup = true } label: {
                        Label(mode == .sprint ? "Solo time trial" : host.isEmpty ? "Solo practice" : "Room " + room.uppercased(),
                              systemImage: mode == .sprint ? "stopwatch" : host.isEmpty ? "person" : "person.2")
                            .font(.subheadline.weight(.medium))
                            .padding(.horizontal, 12).frame(height: 38)
                            .background(night.opacity(0.8), in: Capsule())
                    }
                }.foregroundStyle(.white)
                Spacer(minLength: 0)
                Text("Marina Bay").font(.system(size: 43, weight: .bold)).tracking(-1.6)
                HStack(spacing: 7) {
                    ForEach(Mission.allCases) { m in
                        Button { mode = m } label: {
                            Label(m.name, systemImage: m.symbol)
                                .font(.system(size: 13, weight: .semibold))
                                .lineLimit(1).minimumScaleFactor(0.8)
                                .padding(.horizontal, 10).frame(height: 40)
                                .background(mode == m ? Color.white : night.opacity(0.85), in: Capsule())
                                .foregroundStyle(mode == m ? night : .white)
                        }
                    }
                }
                Text(mode.brief).font(.system(size: 14, weight: .medium))
                    .foregroundStyle(.white.opacity(0.9)).lineLimit(3)
                    .frame(maxWidth: 390, minHeight: 40, alignment: .leading)
                Spacer(minLength: 0)
                HStack(spacing: 14) {
                    Button {
                        if valid {
                            ticket = Ticket(name: pilot, host: mode == .sprint ? "" : host, room: room.uppercased(),
                                            mode: mode, ar: ar, audio: audio, gentle: gentle, coach: mode != .sprint && coach)
                        } else { setup = true }
                    } label: {
                        Label("Start flight", systemImage: "arrow.up.right")
                            .font(.headline).padding(.horizontal, 24).frame(height: 49)
                            .background(coral, in: Capsule()).foregroundStyle(night)
                    }
                    Toggle("Tabletop AR", isOn: $ar).fixedSize().font(.subheadline.weight(.semibold))
                        .shadow(radius: 3)
                    Button { setup = true } label: {
                        Image(systemName: "slider.horizontal.3").frame(width: 41, height: 41)
                            .background(night.opacity(0.8), in: Circle())
                    }.foregroundStyle(.white).accessibilityLabel("Flight settings and stamps")
                }
            }.padding(.horizontal, 27).padding(.vertical, 16)
        }
        .sheet(isPresented: $setup) {
            NavigationStack {
                Form {
                    if mode == .sprint {
                        Section("Bay Sprint · Solo only") {
                            Toggle("Gentle controls", isOn: $gentle)
                            Toggle("Sound and haptics", isOn: $audio)
                            Text(gentle ? "Gold 89 s · Silver 105 s · Bronze 138 s" : "Gold 55 s · Silver 65 s · Bronze 85 s")
                            if let best = SprintRecord.best(gentle) {
                                Text("Personal best  \(SprintRecord.clock(best))").monospacedDigit()
                            }
                            Text("Your best time for each control setting stays on this iPhone. The race runs offline.")
                                .font(.footnote).foregroundStyle(.secondary)
                        }
                    } else {
                        Section("Flight identity") {
                            TextField("Callsign", text: $pilot).autocorrectionDisabled()
                                .onChange(of: pilot) { _, v in pilot = String(v.prefix(20)) }
                            TextField("Room code", text: $room).textInputAutocapitalization(.characters)
                                .autocorrectionDisabled()
                                .onChange(of: room) { _, v in room = String(v.uppercased().prefix(12)) }
                        }
                        Section {
                            TextField("Host address or IP and port", text: $host).keyboardType(.URL)
                                .autocorrectionDisabled().textInputAutocapitalization(.never)
                            Button("Use solo practice") { host = ""; setup = false }
                        } footer: {
                            Text("Use the event Wi-Fi and the host address from C3. Your callsign, virtual position, mission and score are shared with the room. Camera frames stay on the phone.")
                        }
                        if !valid { Text("Enter a callsign and a room of up to 12 letters, digits, dashes or underscores.").foregroundStyle(coral) }
                        Section("Flight settings") {
                            Toggle("First flight hints", isOn: $coach)
                            Toggle("Gentle controls", isOn: $gentle)
                            Toggle("Sound and haptics", isOn: $audio)
                        }
                        Section("Landmark stamps on this device") {
                            ForEach(Discovery.route.indices, id: \.self) { i in
                                let place = Discovery.route[i]
                                let found = stamps & (1 << i) != 0
                                HStack(spacing: 14) {
                                    Image(systemName: found ? place.symbol : "lock.fill")
                                        .foregroundStyle(found ? coral : .gray).frame(width: 28)
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text(place.place).font(.headline)
                                        Text(found ? place.fact : "Scan in Explore to collect.")
                                            .font(.caption).foregroundStyle(.secondary)
                                    }
                                }
                            }
                            Button("Reset stamps for the next pilot") { stamps = 0 }
                        }
                    }
                    Section("Map") {
                        Link("© OpenStreetMap contributors · ODbL", destination: URL(string: "https://www.openstreetmap.org/copyright")!)
                    }
                }
                .navigationTitle(mode == .sprint ? "Sprint settings" : "Join a room").navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done") { setup = false }.disabled(!valid)
                    }
                }
            }
        }
    }
}

@MainActor
private final class Session: NSObject, ObservableObject {
    let renderer = BayRenderer()
    let controls = Controls()
    let link = Live()
    let audio = FlightAudio()
    let ticket: Ticket
    private(set) var flight: Flight
    @Published var mode = "Chase"
    @Published var finished = false
    @Published var holding = false
    @Published var tutorial = 0
    @Published var stamp: Discovery?
    private var stampUntil: TimeInterval = 0
    private var stable: Float = 0
    @Published var hud = Readout()
    private var clock: CADisplayLink?
    private var last: TimeInterval = 0
    private var rendered: TimeInterval = 0
    private var assignment: String?
    private var started = false
    private var flying = false
    private var needsLink = true
    private var previousScore = 0
    private(set) var bestSprint: Double?
    private(set) var newBest = false
    private var wasIdleDisabled = false
    private var leaving = false

    struct Readout: Equatable {
        var title = ""
        var hint = ""
        var relative = 0.0
        var altitude = 0
        var speed = 0
        var score = 0
        var progress: Float = 0
        var distance = 0
        var climb = 0
        var time = 0
        var raceTime = 0.0
        var countdown = 0
    }
    init(_ ticket: Ticket) {
        self.ticket = ticket
        flight = Flight(mission: ticket.mode.rawValue, gentle: ticket.gentle)
        bestSprint = ticket.mode == .sprint ? SprintRecord.best(ticket.gentle) : nil
        super.init()
        tutorial = ticket.coach ? 0 : 3
    }
    func start() {
        guard !started else { return }
        started = true
        wasIdleDisabled = UIApplication.shared.isIdleTimerDisabled
        UIApplication.shared.isIdleTimerDisabled = true
        choose(ticket.ar ? "AR" : "Chase")
        resume()
    }
    func resume() {
        guard started, !finished, !leaving else { return }
        last = 0
        if let clock { clock.isPaused = false; return }
        let driver = CADisplayLink(target: self, selector: #selector(step(_:)))
        driver.preferredFramesPerSecond = 60
        driver.add(to: .main, forMode: .common)
        clock = driver
    }
    private func startFlying() {
        guard !flying else { return }
        flying = true
        if ticket.audio {
            audio.start()
            if flight.elapsed == 0 { audio.cue(ticket.mode == .sprint ? "ready" : "launch") }
        }
        if needsLink, ticket.mode != .sprint, !ticket.host.isEmpty, !link.resume() {
            link.join(server: ticket.host, room: ticket.room, name: ticket.name, mission: ticket.mode.rawValue)
        }
        needsLink = false
    }
    private func freezeFlight() {
        guard flying else { return }
        flying = false
        controls.reset()
        flight.holdPosition()
        if ticket.audio { audio.stop() }
    }
    func willResignActive() {
        clock?.isPaused = true
        freezeFlight()
    }
    func suspend(forBackground: Bool = false) {
        clock?.invalidate()
        clock = nil
        freezeFlight()
        needsLink = true
        if forBackground { link.pause() } else { link.leave() }
    }
    func exit() {
        guard !leaving else { return }
        leaving = true
        suspend()
        renderer.stop()
        UIApplication.shared.isIdleTimerDisabled = wasIdleDisabled
    }
    func replay() {
        suspend()
        flight = Flight(mission: ticket.mode.rawValue, gentle: ticket.gentle)
        newBest = false
        hud = Readout()
        rendered = 0
        assignment = nil
        previousScore = 0
        stamp = nil
        finished = false
        holding = false
        UIApplication.shared.isIdleTimerDisabled = true
        renderer.resumeAfterResults()
        resume()
    }
    func choose(_ name: String) {
        if name != mode { controls.reset() }
        mode = name
        renderer.setView(name)
    }
    func requestHelp() {
        link.help()
        if ticket.audio { audio.cue("help") }
    }
    func skip() {
        tutorial = 3
        UserDefaults.standard.set(false, forKey: "coach")
    }
    private func training(_ input: Sticks, dt: Float) {
        switch tutorial {
        case 0: if abs(input.lift) > 0.25 { tutorial = 1 }
        case 1: if input.forward > 0.25 { tutorial = 2 }
        case 2:
            stable = flight.speed < 3 ? stable + dt : 0
            if stable > 0.5 { skip() }
        default: break
        }
    }
    @objc private func step(_ frame: CADisplayLink) {
        let dt = last == 0 ? 1 / 60.0 : frame.timestamp - last
        last = frame.timestamp
        guard !finished else { return }
        guard renderer.prepareFrame() else {
            freezeFlight()
            // Keep an existing room identity alive while repositioning. The
            // shared round continues, but the local mission cannot advance.
            if !link.id.isEmpty { link.send(flight: flight) }
            return
        }
        startFlying()
        if assignment != link.order?.id {
            assignment = link.order?.id
            flight.order = link.order.map { ($0.text, SIMD3<Float>($0.x, $0.y, $0.z)) }
            if ticket.audio && assignment != nil { audio.cue("order") }
        }
        var input = holding ? Sticks() : controls.sticks
        training(input, dt: Float(min(0.1, dt)))
        if ticket.gentle && ticket.mode != .sprint {
            input.yaw *= 0.73
            input.forward *= 0.75
            input.strafe *= 0.75
            input.lift *= 0.84
        }
        let me = link.players.first { $0.id == link.id }
        let previousCount = flight.countdownDigit
        flight.step(dt: Float(dt), input: input, peers: link.players, me: me)
        if stamp != nil && frame.timestamp > stampUntil { stamp = nil }
        if ticket.mode == .explore && flight.score > previousScore {
            let i = flight.stage - 1
            if Discovery.route.indices.contains(i) {
                let prefs = UserDefaults.standard
                prefs.set(prefs.integer(forKey: "stamps") | (1 << i), forKey: "stamps")
                stamp = Discovery.route[i]
                stampUntil = frame.timestamp + 4.5
            }
        }
        renderer.update(flight: flight, peers: link.players, me: link.id)
        if ticket.mode != .sprint { link.send(flight: flight) }
        if ticket.audio {
            if previousCount != flight.countdownDigit {
                audio.cue(flight.countdownDigit == 0 ? "launch" : "ready")
            }
            audio.tick(speed: flight.speed, lift: input.lift)
            if flight.score > previousScore && !flight.finished {
                switch ticket.mode {
                case .tag: audio.cue("tag")
                case .delivery: audio.cue(flight.cargo ? "pickup" : "drop")
                case .explore, .sprint: audio.cue("success")
                }
            }
        }
        previousScore = flight.score
        if frame.timestamp - rendered > 0.065 || flight.finished || previousCount != flight.countdownDigit {
            rendered = frame.timestamp
            let d = (flight.target ?? flight.position) - flight.position
            let relative = atan2(d.x, -d.z) + flight.yaw
            let readout = Readout(title: flight.title, hint: flight.hint, relative: Double(atan2(sin(relative), cos(relative))),
                                  altitude: Int(flight.position.y.rounded()), speed: Int(flight.speed.rounded()),
                                  score: flight.score, progress: flight.progress, distance: Int(simd_length(d).rounded()),
                                  climb: Int(d.y.rounded()), time: Int(flight.elapsed),
                                  raceTime: flight.sprintTime, countdown: flight.countdownDigit)
            if readout != hud { hud = readout }
        }
        if flight.finished {
            if ticket.mode == .sprint, flight.sprintTime < (bestSprint ?? .infinity) {
                newBest = true
                bestSprint = flight.sprintTime
                UserDefaults.standard.set(flight.sprintTime, forKey: SprintRecord.key(ticket.gentle))
            }
            finished = true
            controls.reset()
            if ticket.audio { audio.tick(speed: 0, lift: 0); audio.cue("finish") }
            clock?.invalidate(); clock = nil
            link.leave()
            renderer.pauseForResults()
            UIApplication.shared.isIdleTimerDisabled = wasIdleDisabled
        }
    }
}

@MainActor
private struct Cockpit: View {
    @Environment(\.scenePhase) private var phase
    @StateObject private var session: Session
    private let exit: () -> Void
    init(ticket: Ticket, exit: @escaping () -> Void) {
        _session = StateObject(wrappedValue: Session(ticket))
        self.exit = exit
    }
    var body: some View {
        ZStack {
            BayView(renderer: session.renderer).ignoresSafeArea()
            if !session.finished {
                Instruments(session: session, link: session.link, renderer: session.renderer, controls: session.controls)
            } else if session.ticket.mode == .sprint {
                Color.black.opacity(0.5).ignoresSafeArea()
                sprintResults
            } else {
                Color.black.opacity(0.5).ignoresSafeArea()
                VStack(spacing: 12) {
                    Image(systemName: "checkmark.seal.fill").font(.largeTitle).foregroundStyle(coral)
                    Text(session.hud.title).font(.title.bold())
                    if let discovery = session.stamp {
                        Text(discovery.fact).font(.caption).foregroundStyle(ice)
                    }
                    if session.ticket.mode == .delivery {
                        Label("Handling \(session.flight.averageHandling)/100", systemImage: "shippingbox")
                            .font(.headline.monospacedDigit()).foregroundStyle(ice)
                        Text("Approach slowly and hold a steady hover for a higher rating.")
                            .font(.caption)
                    }
                    Text("\(session.hud.score) points   ·   \(session.hud.time) seconds").monospacedDigit()
                    HStack {
                        Button("Hangar") { session.exit(); exit() }.buttonStyle(.bordered)
                        Button("Fly again") { session.replay() }.buttonStyle(.borderedProminent)
                    }
                }.padding(25).background(night, in: RoundedRectangle(cornerRadius: 20))
            }
        }
        .onAppear { session.start() }
        .onDisappear { session.exit() }
        .onChange(of: phase) { _, p in
            if p == .background { session.suspend(forBackground: true) }
            if p == .inactive { session.willResignActive() }
            if p == .active { session.resume() }
        }
        .confirmationDialog("Leave this flight?", isPresented: $session.holding, titleVisibility: .visible) {
            Button("Return to hangar", role: .destructive) { session.exit(); exit() }
            Button("Keep flying", role: .cancel) {}
        }
    }

    private var sprintResults: some View {
        VStack(spacing: 10) {
            HStack {
                Label(session.hud.title, systemImage: "medal.fill").foregroundStyle(coral)
                Text(SprintRecord.clock(session.hud.raceTime)).monospacedDigit()
            }.font(.title2.bold())
            HStack(spacing: 10) {
                Text(session.ticket.gentle ? "Gentle" : "Standard")
                Text("\(session.hud.score) pts")
                if session.newBest {
                    Text("New personal best").foregroundStyle(ice)
                } else if let best = session.bestSprint {
                    Text("Best \(SprintRecord.clock(best))").foregroundStyle(ice)
                }
            }.font(.caption.bold())
            HStack(spacing: 20) {
                splitColumn(0)
                splitColumn(4)
            }.padding(.vertical, 4)
            HStack(spacing: 12) {
                Button("Hangar") { session.exit(); exit() }.buttonStyle(.bordered)
                Button("Race again") { session.replay() }.buttonStyle(.borderedProminent)
            }
        }.padding(18).frame(maxWidth: 510)
            .background(night, in: RoundedRectangle(cornerRadius: 20)).padding(.horizontal, 12)
    }

    private func splitColumn(_ start: Int) -> some View {
        // Snapshot the completed lap so replay can safely reset the flight
        // while SwiftUI is still dismissing the previous result.
        let splits = session.flight.sprintSplits
        return VStack(spacing: 6) {
            ForEach(start..<(start + 4), id: \.self) { i in
                if splits.indices.contains(i) {
                    HStack(spacing: 5) {
                        Text("\(i + 1)").foregroundStyle(coral)
                        Text(SprintGate.circuit[i].name).lineLimit(1).minimumScaleFactor(0.75)
                        Spacer(minLength: 0)
                        Text(SprintRecord.clock(splits[i])).monospacedDigit().foregroundStyle(ice)
                    }
                }
            }
        }.font(.system(size: 12, weight: .medium))
    }
}

@MainActor
private struct Instruments: View {
    @ObservedObject var session: Session
    @ObservedObject var link: Live
    @ObservedObject var renderer: BayRenderer
    @ObservedObject var controls: Controls
    private var hud: Session.Readout { session.hud }
    private var pad: some ShapeStyle { night.opacity(0.84) }
    private var status: String {
        if !renderer.canFly && link.id.isEmpty { return "Setup" }
        return session.ticket.host.isEmpty ? "Solo" : link.status
    }
    var body: some View {
        ZStack {
            if renderer.canFly { Thumbsticks(controls: controls) }
            instruments
            if session.ticket.mode == .sprint, renderer.canFly, !hud.title.isEmpty,
               hud.countdown > 0 || hud.raceTime < 0.65 {
                Text(hud.countdown > 0 ? String(hud.countdown) : "GO")
                    .font(.system(size: 39, weight: .heavy, design: .rounded))
                    .foregroundStyle(hud.countdown > 0 ? Color.white : ice)
                    .frame(width: 90, height: 90)
                    .background(pad, in: Circle())
                    .overlay(Circle().stroke(coral, lineWidth: 3))
                    .allowsHitTesting(false)
            }
        }
    }
    private var instruments: some View {
        VStack(spacing: 6) {
            HStack(alignment: .top) {
                HStack(spacing: 6) {
                    Button { session.holding = true } label: {
                        Image(systemName: "xmark").frame(width: 38, height: 40)
                    }.accessibilityLabel("Leave flight")
                    VStack(alignment: .leading, spacing: 2) {
                        if session.ticket.mode == .sprint {
                            Text(SprintRecord.clock(hud.raceTime)).font(.subheadline.monospacedDigit().bold())
                            if let best = session.bestSprint {
                                Text("Best \(SprintRecord.clock(best))").foregroundStyle(ice).font(.caption2.bold())
                            } else {
                                Text(session.ticket.gentle ? "Gold 89 s" : "Gold 55 s").foregroundStyle(ice).font(.caption2.bold())
                            }
                        } else {
                            Text(status).foregroundStyle(ice).font(.caption2.bold())
                            Text("\(hud.score) pts").font(.caption.monospacedDigit().bold())
                        }
                    }.lineLimit(1).frame(maxWidth: 98, alignment: .leading)
                }.background(pad, in: Capsule())
                Spacer(minLength: 3)
                if renderer.canFly {
                    goal
                } else {
                    VStack(spacing: 3) {
                        Text(setupTitle).font(.subheadline.bold())
                        Text(link.id.isEmpty ? "Flight on hold" : "Hovering · Room stays live")
                            .foregroundStyle(ice).font(.caption2.bold())
                    }.padding(.vertical, 8).padding(.horizontal, 15)
                        .background(pad, in: RoundedRectangle(cornerRadius: 17))
                }
                Spacer(minLength: 3)
                HStack(spacing: 3) {
                    if renderer.placement == .placed {
                        Button("Move") { renderer.beginMove() }
                            .font(.caption.bold()).frame(width: 50, height: 44)
                            .accessibilityLabel("Move the bay")
                    } else if session.mode == "Tabletop" {
                        Button { renderer.recenter() } label: {
                            Image(systemName: "scope").frame(width: 35, height: 40)
                        }.accessibilityLabel("Recenter")
                    }
                    Menu {
                        ForEach(["Chase", "Cockpit", "Tabletop", "AR"], id: \.self) { mode in
                            Button(mode == "AR" ? "Tabletop AR" : mode) { session.choose(mode) }
                        }
                    } label: {
                        Label(session.mode, systemImage: "camera").font(.caption.bold())
                            .frame(width: 92, height: 40)
                    }
                }.background(pad, in: Capsule())
            }
            if !renderer.message.isEmpty {
                Text(renderer.message).font(.caption.bold()).multilineTextAlignment(.center)
                    .padding(8).background(pad, in: Capsule()).allowsHitTesting(false)
            } else if renderer.canFly, let stamp = session.stamp {
                Label(stamp.fact, systemImage: stamp.symbol).font(.caption.bold())
                    .padding(8).background(pad, in: Capsule()).allowsHitTesting(false)
            } else if renderer.canFly && session.tutorial < 3 && link.order == nil {
                HStack(spacing: 12) {
                    Text(["Left stick up to climb", "Right stick up to fly", "Release both sticks to hover"][session.tutorial])
                    Button("Skip") { session.skip() }.foregroundStyle(coral)
                }.font(.caption.bold()).padding(9).background(pad, in: Capsule())
            } else if renderer.canFly, session.ticket.mode == .tag, let me = link.players.first(where: { $0.id == link.id }),
                      link.players.filter({ $0.mission == "tag" }).count > 1, let cooldown = me.cooldown, cooldown > 0 {
                Text("Separate · Tag ready in \(cooldown) s").font(.caption.bold()).padding(7)
                    .background(pad, in: Capsule()).allowsHitTesting(false)
            }
            if let round = link.round, round.phase != "lobby" {
                Text(round.phase == "debrief" ? "\(round.result) · \(round.score) team points" :
                        "\(round.phase == "paused" ? "Scoring paused" : "Team") · \(round.score)/600 · \(round.remaining)s")
                    .font(.caption2.monospacedDigit().bold()).padding(6).background(pad, in: Capsule())
                    .allowsHitTesting(false)
            }
            Spacer(minLength: 0)
            if renderer.canFly, let order = link.order, !order.ack {
                Button("Accept C3 assignment") {
                    if session.ticket.audio { session.audio.cue("ack") }
                    link.acknowledge()
                }
                    .font(.caption.bold()).buttonStyle(.borderedProminent)
            }
            if renderer.canFly {
                HStack(spacing: 10) {
                    if controls.connected { Image(systemName: "gamecontroller.fill").foregroundStyle(ice) }
                    Text("\(hud.altitude) m").monospacedDigit()
                    Text("\(hud.speed) m/s").monospacedDigit()
                    if session.mode == "Tabletop" || session.mode == "AR" || session.ticket.mode == .sprint {
                        Button("Face goal") { session.flight.face() }.foregroundStyle(ice)
                            .frame(height: 44)
                    }
                    if !link.id.isEmpty {
                        Button("Help") { session.requestHelp() }.foregroundStyle(coral)
                    }
                }.font(.caption.bold()).padding(.horizontal, 13).frame(height: 44)
                    .background(pad, in: Capsule()).padding(.bottom, 12)
            } else {
                placementActions
            }
        }.padding(.horizontal, 15).padding(.top, 10).tint(.white)
    }
    private var setupTitle: String {
        switch renderer.placement {
        case .interrupted: return "Finding the table"
        case .unavailable: return "AR unavailable"
        case .anchoring: return "Placing the bay"
        case .preview: return "Ready to place"
        default: return "Scan a tabletop"
        }
    }
    private var placementActions: some View {
        HStack(spacing: 14) {
            Button("Fly in Chase") { session.choose("Chase") }.frame(height: 44)
            if renderer.canCancelMove {
                Button("Cancel move") { renderer.cancelMove() }.frame(height: 44)
            }
            if renderer.placement == .unavailable || renderer.placement == .interrupted {
                Button("Retry") { renderer.recenter() }.frame(height: 44)
            } else if renderer.placement == .preview || renderer.placement == .scanning {
                Button { renderer.confirmPlacement() } label: {
                    Label("Place bay", systemImage: "viewfinder")
                        .padding(.horizontal, 16).frame(height: 44)
                        .background(coral, in: Capsule()).foregroundStyle(night)
                }
                .disabled(renderer.placement != .preview)
                .opacity(renderer.placement == .preview ? 1 : 0.5)
            }
        }.font(.subheadline.bold()).padding(.leading, 15).padding(.trailing, 8).padding(.vertical, 6)
            .background(pad, in: Capsule()).padding(.bottom, 12)
    }
    private var goal: some View {
        Button { session.flight.face() } label: {
            HStack(spacing: 10) {
                Image(systemName: "arrow.up").rotationEffect(.radians(hud.relative))
                    .font(.title3.bold()).foregroundStyle(coral)
                VStack(alignment: .leading, spacing: 2) {
                    Text(hud.title).font(.subheadline.bold())
                    Text(link.order == nil ? hud.hint : "C3 · \(hud.distance)m · \((hud.climb > 0 ? "+" : ""))\(hud.climb)m")
                        .font(.caption2.monospacedDigit()).foregroundStyle(ice)
                    ProgressView(value: hud.progress).tint(coral).frame(maxWidth: 210)
                }.lineLimit(1).minimumScaleFactor(0.7)
            }.padding(.vertical, 9).padding(.horizontal, 15).frame(maxWidth: 280)
                .background(pad, in: RoundedRectangle(cornerRadius: 17))
        }.buttonStyle(.plain).accessibilityHint("Turn toward the goal")
    }
}
