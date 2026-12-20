# Last Light at Marina Bay

[Host or watch on C3](https://chewhongjun.com/c3/baylight?map=marina) · [Join or practise on a phone](https://chewhongjun.com/ar/baylight.html?map=marina)

A squall arrives as a fictional light festival begins its finale. Storm sends clockwork parade pieces along one winding ribbon of water. Each piece that gets through dims one or more petals on a floating stage. Keepers place effects along that same route. If even one of the twelve lights is still on after the final arrival, the festival goes on.

This is the only scenario on the Singapore map. A round takes about a minute. The stage, four docks, route, timing and powers are invented for the game. They do not describe an incident or model real infrastructure. The map uses the existing Skyport artwork and data from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

## Three Singapore ideas

**Last Light · playable.** Singapore's [weather service](https://www.weather.gov.sg/learn_weather_systems/) describes Sumatra squalls bringing gusts and heavy rain, usually overnight or in the morning. The [i Light Singapore programme](https://www.ura.gov.sg/news/media/pr26-42/) gives Marina Bay a distinctive setting for interactive light art. Our fictional festival compresses a storm into three short gusts. With both teams watching the same forecast, Storm has to decide whether to save a group for the wind. Keepers have to choose whether to cover the front of the group now or save a dock near the end.

**After the Rain · alternative.** [PUB describes the journey from rainfall to reservoirs and the collection of litter along waterways](https://www.pub.gov.sg/Public/KeyInitiatives/Flood-Resilience/Stormwater-Management). Imagine a virtual clean-up race on the bay after a downpour. One team spends its charge on waves of floating paper, cans and leaves. The other places colour sorters at the same four game docks. A full sorter stops for a few seconds. The final score is how many items were correctly sorted before reaching the floating garden. C3 could replay the moment a sorter overflowed.

**Lantern Relay · alternative.** [NEA describes how regional smoke haze can affect Singapore](https://www.nea.gov.sg/our-services/pollution-control/air-pollution/managing-haze). In a digital lantern parade, one team spends points to move clouds across a game board while the other passes a light between four colour-matched portals. A cloud temporarily hides a colour, never the controls or the route. The player riding the lead lantern can see the next symbol before teammates at the table. The team that completes more relay chains wins. C3 could reveal the chain and each handoff at the finish.

The first idea lets both teams understand a save by watching a single piece cross a single dock. The alternatives are concepts only.

## Run a round

1. On C3, open Marina Bay. **Run demo** starts a computer match. The first player to join brings the room back to the lobby.
2. Scan the QR or enter the room code. Up to five people can join, with separate spectator seats. For a group of five, try two on Storm and three on Keepers. The teams have equal charge income regardless of size. A solo player in a room gets a CPU opponent.
3. Pick sides and tap **Ready**. The host or first connected player starts the round. Storm taps cards to launch. Keepers tap a card and choose a dock, or drag the card straight to the route. Drag back to cancel. The dock picker also works during a first-person ride.
4. Watch the clock. Launches close at 72 seconds. Keepers can still play until the last piece resolves. On C3, **Projector view** pairs the table with a first-person view. Use **Auto**, follow a player or pin the stage. Select a highlight afterwards to replay a moment.
5. Rematch with sides swapped. **Play vs CPU** on a phone is private practice. On a keyboard use **1–5** to pick cards, **A S D F** to place at the four respective docks and **Escape** to cancel.

### What to place

| Keeper effect | Cost | What changes at the chosen dock |
| --- | ---: | --- |
| Pulse | 3 | Tags one passing piece at a time for 10 seconds. Best on a stretch where a slow piece will stay in range. |
| Prism | 4 | Tags every piece in its zone together for 12 seconds. Useful when several small pieces overlap. |
| Shield | 2 | Saves up to three lights from pieces crossing that dock over the next seven seconds. It cannot catch a piece already past it. |
| Frost | 2 | Pauses pieces in the local zone for 3.2 seconds while Pulse and Prism keep working. |
| Nova | Team bonus | Takes up to three layers from each piece currently in the chosen zone. Empty zones cannot consume the bonus. |

Place Pulse or Prism again at the same dock to upgrade it and renew its timer. A different tower cannot displace a teammate's active tower. Shield and Frost can share a dock with a tower. Their team cooldowns are 11 seconds and 8.5 seconds respectively. Charge starts at seven, caps at ten and grows faster every 24 seconds. Each player waits one second between accepted actions. Four paid plays unlock one shared free card.

### What to send

Dart costs two and carries one light. Swarm costs four and sends four small drones, each carrying one. Atlas costs five and carries three behind nine layers. Skiff costs three, carries two and doubles movement for two seconds. Crew is the team bonus and sends three runners carrying one light each. Room gusts run from 16–20, 38–43 and 61–67 seconds elapsed. **Play vs CPU** generates three new gust windows for each game. The countdown, replay and dock comparison use the same forecast as the original round. Gusts double speed without stacking with Skiff. A frozen piece stays still.

## How to prove that a choice matters

The [placement regression](../tests/baylight-festival.mjs) sends Atlas at 0, 12, 24 and 36 seconds. Keepers place one Shield at exactly 4 seconds. Change only the dock.

| Shield placement | First Atlas at 4 seconds | Lights at the end | Winner |
| --- | --- | ---: | --- |
| P1 Gate or P2 Bend | Already past | 0 | Storm |
| P3 Cove or P4 Pier | Still approaching | 3 | Keepers |

The [room](../cloud/baylight.mjs) accepts the card, lane and dock only after checking the player, round, remaining charge, cooldown and placement. The [engine](../web/baylight/game.js) advances at 100 ms per tick. C3, the hosted iOS view and the phone browser display the same confirmed state. [Scenario rules](../web/baylight/festival.js) set the dock fractions, gusts and powers. A map switch clears the match state while retaining the room and seats.

The results screen replays only the accepted Storm launches, keeping their original times. It compares that outcome with the played round. The comparison cannot predict how Storm players would change strategy against other Keepers. Dock saves count the payload removed when a piece is stopped or a Shield catches it. Frost can assist a save without receiving the final credit.

Choose **Compare docks** on a phone or C3. Pick a recorded Keeper placement. Four simulations move that one effect and keep the other recorded inputs until the round ends. Each shows how many lights survived or when the stage went dark. An unavailable row explains which placement would conflict with the change. **Replay the original play** jumps to the real event. These calculations run locally and leave the shared result intact.

Run `node --test tests/baylight-festival.mjs` for the rules. After building the Worker, use the [WebSocket room check](../scripts/baylight-check.mjs), [five-phone check](../scripts/baylight-mobile-check.mjs) with the `marina` argument and [ride check](../scripts/baylight-ride-check.mjs) for the shared views and rematch. The [rendering notes](baylight-rendering.md) cover the graphics fallback and physical iPhone checks.
