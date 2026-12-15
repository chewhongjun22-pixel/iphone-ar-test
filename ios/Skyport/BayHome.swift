import SwiftUI
import WebKit

enum BayMode: String, CaseIterable, Identifiable {
    case tour, race
    var id: String { rawValue }
    var title: String { self == .tour ? "Map tour" : "Race" }
    var symbol: String { self == .tour ? "map" : "flag.checkered" }
}

struct BayTicket: Identifiable {
    let id = UUID()
    let mode: BayMode
    let ar, audio, gentle: Bool
    let invite: RaceInvite?
}

extension Color {
    static let bayInk = Color(red: 0.055, green: 0.15, blue: 0.23)
    static let bayOrange = Color(red: 1, green: 0.58, blue: 0.3)
    static let bayTeal = Color(red: 0.02, green: 0.36, blue: 0.46)
    static let bayPaper = Color(red: 0.955, green: 0.978, blue: 0.99)
    static func pilot(_ seat: Int) -> Color {
        let rgb = BayCircuit.color(seat)
        return Color(red: Double(rgb >> 16) / 255, green: Double((rgb >> 8) & 255) / 255,
                     blue: Double(rgb & 255) / 255)
    }
}

@MainActor
struct BayHome: View {
    @AppStorage("audio") private var audio = true
    @AppStorage("gentle") private var gentle = false
    @State private var name = "Pilot \(Int.random(in: 100...999))"
    @State private var mode = BayMode.tour
    @State private var code = ""
    @State private var create = false
    @State private var friends = false
    @State private var form = false
    @State private var draft = ""
    @State private var ticket: BayTicket?
    @State private var loading = false
    @State private var failed = false
    @State private var invitation: RoomInvite?
    @State private var localEvent: RoomInvite?
    @State private var baylight: BaylightInvite?
    @Environment(\.verticalSizeClass) private var height

    private var compact: Bool { height == .compact }
    private var multi: Bool { mode == .race && friends }
    private var validName: Bool { name.rangeOfCharacter(from: .alphanumerics) != nil }
    private var invite: RaceInvite? {
        multi ? RaceInvite(code: code, name: name, create: create, gentle: gentle) : nil
    }

    var body: some View {
        ZStack {
            Color.bayPaper.ignoresSafeArea()
            if let ticket {
                BayRunView(ticket: ticket) {
                    self.ticket = nil
                    if ticket.invite != nil {
                        // Copying a code after a race should rejoin it, never try
                        // to create a second room at the same address.
                        create = false
                    }
                }.id(ticket.id)
            } else {
                GeometryReader { geo in
                    if compact {
                        ZStack(alignment: .leading) {
                            artwork
                            LinearGradient(colors: [.bayPaper, .bayPaper.opacity(0.95), .clear],
                                           startPoint: .leading, endPoint: .trailing).ignoresSafeArea()
                            controls.frame(width: min(412, geo.size.width * 0.64))
                        }
                    } else {
                        VStack(spacing: 0) {
                            artwork.frame(height: max(150, geo.size.height * 0.43))
                            controls
                        }
                    }
                }
                if loading {
                    Color.bayInk.opacity(0.4).ignoresSafeArea()
                    ProgressView("Preparing Marina Bay…").padding(26).background(.regularMaterial,
                                                                          in: RoundedRectangle(cornerRadius: 20))
                }
            }
        }
        .tint(.bayTeal)
        .sheet(isPresented: $form) { raceSetup }
        .alert("City files unavailable", isPresented: $failed) {
            Button("OK", role: .cancel) {}
        } message: { Text("Reinstall Skyport to restore the offline map.") }
        .onOpenURL { url in
            guard ticket == nil, !loading, !form, localEvent == nil, baylight == nil else { return }
            if let offer = RoomInvite(url: url) { invitation = offer }
            else if let link = URLComponents(url: url, resolvingAgainstBaseURL: false),
                    link.scheme == "skyport-bay", ["race", "baylight"].contains(link.host ?? ""),
                    let room = link.queryItems?.first(where: { $0.name == "room" })?.value?.uppercased(),
                    RaceInvite.valid(room) {
                if link.host == "baylight" { baylight = BaylightInvite(room: room) }
                else { mode = .race; draft = room; form = true }
            }
        }
        .alert(item: $invitation) { offer in
            Alert(title: Text("Join local event \(offer.room)?"),
                  message: Text("Check that \(offer.host) matches the event display before continuing."),
                  primaryButton: .default(Text("Review settings")) { localEvent = offer },
                  secondaryButton: .cancel())
        }
        .fullScreenCover(item: $baylight) { invite in
            BaylightScreen(invite: invite, audio: audio) { baylight = nil }
                .preferredColorScheme(.light)
        }
        .fullScreenCover(item: $localEvent) { offer in
            EventHangar(invitation: offer) { localEvent = nil }.preferredColorScheme(.dark)
        }
    }

    private var artwork: some View {
        GeometryReader { g in
            Image("Bay").resizable().scaledToFill()
                .frame(width: g.size.width, height: g.size.height, alignment: .trailing)
                .clipped()
                .overlay(alignment: .bottom) {
                    if !compact {
                        LinearGradient(colors: [.clear, .bayPaper], startPoint: .top, endPoint: .bottom)
                            .frame(height: 50)
                    }
                }
        }.ignoresSafeArea(edges: [.horizontal, .top])
    }

    private var controls: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: compact ? 8 : 14) {
                HStack {
                    Label("SKYPORT", systemImage: "location.north.fill").font(.subheadline.bold())
                    Spacer()
                    Menu {
                        Toggle("Sound and haptics", isOn: $audio)
                        Toggle("Gentle controls", isOn: $gentle)
                        if mode == .race {
                            Button("Open C3", systemImage: "display") {
                                UIApplication.shared.open(URL(string: "https://chewhongjun.com/c3/")!)
                            }
                        }
                    } label: {
                        Image(systemName: "slider.horizontal.3").frame(width: 44, height: 44)
                            .background(.white, in: RoundedRectangle(cornerRadius: 14))
                    }.accessibilityLabel("Flight settings")
                }
                HStack(alignment: .firstTextBaseline) {
                    Text("Marina Bay").font(.system(size: compact ? 28 : 38, weight: .bold, design: .rounded))
                        .tracking(-1.3)
                    Text("Singapore").font(.caption)
                }.lineLimit(1).minimumScaleFactor(0.7)
                HStack(spacing: 7) {
                    ForEach(BayMode.allCases) { choice in
                        Button { mode = choice } label: {
                            modeLabel(choice.title, symbol: choice.symbol)
                                .frame(maxWidth: .infinity, minHeight: compact ? 44 : 55)
                                .background(mode == choice ? Color.bayOrange.opacity(0.19) : .white,
                                            in: RoundedRectangle(cornerRadius: 12))
                                .overlay(RoundedRectangle(cornerRadius: 12)
                                    .stroke(mode == choice ? Color.orange : Color.bayInk.opacity(0.22)))
                        }.accessibilityAddTraits(choice == mode ? .isSelected : [])
                    }
                    Button { baylight = BaylightInvite(room: nil) } label: {
                        modeLabel("Baylight", symbol: "shield.lefthalf.filled")
                            .frame(maxWidth: .infinity, minHeight: compact ? 44 : 55)
                            .background(.white, in: RoundedRectangle(cornerRadius: 12))
                            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.bayInk.opacity(0.22)))
                    }.accessibilityHint("Play tower defence solo or with friends")
                }
                if mode == .race {
                    Button {
                        draft = friends ? code : ""
                        form = true
                    } label: {
                        HStack {
                            Text(multi ? "Room " + code : "2 AI rivals · \(BayCircuit.gateCount) gates")
                            Spacer()
                            Text(multi ? "Edit pilot" : "Race friends").foregroundStyle(Color.bayTeal)
                            Image(systemName: "chevron.right")
                        }.font(.subheadline.weight(.semibold)).frame(minHeight: 44)
                    }
                } else {
                    Text("Drag to orbit the city. Pinch to zoom.").font(.subheadline).frame(minHeight: 44)
                }
                HStack(spacing: 10) {
                    Button { launch(ar: false) } label: {
                        Text(mode == .tour ? "Start tour" : "Fly in 3D").frame(maxWidth: .infinity, minHeight: 50)
                            .background(Color.bayOrange, in: RoundedRectangle(cornerRadius: 13))
                    }
                    Button { launch(ar: true) } label: {
                        Label("Start AR", systemImage: "camera").frame(maxWidth: .infinity, minHeight: 50)
                            .foregroundStyle(.white).background(Color.bayInk, in: RoundedRectangle(cornerRadius: 13))
                    }
                }.font(.headline).lineLimit(1).minimumScaleFactor(0.75)
                Text("AR uses your camera to place the bay. Video stays on this iPhone.")
                    .font(.caption).fixedSize(horizontal: false, vertical: true)
                Link("© OpenStreetMap contributors", destination: URL(string: "https://www.openstreetmap.org/copyright")!)
                    .font(.caption).underline()
            }.padding(.horizontal, 19).padding(.vertical, compact ? 5 : 14)
        }.scrollBounceBehavior(.basedOnSize).foregroundStyle(Color.bayInk)
    }

    private func modeLabel(_ title: String, symbol: String) -> some View {
        VStack(spacing: 3) {
            Image(systemName: symbol)
            Text(title).lineLimit(1).minimumScaleFactor(0.75)
        }.font(.subheadline.bold()).accessibilityElement(children: .combine)
    }

    private var raceSetup: some View {
        NavigationStack {
            Form {
                Section("Pilot name") {
                    TextField("Name", text: $name).autocorrectionDisabled()
                        .onChange(of: name) { _, v in name = String(v.prefix(16)) }
                }
                Section {
                    TextField("Six-character code", text: $draft)
                        .textInputAutocapitalization(.characters).autocorrectionDisabled()
                        .onChange(of: draft) { _, v in draft = String(v.uppercased().prefix(6)) }
                    Button("Join room") { choose(draft, create: false) }
                        .disabled(!validName || !RaceInvite.valid(draft))
                    Button("Create room") { choose(RaceInvite.code(), create: true) }.disabled(!validName)
                } header: {
                    Text("Race friends")
                } footer: {
                    Text("Two to five pilots. People with the code can watch your name and virtual flight on C3. Connect by starting the race in 3D or AR.")
                }
                Button("Race Kite and Echo") { friends = false; form = false }
            }
            .navigationTitle("Race friends").navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Close") { form = false } }
        }
    }

    private func choose(_ key: String, create: Bool) {
        self.create = create || (self.create && code == key)
        code = key; friends = true; form = false
    }

    private func launch(ar: Bool) {
        guard !loading else { return }
        if multi && invite == nil { form = true; return }
        let next = BayTicket(mode: mode, ar: ar, audio: audio, gentle: gentle, invite: invite)
        loading = true
        Task {
            let available = await Task.detached(priority: .userInitiated) {
                Models.preload() && BayCircuit.bundled != nil && (next.mode == .tour || BayCircuit.grid != nil)
            }.value
            if available { ticket = next } else { failed = true }
            loading = false
        }
    }
}

// The team game and projector use the same version of the board. No camera
// bridge, session token or native player profile is exposed to the page.
private struct BaylightInvite: Identifiable {
    let id = UUID()
    let room: String?

    func url(audio: Bool) -> URL {
        var url = URLComponents(string: "https://chewhongjun.com/ar/baylight.html")!
        var query = [URLQueryItem(name: "app", value: "ios"),
                     URLQueryItem(name: "sound", value: audio ? "1" : "0")]
        if let room { query.append(URLQueryItem(name: "room", value: room)) }
        url.queryItems = query
        return url.url!
    }
}

@MainActor
private struct BaylightScreen: View {
    let invite: BaylightInvite
    let audio: Bool
    let close: () -> Void
    @State private var attempt = 0
    @State private var loading = true
    @State private var failed = false

    var body: some View {
        ZStack {
            Color.white.ignoresSafeArea()
            BaylightWeb(url: invite.url(audio: audio), close: close) { success in
                loading = false
                failed = !success
            }.id(attempt).ignoresSafeArea(.container)
            if loading || failed {
                VStack(spacing: 18) {
                    if failed {
                        Text("Baylight couldn’t load").font(.title2.bold())
                        Text("Check your connection to the game room and try again.")
                            .multilineTextAlignment(.center).foregroundStyle(.secondary)
                        Button("Try again") {
                            failed = false; loading = true; attempt += 1
                        }.buttonStyle(.borderedProminent)
                    } else {
                        ProgressView("Opening Baylight…")
                    }
                    Button("Back to Skyport", action: close).frame(minHeight: 44)
                }.padding(28).frame(maxWidth: .infinity, maxHeight: .infinity).background(.white)
            }
        }
    }
}

@MainActor
private struct BaylightWeb: UIViewRepresentable {
    let url: URL
    let close: () -> Void
    let loaded: (Bool) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(parent: self) }

    func makeUIView(context: Context) -> WKWebView {
        let web = WKWebView(frame: .zero)
        web.navigationDelegate = context.coordinator
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.load(URLRequest(url: url, timeoutInterval: 20))
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {}

    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.navigationDelegate = nil
        web.stopLoading()
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate {
        private let parent: BaylightWeb
        init(parent: BaylightWeb) { self.parent = parent }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url, url.scheme == "https", url.host == "chewhongjun.com",
                  url.port == nil, url.user == nil, url.password == nil else {
                decisionHandler(.cancel)
                return
            }
            if url.path == "/ar/baylight.html", action.targetFrame?.isMainFrame == true {
                decisionHandler(.allow)
                return
            }
            decisionHandler(.cancel)
            if url.path == "/ar" || url.path == "/ar/" { parent.close() }
            if url.path == "/c3/baylight", action.navigationType == .linkActivated {
                UIApplication.shared.open(url)
            }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            webView.evaluateJavaScript("document.body.dataset.ready === 'true'") { [weak self] value, _ in
                self?.parent.loaded(value as? Bool == true)
            }
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                     withError error: Error) { parent.loaded(false) }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!,
                     withError error: Error) { parent.loaded(false) }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { parent.loaded(false) }
    }
}
