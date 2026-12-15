import SwiftUI

@MainActor
struct BayRunView: View {
    @StateObject private var session: BaySession
    @Environment(\.scenePhase) private var phase
    private let exit: () -> Void

    init(ticket: BayTicket, exit: @escaping () -> Void) {
        _session = StateObject(wrappedValue: BaySession(ticket))
        self.exit = exit
    }
    var body: some View {
        ZStack {
            BayView(renderer: session.renderer).ignoresSafeArea()
            BayOverlay(session: session, renderer: session.renderer) {
                session.exit()
                exit()
            }
        }
        .onAppear { session.start() }
        .onDisappear { session.exit() }
        .onChange(of: phase) { _, phase in
            if phase == .active { session.resume() }
            else { session.suspend(background: phase == .background) }
        }
    }
}

@MainActor
private struct BayOverlay: View {
    @ObservedObject var session: BaySession
    @ObservedObject var renderer: BayRenderer
    let exit: () -> Void
    @State private var confirm = false
    private var tour: Bool { session.ticket.mode == .tour }
    private var hud: BaySession.HUD { session.hud }
    private var waiting: Bool { session.link?.waiting ?? false }
    private var live: Bool { !tour && !waiting && session.result == nil && renderer.canFly }

    var body: some View {
        GeometryReader { geometry in
            let width = geometry.size.width
            let height = geometry.size.height
            ZStack {
                if live {
                    Thumbsticks(controls: session.controls, compact: true, diameter: min(126, max(84, (width - 118) / 2)))
                }
                VStack(spacing: 8) {
                    HStack(alignment: .top, spacing: 8) {
                        tool("xmark", "Exit") {
                            if live { confirm = true } else { exit() }
                        }
                        Spacer(minLength: 0)
                        if live { raceStatus.frame(maxWidth: min(320, width - 136)) }
                        Spacer(minLength: 0)
                        views
                    }
                    if !renderer.message.isEmpty {
                        Text(renderer.message).font(.footnote.bold()).multilineTextAlignment(.center)
                            .padding(10).background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
                    }
                    Spacer(minLength: 0)
                    if !renderer.canFly {
                        placement
                    } else if tour {
                        tourBar
                    } else if live {
                        instruments
                    }
                }.padding(.horizontal, 12).padding(.vertical, 8)
                if renderer.canFly {
                    if let link = session.link, link.waiting {
                        lobby(link).frame(maxWidth: min(385, width - (width > 510 ? 125 : 24)),
                                          maxHeight: height - (width > 510 ? 22 : 125))
                    } else if let result = session.result {
                        finish(result)
                    } else if live && hud.countdown > 0 {
                        Text(String(hud.countdown)).font(.largeTitle.bold().monospacedDigit())
                            .frame(width: 66, height: 66).background(Color.bayPaper, in: Circle())
                            .overlay(Circle().stroke(Color.bayOrange, lineWidth: 3))
                            .allowsHitTesting(false)
                    }
                }
            }.frame(width: width, height: height).foregroundStyle(Color.bayInk)
        }
        .confirmationDialog("Leave this race?", isPresented: $confirm, titleVisibility: .visible) {
            Button("Leave race", role: .destructive, action: exit)
            Button("Keep flying", role: .cancel) {}
        }
    }

    private func tool(_ symbol: String, _ label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol).frame(width: 44, height: 44)
                .background(Color.bayPaper, in: RoundedRectangle(cornerRadius: 14))
        }.accessibilityLabel(label)
    }

    private var views: some View {
        Menu {
            if !tour {
                Button("Chase") { session.choose("Chase") }
                Button("Drone FPV") { session.choose("Cockpit") }
            }
            Button("Floating map") { session.choose("Tabletop") }
            Button("Tabletop AR") { session.choose("AR") }
            if renderer.placement == .placed { Button("Move the bay") { renderer.beginMove() } }
            if session.view == "Tabletop" { Button("Recenter") { renderer.recenter() } }
            if let link = session.link { Link("Watch on C3", destination: link.invite.spectatorURL) }
            Link("© OpenStreetMap contributors", destination: URL(string: "https://www.openstreetmap.org/copyright")!)
        } label: {
            Image(systemName: "ellipsis").font(.title3.bold()).frame(width: 44, height: 44)
                .background(Color.bayPaper, in: RoundedRectangle(cornerRadius: 14))
        }.accessibilityLabel("View and camera options")
    }

    private var placement: some View {
        HStack(spacing: 14) {
            Button(tour ? "View in 3D" : "Fly in 3D") { session.choose(tour ? "Tabletop" : "Chase") }
            if renderer.canCancelMove { Button("Cancel") { renderer.cancelMove() } }
            if renderer.placement == .unavailable || renderer.placement == .interrupted {
                Button("Retry") { renderer.recenter() }
            } else {
                Button("Place bay") { renderer.confirmPlacement() }
                    .buttonStyle(.borderedProminent).disabled(renderer.placement != .preview)
            }
        }.font(.subheadline.bold()).frame(minHeight: 52).padding(.horizontal, 14)
            .background(Color.bayPaper, in: RoundedRectangle(cornerRadius: 16))
    }

    private var tourBar: some View {
        VStack(spacing: 8) {
            if session.stop == 0 {
                Text(session.view == "AR" ? "Pinch to scale · turn with two fingers" : "Drag to orbit · pinch to zoom")
                    .font(.caption.weight(.medium)).padding(7).background(Color.bayPaper, in: Capsule())
            }
            HStack(spacing: 3) {
                tool("chevron.left", "Previous landmark") { session.visit(session.stop - 1) }
                VStack(spacing: 3) {
                    Text(session.stop == 0 ? "OVERVIEW" : "\(session.stop) / \(session.stops.count - 1)")
                        .font(.caption2.bold()).foregroundStyle(Color.bayTeal)
                    Text(session.stops[session.stop].name).font(.headline).lineLimit(1).minimumScaleFactor(0.65)
                }.frame(maxWidth: .infinity)
                tool("chevron.right", "Next landmark") { session.visit(session.stop + 1) }
                tool("scope", "Recenter map") { session.visit(0); if session.view == "Tabletop" { renderer.recenter() } }
            }.padding(8).frame(maxWidth: 480).background(Color.bayPaper, in: RoundedRectangle(cornerRadius: 19))
            credit
        }
    }

    private var credit: some View {
        Link("© OpenStreetMap contributors", destination: URL(string: "https://www.openstreetmap.org/copyright")!)
            .font(.caption2).underline().padding(.horizontal, 7).padding(.vertical, 3)
            .background(Color.bayPaper.opacity(0.85), in: Capsule())
    }

    private var raceStatus: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack {
                Text(hud.position).bold()
                Spacer()
                Text(hud.time).monospacedDigit()
            }.font(.caption).foregroundStyle(Color.bayTeal)
            Text(hud.title).font(.subheadline.bold()).lineLimit(1).minimumScaleFactor(0.7)
            if !hud.hint.isEmpty { Text(hud.hint).font(.caption) }
            if session.link == nil {
                HStack(spacing: 7) {
                    ForEach(hud.lines, id: \.seat) { line in
                        VStack(alignment: .leading, spacing: 1) {
                            HStack(spacing: 4) {
                                Circle().fill(Color.pilot(line.seat)).frame(width: 8, height: 8)
                                Text(line.name).font(.caption2.bold()).lineLimit(1).minimumScaleFactor(0.75)
                            }
                            ProgressView(value: line.progress).tint(Color.pilot(line.seat))
                        }.accessibilityElement(children: .combine)
                    }
                }
            } else {
                ForEach(hud.lines, id: \.seat) { line in
                    ProgressView(value: line.progress).tint(Color.pilot(line.seat)).accessibilityLabel(line.name)
                }
            }
        }.padding(10).background(Color.bayPaper, in: RoundedRectangle(cornerRadius: 14))
    }
    private var instruments: some View {
        VStack(spacing: 4) {
            Button("Line up") { session.face() }.font(.footnote.bold())
                .frame(width: 77, height: 44).background(Color.bayPaper, in: Capsule())
            VStack {
                Text("\(hud.speed) km/h")
                Text("\(hud.altitude) m")
            }.font(.caption.bold().monospacedDigit()).padding(7)
                .background(Color.bayPaper, in: RoundedRectangle(cornerRadius: 12))
            credit
        }
    }

    private func finish(_ title: String) -> some View {
        VStack(spacing: 12) {
            Text(title).font(.title.bold())
            Text(hud.time).font(.title2.monospacedDigit())
            HStack {
                Button("Exit", action: exit).buttonStyle(.bordered)
                Button("Race again") { session.restart() }.buttonStyle(.borderedProminent)
            }
        }.padding(22).background(Color.bayPaper, in: RoundedRectangle(cornerRadius: 24))
    }

    private func lobby(_ link: RaceLink) -> some View {
        ScrollView {
            VStack(spacing: 10) {
                HStack {
                    Text(link.snapshot?.phase == .results ? "Results" : link.invite.code)
                        .font(.system(.title, design: .monospaced, weight: .bold))
                    Spacer()
                    if link.connected {
                        ShareLink(item: link.invite.url) { Label("Invite", systemImage: "square.and.arrow.up") }
                            .font(.subheadline.bold()).frame(minHeight: 44)
                    }
                }
                if let state = link.snapshot {
                    ForEach(state.players) { p in
                        HStack(spacing: 8) {
                            Circle().fill(Color.pilot(p.seat)).frame(width: 10, height: 10)
                            if state.phase != .lobby, let rank = p.rank { Text("\(rank).") }
                            Text(p.name + (p.id == link.id ? " · You" : "")).lineLimit(1)
                            Spacer()
                            Text(label(p, state.phase)).foregroundStyle(Color.bayTeal).monospacedDigit()
                        }.font(.subheadline.weight(.medium)).frame(minHeight: 28)
                        Divider()
                    }
                }
                Text(message(link)).font(.footnote).multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                HStack {
                    if link.connected, let s = link.snapshot, let p = link.me,
                       s.phase == .lobby || (s.phase == .results && link.lead) {
                        Button(s.phase == .results ? "Rematch" : s.canStart && link.lead ? "Start race" : p.ready ? "Not ready" : "Ready") {
                            link.ready()
                        }.buttonStyle(.borderedProminent)
                    }
                    Button("Leave", action: exit).buttonStyle(.bordered)
                }.controlSize(.large)
                Link("Watch on C3 ↗", destination: link.invite.spectatorURL).font(.footnote.bold()).frame(minHeight: 36)
            }.padding(18)
        }.scrollBounceBehavior(.basedOnSize).background(Color.bayPaper, in: RoundedRectangle(cornerRadius: 22))
    }
    private func label(_ p: RacePilot, _ phase: RaceSnapshot.Phase) -> String {
        if p.dnf { return "DNF" }
        if let time = p.finish { return BaySession.time(Double(time) / 1000) }
        if !p.online { return "Offline" }
        if phase == .lobby { return p.ready ? "Ready" : "Waiting" }
        return "\(p.gate) / \(BayCircuit.gateCount)"
    }
    private func message(_ link: RaceLink) -> String {
        if !link.notice.isEmpty { return link.notice }
        guard let state = link.snapshot else { return "Joining the grid…" }
        if state.phase == .results { return link.lead ? "Open the next heat when everyone is ready." : "Waiting for a rematch." }
        if state.phase != .lobby { return "Waiting for the other pilots to finish." }
        if state.players.count < 2 { return "Invite another pilot to start." }
        if state.canStart { return link.lead ? "All pilots ready." : "Waiting for the lead pilot or C3 to start." }
        return link.me?.ready == true ? "Waiting for other pilots." : "Tap Ready when you are lined up."
    }
}
