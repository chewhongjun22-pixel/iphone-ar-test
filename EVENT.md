# Skyport AR | Marina Bay open house

Give the instructor a private laptop screen for command and project a second, view-only browser window for the class. Set aside two iPhones for a rehearsal. Keep one charged device ready with the browser simulator in case the native app or camera is unavailable.

## Before the event

1. Put the host laptop and phones on a trusted event LAN. The phones must be able to reach the laptop on TCP port 8080. Ask the venue team to check client isolation if guest Wi-Fi blocks this. The default relay uses HTTP and WebSockets. Use the HTTPS option below for phone browser cameras. Keep the event relay off the public internet.
2. Extract the full Skyport folder. In a terminal in that folder, run the commands below with Node 22.15 or newer. The relay needs no package installation. Check the tests for failures or skipped network checks.

   ```sh
   node --version
   node --experimental-vm-modules --test tests/*.mjs
   node server/start.mjs
   ```

3. Keep the terminal open and its operator key private. Select the printed C3 URL on the event LAN, for example `http://192.168.1.20:8080/`. Use the laptop's actual address. A phone cannot reach the laptop through `localhost`. Check that the same address with `/health` added returns `"ok":true` on both phones.
4. On the instructor screen, open the room chip, set a short room code such as **BAY27**, then choose **Observer** and enter the key. Confirm **Commander** appears. Open the same room on the projector and leave that window as **Observer**. A room code groups flights. Anyone on the network who knows it can join or watch.

## Enable the browser camera on phones

The default LAN address supports flight and a movable 3D model. Phone browser camera access needs a secure origin. For this option, have the event host supply a PEM certificate chain and matching private key for a hostname or IP that the phones trust. Keep both files outside the project and inside a private location. Use the paths on the host. For example, in PowerShell, start the server with the following settings.

```powershell
$env:SKYPORT_TLS_CERT = 'C:\EventTLS\chain.pem'
$env:SKYPORT_TLS_KEY = 'C:\EventTLS\key.pem'
node server/start.mjs
```

The listener then uses HTTPS and WSS. The key file must be in unencrypted PEM format. Both paths must be configured together. Open the console using the name on the certificate. Confirm the phone can load the matching HTTPS health page without a warning before showing the browser QR. For native iPhone on this listener, enter the full HTTPS address and room manually. The native QR is available only for supported private HTTP hosts. Run in a private interactive terminal to see the generated operator key, or set `SKYPORT_KEY` privately before launch.

Use **Tabletop AR** and **Use camera** on the browser pilot. Try **Recenter** after rotating the phone, check that **Stop camera** releases the camera, and try touch controls with motion permission denied. For physical surface placement, use the native iPhone app.

## Bring in the pilots

To show the audience a continuous tour, focus the **Observer** window and press **P**. The projector alternates Singapore landmarks and connected pilots every twelve seconds. It displays call signs, altitude, team score and time while hiding the roster and help messages. Press **Esc** to return to the console. Add `&projector` to an existing room URL to open in this mode. Always keep the instructor window separate. Display mode does not change the connection's privileges.

| Station | How to join |
| --- | --- |
| Browser simulator | Open the room chip on the LAN console and scan its QR code. Or open `/fly` on the same host and enter the room. Choose a call sign, mission and launch. Use a WebGL 2 browser. |
| Native iPhone | Install the build in advance. Open the room chip on a private LAN and choose **Installed iPhone app**. Scan the code with the iPhone camera while in the hangar. Check the host and room, review settings and choose **Start flight**. If the QR handoff is unavailable, type the host and port, for example `192.168.1.20:8080`, and matching room in the app. Allow local network access. For AR, allow camera access and place the city on a well-lit, textured table. Use Chase if tracking is unstable. |

Use unique nicknames such as **Kite 1**. Confirm **Live** and find each moving pilot in the C3 roster. Browser is the default QR option. The native QR option uses a local room link and only appears on supported private addresses. Each iPhone places its own model while all pilots share the same virtual coordinates.

**Teach the first flight.** Slide the left stick up or down to climb or descend, and sideways to turn. Use the right stick to move. Release both to hover. On a keyboard, use arrows for the left stick and WASD for the right. Press F to face the goal, C to change camera and Esc to leave the flight.

| Mission | What to tell the student |
| --- | --- |
| Explore | Follow the marker to ArtScience Museum. Match altitude and hover inside it for a second. Visit all five landmarks for 500 personal points. |
| Delivery | Collect the first parcel at Sands SkyPark. Climb above the city and deliver to One Raffles Place. Hold still for the progress bar at each stop. Two pickups and two drops earn 500 personal points. |
| Air tag | Have two pilots select Air tag. Separate by more than 45 virtual metres first. After the four-second grace period, the chaser closes to 45 m to earn 100 points and pass the role. Separate again between tags. One pilot alone gets a practice drone. |
| Bay Sprint | A solo station. Fly through the active ring. Hold forward and tap Face goal after each gate. The finish screen shows eight splits and a medal. This race stays off the C3 roster and team scoreboard. |

## Run the ten-minute challenge

Open the trophy on the command screen and select **Start challenge**. The team needs **600 points**. Each live tag earns 100 and each completed C3 assignment earns 25. Four tags and eight assignments reach the target. Exploration, delivery and practice points stay separate.

Select a pilot and choose **Assign route**, then click a point on the map or choose **Landmarks**. Review the route and select **Send assignment**. Ask the pilot to acknowledge it and fly within 45 m. Their original mission resumes after arrival or **Clear order**. Use **Return to bay** for a regroup. If **Help** appears, check in with the student and resolve the request. This button only alerts the game instructor.

**Pause score** stops the team clock and scoring while pilots can keep flying. End the round to review team contributions. For a fresh class, send every pilot back to the hangar, reset the round, choose a new room code on both consoles, and show the new QR. Replace saved call signs on shared devices. Resetting the round alone leaves pilots connected.

## Check before opening the doors

- [ ] Move both phones' simulated drones independently. Verify two distinct call signs, positions and altitudes on both screens. Confirm an observer cannot issue an order.
- [ ] Run one live tag transfer and one C3 assignment. Verify **125 team points**. Send a help request, resolve it and confirm the pilot can ask again.
- [ ] Try placing the native model. Check that an accidental tap leaves it in place. Try Move and Cancel, then interrupt tracking and verify neutral controls on recovery. Switch to Chase. Run one full ten-minute round with the intended device count on the venue network.
- [ ] Run Bay Sprint once per platform. Check eight gates, 800 points and a preset best time. In the browser only, fly again and compare against the cyan ghost.
- [ ] Disconnect one phone for five seconds during a live tag game. The relay allows up to eight seconds for a matching session ticket. Check the same identity and tag points on return. An expired ticket starts a new pilot. Reissue any cleared assignment.
- [ ] Verify the debrief, reset and second-class join. The relay keeps room state in memory. The last client leaving or stopping the host clears the room. Press Ctrl+C in the host terminal after the event.

For a visual rehearsal without phones, choose **Rehearse with four pilots** on the empty console. **Demo data** runs only in that browser. Select **Go to live room** before inviting anyone. To exercise the relay with simulated pilots, run `node scripts/airshow.mjs AIRSHOW 12 8080` in a second terminal and open `/?room=AIRSHOW`. Keep this separate from the students' room. Simulated flights cannot certify venue capacity or iPhone performance.

## Tune the display

Add `?stats` to the C3 or pilot URL, or `&stats` after an existing query. Check frame time, draw calls, triangle count, render scale and reflections during a full room test. Use `quality=low` to disable reflections or `quality=high` to try a higher starting quality. On iPhone the native renderer reduces its frame budget under thermal pressure. Verify on the actual event hardware and keep a spare device ready.

The delivery handling mark is separate from mission points. It considers entry speed, motion while hovering and interrupted holds. Encourage students to slow down before they enter the marker.

Review help requests before changing classes. Unresolved requests stay open for pilots who remain connected. On shared iPhones, open flight settings, reset stamps and enable first-flight hints for the next pilot.

## Prepare the native build on a Mac

1. Keep the complete project together so Xcode can find the shared map and mission files. Open `ios/Skyport.xcodeproj` in a supported Xcode release. Select the Skyport target, choose the team's signing account and set a unique registered bundle identifier. Use a physical ARKit-capable iPhone running iOS 17 or later for the first run.
2. Confirm the phone loads the city, flies offline, joins the relay and completes the checks above. For TestFlight, the team's Apple Developer Program administrator should arrange the matching App Store Connect app record and access.
3. Increment the build number for each upload. Choose an iOS device destination, then **Product → Archive**. In Organizer, validate the archive and choose **Distribute App → App Store Connect**. After processing, assign the build to the intended TestFlight group. Allow time for the first external beta review. Confirm installation with a tester before event day.

The relay receives call signs, simulated motion, mission progress, scores and in-game requests. The native app keeps camera imagery on the phone. No GPS or aircraft telemetry is needed. Keep personal identifiers out of call signs and use only the projected observer view for public display.

See Apple's [build distribution guide](https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases/) and [TestFlight overview](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/).
