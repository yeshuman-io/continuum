# The first world: out of the petri dish

The dish's walls are gone. The dish is now a sea (the Cradle) in the middle of a wider world, about seventy times the area: beaches and bays, rolling lowlands with lakes, and a ring of ridged mountains. The same beings, genomes, building pieces and planned structures carry on; nothing in the tables changed.

## The ground

`server/src/sim/terrain.ts` gives the height of the ground at any point: `groundAt(x, z)`.

- It is a formula (a radial profile plus smooth noise), so the surface is continuous. There is no grid, no voxels and nothing stored. The simulation and the renderer call the same function.
- Heights keep the dish's frame: the deep seabed is `y = 0` and the water surface is `y = SEA_LEVEL` (14). The middle of the sea is exactly flat at 0, so everything that stood in the dish is still where it was.
- Beings can go as far as `WORLD_RADIUS` (300) from the centre. The client draws the mountains falling into an ocean beyond that.
- Later, terrain that beings reshape (terraces, cuts, mounds) can be a list of edits applied on top of this function.

## Coming ashore

A being is ashore when the water over the ground is too shallow for its body to swim (`ashore()` in `world.ts`). Then it stands on the ground, or on a structure it can step up onto.

| | in water | on land |
|---|---|---|
| moves by | tails (`flagellum`); legs walk the seabed | legs (`leg`, a new organ); tails flop at 10% |
| light | 0 at the deep seabed to 1 at the surface | 1.15, shared with light-eaters within 2 units (shade) |
| extra costs | none | drying out unless armoured; upkeep rises with height above the lowlands (cold) |
| young | bud off beside the parent | are carried about 2 units, like seeds |
| room | 1,150 beings (`climate.seaBeings`) | 850 more (`climate.landBeings`) |

Two things let evolution find the land. Beings sense which way is uphill (`Percept.self.uphill`; on the seabed that points to the shore), and a new behaviour gene, `ashore`, pulls them up it or back down. Nutrients still only well up from the vents in the sea, so the land's food is light and each other.

What tends to happen: light-eaters that live at the surface wash up on a beach, do well there and spread inland by seeding. Walkers follow. In headless runs the land fills within a few thousand ticks of the first light-eater taking hold, and life then climbs toward the snow line. How soon that starts varies a lot from run to run.

## Physics

Every body abides by the same few rules (`server/src/sim/physics.ts`; the player's character uses the same numbers).

- **Gravity and buoyancy.** Gravity pulls down; water pushes up on the part of a body that is under the surface. Density comes from the body: armour is heavy, energy stores and light organs are light. A dense body sinks and has to swim to stay up, a light one floats with its top in the air, and a swimmer that breaks the surface falls back.
- **Drag.** Water slows a body most, air least, and standing on the ground adds friction.
- **What pushes.** Tails push against water, so they work in proportion to how much of the body is under. Legs push against whatever the body stands on, the seabed included, with less grip under water.
- **Slopes.** Ground steeper than 45 degrees can't be walked up, and a body standing on it slides down. The high peaks have to be reached by their gentler sides.
- **Falling.** A hard landing out of the water costs energy in proportion to the body's mass.
- **Solid bodies.** Two bodies that overlap ease each other apart, and a bite needs the two bodies touching.

Not physical yet: building pieces never topple (mortar, not physics), and nutrients hang where they appear.

## Building on land

- A piece rests on the ground under it (or on the pieces under it), wherever that is.
- A planned structure stands on the ground at its centre (`siteBase`). Sites are only marked out where the ground is close to level across the footprint.
- A walker can't swim up to its work, so on land it raises each piece from the foot of the structure. It can step up onto anything up to 1.2 units high, so low terraces can be climbed.
- Finished structures still catch nutrients and gather light around them, so a monument on land becomes a place to live.

## A changing world

Day and night, seasons, vents that live and die, rich and thin water and shared light came later: see [CLIMATE.md](CLIMATE.md). Newborns that stay joined to their parents, and the chains, rings and sheets they grow into: see [RAFTS.md](RAFTS.md). Seven more organs (lantern, ear, voice, grip, float, root and the lobe that minds now grow from), and the plants and floaters that came of them: see [ORGANS.md](ORGANS.md). Young born of two parents, built from both, the hybrids between colours, and the patterns and tastes by which beings choose their mates: see [MATES.md](MATES.md).

## Known simplifications

- Lakes are part of the same sheet of water as the sea, at the same level.
- Beings on land lay loose pieces far less often than in the water, to keep the land from filling with rubble.
- The world is one fixed landscape. A seed for the terrain would need a column in the `world` table.

## The wilds (20 Dec, third resize)

`WORLD_RADIUS` is 520. Inside `HEARTLAND_RADIUS` (150) the ground is exactly what it was, so the
Cradle, its shore and the settled lowlands did not move. From 150 to 215 the old ground blends
into `wilds()`, which lays out, on bent coordinates so nothing runs in rings:

- mountain ranges along the zero lines of a slow noise field (peaks to about 160), with passes;
- inland seas in broad basins;
- dry regions with dunes, two-step mesas (cliffs a few units wide, too steep to walk) and canyons;
- one volcano at `VOLCANO`, with a crater;
- a ragged coast near r 450, an ocean floor about 40 below the surface, and islands.

`regionAt` / `surveyAt` say how dry or volcanic a place is; only the renderer uses them so far.
Nothing in the rules of life depends on the region yet (the desert is not actually drier).

The client measures the ground once on an 800-cell grid and builds the land (in 8 by 8 pieces, so
pieces out of view are skipped), its colours and the water's depth picture from it. Shadows are
redrawn every other frame.
