# Skyport AR 1.1 | Marina Bay

Fly a DL-01 over Marina Bay, race an eight-gate circuit or join friends in a shared room. The browser and iPhone app use the same city coordinates. C3 is the browser console for instructors and spectators. Each player can adjust the view independently.

**Explore on your phone.** Open [the floating map](https://chewhongjun.com/ar/?mission=explore). The drone starts tracing a loop over the skyline as soon as the city loads. Tap **Explore map** to watch four drones fly around the bay. **Start AR** adds your camera behind the map and uses relative phone rotation where available.

**Start here.** Open [Skyport-Fly.html](preview/Skyport-Fly.html) in a WebGL 2 browser. Choose **Bay Sprint**, then **Chase** or **Tabletop AR** and **Launch flight**. No installation or account is needed for the single-player browser game. For two linked views on one laptop, open [Skyport-Desk.html](preview/Skyport-Desk.html), launch **Explore** and select **Split view**.

## See the waterfront

Open [Raffles Place](https://chewhongjun.com/ar/?tour=skyline) to look across the bay or [Fullerton Bay](https://chewhongjun.com/ar/?tour=fullerton) to fly past the hotel, Clifford Pier and Customs House. These are views 10 and 11 of the 12-stop browser tour. Pause to inspect a building, switch between daylight and dusk with the moon button, or hide the controls for a clean view. Tap the scene to bring them back. Exit returns to the hangar.

## Bay Sprint in the event app

In the browser tabletop race, set up the model first. Push the right stick forward or hold W to start the three-second countdown. Chase starts its countdown at launch. Fly through the warm-coloured ring, then aim for the next one. The cyan outline previews the next turn. Tap **Face goal**, or press F, then fly forward after each gate. Missed a ring? Turn around and fly back through it. The eight gates award 100 points each. The stopwatch decides the medal.

| Controls | Gold | Silver | Bronze |
| --- | ---: | ---: | ---: |
| Standard | 55 s | 65 s | 85 s |
| Gentle | 89 s | 105 s | 138 s |

The finish screen lists the cumulative time at every gate. Browser and iPhone keep separate best times for Standard and Gentle. The browser can replay a cyan ghost of your fastest flight up to ten minutes long. Bests stay on the device. When browser storage is unavailable, including inside the linked desk, they last for the current page session. Bay Sprint runs solo and never joins the command room.

## Fly a tabletop model

**Standalone web app.** [Skyport](https://chewhongjun.com/ar/) opens in daylight. The dotted circuit in the preview links ArtScience Museum, Merlion Park, Singapore Flyer, Supertree Grove and Sands SkyPark. The orange dot marks the next stop. Drag the map to turn it, pinch to zoom, and use pause or play at any point. With reduced motion enabled, tap play to start the drones.

**Ride along.** Tap any drone on the map or use **Drone FPV** to board the last drone you chose. Drag to look around and pinch to zoom. **Tabletop** returns to the map. **Recenter** faces forward in FPV or fits the whole bay on the map. On a keyboard, press C to switch views and R to recenter.

**Take control.** Tap **Fly** on the map to line up with the next landmark, or tap it in FPV to take over the drone you are riding. Choose **3D flight** in the **…** menu for a chase view. To launch directly into manual flight, open [Explore in chase view](https://chewhongjun.com/ar/?mission=explore&view=chase) and tap **Fly in 3D**.

**Scan a stop.** Follow the marker into the ring. If an arrow appears beside your altitude, move the left stick up or down as shown until the arrow disappears. Release both sticks to hover and score. Watching the guided loop earns no points. Tap **Explore** beside Exit to change games or restart the guide.

**[Map tour](https://chewhongjun.com/ar/?mission=tour).** Choose **Start tour** for a static model or **Start AR** for a camera backdrop. Tap an orange marker or use the arrows to choose one of nine landmarks. Drag to turn the city, pinch to zoom and use **Recenter** for the full bay. In AR, the marker changes while you keep your viewing angle. **Flyover** stops the camera and starts the matching scene. Exit returns to the same stop. The old Delivery link opens Map tour.

Race opens in manual flight. For a tabletop round without the camera, open [Race](https://chewhongjun.com/ar/?mission=race&view=table) and tap **Tabletop**.

**[Race against Kite](https://chewhongjun.com/ar/?mission=race).** Choose **Race** in the hangar or the game picker, or **Race a drone** after a completed mission. Hold the right stick up or press W to start a three-second countdown. Fly through the orange ring, then look for the next one. Tap **Line up** or press F to turn towards it. The orange bar tracks you and the blue bar tracks Kite. Return through a missed ring from either side. The first drone through all seven gates wins. **Rematch** lines both drones up again.

Kite runs locally with the same speed limits, collision checks and gate rules as the player. Gentle steering gives you more time in the bends. The game picker and flight controls pause both drones. This race works offline after the first successful installation. Sprint times and saved ghosts are separate.

In standalone tabletop, push the right stick in the direction you want to move on screen. That still works after you drag the map around or tilt the phone. Release to brake and hover. The left stick turns the nose and changes altitude. The small orange arrow marks the nose. The arrow beside the distance shows which way to push the right stick.

Tap **Line up** or press F to point the drone and view toward the current goal. Drag to take over the view, pinch inward to see the whole bay, or use **Follow** to keep the drone centred. **Find drone** brings it back if it flies off screen or behind a control. **Recenter** returns to a view of the current flight. Buildings can hide the drone, leaving a dashed locator. The model gets smaller with distance and keeps a minimum visible size at map scale.

During flight, tap **…** to pause and change the view, lighting or sound. Steering hides secondary details on small screens. Choose **Show details** or press **H** to restore them. The thumbsticks fade when released and keep their full touch area. The red button stops the camera in one tap. The top-left **×** returns to the hangar.

**Event browser and downloads.** Select Tabletop AR at launch or press **T** during flight. Drag the model to turn or tilt it, then pinch or scroll to zoom. **Follow** centres the view on your drone. **Recenter** or R restores the whole bay and resets the viewing direction. The orange arrow shows the nose of your drone. Stick forward follows that arrow even after rotating the board.

The model works without a camera. On a supported device, choose **Use camera** for a live backdrop. The browser can follow rotations from device motion. It cannot anchor the model to a physical surface. If motion access is denied, use the same drag gestures. **Stop camera**, switching out of tabletop, hiding the page, finishing or leaving the flight releases the camera. No image or audio is sent to the relay. For phone browsers, serve the game over trusted HTTPS as described in [EVENT.md](EVENT.md). In the linked desk, **AR** opens a separate solo camera tab. The linked panels stay camera-free.

**Native iPhone.** Turn on Tabletop AR and start a flight. Scan a textured table, then tap the footprint. The flight clock and room join wait for placement. Pinch or rotate to adjust the model. Use **Move** for deliberate repositioning and **Cancel** to keep the current anchor. If tracking drops, the aircraft holds and its personal timer pauses. A connected room's team clock keeps running. Chase remains available without camera tracking.

![Dusk render of the bundled Marina Bay and DL-01 meshes](ios/Skyport/Bay.png)

[View the 2,880-pixel CBD panorama](public/assets/Singapore-CBD.png). Both views are software renders of the supplied meshes. Actual in-game lighting varies by renderer.

## Try it

**Linked desk.** Launch Explore as Kite 27. Select **Split view** on a wide screen or switch between **Pilot** and **C3** on a narrow screen. Select **Assign ArtScience** in C3, then **Send assignment**. On the pilot screen select **Acknowledge**, press F to face the goal and hold W until you are within 45 metres. The C3 arrival earns 25 team points. Open **Challenge** to end the round and review the replay. The two panels share an in-memory session. This one-pilot demo uses a practice opponent for Air tag.

**Solo** - open `preview/Skyport-Fly.html` in a WebGL 2 browser. Choose **First flight lesson** for a guided start or **Explore** to fly straight away. Use W to fly toward the museum, then release to hover. Press F to face the next destination, C to change views and Esc to leave. A/D strafe, S reverses, left/right turn and up/down adjust altitude. Touch players use both sticks.

**C3 demo.** Open [Skyport-C3.html](preview/Skyport-C3.html) for the four-pilot rehearsal. Start the team challenge, select a pilot from the roster, choose **Assign route** and pick a destination. Send the assignment after reviewing its distance and altitude. Watch the pilot fly there. End the round and jump to a highlight in the replay. Those pilots are simulated independently of the solo flight.

**Multiplayer** - install Node.js 22.15 or newer and run `node server/start.mjs` from the extracted Skyport folder. No npm installation is necessary. On the trusted event Wi-Fi, use the printed LAN address for C3. Choose Observer and enter the terminal key to give instructions. In the room menu select the browser or installed iPhone app before scanning the QR. If necessary, type the server address and same code into the iOS app. See [the event guide](EVENT.md) for detailed steps.

**Native iPhone** — keep the directory structure intact. Open `ios/Skyport.xcodeproj` on a Mac in Xcode, select the Skyport scheme, choose the signing team, choose an available bundle identifier and run on a physical iPhone. The deployment target is iOS 17. Select Tabletop AR to request camera access, slowly scan a tabletop and tap to place the bay. Use pinch and rotation to adjust. The on-screen sticks and supported extended gamepads control only simulated aircraft. An empty host field enables practice without networking. The project is unsigned. No TestFlight build or public deployment is included.

## Student missions in the event app

| Mission | Goal |
|---|---|
| Explore | Scan ArtScience, Merlion Park, the Flyer, Supertree Grove and SkyPark. Hover at each checkpoint. |
| Delivery | Collect and deliver two parcels across four rooftops. Keep speed below 12 m/s inside the marker. |
| Air tag | The chaser closes within 45 virtual metres to pass the tag and score 100 points. Separate to rearm. A practice drone appears when flying alone. |
| Bay Sprint | Fly through eight vertical gates in sequence and compare the finish time against the medal targets above. |

The ten-minute team challenge gives 25 points per confirmed C3 arrival and 100 per live tag. Personal exploration, delivery and practice scores remain separate. Instructors can acknowledge help requests and review locally recorded flight paths after the round. The server relays multiplayer tag and scores it centrally. It uses no direct phone-to-phone radio link.

## Engineering

- `public/data/marina.json` contains 2,033 OpenStreetMap footprints. World axes are east, up and south in metres. Some building heights are estimates. This is an event game, unsuitable for navigation or real aircraft.
- This project combines Skyport-AR with the later Skyport-Studio scene, flight controls, flyover and C3 console. The original camera AR site lives separately in [web/](web/). Its map and DL-01 source are also packaged under `public/` so each site can run independently. Keep both copies in sync when refreshing those assets.
- `public/js/world.js` shares the web scene between the console and browser pilot. `ios/Skyport/Models.swift` reads four city mesh batches baked for SceneKit, with separate animated drone rotors. `public/data/missions.json` supplies Explore and Delivery. The race definitions in `public/js/sprint.js` and `ios/Skyport/Flight.swift` are compared in `tests/tabletop.mjs`.
- `server/arena.mjs` accepts pilot and observer joins, isolates rooms, and owns tag transfers. `public/shared/round.js` handles the team timer, assignments, help and debrief. Browser rehearsal uses that same round class. Pilot coordinates are client-supplied. Keep this on a trusted LAN and avoid prizes that require tamper-resistant scoring.
- No GPS, camera stream, cloud database, persistent student tracking or real drone command protocol is used. The relay sees callsigns, mission, score and virtual poses. Use aliases. In-memory history resets when the room empties. There is no public-facing authentication service, Cloudflare deployment or persisted match history.
- The supplied planning document informed the brief. This build prioritises student exploration, delivery and multiplayer tag, plus the shared console. Automated hostile waves and jamming are outside this game.

## Check and rebuild

Run from the repository root. The previews, native assets and Xcode project are ready to open. Regenerate the browser files after changing the pilot or console, then run the tests.

```sh
npm run build
npm test
```

Run `npm run ios:assets` to bake the city, drone and launch artwork after geometry changes. Run `node scripts/xcode.mjs` only when target membership changes. It replaces the project and scheme, so preserve local signing changes first.

On a Mac with the full Xcode toolchain, run `bash scripts/verify-ios.sh` to perform an unsigned iPhone SDK build and check the three Swift test suites. The script prints the path to its temporary build directory.

The three portable Swift tests are separate executables. Keep them out of the app target. To run them from the repository root on macOS or Linux, including WSL with a Swift toolchain, use the following commands.

```sh
swiftc ios/Skyport/Flight.swift tests/FlightTests.swift -o /tmp/skyport-flight && /tmp/skyport-flight
swiftc ios/Skyport/Models.swift tests/ModelTests.swift -o /tmp/skyport-model && /tmp/skyport-model
swiftc ios/Skyport/RoomInvite.swift tests/InviteTests.swift -o /tmp/skyport-invite && /tmp/skyport-invite
```

The automated pilot test uses simulated inputs, a mock display and real scene objects. It flies all eight gates, saves a best flight and replays its ghost. The relay tests cover room isolation, assignments, reconnects and scoring. Review the test summary for skipped network checks. Test physical camera tracking, controllers, certificate trust and venue Wi-Fi on the intended devices.

See [the production pass](POLISH.md) for the 15 improvements and remaining acceptance checks. The commands below exercise simulated classroom turnover and a real-time, in-memory six-hour run. Each uses local fixtures and does not open a network port. Use a new log name for each run.

```sh
node tests/turnover.mjs --full
node scripts/endurance.mjs 360 rehearsal.jsonl
node scripts/soak-report.mjs rehearsal.jsonl --final
node --expose-gc scripts/retention.mjs
```

For a baseline timer comparison, append `--interval` to the endurance command and give that run a different output name. The original recording used an earlier relay revision. The revised timer schedules against a monotonic clock and skips obsolete frames after a long stall. Timings depend on the host and other activity. The retention test advances a simulated clock, issues two orders per round and forces garbage collection between rounds.

## Landmark sources

The five iPhone stamps use information from [ArtScience Museum](https://www.marinabaysands.com/museum/about-us/sustainability.html), [Visit Singapore](https://www.visitsingapore.com/neighbourhood/featured-neighbourhood/marina-bay/merlion-park/), [Singapore Flyer](https://www.singaporeflyer.com/en/fun-facts), [Gardens by the Bay](https://www.gardensbythebay.com.sg/content/dam/gbb-2021/image/book-a-venue/venues/silver-leaf/custom/GB_Venue_Spaces_Brochure_LoRes_%2820220307%29.pdf#page=3) and [Marina Bay Sands](https://www.marinabaysands.com/attractions/infinity-pool.html).

### Raffles Place and Collyer Quay

The browser renderer uses local OpenStreetMap footprints. The tower profiles, room layouts, reflections and pier details are modelled approximations. The camera for the skyline comparison was matched to [this 2017 photograph from The Straits Times](https://www.straitstimes.com/business/economy/singapore-to-release-q4-full-year-advance-gdp-estimates-on-jan-2). The skyline blends several dates. In particular, the model stops [8 Shenton Way](https://www.som.com/projects/8-shenton-way/) at a lower setback. The 155 m cut is an artistic choice and does not indicate current construction progress.

Waterfront references include [DP Architects on The Fullerton Bay Hotel](https://www.dpa.com.sg/projects/the-fullerton-bay-hotel/), [an aerial photograph of its pool and terraces](https://secure.s.forbestravelguide.com/img/properties/the-fullerton-bay-hotel-singapore/extra-large/the-fullerton-bay-hotel-singapore-aerial.jpg), [URA on the Fullerton Building](https://www.ura.gov.sg/conservation/find-a-building/conservation-portal/071-fltbdg/) and [OUE Bayfront](https://www.ouereit.com/oue-bayfront.html). Tower references include [One Raffles Quay](https://www.kpf.com/project/one-raffles-quay), [The Sail](https://www.bouygues-construction.com/en/sectors/residential/new-build/the-sail-marina-bay), [Marina Bay Financial Centre](https://www.skyscrapercenter.com/complex/163), [Ocean Financial Centre](https://www.keppel.com/realestate/sg/Work/Ocean-Financial-Centre/), [CapitaGreen](https://capitagreensingapore.com/specifications.html) and [CapitaSpring](https://www.riba.org/explore/awards/international-awards/international-regional-awards/asia-pacific-awards/2025/capitaspring/). The browser generates its own glass and material textures. The reference photographs are neither packaged nor requested at runtime.

### Roof details and loading preview

The SkyPark terraces, pool walk and rounded north pavilion use [Safdie Architects’ aerial views](https://www.safdiearchitects.com/projects/marina-bay-sands-hotel-and-skypark) as visual references. The open service spine and paired solar banks on Ocean Financial Centre follow [Keppel’s roof photograph on page 26](https://www.keppel.com/en/file/sustainability/sustainability-reports/kcl-sr-11.pdf#page=26). Dimensions and finishes are approximations. Most other roofs use the mapped footprints and procedural materials. No reference photographs ship with the game.

The small transparent opening image is a capture of the default daylight map, cropped to its visible bounds and encoded as WebP. Refresh it when the opening pose changes. The pilot replaces it with the live canvas after preparing the visible shaders and lighting. The offline installer starts after that render.

## Credits

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), distributed under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). The map extract is included in `public/data`. Local Three.js is MIT-licensed, with its license in `public/vendor`. DM Sans and Space Grotesk ship with their OFL texts in `public/assets/fonts`. BrainHack supplied the original DL-01 asset. No third-party map credentials or Google imagery are required.
