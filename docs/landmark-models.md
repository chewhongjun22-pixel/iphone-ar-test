# Marina Bay landmark guide

Open **Map tour** to orbit the city or use the links below to start the flyover at a particular shot. On the map, use the arrows to choose a place, drag to orbit, pinch or scroll to change distance, and tap **Flyover** to see the same place in motion. The map hides the orange pin when the subject fills the view. It returns when you zoom out. Choosing a place in AR keeps the table in position.

## What to compare

The city is an original game model. [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) provide the footprints, waterways and paths in the [map extract](../public/data/marina.json). The [Civic District notes](civic-district.md) describe those data and the licence. Drawings and photographs informed the shapes, materials and viewpoints. The renderer uses local geometry and generated textures. Photographs are reference material only.

| Flyover | Features to check | Reference |
| --- | --- | --- |
| [Helix Bridge](https://chewhongjun.com/ar/?tour=helix) | Two steel spirals wind in opposite directions around the curved walk. Four balconies extend towards the bay. Look underneath for the splayed pier supports. | [Structural study and sections](https://www.worldstainless.org/files/issf/non-image-files/PDF/Structural/Helix_Pedestrian_Bridge.pdf#page=3) and [photographs from the walkway](https://architecture-tour.com/world/singapore/helix-bridge/) |
| [Merlion Park](https://chewhongjun.com/ar/?tour=merlion) | The sculpture rises 8.6 m above the blue waves. Check the stepped mane, overlapping scales, curl through the tail and the stream reaching the bay. | [Visit Singapore](https://www.visitsingapore.com/see-do-singapore/recreation-leisure/viewpoints/merlion-park/) and [The Straits Times](https://www.straitstimes.com/multimedia/graphics/2023/08/singapore-in-colour/index.html) |
| [DL-01](https://chewhongjun.com/ar/?tour=drone) | The shell, arms, motor housings, gimbal, camera lens and lights are an original design. Check all four rotors as the aircraft banks. Race rivals use a lighter version of the same design. | [Airframe](../public/js/drone-shell.js) and [rotors and lighting](../public/js/drone-light.js) |
| [Gardens by the Bay](https://chewhongjun.com/ar/?tour=gardens) | Twelve mapped Supertrees form the central grove. The Skyway follows the mapped loops. Orbit towards the water to compare the profiles and ribbing of Flower Dome and Cloud Forest. | [OCBC Skyway](https://www.gardensbythebay.com.sg/en/things-to-do/attractions/ocbc-skyway.html), [WilkinsonEyre](https://wilkinsoneyre.com/projects/cooled-conservatories-gardens-by-the-bay) and [conservatory sections](https://neufert-cdn.archdaily.net/uploads/product_file/file/4755/SuccessStory_GARDENS_BY_THE_BAY_GB.pdf#page=1) |
| [ArtScience Museum](https://chewhongjun.com/ar/?tour=artscience) | Check the unequal heights of ten curved fingers, recessed glazing, centre opening, sloped supports and three pond outlines with dry paths between them. | [Museum fact sheet](https://www.marinabaysands.com/content/dam/singapore/marinabaysands/master/main/home/company-information/media-centre/factsheets/artscience-museum.pdf#page=1) and [overhead photograph](https://www.marinabaysands.com/sustainability.html) |
| [Esplanade](https://chewhongjun.com/ar/?tour=esplanade) | The two low shells face different directions. Check the folded shades above the glass, the open foyer structure, planted roof terraces and two fabric sails on the waterfront. | [Esplanade architecture](https://www.esplanade.com/about-us/our-story/architecture) |

The camera paths are composed for play. Window spacing, planting, curved surfaces and structural details are approximations. Camera angles, light and field of view differ from reference photos. These comparisons cannot establish survey accuracy.

## Rebuild and verify

- Edit the shared modules under [public/js](../public/js). The [film and map stops](../public/js/cinema.js) define the camera footprints in metres. The native app uses the same footprints with SceneKit’s horizontal field of view.
- Run `npm run ios:assets` to bake the offline meshes and tour, then `npm run build` and `npm run build:cloud`. The cloud build checks collision parity. Changes to geometry also need the [Baylight preview generator](../scripts/baylight-marina.mjs) with Playwright and Chrome available.
- Run `npm test`. The [geometry checks](../tests/landmark-fidelity.mjs) include the shared triangle and draw limits, roof profiles, camera projections and native stop data. The [tabletop tests](../tests/tabletop.mjs) cover zoom, portrait, landscape and returning to the overview.
- With `npm run web` running locally and Playwright installed, run `node scripts/mobile-check.mjs webkit http://localhost:8123/` and repeat with `chromium`. Each link must start on the right shot, pause, advance and return to the hangar. Also check a race after a simulated graphics interruption.
- On macOS run `bash scripts/verify-ios.sh` for an unsigned build. On a physical iPhone check touch tracking, pinch limits, warm-device performance and that changing stops in AR preserves the anchor. Browser emulation cannot verify those behaviours.
