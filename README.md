<img src="assets/icon.svg" width="64" height="64" alt="">

# Marina Bay AR

Singapore's Marina Bay as a 3D model you can explore on an iPhone, put on a table in AR, and fill with drone scenarios. It's a web app, so you don't need a Mac, Xcode or the App Store. Open it in Safari.

## What's in it

- **The city.** 2,062 buildings, the bay, the river, parks and main roads, taken from OpenStreetMap. Heights come from OSM `height` / `building:levels` tags where mappers added them and are estimated elsewhere. Hand-built landmarks fill the gaps OSM can't show: the Singapore Flyer (it turns), the Supertree Grove and OCBC Skyway, the Helix Bridge, the ArtScience Museum lotus, the Merlion (with its water jet), the Esplanade "durians" and the Gardens domes.
- **Three ways to view it.** The app opens on a start screen and goes straight into Camera AR.
  - **Camera AR**: the rear camera feed with the city on top, steered by the gyroscope. It has two modes, picked from the chips above the dock:
    - **Tabletop**: the city builds itself in front of you. Drag sideways to spin it, drag up or down to push it away or pull it closer, pinch to resize, double-tap to recentre.
    - **Stand inside it**: Merlion Park, the SkyPark deck, the Helix Bridge, the top of the Flyer, or out on the water. The city is life-size around you and the phone is a window: turn to look, pinch to zoom, drag to turn the world without turning yourself. **Sky** swaps the camera feed for a sky. **Ride a drone** puts you on one of the drones, and in Fly mode the drone goes where you point the phone.
  - **Map**: orbit, pinch and pan.
  - **Place AR**: exports the city to USDZ and opens Apple's AR Quick Look. The model sits on a real table or floor and stays put while you walk around it. It's static: no drones in this view.
  - The camera button saves or shares a photo of what you see.
- **Drone scenarios.** The drone is the DL-01 from the BrainHack 27 Drone Lab, baked into a few meshes so a fleet runs on a phone. A few of them always patrol the landmarks when no scenario is running.
  - **Light show**: 600 drones over the bay forming a globe, a red-and-white crescent with stars, "MARINA BAY", a heart, a Supertree, a double helix and "HELLO". Night mode switches on by itself.
  - **Delivery**: five drones leave a pad on the SkyPark, plan a cruise altitude that clears the buildings on their route, drop parcels on named rooftops and fly home.
  - **Rescue**: a swimmer goes missing somewhere in the bay. Four drones launch from the Marina Barrage and fly lawnmower search lanes with sensor cones. When one finds the swimmer it hovers, the others circle, and a rescue boat comes in.
  - **Fly**: fly a drone yourself with two thumb sticks through seven rings at the landmarks, including the middle of the Flyer's wheel. Your best time is saved. Hitting a building counts as a crash.
  - **Intercept**: rogue drones come in from the sea toward a no-fly dome over Marina Bay Sands. Interceptors launch from the Barrage, lead their targets, net them and tow them home.
- **Files** (⋯ menu)
  - Import your own **STL, OBJ, GLB/GLTF or PLY** from the iPhone Files app, then tap the map to put it down.
  - Export the city as **USDZ**, **GLB**, or **STL** (scaled to 200 mm, ready for a 3D printer).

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

Chrome on `localhost` counts as a secure context, so Camera AR works there with a webcam (drag to look around, since a PC has no gyro). AR Quick Look only works on iPhone or iPad, so on a PC **Place AR** downloads the `.usdz` instead.

Keyboard controls for Fly mode on a PC: W/A/S/D to move, Q/E to turn, R or Space to climb, F or Shift to descend.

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
  index.html, css/app.css     UI shell (mobile first, safe-area aware)
  js/main.js                  renderer, views, input, HUD, labels
  js/city.js                  buildings, water, parks, roads, height field
  js/landmarks.js             hand-built landmarks
  js/drone.js                 DL-01 baking, flight, trails
  js/sfx.js                   synthesised sounds and haptics
  vendor/dl01-model.js        DL-01 model from the BrainHack 27 Drone Lab (unmodified)
  assets/dl01.svg             DL-01 technical drawing (start screen)
  js/scenarios.js             the five scenarios
  js/ar.js                    camera + gyro AR
  js/files.js                 import (STL/OBJ/GLB/PLY) and export (USDZ/GLB/STL)
  data/marina.json            baked OSM data (~300 KB)
scripts/                      data build, icon rasteriser, smoke test
```

## Limits

- iOS Safari has no WebXR, so **Camera AR follows rotation only**. Standing still and turning works well. Walking around the model doesn't, because it moves with you. Use **Place AR** when you want to walk around it.
- Drones are drawn about 20× life size, because a real 0.6 m drone would be invisible on a 3 km model.

Map data © OpenStreetMap contributors, available under the Open Database License.
