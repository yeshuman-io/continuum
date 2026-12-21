# The Made: structures that walk

The vision: "A Made is a structure with joints, a power source and a reflex. It is assembled at a site from a plan, exactly as a monument is. Its plan is a recipe in the same language as buildings, plus joints and a behaviour table copied from the reflex weights a living genome already carries." And: "Gone wild: the Made outlive their makers. A foundry that copies a plan with errors is reproduction with mutation, so the Made left alone become a second evolving kingdom whose genes are recipes."

Two rules hold all of it, as they hold petitions ([PETITIONS.md](PETITIONS.md)):

- **Every power is paid for in energy.** Planning a Made costs its wright energy, raising its frame costs its people the energy every piece costs ([BUILDING.md](../petri-dish/BUILDING.md)), every piece of a Made costs upkeep for as long as it stands, and a copy is fed from the Made's own store.
- **Nothing is scripted.** No Made is placed in the world. A being plans one when its people have a finished structure and it has the energy; its kin raise it or do not; it lives on what it earns where it stands; it copies itself when it has enough, with errors. What a people makes of a Made, and of a lamp holding a core of their dead, is theirs.

The rules are in `server/src/sim/made.ts` (the plan, the wright, waking, life, work, foundries, falling, counting) and a few lines of `server/src/sim/recipe.ts` (joints and the `made` spec in the recipe language). The hooks in `step()` (world.ts) are three: one call to `stepMade` a tick when the Made are on, one call when a being dies (only while a frame is rising), and `lendToSite`, the loop a builder already runs to pay into a site, made callable so a Made can pay into one too. A frame is never counted as a monument, and its completion is not chronicled as a structure: it wakes instead.

## The plan: the recipe language, plus joints

A Made's plan is a recipe ([BUILDING.md](../petri-dish/BUILDING.md): `piece`, `stack`, `row`, `grid`, `ring`, `tower`) with two additions, both optional, so every recipe written before still reads the same:

- **`joint`** on a `piece`: the piece swings about its top as the structure walks, by up to `joint` radians each way (0.05 to 0.9, clamped). Jointed pieces stacked at the same place make one **leg**; a leg can be one drum, or two or three stacked drums.
- **`made`** on the recipe: `{ kind, power, table, gen }`. The kind is `hauler`, `warden` or `ark`; the power is `panel` or `furnace`; the table is seven reflex weights (`seek`, `flee`, `hunt`, `flock`, `wander`, `build`, `roam`, each -1 to 1.5) copied from a genome's `behaviour`; `gen` counts foundry copies from the wright's plan (0).

A wright's plan is a `stack`: a `ring` of legs, then the body. The guard (`madeGuard`) passes a plan that has a `made` spec, two legs or more, something above the legs for them to carry, no body piece hanging below the hips, and at most 24 pieces, 7 units tall and 3.5 units wide. A building fails it ("a building, not a Made"), and so does a plan of legs alone.

**In its makers' architecture.** The wright draws the plan from its own people's style (`designMade`):

- A **column** people build stilt-legged striders of stacked drums (three drums a leg; two for an ark); a **block** people build short legs of stacked blocks.
- A **hauler** (the vision's lintel-bearer) is a low back: a broad block, with a column under it for a column people, cantilevered past its legs.
- A **warden** (the lamp-warden) is a tower of two shrinking drums under a cap: a dome if the people's own plans hold domes, otherwise a pyramid. A people whose plans hold a row of two make it a gate instead: two columns under a lintel.
- An **ark** (the seed-ark) is a walking dome on a plinth.
- **Legs**: a people that walked on legs of their own give it as many as they had (two to six); otherwise a column people's warden is a tripod, a hauler has four legs (column) or six (block), and the rest have four. The gait follows the ring: an even number of legs walks in two sets, an odd number in a wave.

The chronicle names them in plain words: "lamp-warden: a peaked body on 3 legs of stacked drums, 12 pieces, 4.2 tall, a furnace".

**Why the rules, not the language model.** The designer path (`worker/designer.mjs`) answers a people's *proposals* for buildings under daily caps; a Made plan is rarer still, and the rules make one in the people's own style from facts the tick already has. The model path is not used for Made. It could be: its output would go through `sanitizeRecipe` and `madeGuard` like any other plan.

## The wright

Every `planEvery` ticks (9,000, fifteen minutes; divided by `fast`), if the world holds fewer than `cap` Made and frames together and fewer than `frames` frames are rising, the tick looks for one wright among all beings:

- its genome carries a building plan of its own and a `build` weight above 0;
- it is grown, and holds `planCost` (6) energy plus 40% of what it can hold;
- a finished structure of its own people (not a frame) stands within that structure's reach plus 20, and its people have room for another site.

The best by `build` weight × how full it is × a random factor plans a Made. **The kind** is drawn by what its people need: a hauler with weight 0.4 + their unfinished sites within 30, a warden with 0.3 + the hunters of other peoples nearby that could eat the wright, an ark with 0.3 + a share for crowding (kin within 15 beyond 10, up to 1.5). **The power**: panels if the people's structure stands at or above the shore (within 2 of sea level), or for a light-eating wright in the shallows (within 5); a furnace for the peoples of the deeper water. The wright pays `planCost`, the frame is marked out beside its people's structure on level ground, and the table copies the wright's own behaviour weights.

## Assembly and waking

A frame is a site like any other ([BUILDING.md](../petri-dish/BUILDING.md)): kin come to it and pay into it, and its pieces appear one by one, lowest first, legs before body. Nothing new: the building rules decide who works on it, as on any rising structure of their colour.

When the last piece is laid, the frame **wakes** (on the next tick). Its pieces leave the `piece` table and the site is removed: they are the Made's body now. It starts half full.

**The lamp.** Where a living being's core would be, a Made has a lamp. It is blank by default. If one of its people died by the frame while it rose (within the frame's reach plus 4, in the last `LAMP_FRESH` ticks, 900), the lamp holds that fresh core instead, and the Made carries *that being's* reflex weights, not the wright's. The row records it (`lamp`: `core:<id>`), the chronicle says so once, and nothing in the world says what it means. In the client a blank lamp glows warm white, and a lamp with a core pulses in its people's colour.

## A Made in the world

A Made walks the ground and the seabed at `speed` (0.5 units a second) and will not take ground steeper than `slope` (0.9 rise per unit); faced with a steeper step it turns. It turns at most 0.8 radians a second. It does not swim, climb out of the water's surface or fly: it walks on the bottom wherever the bottom goes, ashore or under the sea.

**Power and habits.** Panels earn `panel` (0.1) energy a second for each unit of the plan's broadest piece, in full light: the sun by the time of day, dimmed by depth. A furnace earns up to `furnace` (1.2) a second at the heart of a living vent's plume, less toward its edge, nothing away from vents. So a hungry Made has habits: a furnace walks "to the vent" and stands "feeding at the vent"; a panel Made under water climbs the slope "to the light", and ashore stands "basking" (or "waiting for the light" at night).

**Upkeep and wear.** Every piece costs `upkeep` (0.01 energy a second), half again while it walks: a 12-piece warden pays 0.12 a second standing. It holds 20 + 5 per piece (80 for 12 pieces). It wears by 1/`life` a tick (60,000 ticks, a hundred minutes, whatever it eats), and with no energy left by 1/`starve` a tick more (1,200). Worn through, it **falls**: its pieces lie where it stood as loose rubble in its people's colour (back in the `piece` table, loose, for anyone to haul or build on), the row goes, and the chronicle tells the first fall.

**The behaviour table steers it**, pull by pull, as a genome's behaviour steers a being in decide.ts: each pull is a direction, a weight and a label, and the strongest label is the Made's `state` (shown in the inspector). Hunger pulls toward power with weight (0.6 + `seek`) × 2 × hunger. Home pulls with 0.15 + 0.4 × `flock` beyond 6 units. `wander` adds a random turn now and then. The kind's work follows:

| Kind | Its work | Table weights it reads |
| --- | --- | --- |
| **Hauler** (lintel-bearer) | Finds a loose piece within 12 + 20 × `build` (one held by no site, with nothing resting on it, within 6 of its height), picks it up (the piece leaves the world), walks it to its people's nearest unfinished site (or its own foundry frame) and pays the piece's cost × `haul` toward the site's next planned piece. | `build` (range and urge) |
| **Warden** (lamp-warden) | Keeps by home. Goes after a hunter of another people (hunt weight above 0.2, a mouth that bites) within `guard` (9) of home, and shoves it: the hunter is thrown back and loses `shove` (6) energy; the warden pays a third of that. At most one shove every 50 ticks. | `hunt` (will), `flee` (less will), `flock` (keeping close to home) |
| **Ark** (seed-ark) | With at least 60% of what it can hold, gathers its people's young (no older than `youth`, 600 ticks, and at least 40% fed) within 12: a young climbs aboard when the ark comes within a few strides. Full (`seats`, 3) or 30 s after the first boards, it picks the emptiest of eight places 15 to 40 units off (further with `roam`), on the same side of the shore, and carries them there riding on its back. Riders cannot feed aboard, so the ark feeds them from its own store (up to 0.5 a second each, to half of what each can hold, while it keeps 15% for itself). It sets them down when it gets there, after 2 minutes, at once if a rider grows faint (under 20%), or when it falls under 20% itself; a trip counts if they are set down 10 units or more from where they boarded. | `flock` (gathering), `roam` (how far) |

A Made works only while it holds more than a quarter of what it can hold; below that it looks after its power (an ark with riders aboard still sees to them).

**Gone wild.** Every 600 ticks a Made looks for its people's nearest structure (home) and for any living being of its people's colour. When none is left, it has outlived its makers: it is marked wild (from that tick) and walks on, working for no one, feeding itself, and copying itself. The chronicle tells the first.

## Foundries: reproduction with error

A Made that holds `copyAt` (80%) of what it can hold and is `copyAge` (6,000 ticks; divided by `fast`) old may mark out a frame of a **copy of its own plan** beside it, if the cap and the frame limit allow and its people have room for a site. The copy (`copyPlan`) differs: each size of each piece, each ring's radius, each joint's swing, each table weight is jittered with chance `error` (0.35), a ring may gain or lose a leg (a tenth as likely), and one plan in thirty-odd changes its power. A copy that fails the guard is thrown away and the parent's plan is used instead (still one generation on). The Made then feeds the frame from its own store, `copyRate` (0.5, times `fast`) energy a second while it stands at it, keeping 30% for itself; kin may work on it too, like any site of their colour, and haulers bring it pieces. (A builder never gives 0.05 or less toward a piece, so a Made paying a little at a time never leaves a smaller remainder, and pays a little over one it finds: otherwise a frame could stall one sliver short of a piece.) When the copy wakes it is the parent's young: `parent` and `gen` in its row, and the first copy is chronicled ("not quite as it was: the plan was copied with errors").

So the Made left alone are a second kingdom whose genes are recipes. Selection on them is real but slow: what lasts is a plan that feeds itself where it stands, stays out of trouble and lives long enough to fill a frame.

## The chronicle

Kind `made` (in the client, pale stone with a stone-coloured edge). Once each: the first plan, the first wake ("A structure walks"), the first of each kind, the first copy begun and the first copy woken, the first lamp with a core, the first haul, the first hunter driven off, the first young carried to new ground, the first fall, the first Made gone wild.

## Costs

- **Planning**: `planCost` (6) energy from the wright.
- **Raising**: the frame's pieces, each costing what any building piece costs, paid by kin (or by a foundry Made).
- **Standing**: `upkeep` per piece a second, half again walking.
- **Working**: a warden's shove costs it 2 energy; a hauled piece is free to carry but its cost goes to the site from the piece itself, not from the hauler. An ark feeds its riders from its own store.
- **Copying**: the copy's pieces, from the Made's store.

## Dials

`madeRules` in `server/src/sim/made.ts`, set with `setMadeRules` (and `resetMadeRules`). In the client console they are `made.*` (offline only; the live world's rules are the module's). In the variety and invade tools: `--made name=value`. `invade` also takes `--made-kind hauler|warden|ark --made-n N` to set Made into a saved world beside beings of its peoples, in their architecture.

- `on` (1): with 0 no Made is planned, none wakes, none moves or works, and no randomness is drawn: the world is exactly the world before the Made (checked below).
- `fast` (1): for short runs and tests: plans come this many times as often, and Made copy themselves this many times sooner and faster.
- `planEvery` (9000), `planCost` (6), `cap` (24), `frames` (3)
- `speed` (0.5), `slope` (0.9)
- `upkeep` (0.01), `panel` (0.1), `furnace` (1.2)
- `life` (60000), `starve` (1200)
- `haul` (1), `guard` (9), `shove` (6), `seats` (3), `youth` (600)
- `copyAt` (0.8), `copyAge` (6000), `copyRate` (0.5), `error` (0.35)

The Made draw their own randomness from the tick, never from the world's stream, so a world with the Made on runs exactly as one with them off until the first Made is planned. The bench, which measures beings, does not count the Made; `madeUpkeep(recipe)` is exported for anything that wants a Made's upkeep outside the tick.

## What is stored

- **`made`**: a new table, so it joins a running world without resetting it. One row per standing Made: id, kind, the plan (the recipe as JSON, with its `made` spec), x, y, z, heading, energy, wear, the makers' hue, the lamp (blank, or `core:<id>`), the tick it woke, its state (the label of its strongest pull), its generation and parent, and a JSON of what it keeps from tick to tick (what it carries, its aim, its riders and where it takes them, home, its foundry frame, and its counts of hauls, shoves, young carried, trips and copies, and when it went wild).
- **A frame** is a row of the existing `site` table, whose recipe JSON carries the `made` spec and the joints. No column changed.
- **In memory only** (`World.madeMem`): the recently dead by a rising frame (for lamps) and the counts the variety tool reads. They start empty after a restart.

Nothing in an existing table changed. A Made's pieces are not in the `piece` table while it stands; they come back to it, loose, when it falls.

## Drawing

A Made is drawn from its plan with the very piece geometry and materials the structures use, in the same per-shape instanced meshes, so it looks like its makers' architecture and adds no draw call for its body. The client poses it each frame (`poseMade`): the body bobs a little, each leg swings about its hip in its gait phase and lifts its foot, the phase advancing with the distance walked and settling when it stands. Legs are a shade darker than the body, and a worn Made greys. Lamps are one instanced mesh for all Made (one draw call). Clicking a Made opens the inspector: its kind and what it does, what it is doing now, its makers (and how many of them are alive), its lineage, age and wear, its power, energy, upkeep, lamp, plan, legs, its work and foundry counts, its parts and its table. The census counts the Made by kind, the wild, and the frames rising. The console has a `made` command that lists them.

## Measuring

`npm run variety` prints a `made` line in each report: plans, woken (by kind), copies, lamps with a core | alive (by kind), wild, frames rising, highest generation | hauls, shoves, young carried on trips | fallen, mean life, mean age now.

### From cold, small world (seaBeings 320, landBeings 240, foodRate 24, foodMax 450, ventFood 70, seaMinerals 80, rain 260, bloomFood 1, bloomHold 12), 15,000 ticks

At the default pace a wright comes once every 9,000 ticks, so `fast` was 4 in the first three seeds and 8 in the next three. Nothing was seeded: every Made below was planned by a being, raised by its kin and woke on its own.

| | seed 1 | seed 2 | seed 3 |
| --- | --- | --- | --- |
| **On** (`fast=4`): plans, woken (by kind), foundry copies | 2, 2 (hauler 1, ark 1), 0 | 1, 1 (warden), 0 | 4, 23 (ark 23), 20 |
| lamps with a core | 1 | 1 | 4 |
| work: hauls, hunters driven off, young carried (trips) | 6, 0, 0 | 0, 0, 0 | 0, 0, 9 (3) |
| alive at the end, wild, highest generation | 2, 0, 0 | 0 (it starved and fell after 6 min), 0, 0 | 23, 20, 3 |
| first Made woke at | t12,047 | t2,827 | t3,867 |
| population, finished structures, highest generation | 401, 39, 35 | 314, 14, 33 | 266, 61, 39 |
| **Off** (`on=0`): population, finished structures, highest generation | 324, 35, 36 | 321, 27, 34 | 233, 50, 34 |
| main (before the Made) | 324, 35, 36 | 321, 27, 34 | 233, 50, 34 |

| | seed 4 | seed 5 | seed 6 |
| --- | --- | --- | --- |
| **On** (`fast=8`): plans, woken, foundry copies | 3, 24, 21 | 4, 24, 21 | 5, 24, 19 |
| alive at the end (by kind) | 24 (warden 22, hauler 1, ark 1) | 24 (ark 16, warden 7, hauler 1) | 24 (hauler 22, ark 2) |
| lamps with a core | 4 | 1 | 13 |
| hauls, hunters driven off, young carried | 12, 12, 0 | 37, 10, 0 | 132, 0, 0 |
| wild, highest generation, panels | 0, 3, 0 | 7, 5, 0 | 0, 3, 2 |
| population, finished structures | 246, 39 | 228, 64 | 194, 48 |
| **Off**: population, finished structures | 231, 32 | 272, 30 | 376, 20 |

### What this shows

- **Off is today's world.** With `on` 0 all three seeds match main exactly (population, structures begun and finished, pieces laid, births, generations).
- **Made arise on their own in every seed**, once a people has a finished structure and a wright with a plan of its own and energy to spare: the first woke between t2,800 and t12,000 at `fast=4`. Nearly all were raised by peoples of the seabed and run a furnace; panels appeared in one world only (2 of seed 6's 24). The first Made of a world was most often a warden or an ark; the kind follows what the wright's people need, and a crowded colony draws arks.
- **A lamp with a core is common**: in 24 of 98 wakings a being of the people died by the frame while it rose, so its core went into the lamp. Building is where beings crowd, and crowds die.
- **The foundry is what fills the world.** Once one Made has the energy and the age to copy itself, its line fills the cap within a few thousand ticks (seed 3 at `fast=4`; all three at `fast=8`), so a world's Made are nearly all one kind and one plan family, up to generation 5. That is reproduction with mutation doing what it does: the first line to copy wins the room.
- **Gone wild happened.** In seed 3 the people who raised the first ark died out by t7,400; the arks copied on without them, and 20 of 23 were wild at the end. In seed 5 the first warden outlived its makers half a minute after it woke, and Made went on copying there, 7 of them wild at the end. Wild Made carry on their kind's work only where some people's young or rising sites happen to be: nothing tells them whose.
- **Work is real but uneven.** Haulers hauled (132 pieces in seed 6, where they filled the cap). Wardens drove off hunters where hunters were (12 and 10 shoves in seeds 4 and 5, none in seed 2, where there were almost none). Arks are the hardest life: a furnace ark must leave the vents to carry young away, and it feeds its riders on the way; most trips are cut short when it or a rider runs low, and only seed 3's arks completed trips (3, carrying 9 young at least 10 units from where they boarded).
- **Falling happens.** Seed 2's only warden, with no hunters to drive off and no copy begun, ran out of energy and fell after six minutes; its pieces lie where it stood. With the default `life` (100 minutes) no Made in these runs wore out of age.
- **Whether the Made help their makers is not shown.** Populations and finished structures with the Made on were higher in some seeds and lower in others (401 against 324 in seed 1, 194 against 376 in seed 6); once a Made acts the two worlds go different ways, and these worlds swing more than that between seeds.

### Cost

The live world (1,497 beings, read from the live database on December 21, 2026), 100 ticks to warm, then 24 Made (the cap: 8 of each kind, beside random beings, in their peoples' architecture) set into it, and 300 ticks timed: `stepMade` took 0.31 ms a tick including what it calls (0.46% of `step`), of which 0.27 ms is made.ts's own work (0.39%). The world without Made measured 69.8 and 70.7 ms a tick, with 24 Made 64.8 and 66.8: not slower (the two worlds go different ways once a Made acts). The per-tick work is small by design: each Made looks for home and its makers every 600 ticks, for a loose piece, a young or a hunter every 10 or 20 ticks (and only near its home), and the wright runs once every `planEvery` ticks. A Made's body is cached per plan.

In the client the Made add one draw call (the lamps): their pieces are drawn in the piece meshes the structures already use.

Main's budget, with this code: see the pull request (`npm run budget` PASS).

## Not done yet

- **The other kinds.** The vision's stride-crane (lifting pieces to height), terrace-cutter (reshaping ground) and chronicle-beast (carrying the record) are not built. A crane needs pieces placed above what kin can reach, which building does not yet allow; a cutter needs the terrain to change, which it never does; a chronicle-beast needs a record that is a thing in the world.
- **The language model's designs.** Made plans come from the rules only (see above).
- **Solid Made.** Beings pass through a Made as they pass through each other; a Made does not block, and nothing rests on it but an ark's riders.
- **Choosing to ride.** Young do not choose to board an ark; the ark takes them.
- **Repair, and fighting over the lamp.** A Made cannot be repaired or fed by its people, and no one fights over a core in a lamp. The lamp is recorded, and cultures are free to answer it; the world does not answer for them.
- **A separate foundry structure.** A Made copies itself at a frame beside it; there is no foundry building.
