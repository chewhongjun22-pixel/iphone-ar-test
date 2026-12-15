# Marina Bay from the Civic District

The C3 starting angle looks southeast over the Marina Centre side of the bay. With the invitation closed, the camera keeps the start and all 12 gates available while the map occupies the full screen. Use **Room QR** to show the invitation, **Invite pilots** for a larger code, or the heat title to toggle the standings. In a race the course overlay and the pilot names use the pose of the last completed 3D frame.

## What the map represents

[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) supply the geographic data. The [base extract](../public/data/marina.json) and [additional vectors](../public/js/civic-plan.js) are available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The hosted [base map](https://chewhongjun.com/ar/data/marina.json) and [street layer](https://chewhongjun.com/ar/skyport/civic-plan.js) are downloadable. All visual additions are built locally. The game makes no requests for map tiles, photography or live traffic.

- The public-realm layer adds 416 road lines totalling about 14.6 km, 456 foot and cycle paths totalling about 33.4 km, 66 grass outlines, the Padang, 366 tagged tree locations, six tree rows, pools and courts. Lengths are sums of the simplified centre lines. They include branches and parallel paths. The game filters planting locations for water, road clearance, structures and overlapping crowns. Trees filling out the avenues are artistic estimates.
- The North Bridge Road and Bugis background includes 803 building and building-part outlines and 1,011 street lines. Tagged heights or floor counts take priority. Remaining heights are estimates. Simplified coastal polygons, the two water multipolygons and the outlying districts belong to the free camera. The AR table and race grid retain their original footprint. A distant cruise ship and the offshore vessels are scenery.
- The browser shares the same mesh and lighting code between Race, Map tour, the C3 display and the Marina Bay version of Baylight. SceneKit uses four material batches with baked colours, paths and a simplified tree canopy. The native version omits the off-table backdrop.
- These are original game models. Exterior finishes, roof furniture, the relative heights of some terraces, the precise foliage distribution and small paths are approximations. The red and ivory bowl is an interpretation of the [published NS Square proposal](https://www.mindef.gov.sg/about-us/community-engagement/ns-square/) and [design rendering](https://www.straitstimes.com/singapore/ns-square-at-marina-bay-floating-platform-site-to-be-completed-by-2027) on its mapped site. The earlier comparison photo shows the previous venue.

## Visual references

The one-lane Marina Bay game faces the Sands from the Civic District. The podium now has a circular stage, tiered seating with radial stairs, a rear gallery and a roof. The markings face the seats. The [NS Square concept](https://www.mindef.gov.sg/about-us/community-engagement/ns-square/) is an architectural reference. The game does not report construction progress or reproduce a survey.

The [view down from the SkyPark](https://commons.wikimedia.org/wiki/File:Singapore_%28SG%29,_View_from_Marina_Bay_Sands_--_2019_--_4718.jpg) and [history of Benjamin Sheares Bridge](https://www.sg101.gov.sg/resources/archives/heritage-benjamin-sheares-bridge/) informed the separate road decks behind the Helix. Their alignments follow the local road extract. Their grades, pier spacing and parapets are estimates. The road surface, traffic, structural mesh and collision field use the same ramp stations. The artwork does not specify real clearances.

The closest [waterfront photograph](https://ik.imagekit.io/tvlk/blog/2021/02/shutterstock_613645292.jpg) is a Shutterstock image published by [Traveloka](https://www.traveloka.com/en-sg/explore/destination/4-reasons-why-goodwood-park-hotel-is-a-unique-treat-for-your-staycation/53644). It looks towards the Flyer, ArtScience Museum and Marina Bay Sands from the city side. It has a lower eye point and a different field of view from the original game screenshot. The [EDB aerial](https://www.edb.gov.sg/en/business-insights/insights/jobs-in-green-economy-in-hot-demand-as-spore-looks-to-become-carbon-services-hub.html) and [Civic District roof view](https://commons.wikimedia.org/wiki/File%3AAerial_view_of_the_Civic_District%2C_Singapore_-_20110224.jpg) give a better view of the Padang, shaded avenues, civic roofs and bridge. No third-party photographs are distributed in the game or baked into meshes.

- [Raffles City complex](https://www.ssyenc.com/en/business/masterpiece/raffles-city-singapore), [hotel terraces](https://www.ufit.com.sg/tennis) and [Raffles City](https://en.wikipedia.org/wiki/Raffles_City_Singapore) informed The Stamford, courts, pool and stepped podium.
- [Victoria Theatre](https://www.sg101.gov.sg/resources/archives/heritage-victoria-theatre-and-victoria-concert-hall/), [St Andrew's Cathedral](https://cathedral.org.sg/about-us/architecture-artefacts-interior/) and [the court complex](https://www.straitstimes.com/singapore/minlaw-proposes-all-bankruptcy-cases-be-handled-by-private-entities-in-new-bill) informed the bell stages, spire and distinct domes.
- [Suntec roofs and fountain](https://www.sunteccityoffice.com/workspace), [The Gateway](https://www.office-hub.com/sg/buildings/the-gateway-west-singapore-a363m000001SLImAAO) and [Marina Centre](https://cikm2017.org/venue.html) informed the towers, skylights and glass.
- [Singapore International Water Week](https://www.siww.com.sg/landing-page/past-events/siww2022/programme/technical-site-visits/marina-barrage) and the [RICS top view](https://ww3.rics.org/uk/en/modus/built-environment/urbanisation/singapores-water-management-masterclass.html) show the green roof, courtyard and crossing at Marina Barrage. [Airbus imagery published by Aviation Week](https://aviationweek.com/space/airbus-pleiades-neo-3-images-singapore-space) was used to check the cruise terminal shape and orientation.

## Rebuild

The extra data is generated from the [BBBike Singapore export](https://download.bbbike.org/osm/bbbike/Singapore/) in gzipped OSM XML format. This snapshot has SHA-256 `2e21f6f73405598b12b925c333a586c0f0e522544e574212898cc8565e18a5af`. Exports change over time. Use Python 3 and Node 22.15 or newer. Keep the raw download outside the public directory. The geographic origin is 1.284° N, 103.8595° E. The generated layer stores integer metres east and south. The base map instead stores east and north.

```sh
python scripts/civic-plan.py /path/to/Singapore.osm.gz
npm run ios:assets
npm run build:web
node scripts/baylight-marina.mjs
# With the current web build running on a local Worker, capture the
# opening model from the phone layout and include it in the final build.
node scripts/marina-preview.mjs http://127.0.0.1:8796
npm run build
npm run build:cloud
npm test
```

The Baylight image generator and browser checks use the project's optional Playwright Core installation, Chrome and WebKit. The preview of the opening map comes from the first rendered map-tour frame with alpha outside the model. After a surface or camera change, refresh that WebP before rebuilding the package. Recheck all shared collision cells when changing any roofs.

## Comparing revisions

Run the following against the local Worker. Use a different output directory for every candidate. The camera check substitutes a blank local capture page and imports the shipped C3 renderer. The interface check visits the real room page and samples the displayed pixels following a resize. This catches a WebKit presentation failure where only SVG course markers remained visible despite a healthy WebGL context. The on-page renderer now keeps its backing store fixed and varies its active viewport. The team check creates an isolated test room and drives five simulated phones.

```sh
node scripts/civic-check.mjs http://127.0.0.1:8796 smoke-out/candidate wide
node scripts/civic-check.mjs http://127.0.0.1:8796 smoke-out/economy wide low
node scripts/course-ui-check.mjs http://127.0.0.1:8796 smoke-out/layout
node scripts/course-ui-check.mjs http://127.0.0.1:8796 smoke-out/layout-wk webkit
node scripts/course-ui-check.mjs http://127.0.0.1:8796 smoke-out/phone-wk webkit phone
node scripts/team-check.mjs http://127.0.0.1:8796 smoke-out/team
node scripts/civic-palette.mjs /path/to/reference.jpg smoke-out/before smoke-out/candidate
```

The last command uses FFmpeg, either on the path or specified by `FFMPEG`. Use the uncropped 16∶9 waterfront image and the 1703 × 1107 captures. The **reference** pose fits the eight race marker centres in the original screenshot. The **stamford** pose approximates the photograph. Compare those two views separately. The camera test also saves dusk, park, river, pier, waterfront, roof and skyline views and checks that the bay is visible.

The colour check averages sRGB values inside ten fixed, manually paired patches covering water, horizon, two hotels, an office, One Raffles Link, the Esplanade, a bridge, trees and the Sands. It converts each mean to CIELAB under D65 and averages CIE76 distances with equal weight. Lower is closer for this photograph. This is a tuning check on the chosen image. It cannot measure geometric accuracy, photorealism or real-world positioning.

| Stage | Mean patch difference |
| --- | ---: |
| Baseline `4a8ddf4` | 24.4 |
| Civic roofs, façades and water boundary | 14.6 |
| Hotel glazing, bridge and bay colour | 5.7 |
| Streets, foliage and skyline refinement | 4.6 |

For the Baylight revision the ten patches were measured again on one machine at the fixed Stamford camera. The initial frame in `3eac304` scored 4.9. The first water and bridge pass moved away from the reference at 7.0. Retuning the surface and fixing the reflection pass brought it to 4.4. The final material pass reached 3.0. The photo predates the proposed changes at the former Float site.

The earlier district pass took the desktop view from 54 draws and 540,134 triangles to 58 draws and 575,069 triangles. The current high aerial view submits 62 draws and 579,263 triangles. A separate reflection pass is skipped when the water shader only shows sky. Lower flights retain the reflected city. These counts describe submitted geometry. Physical iPhone frame time, heat, camera tracking and AR placement require device testing.
