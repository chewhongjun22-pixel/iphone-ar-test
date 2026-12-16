# Rendering Marina Bay in Baylight

The phone game and C3 use the same scene. The iOS Baylight screen loads the hosted game. The separate native AR tour and Race renderer keep their own models.

After changing only the stage or camera, run `node scripts/baylight-marina.mjs --cover` to refresh the Singapore map preview from the existing model.

## Loading and motion

1. Fetch the selected chart and the height image first. The height channels describe the surface, the level beneath the SkyPark and the deck. The software view uses the live camera, room and input handlers. A player can select a light or send a card immediately.
2. Fetch the ground and compact model while creating the WebGL context. Decode the model once. Wait for a gap between gestures before handing the same camera to the 3D view. If the download fails or stream decompression is unavailable, use the original district builder. A lost or unavailable WebGL context leaves the software view playable.
3. The table draws the city, ground, dial, contact shadow and [one twelve-petal festival stage](baylight-last-light.md) in five calls. The close view adds details to the existing mesh. Water level adds the horizon, sky and a reflection of the major structures. The reflection reuses the city buffers and the projection of the last capture between updates. A lens or viewpoint cut refreshes it immediately.
4. During movement, limit the Marina terrain pass to 1.12 million pixels on desktop and 560,000 on compact or touch displays. Keep paths and controls on their own layer and restore the full still after 140 ms. The rotating chart has a transparent margin so its texture edges stay outside the circular clip throughout the turn.
5. Apply first-person input on display frames independently of the shared game clock. A drag spreads each delta over two sampling intervals, up to 80 ms total. Steering integrates a 42 ms velocity ramp and stops on release. It accepts at most 100 ms of elapsed input per frame, split into collision checks of at most 50 ms each.
6. The C3 feed and the full follow camera interpolate a player's walk and turn over one 216 ms publication interval. They stop at the last received pose. Selecting a different person or jumping to another viewpoint cuts directly to the new position.

If a phone refuses a multisampled WebGL buffer, try a single-sample buffer before settling on the software view. Each map waits only for the shaders it started. When a player switches maps during compilation, the old scene can finish linking in the background before releasing its programs. Polling ends after 1.6 seconds even when the graphics driver never signals completion. The next draw can then finish linking synchronously.

## Rebuilding the model

The compact model uses the flight scene's daylight water, glazing and four generated tree silhouettes in `marina-crowns.webp`. Finish 7 carries the crown half-width in eighths of a metre, a right-side flag in the high bit, the green channel and an atlas row. These 1,750 trees are a subset of the flight planting, drawn with the skyline when the camera descends. The model stays at five calls on the table and six in a stationary water view without game pieces.

The single Marina route uses a cumulative distance table shared by placement, the phone, C3 and replay. It changes how progress maps to the curve while preserving its endpoints and the duration of each crossing. The ride camera uses a local chord with a small lead and keeps turns continuous across the heading seam. The tests in `tests/baylight-scene.mjs` check 400 steps of a steady run and 128 moving camera entries.

## Camera gestures

Baylight, C3 Race, the web map and the native tabletop follow the BTO Home Visualiser's orbit. Pulling right moves the near edge right. Pulling down raises the camera to reveal more rooftops. After the tap threshold, 100 CSS pixels or UIKit points horizontally turn the model 0.6 radians. A 60-point pull down raises the camera 0.3 radians. The remaining angle decays by `exp(-6.3 * dt)` per frame. Reduced motion applies the orbit in one frame.

On the Baylight table a manual zoom above 1.15× changes a single drag to a pan. The map then follows the contact point. Shift or right drag still rotates. Automatic framing at the start of a round preserves orbit. In first person the scene follows the drag at 0.004 radians per pixel. The walking pad and aircraft sticks retain their own controls.

Use Chrome and a locally resolvable installation of `playwright-core`. The baker reads from the bundled Skyport scene and survey. No remote imagery or map service is needed. Preserve the original [OpenStreetMap attribution](https://www.openstreetmap.org/copyright). The startup encoder uses FFmpeg (`FFMPEG` or the system path) and checks every decoded channel before replacing the height file.

```sh
npm run build:web
node scripts/baylight-marina.mjs
node scripts/baylight-startup.mjs --marina
npm run build:cloud
npm test
```

After a material or detail change that leaves the source height field unchanged, `node scripts/baylight-marina.mjs --table` reuses that field and skips the Kestrel preview. The compact geometry, both Marina textures and the Marina picker preview belong in the same release. Rebuild the service worker manifest after changing any of them.

The BAY3 file is gzip-compressed. Its nine little-endian 32-bit header words give the format tag, vertex count, total index count, three cumulative index limits for the board, close view and skyline, glazing texture dimensions, and the index limit for reflections. The texture precedes the delta-coded signed 16-bit coordinate columns in eighths of a metre. Each vertex has four finish bytes. Named towers use their sky probe row, bay width, storey height and facade profile. Other surfaces use display RGB and a finish code. Aligned 32-bit index deltas follow. The tail after the skyline limit holds the water mesh.

## Checking a release

Use the optional Playwright installation for a repeatable walk, 25 Hz turn and stick pass in an empty room. The check measures scene copies, verifies the steering chart reaches the requested angle and checks for idle redraws after release. Run each separately to avoid competing for graphics time.

```sh
node scripts/baylight-motion-check.mjs http://127.0.0.1:8836 smoke-out/motion/desktop desktop
node scripts/baylight-motion-check.mjs http://127.0.0.1:8836 smoke-out/motion/phone phone
node scripts/baylight-motion-check.mjs http://127.0.0.1:8836 smoke-out/motion/webkit webkit-phone
```

Run the phone, layout, input, ready, ride and five-player tests listed in the [project guide](../README.md). The phone test records the first usable board and the first detailed paint separately. Compare the same browser, device scale, dimensions, connection and script across builds. The 16 zoom samples count actual GPU submissions, including instanced geometry. The test also checks that the terrain returns to its full pixel count after movement stops.

The automated checks cover drawing budgets, valid model ranges, coverage of the entire festival route by the water mesh, camera travel at different frame rates, graphics interruption, stable hit targets and the handoff during play. For a hardware pass, check a warm iPhone in portrait and landscape. Hold the pad during a busy round, swap between the shared table and water view, and check a second phone against C3. Windows browser timing does not establish iPhone frame rate or battery life.
