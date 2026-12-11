<img src="assets/icon.svg" width="64" height="64" alt="">

# Marina Bay AR

Singapore's Marina Bay as a 3D hologram that floats in your room in AR on an iPhone, with drone scenarios to run on it. It's a web app, so you don't need a Mac, Xcode or the App Store. Open it in Safari.

## What's in it

- **The city.** 2,062 buildings, the bay, the river, parks and main roads, taken from OpenStreetMap. Heights come from OSM `height` / `building:levels` tags where mappers added them and are estimated elsewhere. Hand-built landmarks fill the gaps OSM can't show: the Singapore Flyer (it turns), the Supertree Grove and OCBC Skyway, the Helix Bridge, the ArtScience Museum lotus, the Merlion (with its water jet), the Esplanade "durians" and the Gardens domes.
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

Live: **https://chewhongjun.com/ar** (also https://chewhongjun22-pixel.github.io/iphone-ar-test/). Open it in Safari on your iPhone. To get a full-screen app icon, tap **Share → Add to Home Screen**.

The camera and gyroscope only work over HTTPS. GitHub Pages serves the site from the `gh-pages` branch, which holds the `web/` folder. To publish changes:

```sh
git subtree split --prefix web -b gh-pages && git push -f origin gh-pages
```

chewhongjun.com/ar is served by the portfolio Worker in the `landing` repo. To update it, run this from `landing`:

```sh
node scripts/sync-ar.mjs && NODE_OPTIONS=--use-system-ca npm run deploy
```

The first time you open Camera AR, Safari asks for **camera** and **motion & orientation** access. Allow both.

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

## Layout

```
web/
  index.html, css/app.css     UI shell built from Ionic components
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
