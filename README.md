<img src="assets/icon.svg" width="64" height="64" alt="">

# Marina Bay AR and Skyport C3

Skyport includes a Marina Bay tour, drone racing and Baylight tower defence. All flights are simulated.

| Experience | How to start | Source |
| --- | --- | --- |
| **Standalone AR web app** | Open [Skyport](https://chewhongjun.com/ar/) in Safari or run `npm run web` and visit [localhost:8123](http://localhost:8123/). Select **Start AR** for a camera tabletop or **Fly in 3D** for a camera-free flight. **Classic AR** opens the original scenarios. | [Skyport](web/index.html) · [Classic AR](web/classic.html) |
| **Native iOS AR app** | Open the [Skyport project](ios/Skyport.xcodeproj) in Xcode. Choose a signing team and bundle ID, then run on an ARKit-capable iPhone with iOS 17 or later. Map tour and solo Race run offline. Use **Race friends** to enter a live room code. **Baylight** opens the hosted board in WebKit. | [Swift app](ios/Skyport/SkyportApp.swift) · [Table placement](ios/Skyport/BayView.swift) |
| **C3 control app** | Open [Skyport C3](https://chewhongjun.com/c3) to create a Bay Circuit race room or select **Baylight** for team play. Select **Room QR** or **Invite pilots** to share the room. Select **Watch another room** in the invitation for an existing race. | [Map and race control](c3/index.html) · [Cloudflare Worker](cloud/worker.mjs) |

The race course fills the display. Empty rooms show a scannable QR code immediately. Tap the heat name to show or hide the invitation and standings. The panel folds away when the race starts. Drag anywhere on the uncovered map to orbit, then select **Fit the course** to return to the bay.

The [gameplay audit](docs/gameplay-audit.md) records balance measurements, changes to the browser game, and ideas held for playtesting.

See the [landmark guide](docs/landmark-models.md) for direct flyover links, model references and verification steps. The [Civic District rendering notes](docs/civic-district.md) cover the street data, photograph references, comparison procedure and rendering checks.

## Baylight tower defence

1. Open [Baylight on C3](https://chewhongjun.com/c3/baylight) on the big screen. **Run demo** lets two computer teams play a round. The first player to join takes the room back to the lobby.
2. Up to five players can scan the QR or choose [Baylight](https://chewhongjun.com/ar/baylight.html) → **Play together** on a phone. Choose **Storm** or **Keepers** in Marina Bay, enter a player name and join with the code. A player can also create the room. Tap its code to invite people or open the same board in C3.
3. Put at least one person on each side. Everyone taps **Ready**, then the C3 host or the first connected player starts. A single player in a shared room gets a CPU opponent and a live C3 audience. **Play vs CPU** runs a private practice game locally.
4. In **Last Light**, Storm sends pieces along a single route to dim all twelve lights. Keepers tap an effect and choose a dock or drag it into place. Keep one light on through the final arrival to win. [The scenario guide](docs/baylight-last-light.md) explains timing, team charge and the effect of each placement.
5. On C3, check the team roster, watch the match log or expand the map for a projector. After the round, choose a highlight to replay the decisive play. The host can swap sides for a rematch.

On phones the score floats over the game. Tap **…** for sound, help and the room invitation. Drag a card onto a path to preview your play. Drag it back to the hand and release to cancel. In landscape the hand moves to the side. Leaving the app pauses private practice. Shared rounds keep running on the room clock.

In private practice, choose **Easy**, **Normal** or **Hard**. Each first win earns a star for that side, map and level on this device. Marina Bay forecasts change between practice rounds. Replays and **Compare docks** use that round’s forecast. On a Keeper loss, the review can point to a different legal dock that would have won against the recorded launches.

### Choose a Baylight map

Open [Marina Bay on C3](https://chewhongjun.com/c3/baylight?map=marina) or [Marina Bay on a phone](https://chewhongjun.com/ar/baylight.html?map=marina). Tap the map name at the upper left of the table to choose a setting.

- **Marina Bay** opens for new visitors. In [Last Light](docs/baylight-last-light.md) one stage faces the Marina Bay Sands skyline. Three gusts double the speed of moving pieces. Watch the gust countdown and time your placements. C3 shows all four docks, the match log and a replay comparing the same launches without Keeper placements.
- **Kestrel Reach** keeps its three lanes. **Attack** wins by turning two beacons amber. **Defence** keeps two blue. Tap a beacon and then a card, or drag straight onto a path. See the [island guide](SKYPORT.md#kestrel-reach).

Try sending **Atlas** followed by **Skiff** on the same path. Tap a moving unit to ride alongside it. Drag to look around it. On Defence, build **Pulse** and use **Frost** to hold a group in its reach. Drag a tower along the path to preview its reach. Four paid plays earn **Crew** or **Nova** for your team.

Drag to turn the table. Pinch or scroll to zoom, then drag in the direction you want to travel. Twist or Shift-drag to turn while zoomed in. Use the pencil to share a mark. In **First person**, drag right to look right or up to look up. On wide C3 displays, **Projector view** shows the table beside a live close-up. **Auto** follows a player first, then a moving piece. You can also pin a player or beacon. Tap the preview to swap the views. The camera is virtual. No device location, camera or motion permission is needed.

The room's map takes precedence over an invite's map hint. Only the C3 host or, in a player-created room, the first connected player can change it between rounds. Changing maps keeps the code, seats and teams, and clears ready checks, drawings and viewpoints. The selected map stays with the round through replay and side swaps.

The [Marina table](web/baylight/miniature.js) and water view share a compact model generated from Skyport's existing landmarks and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) data. A small chart accepts input while 3D loads. The [asset and performance notes](docs/baylight-rendering.md) cover regeneration, testing and fallback behaviour.

[Original piece models](web/baylight/pieces.js) animate in 3D during a ride. The hand, overhead table and lightweight renderer use a shared [sprite sheet](web/baylight/pieces.webp) generated from those models. With Chrome and `playwright-core` available, run `node scripts/baylight-pieces.mjs` after changing them.

Both maps use their full height data from the first playable frame. The table accepts moves while the detailed scene loads and stays playable if WebGL becomes unavailable. After rebuilding the pieces or Kestrel terrain, run `node scripts/baylight-startup.mjs` with FFmpeg on PATH (or set `FFMPEG` to its executable), then `npm run build:cloud`. This refreshes the small card and map images used at startup.

Baylight uses WebSocket version 3. Race keeps version 1. Reload an older Baylight tab before joining. A saved three-lane Marina room returns to the lobby with a fresh round and its existing seats. Kestrel rooms retain their original rules.

The [fixed-step simulation](web/baylight/game.js) drives practice, the [Cloudflare room](cloud/baylight.mjs) and replay. The original elevation, forest, ground and foliage files are baked with [Python, NumPy and Pillow](scripts/baylight-landscape.py) and checked into the app. Run `python scripts/baylight-landscape.py` from the repository to regenerate them. The phone loads the baked files and uses a WebGL 2 scene with a software fallback. The interface follows Better BMS Lite’s Harbour layout and uses [Geist and Geist Mono under the SIL Open Font License](web/baylight/fonts/OFL.txt).

## Review a game on C3

Open **Timeline** on the [race map](https://chewhongjun.com/c3/) or [Baylight table](https://chewhongjun.com/c3/baylight). It expands automatically during play on larger displays. Choose **15 s**, **30 s** or **All** to change the time range. **Key** explains the marks. **List** shows the individual events, including those grouped together on a small screen.

Tap a mark to inspect the map at that event, or drag the timeline. With the chart focused, the arrow keys move by a second, Page Up and Page Down by ten seconds, and Home jumps to the earliest available frame. **Go live** or End returns to the current game. Other viewers and players continue uninterrupted.

Race shows a row per pilot with gate splits and finish times. The bars show recorded map frames in this tab. A late viewer sees earlier splits but can only review positions recorded since joining. Baylight groups plays by team and shows changes to the stage or beacons. Its bars count events. When the round ends, the room's accepted plays restore the full Baylight replay. Starting a new heat clears the previous timeline.

## Race with friends

1. Open [C3](https://chewhongjun.com/c3) on a laptop or tablet. A new room opens with a six-character code. Keep the tab open to retain host controls. **Invite pilots** copies a link or displays the QR.
2. Each of two to five players scans the QR or opens [Race](https://chewhongjun.com/ar/?mission=race) and chooses **Race friends**. Use a unique callsign. Join with **Fly in 3D**, or choose **Start AR**. The native iPhone app uses the same room code. A player can also create a room from **Race friends** and share it after joining.
3. Each pilot taps **Ready**. The C3 host or the first connected pilot selects **Start race**. The course locks during the countdown. Additional viewers can use the same C3 URL without taking a seat.
4. Steer through the 12 gates of the 3.66 km Bay Circuit in order. Every pilot has a progress bar and gate count. Choose a pilot on C3 to see altitude, speed, next gate and the last split. The projector shows race order and compares the latest leg completed by at least two pilots.
5. Review the podium, gaps to the winner and any retirements. C3 keeps summaries of the last five heats for this room in the open tab. Choose **Open next heat** or **Rematch** to reset the grid and its map replay. Late arrivals can join when it reopens.

Moving the pilot to the background or losing AR placement on the grid clears that pilot’s ready check. A shared race continues when a pilot opens settings or loses connectivity during flight. Switching to Map tour leaves the race. The game brakes after 400 ms without fresh input. A dropped seat is held for 20 seconds after disconnect. If a pilot disconnects, loses tracking or backgrounds the game during the countdown, the launch is cancelled. Everyone keeps their lane and taps **Ready** again. Each race ends once everyone has finished or retired, after four minutes, or 45 seconds after the first finisher, whichever comes first.

Room links grant spectator access and, when the grid is open, the ability to join as a pilot. Share them with your group and use aliases. The room receives callsigns and game controls. Camera images, physical location and ARKit anchors stay on the device. The room stores the current heat and short activity log, then clears them after 30 minutes without connected participants. Replays live only in the watching tab. See [the flight guide](SKYPORT.md) for the separate local event tools.

**Try the local event rehearsal without other devices.** Open [Skyport-Desk.html](preview/Skyport-Desk.html), launch **Explore** and select **Split view** to fly and send assignments side by side. Open [Skyport-C3.html](preview/Skyport-C3.html) to rehearse with four simulated pilots. These files run locally. Use the server for live rooms. The camera on a phone browser needs trusted HTTPS. Only the native app anchors the scene to a real surface.

## Working in this repository

Use Node.js 22.15 or newer. No npm dependencies are required for the game, build or unit tests. The `web` command also uses Python 3. The private LAN event pilot and console share `public/`. Xcode reads `public/data/` directly, so keep that folder beside `ios/`. The `web/` tree is a complete static site. It runs without a room, account or relay.

- Run `npm run build` after editing the Skyport browser sources. It checks the iOS bundle, builds the standalone site and regenerates the three single-file downloads in `preview/`.
- For web-only edits, `npm run build:web` copies the pilot module graph, local Three.js, fonts and missions, then fingerprints the offline cache. Edit the shared game in `public/js/` and the standalone interface in `web/index.html`, `web/css/skyport.css` and `web/js/home.js`. The build regenerates `web/skyport/`.
- Run `npm test` to check the game, the relay, offline bundles and agreement between the web and native data.
- Run `npm run ios:assets` after changing the shared city or drone geometry. It rebuilds the iPhone meshes and artwork. Use `npm run ios:check` to validate the packaged files without changing them.
- On macOS, `bash scripts/verify-ios.sh` runs the Swift tests and an unsigned iPhone SDK build. Camera tracking, signing and installation need Apple hardware or a macOS build service and an iPhone.

See the [Skyport flight guide](SKYPORT.md) for missions, controls and rebuilding, and the [event guide](EVENT.md) for network setup and iPhone pairing.

## Standalone Skyport

[Skyport](https://chewhongjun.com/ar/) opens in daylight with **Map tour** selected. Choose **Start tour** or select **Race** or **Bay Sprint** and tap **Fly in 3D**. Each has an optional **Start AR** button. **Lesson** is available at the top of the hangar.

**Start AR** requests camera and motion access. Denying access leaves the map usable by touch. Open **…** and choose **3D flight** to stop the camera and fly in chase view. Open settings in the hangar for the flight lesson, gentle steering, colour and graphics options.

The left stick turns and climbs. The right stick controls movement. Use small motions for precise approaches and release both sticks to brake into a hover. On phones, steering hides secondary details and idle sticks fade. The **…** button pauses solo flight and opens view, lighting, sound and detail controls. The red stop button stays available while the camera is running. Tap the game name to switch modes.

**[Map tour](https://chewhongjun.com/ar/?mission=tour)** is the default. Drag to rotate the city. Tap a pin or use the arrows to visit nine landmarks. Open **Stamps** to see your local collection and a fact about the current stop. The 12-chapter **Flyover** starts at your selected stop and **Exit** brings you back to it.

**[Solo Race](https://chewhongjun.com/ar/?mission=race)** puts you between two computer-controlled pilots, Echo on the left and Kite on the right. Hold the right stick up to start the countdown. Fly through the 12 rings in order and tap **Line up** after each gate to face the next one. First through the gold ring wins. Choose **Rematch** for another round.

**[Bay Sprint](https://chewhongjun.com/ar/?mission=sprint)** is an eight-gate time trial. Both solo courses award medals and save the gate times and ghost of your fastest complete lap separately for each steering preset on this device. If a rival wins after you have cleared a gate, choose **Finish my lap** to complete your time. The original winner keeps the win.

The browser uses orientation relative to the last recenter. For surface detection and positional tracking, use the native iPhone app. The browser keeps camera frames on the device. After the first successful online installation, Skyport and Classic AR can both launch from the offline cache.

The [single-file pilot](preview/Skyport-Fly.html) is also available for a WebGL 2 browser. It keeps the event-style hangar and a link to the local C3 rehearsal.

## Classic camera AR

Choose [Classic AR](https://chewhongjun.com/ar/classic.html) for the original experience. Bookmarks containing `?scenario=pilot`, `?scenario=delivery`, `?scenario=intercept` or `?style=day` go there directly. Use the Skyport link or **Settings → Back to Skyport** to return.

- **The city** includes 2,033 building footprints, the bay, the river, parks and main roads from OpenStreetMap. Heights use OSM `height` or `building:levels` tags where available and estimates elsewhere. Hand-built landmarks include the Singapore Flyer, Supertree Grove, OCBC Skyway, Helix Bridge, ArtScience Museum, Merlion, Esplanade and the Gardens domes.
- **Camera AR only.** The app opens on a start screen and goes straight into the rear camera, steered by the gyroscope. The first row of the dock has three chips:
  - **Tabletop**: the city builds itself as a hologram floating in the air in front of you, above a small projector with a cone of light. It is see-through (the room shows between the buildings) and dissolves at the edges. Drag sideways to spin it, drag up or down to push it away or pull it closer, pinch to resize.
  - **Drone FPV** puts you on one of the scenario's drones, with the city life-size around you: turn to look, pinch to zoom, drag to turn the world without turning yourself.
  - **Recenter** floats the city where the phone is pointing.
- **Two looks**, switched with the top-right button (the choice is remembered). **Daylight** (default) is the natural-looking model: pale buildings, blue water, green parks, soft shadows. **Night hologram** is a glowing command table: dark glass towers with lit windows and outlined edges, roads drawn as streams of headlights and tail lights, animated water, a survey grid, a radar pulse sweeping out from the bay, warning lights on the tall towers and neon landmarks. On the tabletop the hologram is see-through and dissolves at the edges.
- **Three scenarios** (second row of the dock). The drone is the DL-01 from the BrainHack 27 Drone Lab, baked into a few meshes and re-liveried in carbon with a glowing accent colour per drone. Each of its four rotors spins at its own speed, mixed like a real flight controller: pitch forward and the rear pair spins up, roll and one side does, yaw and one diagonal pair does. Blades blur into a disc with a tip ring that brightens with rpm, and every drone leaves a light trail. A few drones patrol the landmarks when no scenario is running.
  - **Deliver**: five drones leave a pad on the SkyPark, plan a cruise altitude that clears the buildings on their route, drop parcels on named rooftops and fly home.
  - **Fly**: a race round the bay against two AI rivals, ACE and BOLT, flown with two gimbals laid out like a real transmitter (left: throttle and yaw, right: pitch and roll).
    - The circuit: Esplanade, Helix Bridge, through the hub of the Flyer, Supertrees, then line up and thread the gap between two Marina Bay Sands towers under the SkyPark, ArtScience, and back across the bay.
    - Boost orbs mark the racing line. Orbs and rings give a burst of speed, some battery and a repair; the view widens as you go faster.
    - Flight model: thrust comes from leaning, drag caps speed near 165 km/h, the drone brakes itself when you let go, wind pushes it around, the ground cushions a landing, and rotor wash ripples the surface below.
    - Hitting things bounces you off and damages the airframe. Wreck it or run the battery flat and you restart from the last ring with a 5 s penalty.
    - Three views on one button: **Chase** (behind your drone, life-size city), **Cockpit**, and **Tabletop** (fly the miniature like an RC drone; there, stick-up always means "away from me").
    - 3-2-1 start with the motors spooling up, finishing position, gold / silver / bronze times, best time saved.
  - **Counter-drone**: rogue drones come in from the sea toward a no-fly dome over Marina Bay Sands. Interceptors launch from the Barrage, lead their targets, net them and tow them home.
- The camera button saves or shares a photo. Settings has sound effects (on by default on phones at a medium level, off on desktop), the look, shadows, frame rate and recentre.
- **Controls** use native buttons and dialogs, local icons and the same fonts as the Skyport hangar. The scenario clock waits for the camera and pauses in Settings. If camera access is blocked, choose **Tour without a camera** to return to the map tour.

## Running it on your iPhone

Open [Skyport](https://chewhongjun.com/ar/) in Safari on your iPhone. To get a full-screen app icon, tap **Share → Add to Home Screen**.

Camera access on a phone needs HTTPS. The dedicated [Skyport Worker](wrangler.jsonc) handles only `/ar`, `/ar/*`, `/c3` and `/c3/*` on chewhongjun.com. It publishes a generated allowlist of browser assets and one SQLite-backed Durable Object per Race or Baylight room. It leaves the portfolio and other applications on their own routes.

### Test and publish the Cloudflare app

Developers need Node 22.15+ and Wrangler 4. Use a current Node version with built-in WebSocket support. Build from this repository. Use `npm run ios:assets` first if the shared terrain, course or tour has changed.

```sh
npm run build
npm test
npm run build:cloud
npx wrangler@4 deploy --dry-run
npx wrangler@4 dev --port 8796
```

Open [local C3](http://127.0.0.1:8796/c3/) and [the local pilot](http://127.0.0.1:8796/ar/). In a second terminal run the tests below. The mobile browser checks require `playwright-core`, Chrome and the matching Playwright WebKit browser. These create fresh rooms. A run never needs an existing room code. To exercise the native network client, run the manual **Skyport iPhone SDK check** workflow with its live option enabled after deployment. That option opens a fresh room, flies five Swift clients and checks the results with a separate spectator connection. The default run does the offline Swift tests and unsigned iPhone build only.

```sh
node scripts/race-check.mjs http://127.0.0.1:8796
node scripts/team-check.mjs http://127.0.0.1:8796 smoke-out/team
node scripts/solo-check.mjs http://127.0.0.1:8796 smoke-out/solo chromium
node scripts/balance-check.mjs 300 normal
node scripts/baylight-check.mjs http://127.0.0.1:8796
node scripts/baylight-mobile-check.mjs http://127.0.0.1:8796 smoke-out/baylight
node scripts/baylight-check.mjs http://127.0.0.1:8796 marina
node scripts/baylight-mobile-check.mjs http://127.0.0.1:8796 smoke-out/marina marina
node scripts/baylight-input-check.mjs http://127.0.0.1:8796 smoke-out/input
node scripts/baylight-ride-check.mjs http://127.0.0.1:8796 smoke-out/ride
node scripts/baylight-layout-check.mjs http://127.0.0.1:8796 smoke-out/layout webkit
node scripts/baylight-ready-check.mjs http://127.0.0.1:8796 smoke-out/ready webkit
node scripts/baylight-phone-check.mjs http://127.0.0.1:8796 smoke-out/phone 3
node scripts/startup-check.mjs http://127.0.0.1:8796 - 5 chromium
node scripts/offline-check.mjs http://127.0.0.1:8796
node scripts/classic-check.mjs http://127.0.0.1:8796 chromium
node scripts/classic-check.mjs http://127.0.0.1:8796 webkit
```

Run the layout and ready checks with `chrome` as well as `webkit`. The phone check measures time to the first playable board and detailed 3D separately, with a fresh Chrome context on a simulated 8 Mbit/s connection and 45 ms of latency. Its pixel counts describe rendering work. Measure frame rate and battery use on hardware.

The [performance report](docs/performance-pass.md) covers the pilot startup comparison, offline upgrades and five-player room costs. The startup check can alternate between two local releases and reports the time to play separately from pauses during loading.

After validation, deploy from the same checkout with `npx wrangler@4 deploy` under the account that owns the zone. Check [the release and room capacity](https://chewhongjun.com/c3/status) and run the same two tests against `https://chewhongjun.com`. The server advances simulated flight with a fixed step, validates gate crossings and owns the results. The static Python server is useful for solo play and has no live rooms. C3 draws the live course over the bundled OpenStreetMap geometry first, then switches to the 3D city. It uses a rendering worker on supported browsers and a page renderer on other WebGL 2 browsers. The overhead course remains available when 3D is unavailable.

The separate [GitHub Pages site](https://chewhongjun22-pixel.github.io/iphone-ar-test/) is published independently from the `gh-pages` branch.
### Testing on a Windows PC

```sh
cd web
python -m http.server 8123
# open http://localhost:8123
```

Chrome on `localhost` counts as a secure context, so the app works there with a webcam. A PC has no gyro, so drag to look around.

## Rebuilding the map data

```sh
# raw/q.txt and raw/q2.txt are Overpass queries; save their results as raw/osm.json and raw/osm2.json
curl --data-urlencode data@raw/q.txt  https://maps.mail.ru/osm/tools/overpass/api/interpreter -o raw/osm.json
curl --data-urlencode data@raw/q2.txt https://maps.mail.ru/osm/tools/overpass/api/interpreter -o raw/osm2.json
node scripts/build-map.mjs        # -> web/data/marina.json
```

`scripts/smoke.mjs` runs a headless Chrome smoke test and saves screenshots. It expects the local server above to be running on port 8123.

For the optional layout regression, install `playwright-core` in a test checkout with Chrome and the matching Playwright WebKit binary. With the local server running, run `node scripts/mobile-check.mjs chromium` and `node scripts/mobile-check.mjs webkit`. The checks cover tap targets, screen edges, panel overlap and simulated safe areas. Use an iPhone to evaluate live motion, camera quality and sustained frame rate.

## Layout

```
web/
  index.html, css/skyport.css standalone hangar, controls and mission display
  js/home.js                  legacy bookmarks, flight settings and pilot startup
  skyport/                    generated solo game modules, styles and cache list
  classic.html, css/app.css   offline Classic AR shell and camera controls
  js/main.js                  renderer, camera AR, viewpoints, gestures, HUD
  js/city.js                  buildings, water, parks, roads, hologram shaders, height field
  js/landmarks.js             hand-built landmarks
  js/drone.js                 DL-01 baking and livery, reactive rotors, light trails
  js/sfx.js                   synthesised sounds and haptics
  vendor/dl01-model.js        DL-01 model from the BrainHack 27 Drone Lab (unmodified)
  assets/dl01.svg             DL-01 technical drawing (start screen)
  js/scenarios.js             the three scenarios and ambient patrol
  js/ar.js                    camera + gyro AR
  data/marina.json            baked OSM data (~300 KB)
scripts/                      data build, icon rasteriser, smoke test
```

## Limits

- iOS Safari has no WebXR, so the camera view **follows rotation only**. Standing still and turning works well. Walking around the floating city doesn't, because it moves with you.
- Drones are drawn about 20× life size, because a real 0.6 m drone would be invisible on a 3 km model.

Map data © OpenStreetMap contributors, available under the Open Database License.
