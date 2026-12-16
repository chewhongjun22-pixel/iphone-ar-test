# Skyport Sims

[Open the sandbox](https://chewhongjun.com/sims/). A director builds a fictional harbour city and runs a cooperative military disaster-relief exercise for up to five players. It also works as a private rehearsal with the director controlling all crews.

## Run a session

1. Open **Port Haven** in the top bar to select another layout. Choose **Open coast** or **Blank grid** to start fresh. Save a named copy before switching cities. You can also export and import a `.sims.json` layout.
2. Pick a tool and tap a plot. Drag to paint roads, forest, meadow, water or clear. Roads across water become bridges. Put a home, tower or port next to a road and connect the road to an HQ, hospital or depot. The connected count opens a city report.
3. Drag to orbit, pinch or scroll to zoom, and move two fingers or right-drag to slide the map. Use **Street** for a first-person view and the pad, arrow keys or WASD to walk. **Table** returns to your previous angle.
4. Select **Invite**, or tap the people icon on a phone. Share the QR, link or six-character code with your players. They can also use **Join room**. Assign players to crews in the room panel, or leave them on **All crews**. The director can always cover a missing crew.
5. Choose **Run exercise**. Joint relief and Rapid response schedule three waves. Director-led starts with an empty call list. Use **Add call**, choose a crew and tap a highlighted site. Pause to prepare several at once. Everyone sees the same calls, routes, scores and debrief.
6. Dispatch a crew before the deadline. A truck follows a shortest connected road path from an available facility. It stays busy until it returns. Two shared airlifts can cover urgent trips. Each completed call gives 100 points plus up to 50 for speed and 40 for a streak. Airlifts cost 25 points. A missed call resets the streak. Choose **End exercise** to count outstanding calls as missed, review the result and edit the city or run another drill.

## Storage and scope

- The current layout and up to 16 named copies live in the browser's local storage. Use export to move a layout between devices. Import validates the name and 21 by 17 tile grid. Files contain no room details. A private rehearsal resets on reload.
- The isolated `skyport-sims` Worker owns only `/sims` and `/sims/*`. It has a separate SQLite-backed Durable Object namespace. No changes to the AR or C3 deployments, asset lists, service workers or room schemas are needed.
- Live rooms store the city, history, exercise state, chosen names, role assignments and per-seat resume secrets. Only the invitation code is in the URL. Keep the director tab open. A disconnect pauses play and reloading the same tab restores the director's controls. A player place is held for 45 seconds after a connection loss. Close the room to discard live state. Idle rooms expire after about six hours.
- This is a game on fictional terrain. No real-world location, camera, operational data, accounts or third-party asset services are required.

## Build and verify

Use Node 22.15 or later, Wrangler 4 and an optional Playwright installation for visual tests. From the repo root run the following in order. Keep the local Worker running in a separate terminal during the room and browser checks.

```sh
node sims/build.mjs
npm test
wrangler dev --config sims/wrangler.jsonc --local --ip 127.0.0.1 --port 8857
node sims/check-room.mjs http://127.0.0.1:8857
node sims/check-ui.mjs http://127.0.0.1:8857 smoke-out/sims/desktop
node sims/check-ui.mjs http://127.0.0.1:8857 smoke-out/sims/phone webkit phone
wrangler deploy --config sims/wrangler.jsonc --dry-run
```

The browser checks use an installed Chrome or Playwright WebKit. Set `PLAYWRIGHT_MODULE` to a local module URL if `playwright-core` is installed outside the repo. Both checks use newly generated rooms and close them after normal completion. The Worker serves a release ID and player count at `/sims/status`. Build again after making changes, then deploy the isolated config with `wrangler deploy --config sims/wrangler.jsonc`.

## Implementation

- `client/city.js` owns map presets, tile validation and street routing. `client/engine.js` runs identical timed rules on the host in private practice and on the server in live rooms. Actor checks, crew contention and scoring are authoritative in the room.
- `client/model.js` and `client/scene.js` draw original instanced buildings, vehicles and island terrain. Motion interpolates from the shared exercise clock. WebKit uses Baylight's separate presentation surface. A 2D plan supports building and dispatch without WebGL.
- `build.mjs` copies an explicit browser allowlist into `.build`. It reuses Skyport's existing orbit controls and invitation QR encoder, Three.js r170 under MIT, and the Baylight Geist fonts under the SIL Open Font License. Both upstream license files ship with the game.
