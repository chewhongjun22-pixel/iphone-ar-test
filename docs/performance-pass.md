# Skyport performance pass

Measured on 16 December 2026 (Singapore) against revision `d3673d4`. Two local Wrangler releases served the same routes, course and room protocol. No production traffic was generated.

## Pilot startup

| Median in fresh mobile browser contexts | Previous | Updated | Reduction |
| --- | ---: | ---: | ---: |
| Chrome time to first playable scene | 2,473 ms | 2,054 ms | 17% |
| Chrome main-thread blocking before launch | 1,670 ms | 256 ms | 85% |
| Chrome longest task before launch | 907 ms | 225 ms | 75% |
| WebKit time to first playable scene | 5,794 ms | 5,433 ms | 6% |
| WebKit longest gap between animation callbacks | 2,415 ms | 314 ms | 87% |

The clearest improvement is fewer long freezes during launch. Time to play still includes fetching the city, creating the graphics context, linking shaders and drawing the first frame.

- Chrome 159 on Windows ran seven measured visits per build. Playwright WebKit 27.2 ran five. Each engine used the iPhone 13 profile at 2× scale. The test alternated the two builds and excluded one warm-up per build. Each visit started with a fresh HTTP cache and service workers blocked. The browser process and graphics driver could reuse compiled shaders. A completely cold GPU can take longer.
- In a separate test each visit used a new Chrome process. Across four alternating visits per build with no warm-up, median time to play fell from 8,472 to 7,243 ms (15%). Blocking fell from 6,926 to 967 ms (86%), and the longest task from 4,322 to 351 ms. Timing starts at navigation. Launching the browser itself is excluded, and this test does not clear OS or driver caches.
- The app emits `skyport-ready` after its first scene draw and enables the launch controls. Blocking is the sum of the portion of each main-thread task beyond 50 ms, clipped to this interval. WebKit did not expose the long-task observer here, so the separate frame-gap measure includes the last interval up to readiness.
- The browser worker rasterizes street clearance, shore and light fields, textures and solar depth. The main thread yields between geometry stages. A failed or unavailable worker falls back to the same calculation. Chrome opened Map Tour with the worker disabled, interrupted or unresponsive. WebKit also opened it with the worker disabled. Native export keeps its synchronous path.
- The most expensive shader draws the window patterns across the skyline. Compiling that material during triangulation keeps the first draw responsive. The full scene still uses the same material, day and dusk programs and geometry. The graphics wait has a deadline and exits if the context is lost.
- Solo pause and result panels limit background draws. Shared play, live camera modes and the room clock continue independently. Touch controls avoid background blur. Adaptive resolution responds earlier to sustained frame pressure and leaves the fixed high preset alone.

## Menus and active flight

A separate 1.8-second Chrome sample counted the frames on which the game cleared its WebGL canvas. Settings and the solo race menu each drew on 23 of 261 callbacks, down from 261. Closing them restored 261 of 261 draws. This measures avoided work at a high refresh rate. On a slow WebKit run the open race menu was already below the 12.5 draws per second limit.

For the flight check, each pilot flew straight ahead for 5.5 seconds after the automatic graphics preset settled. Across two alternating WebKit runs per build, the previous release measured 12.1 and 13.8 frames per second and the updated release measured 12.4 and 13.9. This is still slow on the Windows WebKit test engine. Chrome on the laptop GPU recorded 143.8 and 143.6 frames per second before and 136.0 and 143.7 afterward. The 95th percentile frame interval stayed at 9 ms in all four Chrome runs. Neither sample establishes a sustained improvement in flight.

Even a WebKit run that cleared an empty canvas without drawing triangles stayed slow. Removing major scenery, cropping the viewport further, reducing the graphics buffer and disabling anti-aliasing failed to produce a reliable improvement. The updated build keeps the original buffer dimensions and edge smoothing. The next useful measurement is sustained flight on an actual iPhone.

## Baylight

For Marina Bay the preload list follows the current module graph. The app requests only the selected map's additional modules. The startup encoder reduced the Marina height file from 179,817 to 85,633 bytes. Decoding both RGBA buffers and comparing them byte for byte confirmed that the heights, deck openings and water masks are unchanged.

| Marina phone check | Previous | Updated |
| --- | ---: | ---: |
| Menu controls ready | 926 ms | 713 ms |
| First interactive board | 1,116 ms | 1,081 ms |
| Detailed 3D handoff | 2,395 ms | 2,195 ms |
| Encoded resource bytes by first interaction | 845,203 | 760,857 |

These are medians of five fresh Chrome contexts per build after a warm-up, with caches disabled, 8 Mbit/s download, 45 ms added latency and a 390 × 744 viewport at 3× scale. The earlier menu and smaller download helped more than the 35 ms difference in board readiness. Avoid extrapolating that small difference to a phone.

Both releases drew the same 2,069,270 triangles over the 16-step orbit, and restored all 918,840 terrain pixels at rest. The front canvas and multisampling remain unchanged. Direct presentation and resizing the offscreen buffer during gestures gave inconsistent WebKit gains. See [Baylight rendering](baylight-rendering.md) for the exact map handoff.

## Static delivery and offline play

On the local Chrome pilot navigation, 63 of 63 same-origin responses used the application Worker's permissions policy before the change. One of 70 used it afterward. This checks the application routing path via a header, excluding the offline install. The browser still loads modules and the additional worker graph. The estimate is independent of Cloudflare billing.

- Keep documents, controlled worker entry points, status and live rooms on the application Worker. Send ordinary modules, terrain, fonts and images through [Cloudflare Static Assets routing](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/) and set their [static headers](https://developers.cloudflare.com/workers/static-assets/headers/) at build time.
- Match the navigation release token to the installed shell before serving ordinary code and maps locally. A new release or unknown tab uses the network first. A Chrome repeat test observed only the document fetch through the service worker. The complete 130-file shell supported offline Map Tour and Baylight. Opening those two pages offline went from 109 attempted service-worker fetches in an intermediate build to two, one for each document. The cached navigation now identifies its own version, so the scripts and maps can load locally. WebKit also reopened the installed skyline tour offline.
- During upgrades, compare SHA-256 digests for large assets against the newly packaged bytes. Always fetch pages afresh. A test with three unchanged files and one stale script reused 2,216,077 bytes locally and fetched the replacement script. The initial offline pack included the Classic AR shell. That revision still needed an online first use for Ionic. The subsequent Classic AR update bundles its controls locally.

The first install still includes the full offline game. A partial download would leave some modes unavailable when disconnected. I also kept the existing JavaScript modules and full-precision map coordinates. A bundler would change the build and cache layout, and rounding positions would need a new collision and visual comparison against the native course. The measurements point to a larger immediate gain from freeing the main thread.

## Room costs

The room tests use the real Worker room class with a simulated clock, sockets and storage. Counts exclude the initial joins. These are saved game states and snapshots per viewer, independent of Cloudflare's storage accounting.

| Controlled lobby activity | Previous saves | Updated saves | Previous snapshots | Updated snapshots |
| --- | ---: | ---: | ---: | ---: |
| 320 readiness changes over eight seconds | 320 | 2 | 320 | 9 |
| Five players making 140 drawing changes | 140 | 4 | 140 | 28 |

All five final drawings appeared. Nonessential state can wait up to two seconds for a checkpoint. Overlapping lobby drawings share an update within 80 ms. Active play uses the existing broadcast clock. Seats, countdown changes, map changes, accepted plays and results still save immediately. A process failure during a deferred write can lose the last lobby changes.

## Repeat the checks

Use the project's [local Worker setup](../README.md) with Playwright Core, Chrome and its matching WebKit installation. The first address is the candidate. The second is a separate baseline server, or `-` for one build. Do not run other GPU tests at the same time as the timing comparisons.

```sh
npm run build
npm run build:cloud
npm test
npx wrangler@4 deploy --dry-run
node scripts/startup-check.mjs http://127.0.0.1:8842 http://127.0.0.1:8841 7 chromium
node scripts/startup-check.mjs http://127.0.0.1:8842 http://127.0.0.1:8841 5 webkit
node scripts/startup-check.mjs http://127.0.0.1:8842 http://127.0.0.1:8841 4 chromium --cold
node scripts/baylight-phone-check.mjs http://127.0.0.1:8842 smoke-out/phone 6 marina
node scripts/offline-check.mjs http://127.0.0.1:8842
node scripts/mobile-check.mjs chromium http://127.0.0.1:8842/ar/
node scripts/mobile-check.mjs webkit http://127.0.0.1:8842/ar/
node scripts/baylight-layout-check.mjs http://127.0.0.1:8842 smoke-out/layout-chrome chrome
node scripts/baylight-layout-check.mjs http://127.0.0.1:8842 smoke-out/layout-webkit webkit
```

The release build matched 539,760 collision cells including elevated decks. The two versions produced identical daylight frames for the skyline, ArtScience Museum and drone in Chrome, and for the skyline in WebKit. At dusk the largest difference was 288 changed pixels in a 1,280 × 1,280 capture. The comparison used matching tour stops and reduced motion.

All 261 automated tests passed. Chrome and WebKit each passed 635 phone layout checks and restored a flight after a simulated graphics interruption. Local browser and room checks covered both Baylight maps, a five-player race, spectator and host reconnects, C3 timeline and replay, interrupted graphics, offline play and a Wrangler deployment dry run. The dry run lists routes that can serve static assets. The local route checks verified that pages still receive their security policies and live-room requests still reach the Worker.
A fixed 220 ms layout check once sampled two Reach labels at their previous tablet coordinates before WebKit finished switching to phone width. An instrumented run checked all three targets immediately before and after paint over 16 tablet and phone switches. All were reachable at both points. The layout check now synchronizes with rendering and verifies the aspect ratios of both canvases. The rerun passed 32 Baylight view and size combinations per engine, including 384 checks of individual touch controls in each.

The measurements cover Windows browser emulation. Physical iPhone Safari, native ARKit, device thermals, battery use, and production network and billing effects remain unmeasured. The branch preserves the map precision and avoids adding a bundler or runtime dependency.
