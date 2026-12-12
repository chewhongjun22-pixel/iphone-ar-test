# Skyport production pass

## Skyport AR 1.1 update

This clone adds a fourth mission, Bay Sprint, to the three missions in the original work log. Both clients use the same 52 m gate radius, eight positions, countdown, medal thresholds and split timing. A browser pilot can race a recorded ghost. The physical iPhone build requires Xcode and signing.

The browser tabletop uses rotation and an optional on-device camera backdrop. The native app uses ARKit anchors and delays flight until the model is placed. Repositioning and interrupted tracking suspend personal flight progress. C3 now sets the roster offset before projecting labels, offers touch assignment through Landmarks, and preserves replay history when reconnecting.

See [the release checks](SKYPORT.md#check-and-rebuild) for current test coverage and remaining device checks. The following sections describe the earlier production pass.

The open house succeeds when two students can join within a minute, fly together and recognise their own decisions on the big screen. Use the same Marina Bay map and metre coordinates across iPhone and C3. Keep the student experience playful. All aircraft are simulated.

The first table gives the design targets. The work log below distinguishes changes in the build from checks that still need iPhone or venue hardware.

| # | Improvement | What to build and how to judge it |
|---|---|---|
| 1 | First flight | Teach lift, yaw and braking through a short optional buoy course. Advance on the correct action, offer Skip, and remember completion on that device. |
| 2 | Flight feel | Tune acceleration, braking, yaw inertia and the dead zone using recorded stick sweeps at 30, 60 and 120 Hz. Put a gentle first-flight preset beside the current response. |
| 3 | Chase camera | Add velocity anticipation and subtle speed-sensitive field of view. Preserve the horizon, recover smoothly after obstruction and respect reduced motion. |
| 4 | AR placement | Preview the footprint before tapping, show reliable tracking and recovery states, and remember scale through a short interruption. Check on a real table before claiming tracking quality. |
| 5 | Singapore architecture | Refine SkyPark curves, window recesses, podiums and garden terraces. Compare the same three camera positions before and after each geometry change. Preserve the flight corridors. |
| 6 | Waterfront life | Animate quiet river traffic, pier lights and wakes along authored water-only paths. Keep scenery visually distinct from mission markers and batch repeated geometry. |
| 7 | Lighting | Match native and web dusk exposure, add restrained contact shadows and tune water reflections. Use fixed camera comparisons with legible markers in light and shadow. |
| 8 | Dynamic sound | Layer wind, rotor load and distance cues. Give acceptance, pickup, delivery and tag distinct patterns. Test silent mode and provide a single quiet-event setting. |
| 9 | Landmark discoveries | Reward each scan with a short, accurate landmark fact and a collectable stamp. Let students revisit stamps without blocking flight. |
| 10 | Cargo handling | Show the parcel attach, swing and detach. Score smooth approaches and consistent hovering. Keep the route achievable for new pilots. |
| 11 | Air tag sport | Give the chaser and runner unmistakable role cues, a visible cooldown, fair starts and a short round result. Test three pilots and a disconnect during transfer. |
| 12 | Commander workflow | Add assignment previews, receipts and estimated travel time to the C3 roster. Prioritise unanswered help requests and make cancellations unmistakable on phones. |
| 13 | Replay director | Mark catches and arrivals on the existing timeline. Let the host jump straight to an event and follow the pilot, then clearly return to live view. |
| 14 | Network recovery | Add a bounded reconnect grace period and identity-safe resume. Smooth remote motion through jitter. Test a five-second interruption and rejection of stale messages. |
| 15 | Event performance | Add a read-only frame timing and draw-call overlay, adaptive render scale and thermal fallback. Profile before and after. Report device numbers only when measured on that device. |

## Planned six-hour sequence

| Pass | Priorities | Deliverable |
|---|---|---|
| 1 | 1–3 | First flight, handling and camera regression checks |
| 2 | 4–5 | AR placement states and a revised skyline render |
| 3 | 6–8 | Waterfront movement, lighting and sound |
| 4 | 9–11 | Mission feedback and tag playtests |
| 5 | 12–14 | Command, replay and reconnect tests |
| 6 | 15 and remaining defects | Performance instrumentation, clean rebuild and final handoff |

## Work log

The baseline includes a native Swift flight model, ARKit and SceneKit views, two touch sticks, optional gamepad input, three missions, C3 assignments, a team timer, replay and a bundled map. The browser rehearsal uses simulated pilots. Device validation and TestFlight distribution are outstanding.

| # | In the revised build | Evidence and remaining checks |
|---|---|---|
| 1 | Optional browser buoy lesson, iPhone coaching prompts, skip and local completion | Automated steering tests check the browser lesson. Observe a first-time iPhone pilot next. |
| 2 | Standard and Gentle settings in both clients | Browser stick sweeps cover 30, 60 and 120 Hz. Check real controller dead zones. |
| 3 | Damped chase camera with obstruction handling, speed zoom and reduced motion | Numerical camera tests passed. Check for clipping close to the SkyPark. |
| 4 | AR footprint reticle, tap placement, pinch, rotation, recenter and recovery prompts | Swift parsed. A real table, camera permissions and a tracking interruption still need testing. |
| 5 | Curved SkyPark, ArtScience fins, gardens, detailed CBD facades and 2,033 mapped buildings | Verified 232,447 city triangles in four baked batches. Two software renders are included. |
| 6 | Six boats, navigation lights and fading wakes along three loops | Sampled the routes every half metre for 17 m of shoreline clearance and checked web and iPhone route parity. |
| 7 | Window lights, dusk sky, web daytime option and adaptive web reflections | Software render inspected. The native scene uses baked materials. Compare exposure on the projector and phone. |
| 8 | Motor load, wind, pickup, drop, assignment, tag and finish cues with haptics and a mute setting | Test Ring/Silent, Bluetooth audio and interruptions on site. |
| 9 | Five iPhone discovery stamps with facts and a reset for the next student | Sources are linked in the [flight guide](SKYPORT.md#landmark-sources). Verify collection and reset in the native settings sheet. |
| 10 | Suspended parcel and separate 40% approach, 60% hover grade on both clients | The portable Swift run completed delivery in 62 simulated seconds for 500 points, with a 40/100 handling grade. Exploration took 50 seconds for 500 points. |
| 11 | Chaser and evader indicators, four-second cooldown, separation rule and team results | Automated handoff, disconnect and stale pose tests passed. Three simultaneous rooms completed 72 simulated rounds. |
| 12 | C3 destination preview with cruise estimate, acknowledgement, cancellation and arrival receipts. Open help requests come first. | A simulated order was cleared and reissued. Only the arrival earned points. |
| 13 | Local replay with scrub, speeds, pilot follow, event jumps and return to live. Press P for an audience view alternating pilots and city landmarks. | Automated checks cover true arrivals, cancellation, tag changes, clock gaps, heading wrap, pilot departure and reset. |
| 14 | Eight-second rotating resume tickets, sequence rejection and remote smoothing | All 72 simulated five-second interruptions in the extended turnover test recovered. Confirm iOS backgrounding on event Wi-Fi. |
| 15 | Browser frame timing, p95, draw count, triangle count and adaptive quality. Native thermal fallback. | The in-memory load test does not measure graphics or Wi-Fi. Profile each device with the event guide. |

The Windows checks use a portable Swift harness with local map fixtures, all nine checkpoints and the shipping flight logic. The full native target requires the Apple SDK. Run `bash scripts/verify-ios.sh` on macOS before signing. The web module graph links offline. Interactive browser rendering, two-phone operation and TestFlight distribution remain unverified.
