<img src="assets/icon.svg" width="64" height="64" alt="">

# Marina Bay AR and Skyport C3

This workspace contains three ways to use the Marina Bay model. All flights are simulated.

| Experience | How to start | Source |
| --- | --- | --- |
| **Standalone AR web app** | Open [Skyport](https://chewhongjun.com/ar/) in Safari or run `npm run web` and visit [localhost:8123](http://localhost:8123/). Select **Start AR** for a camera tabletop or **Fly in 3D** for a camera-free flight. **Classic AR** opens the original scenarios. | [Skyport](web/index.html) · [Classic AR](web/classic.html) |
| **Native iOS AR app** | Open the [Skyport project](ios/Skyport.xcodeproj) in Xcode. Choose a signing team and bundle ID, then run on an ARKit-capable iPhone with iOS 17 or later. Leave the host blank for solo practice. | [Swift app](ios/Skyport/SkyportApp.swift) · [Table placement](ios/Skyport/BayView.swift) |
| **C3 control app** | Run `npm run c3` in a private terminal on a trusted network. Open [C3](http://localhost:8080/c3) and select **Observer** to enter the printed key. Join from the [browser pilot](http://localhost:8080/fly) or iOS using the same room. | [Console](public/index.html) · [Room server](server/start.mjs) |

**Try C3 without other devices.** Open [Skyport-Desk.html](preview/Skyport-Desk.html), launch **Explore** and select **Split view** to fly and send assignments side by side. Open [Skyport-C3.html](preview/Skyport-C3.html) to rehearse with four simulated pilots. These files run locally. Use the server for live rooms. The camera on a phone browser needs trusted HTTPS. Only the native app anchors the scene to a real surface.

## Working in this repository

Use Node.js 22.15 or newer. No npm dependencies are required for the game, build or unit tests. The `web` command also uses Python 3. The event pilot and C3 share `public/`. Xcode reads `public/data/` directly, so keep that folder beside `ios/`. The `web/` tree is a complete static site. It runs without a room, account or relay.

- Run `npm run build` after editing the Skyport browser sources. It checks the iOS bundle, builds the standalone site and regenerates the three single-file downloads in `preview/`.
- For web-only edits, `npm run build:web` copies the pilot module graph, local Three.js, fonts and missions, then fingerprints the offline cache. Edit the shared game in `public/js/` and the standalone interface in `web/index.html`, `web/css/skyport.css` and `web/js/home.js`. The build regenerates `web/skyport/`.
- Run `npm test` to check the game, the relay, offline bundles and agreement between the web and native data.
- Run `npm run ios:assets` after changing the shared city or drone geometry. It rebuilds the iPhone meshes and artwork. Use `npm run ios:check` to validate the packaged files without changing them.
- On macOS, `bash scripts/verify-ios.sh` runs the Swift tests and an unsigned iPhone SDK build. Camera tracking, signing and installation need Apple hardware or a macOS build service and an iPhone.

See the [Skyport flight guide](SKYPORT.md) for missions, controls and rebuilding, and the [event guide](EVENT.md) for network setup and iPhone pairing.

## Standalone Skyport

[Explore](https://chewhongjun.com/ar/?mission=explore) opens in daylight with a drone flying over a floating map of Singapore. Tap **Explore map** to watch four drones circle Marina Bay. Tap any drone to ride along, or choose **Drone FPV** for the last selected drone. Drag to look around, pinch to zoom and tap **Recenter** to face forward. **Tabletop** returns to the map, where **Recenter** fits the whole city. With reduced motion enabled, press play to begin. Tap **Fly** for manual control and landmark scans.

**Start AR** requests camera and motion access. Denying access leaves the map usable by touch. Open **…** and choose **3D flight** to stop the camera and fly in chase view. You can also [start Explore in chase view](https://chewhongjun.com/ar/?mission=explore&view=chase). Open settings in the hangar for the flight lesson, gentle steering, colour and graphics options.

The left stick turns and climbs. The right stick controls movement. Use small motions for precise approaches and release both sticks to brake into a hover. On phones, steering hides secondary details and idle sticks fade. The **…** button pauses the flight and opens view, lighting, sound and detail controls. The red stop button stays available while the camera is running. Tap the game name to switch modes.

**[Map tour](https://chewhongjun.com/ar/?mission=tour)** is the default. Move the mouse for a slight tilt, or drag with a finger or mouse to rotate the city. Choose **Start tour** or **Start AR**. Tap a dot or use the arrows to visit nine landmarks. **Flyover** starts at your selected stop and **Exit** brings you back to it.

**[Race](https://chewhongjun.com/ar/?mission=race)** pits you against Kite, a computer-controlled drone. Hold the right stick up to start the countdown. Fly through the seven rings in order and tap **Line up** after each gate to face the next one. First through the gold ring wins. Choose **Rematch** for another round.

The browser uses orientation relative to the last recenter. For surface detection and positional tracking, use the native iPhone app. The browser keeps camera frames on the device. After the first successful online installation, Skyport can also launch from its offline cache. Classic AR loads Ionic from jsDelivr on first use.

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
- **UI**: [Ionic](https://ionicframework.com) web components (iOS mode), loaded from jsDelivr with no build step.

## Running it on your iPhone

Open [Skyport](https://chewhongjun.com/ar/) in Safari on your iPhone. To get a full-screen app icon, tap **Share → Add to Home Screen**.

Camera access on a phone needs HTTPS. The portfolio Worker in the `landing` repository serves `chewhongjun.com/ar`. Run `npm run build` and `npm test` here and commit the release. From a clean portfolio checkout, sync a clean copy of the committed `web/` tree. The sync script copies every file in its source. Both HTML pages share the same inline import map so the Worker can authorize it with a single script hash.

```sh
node scripts/sync-ar.mjs /path/to/clean/iphone-ar-test/web
npm run check
npm run deploy
```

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
  classic.html, css/app.css   original camera AR shell built from Ionic components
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
