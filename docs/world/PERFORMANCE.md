# Performance budget

The world has two limits: the server's tick, and the browser's frame. Every change to the rules or to how bodies are drawn has to stay inside both. Check before merging.

## The tick: 75 ms in Node

The server runs ten ticks a second, so a tick has 100 ms, on one processor core. Past that the world runs slow rather than breaks, but it runs slow for everyone.

```
cd server
npm run budget                          # a copy of the live world, read from the live database
npm run budget -- --from snapshot.json  # or a saved copy
```

It warms up for 100 ticks, times 300 more and fails (exit 1) when the mean is over 75 ms. The live server has run 1.05 to 1.3 times slower than Node here, so 75 leaves it about a fifth to spare. Paste the PASS line into the pull request.

If a change goes over, make it cheaper before merging, or shrink the world (scale the seven dials in `climate.ts` together, see CLIMATE.md "How many").

What the tick costs grows faster than the number of beings, because they crowd: on a copy of the live world in December 2026, about 100 ms at 2,000 beings and 60 ms at 1,600. The biggest single cost is each being looking at its neighbours (`BeingGrid` in `world.ts`, 3 m cells). Terrain height lookups (`groundAt`, three noise octaves) come next.

The live tick is in the console's Server tab (F5), and the log warns past 80% of the budget.

The Made are capped (`cap`, 24) and their work is staggered: 24 Made in the live world cost 0.31 ms a tick, 0.46% of `step` (see MADE.md "Cost").

## The frame: 400 draw calls

Every body in the world is one instance of one batch (`BodyBatch` in `client/src/creature/batch.ts`): one draw call for all the bodies, and one for the sun's shadows, where only bodies within 45 m (20 for those in a plainer shape) of the eye are drawn. What differs between bodies frame to frame (how fed, organs, wings, marks) goes in a small data texture, seven texels a body. The few in full detail are meshes of their own, one draw call each and one more for hair. The bench still draws each body as its own mesh.

The rest of the world (land, sea, vents, pieces, rings, the wayfarer) takes the remaining draw calls. A frame should stay under 400. The console's Readouts show "Draw calls: N of a budget of 400", and the log warns once when a frame goes over. Anything new that is drawn once for each being, piece or event should be an `InstancedMesh` or join a batch, not a mesh of its own.

In a browser without `WEBGL_multi_draw` (Firefox, for one) a batch is still drawn one body at a time and each counts as a call. That still costs far less than separate meshes, and the console says so instead of warning.

Measured on the live world (1,500 beings, December 21, 2026, software rendering at 1280 × 720): before batching about 2,900 draw calls a frame with near-only shadows and 4,600 without; after, about 170.

The Made ([MADE.md](MADE.md)) are drawn in the same per-shape piece meshes as the structures (the meshes hold room for 40 Made of up to 24 pieces each), so their bodies add no draw call; their lamps are one more instanced mesh, one draw call for all of them.

### Triangles, and the memory bodies take

On December 27, 2026 the live world drew at 1.5 frames a second on an M3 Mac that had managed 27 four days before, with the same client. The world had changed, not the code: bodies had grown to about 18 parts, and it had begun granting organs. Three things came of that, and each has a rule now.

- **Every body was built at full finish, however far away**: about 5,000 triangles each, 7 million in a frame. Now how finely a body is built goes by how big it looks (`wardrobe.ts`, table in [FLESH.md](FLESH.md)), and at most 40 are fine at once. The cost of the crowd no longer follows how elaborate evolution makes it.
- **Every body was rebuilt about every 12 seconds**: a grant's row is written whenever the count of its bearers changes, and the page took any write for a change of the rules. `LiveSource` now compares what the live kinds *are*. Whatever is cached for each being must only be dropped when what it was made from has changed.
- **The bodies' buffer was repacked and sent again whole** (960 MB) each time it filled. Empty slots are now reused (`Slots`), so a birth sends its own few kilobytes. A repack is counted in the console and in the telemetry; more than one or two an hour is a fault.

Bodies are grown in workers, and the page spends at most `TAKE_MS` a frame taking them in, so a new world fills in over some seconds instead of stopping the page.

Also trimmed: grass is drawn in 16 tiles a carpet and those out of view are left out, and the land casts its shadow from every other corner. In the same views, 45 to 60% fewer triangles than before.

Measured on the same M3 Mac afterwards, waiting for the graphics card after every frame, whole world at 1318 × 988 pixels: 21.8 ms in the middle, 26 ms at the 95th hundredth, 43 ms at worst in 20 seconds. Script is 2 ms of it. Nothing dominates: at 1024 × 768 (about 19 ms), leaving out the bodies, the land, the grass, the sea and sky, or the shadows each saves 2 to 5 ms.

Aim for under 4 million triangles a frame.

## The page's own work: under 8 ms a frame

What the page does for each frame before the graphics card draws it (moving 1,500 bodies, rafts, pieces, plans) is shown in the console as "This page's work". Keep it under 8 ms so a 60 Hz frame has room for the drawing. On Dec 21, 2026, measured headless on the live world: 17 ms a frame, then 6.7 ms after:

- bodies further than 45 m from the eye are brought up to date every other frame, and beyond 120 m every fourth, each on its own turn (`NEAR_EVERY_FRAME`, `FAR_RANGE` in render.ts);
- objects used only to compose matrices (`scratchObject()` in bodies.ts, each body's group) skip three.js's Euler update on every quaternion change, which cost more than the matrices themselves;
- `siteBase()` keeps each site's ground height, since the plans ask for it for every planned piece every frame;
- the live source reads the tick and the clock once per frame, not once per being.

## The graphics card: auto resolution

On a high-density screen most of the drawing is pixels (bloom, multisampling, soft shadows at twice the resolution each way). With `render.autoResolution` on (the default), while frames come slower than 50 a second the page draws a quarter fewer pixels each way, down to one per page pixel (then with less of the look, see LOOK.md), and climbs back to `render.pixelRatio` after three quick seconds. The console's Readouts show the canvas size and when it has been lowered.

## Reading the frame rate without the console

Each open page reports its frame rate once a minute: see TELEMETRY.md.

## The live tick versus Node

The live server's tick has run 1.05 to 1.45 times what `npm run budget` reads, because the live tick also writes the world to the tables. Since Dec 21, 2026 it writes beings every fifth tick (`SAVE_EVERY` in dish.ts, was 3), and clients carry each being along its velocity for up to 0.8 s between rows. The beings' sense of uphill reads heights kept on a half-metre grid (`slopeNear` in world.ts) instead of sampling the terrain's noise four times for each being each tick.
