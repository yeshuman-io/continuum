# Organs: seven more ways to live

Until now a body had seven kinds of part: tail, mouth, eye, light pad, armour, store and leg. This note adds seven more: **lantern, ear, voice, grip, float, root and lobe**. Each is a role a part can take, a strength in the phenotype and a rule in the world. Each costs energy, and each should be worth having somewhere, in some way of life, without being the one best answer everywhere.

The rules are in `server/src/sim/organs.ts`, with small hooks in `step()` (world.ts), the percept (decide.ts) and `express()` (genome.ts). The lobe's rules are in `mind.ts` (see [MINDS.md](MINDS.md#the-lobe)).

## How they arise

The new roles are in `ROLES` and `ORGAN_ROLES` (grow.ts), so a part can gain one by mutation like any organ: a new part, or an old part changing its role. Each new organ comes up half as often as an old one, so between them they are a third of all role draws. That keeps the first cells close to what they were while making sure every new organ turns up within the first few minutes of a fresh world (in the final runs below, each new organ first appeared between tick 86 and tick 2,365).

A genome from before has none of the new roles and decodes exactly as it was. A role a genome names that this code does not know still becomes a store. Nothing new is stored in the tables.

## The seven

Each organ's strength is summed over its parts: size² times how well the part's shape suits it (a sphere holds gas best and makes the best lobe, a disc the best eardrum, a capsule the best root and finger). Upkeep is per unit of strength, on top of the flesh the part is made of.

### Lantern

- **What it does.** A lantern makes its own light. Anyone with eyes sees a lantern from 1.6 times as far as it sees a body, up to 34 units: kin flock to it (a light to gather at), hunters go for it if they could eat its bearer, and anything that could be eaten by it keeps away. Something with no taste either way but a liking for the light (the `climb` gene) drifts toward it: a lure that falls out of an old gene. A lantern also lights the water around it (6 units for a lantern of strength 0.25, 12 for strength 1).
- **Darkness.** Before lanterns, sight ignored darkness. Now an eye keeps only 70% of its range in total darkness (night, and the deep, by the same light curve the light organs use), and a lantern near it gives it back. The dial is `darkSight`. At 0.5 the first runs fell to a third of the population and hunters became up to 70% of the living, because prey could no longer see them coming; at 0.7 the world is as healthy as before.
- **What it costs.** 0.1 a second per unit, and 0.08 a second more while it shines in the dark. And it is seen.
- **Why keep it.** To find kin at night and in the deep; as a hunter, to be found by what likes the light.
- **What you see.** A bulb on a short stalk, in the lineage's own colour, that glows in the dark and in the deep and pulses slowly.

### Ear

- **What it does.** An ear hears moving bodies further than sight (10 to 30 units), in the dark and through structures, but only roughly: which way the loudest mover is and how loud. Bigger and faster is louder; a still body makes no sound. Something louder than itself is taken for a threat (a pull away, weighted by `flee`); something quieter for food or company (`hunt`, a little `flock`). It pulls at 0.4 of the weight sight would. An ear also hears calls.
- **What it costs.** 0.003 a second per unit of range (0.03 to 0.09): cheaper than an eye.
- **Why keep it.** Warning in the dark and behind walls; prey for a hunter that cannot see far.
- **What you see.** A grey cupped dish, open the way it faces.

### Voice

- **What it does.** A being with a voice calls when it feeds well (it ate this tick and is over 60% full) and in alarm when a hunter is within 8 units. A call is world state for 3 seconds: a kind (`food` or `alarm`), a strength, a hue (the caller's lineage) and a place. It carries 18 to 45 units, louder voices further. Kin who hear a call of plenty go to it, the hungrier the harder; kin who hear an alarm flee from it. Strangers with ears overhear calls of plenty (a hunter can eavesdrop) and ignore alarms. A voice hears calls itself, out to 20 units, so a calling lineage can heed its own kind without ears; an ear hears them further. Calls now carry a song, and there are more kinds of call (for a mate, to work) and a dusk chorus: see [VOICES.md](VOICES.md).
- **What it costs.** 0.16 a second per unit, and each call 0.3 times (0.5 + voice).
- **Why keep it.** To bring kin to a bloom, to warn them.
- **What you see.** A banded throat sac. Each call is a ring that spreads from the caller in its lineage's colour (whiter for an alarm), one draw for all the calls in the world.

### Grip

- **What it does.** A grip holds one thing. A body with a grip that is nearly full when it touches a nutrient picks it up instead of eating it. It gives it to hungry kin it touches (under 45% full), or eats it itself when it falls under 30%: a larder that moves, for feeding young, raft-mates and kin back from a bloom. A builder with a grip pays 30% less for each piece it lays or funds and works from 1.5 units further off. And it holds on: a gripping body touching the ground or a structure is not pushed by other bodies, currents or the wayfarer.
- **What it costs.** 0.12 a second per unit, and 0.01 a second while it holds something. Whoever eats a carrier eats what it held too.
- **Why keep it.** To feed kin, to build, to stay put in a crowd.
- **What you see.** A jointed arm with a pair of dark claws; what it holds is drawn in them.

### Float

- **What it does.** A float is a bladder of gas. Its share of the body takes 1.5 times that share off the body's density. A body whose density falls under 0.45 (more than a third of it gas: one sphere of size 0.8 on a small body) rises out of the water into the air. Up there it settles at a height set by how light it is (just clear of the surface for a body barely light enough, up to about 9 units more for the lightest) and drifts on the wind, rising on thermals (`airAt`, the same wind the wayfarer flies on).
- **The air.** The strongest light: 1.3 times the surface's, never shaded, at least 60% of the richest, and the body keeps half of what it catches whoever else is below (`airShare`). It dries 1.25 times as fast as on land unless armoured, and it is cold above the snow line, as the hills are. There is nothing to eat unless its trailing parts reach down to food at the surface or on the ground. Nothing that cannot also fly can reach it. A body in the air counts against the land's cap or the sea's by what is under it; there is no third cap.
- **What it costs.** No upkeep of its own beyond its flesh; the price is in the air's rules, and a floating body cannot swim down.
- **Why keep it.** To lie at the surface for the light without swimming; to leave the crowd for the open sky. A bladder that is not big enough to float a body still lightens it in the air, so a winged body with a part-filled bladder glides slowly, and a floater with wings can beat its way across the wind: see [FLIGHT.md](FLIGHT.md).
- **What you see.** A clear, taut bladder tinted with the lineage's colour, with the body hanging under it.

### Root

- **What it does.** A grown body with roots that is standing on something (the ground, the sea floor or a structure) takes root: its thrust is ignored, nothing can push it, and it draws a steady income from where it stands. On land the income is from moisture (wet low ground best, and rain and showers count); on the sea floor from a living vent's minerals. It comes out of the same finite pools the light-eaters share (the land's rain and the sea's minerals), so roots compete with light-eaters and with each other; neighbours' roots within 2.5 units split what the ground gives. A rooted body dries out at 40% of the loose rate: it drinks. If it stays under a quarter full for 30 seconds it lets go for a minute and goes looking. Only adults root, so a rooted parent's larva swims or crawls away (cast 2.5 times as far as other young) and takes root where it grows up: "a swimming larva becomes a rooted adult" falls out of growing up.
- **What it costs.** 0.1 a second per unit. It cannot flee or follow food.
- **Why keep it.** A living from wet ground or a vent, without having to move for it.
- **Plants.** Nothing in the code makes a plant. In three of the last four seeds a rooted body that lives on light and holds its light pads up on a stalk appeared within 15,000 to 28,000 ticks (the chronicle says "Something like a plant"), and groves of ten or more rooted bodies in one patch formed in every seed.
- **What you see.** Thin pale cords splaying from the base into the ground.

### Lobe

- **What it does.** A mind organ: see [MINDS.md](MINDS.md#the-lobe). With no lobe a being remembers only its birthplace and never asks a mind outside the tick. More lobe holds more places (up to 8) and unlocks the rungs in order.
- **What it costs.** 0.25 a second per unit.
- **Why keep it.** Memory of a place of plenty, of a danger, of kin's work; an outside mind's answer when the rules are unsure.
- **What you see.** A folded, rosy kernel that pulses slowly and shines while its being has a question open or has just chosen a goal.

## Chronicle

The first of each organ ("A new organ appeared"), the first being to hear what it could not see, the first call and the first alarm, the first call answered, the first thing picked up and the first meal brought to another, the first being to leave the water for the air, the first to take root, the first lantern shining in the dark, the first lobe used to ask a bigger mind, a grove (ten rooted bodies in one patch), something like a plant (rooted, on light, its pads up on a stalk), and a flock in the air (eight floating together).

## The dials

All in `organRules`, changed with `setOrganRules({ ... })`, shown in the console as `organ.*`, and given to the variety tool as `--organ name=value`. Each organ's switch (`lantern`, `ear`, `voice`, `grip`, `float`, `root`, `lobe`) is 1 on and 0 off: off, the organ does nothing, though it is still paid for. The numbers: `beacon`, `beaconMax`, `glow`, `burn`, `darkSight`, `callRange`, `callTicks`, `voiceHears`, `callCost`, `gripDiscount`, `gripReach`, `carryCost`, `airRise`, `airCarry`, `airLight`, `airFloor`, `airShare`, `airDrying`, `rootGain`, `rootRange`, `rootDrink`, `rootHunger`, `rootPatience`, `uprootTicks`, `rootScatter`. Upkeeps are constants in genome.ts.

## What is stored

Nothing new in the tables. What a grip holds, how long a rooted body has gone hungry, who is answering a call and the calls still ringing live in memory (`World.organs`) and start empty after a restart: a few dropped nutrients and a few forgotten seconds. Whether a body is rooted or aloft is worked out every tick from its body and where it is.

## Measuring

`npm run variety` reports, for each new organ, the share of beings carrying it and where they live (sea floor, midwater, surface, land, air); beings in the air and rooted; calls of plenty and alarms made, calls answered, how often something was heard; things carried, given and eaten later; how often a root let go; and lobes, places held and remembered, the rungs, and questions written for outside minds.

Small world (`--set seaBeings=320 --set landBeings=240 --set foodRate=24 --set foodMax=450 --set ventFood=70 --set seaMinerals=80 --set rain=260`), 30,000 ticks, the mean of the last quarter of each run. Before is the code without the new organs.

| Seed | | Beings | Colours | Colour lineages | Generation | Plans (common) | Rafts | Rescues |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | before | 553 | 3.19 | 5.5 | 66 | 39.5 (5.5) | 17.5 | 0 |
| 1 | after | 552 | 3.06 | 4.8 | 63 | 38 (6.3) | 20 | 0 |
| 2 | before | 413 | 3.77 | 4.8 | 68 | 41.8 (6.3) | 12.3 | 0 |
| 2 | after | 553 | 1.97 | 2.5 | 51 | 54 (5) | 29.5 | 0 |
| 3 | before | 557 | 3.80 | 4.8 | 59 | 30.8 (4.8) | 36.3 | 0 |
| 3 | after | 561 | 2.38 | 3.8 | 75 | 64.3 (8.5) | 26.3 | 0 |

Share of beings carrying each organ, and where most of them live:

| Organ | Seed 1 | Seed 2 | Seed 3 |
| --- | --- | --- | --- |
| lantern | 1% | 2% | 10%, mostly at the surface, some on the deep floor |
| ear | 2% | 2% | 12%, almost all on land |
| voice | 3% | 2% | 3% |
| grip | 2% | 3% | 12%, surface and land |
| float | 2% | 11%, 24 in the air at once, a flock of 9 | 11%, floor to land, rarely up |
| root | 6% | 31%, 85 rooted at once, mostly land | 38%, 93 rooted, mostly land |
| lobe | 2% | 7% | 2% |

So, honestly:

- **Root** is the big one. It caught on in every seed and on land it can dominate: in two seeds a third of all beings carried roots. Groves and plant-like bodies arose without being written. The world it makes has as many beings, more plans and more guilds, and, in two of the three seeds, fewer colour lineages, as rooted lineages hold the wet ground.
- **Float** took a lineage into the air in one seed out of three: 24 beings aloft at once, drifting in a flock over the land. In the others floats stayed a surface aid.
- **Lantern, ear and grip** stayed rare in two seeds and took hold in the third (10 to 12%), each in its own place.
- **Voice** never caught on: 2 to 3% everywhere, though calls were made and answered (40 to 174 answers a run). A call helps only kin that hear it, and a lineage needs both callers and listeners before either pays.
- **Lobe** stayed rare: 2 to 7%. Memory still pays little while lives are about a minute long (see [MINDS.md](MINDS.md)), and in these runs there is no outside mind to answer, so the only reward is memory. Its price was halved once (from 0.5); it was not made free.

An earlier round with the first prices (darkSight 0.7, lantern burn 0.25, ear 0.006, voice 0.08, root gain 0.8, lobe 0.5, no `airShare`) had voice hitching a ride on a root lineage to 25% of one world, roots at 56% of another, and nobody in the air.

Cost, measured with before and after running side by side and nothing else on the machine:

| World | Seed | Before: ms a tick, µs a being | After: ms a tick, µs a being |
| --- | --- | --- | --- |
| small, 10,000 ticks | 1 | 13.8, 44 | 13.4, 42 |
| small, 10,000 ticks | 2 | 12.9, 37 | 12.5, 42 |
| full size, 3,000 ticks | 1 | 51.0, 64 | 48.3, 54 |
| full size, 3,000 ticks | 2 | 59.9, 66 | 69.1, 64 |

(µs a being divides the whole run's time by the population near its end, so it moves with the population; the cost of a being is the same before and after, within the noise.) The rules add no loop over pairs of beings: hearing and lanterns use coarse 16-unit grids built once a tick, and the neighbour pass `step()` already makes counts nearby roots.

## Not done yet

- Meaning in calls beyond plenty and alarm: begun in [VOICES.md](VOICES.md) (songs, calls for a mate and to work, the dusk chorus, speakers).
- A grip that holds anything but food: a piece, a being, a raft-mate.
- Roots that join (a mat), or feed a neighbour as a bond does.
- Floaters that come down on purpose. Flight from flat parts (gliding, climbing on rising air, hunting from the air) is in [FLIGHT.md](FLIGHT.md).
- A lantern that signals: a lantern now flashes its lineage's song at dusk ([VOICES.md](VOICES.md)); it says nothing else yet.
- A lobe that pays more than memory: that waits for finds that last longer than a life.
- Organs nobody evolved from the first set: a people can now petition the higher system for a new kind of organ, which then joins every lineage's mutations ([PETITIONS.md](PETITIONS.md)).
