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

## The frame: 400 draw calls

Every body in the world is one instance of one batch (`BodyBatch` in `client/src/bodies.ts`): one draw call for all the bodies, one for all the floats' bladders, and one for the sun's shadows, where only bodies within 70 m of the eye are drawn. What differs between bodies frame to frame (how fed, organs, wings, marks) goes in a small data texture, five texels a body. The bench still draws each body as its own mesh.

The rest of the world (land, sea, vents, pieces, rings, the wayfarer) takes the remaining draw calls. A frame should stay under 400. The console's Readouts show "Draw calls: N of a budget of 400", and the log warns once when a frame goes over. Anything new that is drawn once for each being, piece or event should be an `InstancedMesh` or join a batch, not a mesh of its own.

In a browser without `WEBGL_multi_draw` (Firefox, for one) a batch is still drawn one body at a time and each counts as a call. That still costs far less than separate meshes, and the console says so instead of warning.

Measured on the live world (1,500 beings, December 21, 2026, software rendering at 1280 × 720): before batching about 2,900 draw calls a frame with near-only shadows and 4,600 without; after, about 170.
