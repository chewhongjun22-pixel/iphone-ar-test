# Skyport gameplay audit

The review covered the public browser pilot, Baylight and C3. Its baseline was reproduced on the game code in `501f9b9`. Changes to the event pilot come from shared flight code. This release keeps the native app, the 12-gate course, shared card costs, room protocols and the multiplayer simulation compatible.

## Decisions on the ten main findings

| Finding | Decision and check |
| --- | --- |
| 1. The recommended turn loses | Show **Line up** from 20° and highlight the control. Vary the two rivals’ cornering and lines each heat. A rival eases off when ahead and brakes later when behind. All three pilots still use the same speed limits, collisions and gate checks. |
| 2. The result lacks a next goal | Solo Race has cumulative gate times, medal targets, best-lap comparisons and a green ghost. Coaching calls out a missed ring or the leg that cost the most time against your best. A loss records the winning instant separately. After at least one gate, **Finish my lap** can earn an individual time without changing the outcome. Bay Sprint now has a hangar tile and its own eight-gate record. |
| 3. Baylight practice rewards a single tactic | Add Easy, Normal and Hard, with a star per win category on this device. The first computer launch waits at least 6, 4.5 or 3 seconds after the countdown. Rounds vary gusts on Marina and replay the same forecast. Adjust how bots launch, shield and use area attacks against Atlas and Swarm. Compare docks can find one legal winning change against the recorded launches, or report that none works. See the simulated outcomes below. |
| 4. Touch instructions mention a mouse | The flight controls and help follow the primary pointer. Keyboard shortcuts still work. The same turn assist is called **Line up** in the web and event pilots. |
| 5. Accidental exits | During countdown or flight, the close button, Escape and changing games ask before leaving. Private runs pause. In a live room the official clock continues. A same-tab reload can reclaim an existing seat while the city loads. |
| 6. Invitations | Share or copy a link and show a QR from the grid. A cancelled share leaves the clipboard alone. New Race invites ask for a callsign, with errors next to the fields. A nickname can be remembered locally. Seat credentials stay in the tab and out of the link. |
| 7. C3 | Empty rooms show the QR. Finish times and gaps use the first official arrival, including ties and heats with no finishers. Projector mode shows the order and fastest time for the latest comparable leg. The tab keeps five completed heat summaries across rematches. The timeline starts folded and remains available for scrubbing. |
| 8. Idle rendering | Cap settled hangar and Map tour drawing at 30 Hz. Continue at interactive cadence for gestures, flight, flyovers, device tracking and AR. The paused view retains its lower rate. A deterministic check counts 60 draws across 120 callbacks at 60 Hz in each settled view. |
| 9. Readability | Give the race HUD a backing in daylight and dusk, enlarge controls and card stats, and keep the course visible around the standings. Hide points for timed web flights. Give every room pilot a named progress bar, and enlarge the countdown. |
| 10. Teaching | Put Lesson in the hangar, shorten Baylight help, explain unavailable docks and teach spreading towers. Help pauses solo play. The first view is a camera-free tour. AR always takes a separate action. |

## Balance evidence

The race comparison replays the same steering policies on Standard with the real field. Distances are the gap at the first finish, rounded to metres. The variation seed is fixed for this comparison. Other seeds give different gaps.

| Pilot | Original | Revised |
| --- | --- | --- |
| Follow the prompt, 0.6 s reaction | 2nd, 13 m behind | 1st, 36 m ahead |
| 90% forward, 1.2 s reaction | 55 m behind | 27 m behind |
| 80% forward, 2 s reaction | 181 m behind | 57 m behind |
| Early alignment, 0.15 s reaction | 90 m ahead | 42 m ahead |

The original comparison measures reaction from gate passage. The [flight tests](../tests/sprint.mjs) also wait until the actual hint appears, then delay the tap by 0.6 seconds. That pilot wins on Standard and Gentle at 30, 60 and 120 simulation updates per second. A slower pilot can still lose. The browser check flies by visible prompts and verifies both saved records.

In one Chrome run at phone size with low graphics, the untouched map overview, landmark and hangar drone each drew on 145 of 289 animation callbacks. The flying race drew on all 280 callbacks. The paused view drew on 58 of 283. These counts measure how often WebGL drew a frame on this machine. They cannot predict battery life.

[Baylight simulations](../scripts/balance-check.mjs) use 300 seeds per row and the actual legal-play, charge and tick rules. The event column reproduces the original opponent and fixed room forecast. Normal is the new default for private practice. These are scripted strategies, not estimates of human win rates.

| Human-side policy | Event | Normal practice |
| --- | ---: | ---: |
| Marina, launch Atlas repeatedly | 82% | 21% |
| Marina, Atlas plus Skiff | 96% | 60% |
| Marina, save for the announced gusts | 100% | 70% |
| Marina, random defence | 46% | 50% |
| Marina, planned tower and Shield defence | 22% | 61% |
| Marina, react to pieces every half-second | 63% | 77% |
| Kestrel, random defence | 2% | 30% |
| Kestrel, spread Pulse then shield | 0% | 37% |
| Kestrel, react to pieces every half-second | 38% | 95% |

The stronger reactive policy shows why calling defence unwinnable goes too far. The original beginner strategies struggled. Doing nothing still loses, with a median of 16.2 seconds on Normal Marina and 30.7 on Normal Kestrel. Repeating Swarm alone remains weak against area fire. On Normal it won 4% on Marina and 0% on Kestrel. No tested single attack card won over 60% on either Normal map. Hard keeps a challenge for reactive play, with 58% and 41% defensive wins respectively. This keeps counterplay meaningful without changing shared-room unit strength based on solo scripts.

## Other decisions

- Five loading stages reflect actual work. Nine map stops have labels, collectible stamps and facts. The 12 Flyover chapters include additional camera shots. The counters now name the unit they count.
- Baylight resolves its starting map before the 3D module graph, uses the selected side’s terms, distinguishes computer names from Race rivals and gives private practice the primary action. Map selection, demo handover, C3 rendering in a worker, replays, camera fallback and motion preferences remain available.
- Classic uses native buttons, dialogs, local icons and fonts. Its first launch can work offline once the pack is installed. No Ionic CDN permission remains. Flight results have a labelled dialog, and indicators have explicit roles.
- Offline installation gives the open game and selected terrain priority, limits downloads to groups of 12 and still requires a complete version before activation. The same-origin pack is 131 files. Byte-verified reuse of unchanged large assets continues on upgrades. This changes ordering and concurrency, not the total content of a first install.
- Race gates retain a level path. Climbing helps with clearance and recovery. Mandatory height changes and drafting would alter the shared flight rules, existing results and native course. They need a separate course or coordinated version. Daily routes, public time sharing, daily Baylight challenges and fixed puzzles need their own playtest and scoring decisions. Local ghosts, stars and rematches provide replay goals now.
- Keep the pinned Three.js distribution and the current HUD update loop. A different bundle or timing model needs a measured device benefit. Baylight already prepares pieces during countdown and progressively prepares terrain and water. A single reported 267 ms stall does not establish which component caused it. A physical Safari trace is still needed for that stall, race layout cost, thermals and battery impact.

## Reproduce

Run `npm run build`, `npm run build:cloud` and `npm test`. For repeatable simulation runs use `node scripts/balance-check.mjs 300 event` and `node scripts/balance-check.mjs 300`. The second command covers all three practice levels. Use the [local release checks](../README.md#test-and-publish-the-cloudflare-app) for the touch UI, five-client rooms, replay, offline installation and upgrades.

Browser checks use desktop Chrome and Windows WebKit with emulated phone viewports. Share-sheet checks use stubs. Camera checks use simulated permission states and media. They do not validate native sharing, tracking or performance on an iPhone.
