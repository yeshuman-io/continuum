# Grown bodies: a genome that says how to grow

Until now a genome listed its parts: at most twelve, changed one at a time. After hundreds of generations the usual body was still a core with a few buds. From genome version 3 the body is a small **program**: repeat this segment, taper it, mirror it, set it in a ring, branch. One changed number changes the whole plan, so a tail becomes a tail of six segments, a fin a ring of five, one leg a pair and then three pairs.

The grammar and its guard are in `server/src/sim/grow.ts`. What a body can do and costs is still `express()` in `genome.ts`. Nothing in the tables changed: a genome is still JSON text in `genome.dna`.

## The grammar

A body is a tree. The root is the core. A node is one of four things:

| Node | JSON | What it grows |
| --- | --- | --- |
| part | `{ "op": "part", "shape", "role", "size", "dir", "kids": [...] }` | One part, set on its parent in the direction `dir`. Its `kids` grow from it: this is branching. |
| repeat | `{ "op": "repeat", "n", "taper", "bend", "twist", "of": part }` | A chain of `n` segments (2 to 8), each grown from the one before. Each is `taper` times the size of the last (0.6 to 1.15). The chain turns by `bend` at every joint, so it curls; with `twist` it also rolls, so it winds into a spiral. Whatever hangs from the segment (its `kids`) hangs from every segment. |
| mirror | `{ "op": "mirror", "of": node }` | The sub-body and its mirror image, left and right of the plane the parent faces along. |
| ring | `{ "op": "ring", "n", "axis", "of": node }` | `n` copies (2 to 8) set evenly around the `x`, `y` or `z` axis of the parent. |

Shapes: sphere, cube, cone and cylinder as before, and three new ones that the grammar makes good use of: **capsule** (a limb or trunk segment), **disc** (a plate or a pad) and **blade** (a fin, a leaf, a cutting edge). The four old shapes do every job equally. Each new one is better at what it is built for and worse at the rest, so none is the cheap answer to everything.

`grow(body, maturity)` turns the program into the same flat list of placed parts that `layout()` always returned, so everything that reads a body (costs, the renderer, the inspector, rafts) still reads placed parts. Each placed part also knows which chain it is in and how far down it, which side of a mirror and which spoke of a ring: that is what lets the renderer move a tail as a tail.

### Three bodies

A dart: `core, tail x6 taper, pair(tail), pair(eye), plate, mouth`. 13 parts.

```json
{ "op": "part", "shape": "sphere", "role": "core", "size": 0.9, "dir": [0, 0, 0], "kids": [
  { "op": "repeat", "n": 6, "taper": 0.84, "bend": 0, "twist": 0,
    "of": { "op": "part", "shape": "capsule", "role": "flagellum", "size": 0.75, "dir": [0, 0, -1] } },
  { "op": "mirror", "of": { "op": "part", "shape": "blade", "role": "flagellum", "size": 0.55, "dir": [0.8, 0, -0.6] } },
  { "op": "mirror", "of": { "op": "part", "shape": "sphere", "role": "eye", "size": 0.28, "dir": [0.6, 0.35, 0.72] } },
  { "op": "part", "shape": "blade", "role": "armor", "size": 0.5, "dir": [0, 1, -0.3] },
  { "op": "part", "shape": "cone", "role": "mouth", "size": 0.45, "dir": [0, -0.1, 1] } ] }
```

A crawler: `core, store{pair(leg x2 taper curl), plate} x5, pair(eye), mouth`. Seven nodes of program grow 34 parts: a trunk of five segments, and on every segment a plate and a pair of legs with a knee. Change the 5 to a 6 and it has six pairs of legs.

A bell: `core, ring 8(pad), ring 8(tail x5 taper), mouth`. 50 parts from six nodes: eight pads around the top, eight tentacles of five segments below.

Twelve such bodies, from a mote to a giant, are in [`bestiary.json`](bestiary.json). None of them evolved; they show the range. The inspector and the console print every body in this short form.

### Bounds

Every genome from any source passes through `sanitize()`, and a body through `sanitizeBody()`:

- at most **64 parts** when grown and **24 nodes** of program; a program that would grow more has its largest counts cut until it fits;
- no part further than 6 units from the core;
- every number clamped, every direction a unit vector; a mirrored part leans at least a little to one side and a ring's part away from its axis, so the copies never land on each other;
- a body saved before version 3 (a flat list with `parent` indices) is read forward into a tree that grows the very same parts. The live world was not reset;
- anything else (no body, junk, a cycle, a number where a list should be) comes out as a valid body, at worst a bare core.

Growing the largest body takes about 0.05 ms, and is done once per genome and stage.

## How it changes

Each birth still jitters every part a little (size, direction, now and then a new shape or role). On top of that, with chances that scale with the genome's own mutation rate:

- a count goes up or down by one; a taper, bend or twist drifts;
- a part or sub-body is **wrapped** in a repeat, a mirror or a ring;
- an operator is **unwrapped** (its sub-body stays, once);
- a sub-body is **copied** to another place, **moved** to another parent, or **dropped**;
- a new part buds, or a leaf is lost.

The first cells are what they were: a core and one tail. Everything else has to be earned.

A genome may also carry other bodies besides its main one (castes: one genome, several bodies), a parent with a lobe may now and then design its young instead of copying itself, and a grown being may graft a part on or off in its life. All three change a body through the same guard as growth does: see [SHAPING.md](SHAPING.md).

## Growing up

A being is born a **larva**: the core and the parts nearest it, at 0.6 of their grown size. It adds the rest in order, outward from the core and down each chain, through two **juvenile** stages, and is an **adult** when the whole body is there. A larva with a tail can grow up to walk.

- The pace is a gene, `growth`: ticks per part, 6 to 40, about 20 in the first cells. A mote is grown in 4 seconds, a body of 30 parts in about a minute. Lives are 150 to 560 seconds, so even a giant spends most of its life grown.
- There are four stages, so what a body can do is worked out at most four times per genome (`phenotypeAt(genome, age)` in `world.ts`).
- **Only adults divide.**
- A newborn takes what a larva can hold from its parent, no more. A big parent keeps the rest.
- Growing is paid for: 3 energy per unit of mass added, spread over the stage as extra upkeep.

A larva is cheap and weak: small stores, a small bite, little defence.

## What a body costs, and what it gets

| Rule | What it does | Why |
| --- | --- | --- |
| Flesh | Upkeep per unit of mass falls as mass grows (mass to the power 0.75 past a mass of 1). | Without it nothing past a few units could pay for itself. |
| Parts | Each part costs upkeep as before, up to 12 parts; each one past that costs half. | A giant of 50 parts is dear (about 3 energy a second against a mote's 0.3) but possible. |
| Levers | Each segment further down a jointed tail or leg does 20% more than the first, up to five down. | A tail of six segments is worth more than six tails: a reason to grow chains. |
| Direction | A tail that trails pushes best; a leg that reaches down walks best; a pad that faces up catches a little more. | Where a part sits now matters as well as what it is. |
| Balance | A body heavier on one side loses up to half its swimming and walking. | Its mirror image wins it back: the reason for two-sided bodies. |
| Own shade | A pad under another pad of the same body loses up to 80% of its light. | Otherwise the answer to everything was a heap of pads. Pads in a ring, each in the open, catch their full share. |
| Height | Between two light-eaters the taller takes the light: one whose pads stand 2 units below a neighbour's takes only a fifth of the neighbour's share. | A reason to grow a stalk, and the first reason for a canopy. |
| Reach is not bulk | The sphere the world uses for a body (touching, drag, drying) is its true reach up to 2 units, and grows a quarter as fast past that. | A long body is mostly water between its parts. Without this a crawler dragged like a boulder. |
| Sight | Nothing sees further than 22 units, however many eyes. | What a being senses costs the world time by the square of its sight. |

Stores, bite, armour and walking power all still add up over parts, so a big body can hold more, bite harder and outlast a lean season. A designer is still picked by a score that counts at most 12 parts, so giants are not all builders.

## What you see

`client/src/bodies.ts` draws the grown parts, still one mesh and one material per being ([BODIES.md](BODIES.md)). A chain bends as one: a wave runs down a tail or a tentacle. Legs step in a gait, left and right of a pair out of step, each pair behind the one in front. A being's mesh is rebuilt when it reaches its next stage, so you watch it add segments. The chronicle marks the first segmented body, the first two-sided one, the first ring, the first spiral, bodies past 16, 24, 32 and 48 parts, the first to grow up from a larva and the first giant (24 parts, reaching 3 units from its core, and lived to grow up).

## Measuring

`npm run variety` now also prints, each time it reports: mean and most parts, mean and most reach, the share of bodies with a chain, a pair, a ring, a spiral; the share still growing; how many **body plans** there are (a plan is which operators a body uses on which organs, such as `chain(tail) + pair(chain(leg))`; `flat` is a body with none); and how many big bodies (15 parts or more, reaching 3 units or more from the core) are alive. `--save world.json` writes the end state. `scripts/invade.ts` puts a hand-written body into a saved world and counts its descendants, to tell what the rules allow from what evolution has found so far.

Three seeds, 30,000 ticks (50 minutes of world time) on the small world, against the code before this change:

| | Before | After |
| --- | --- | --- |
| Population | 555, 542, 522 | 547, 395, 530 |
| Colour lineages | 5.5, 3, 3 | 5.5, 4.3, 4.5 |
| Generations | 58, 95, 63 | 66, 68, 59 |
| Mean parts (most) | 5.9, 5.9, 7.0 (12) | 5.7, 9.8, 6.6 (33, 58, 30) |
| Mean reach from the core (most) | not measured | 1.5, 1.6, 1.8 (5.8, 6.0, 5.5) |
| Bodies with a chain / pair / ring | none | 59% / 28% / 3%, 38% / 21% / 24%, 20% / 42% / 17% |
| Bodies with any operator | none | 68%, 64%, 62% |
| Body plans (common) | all flat | 38 (6), 42 (7), 29 (4.5) |
| Still growing (larvae) | none | 13% (4%), 35% (11%), 14% (4%) |
| Big bodies alive; longest unbroken line | none | 2; 4 generations, 23; 10 generations, 3; 5 generations |
| Bonded cells; rafts | 50%, 29%, 57%; 30, 18, 32 | 33%, 31%, 50%; 17, 11, 28 |
| Microseconds per being per tick | 38.5, 37.2, 31.8 | 40.3, 38.3, 33.1 |
| Milliseconds per tick | 15.0, 13.4, 13.1 | 17.7, 11.8, 16.6 |

What the runs showed:

- Operators appear within the first minute or two and stay. At 12,000 ticks 89%, 81% and 30% of bodies use one; at 18,000 ticks 75%, 87% and 58%.
- Several plans live side by side at the end in every seed: flat motes, segmented tails, pairs and chains of pads (fronds of big thin leaves), rings of tails and of pads, chains of eyes. The commonest plan holds 31% to 40% of the world. Which plans win differs from seed to seed and from run to run; the light-eaters' are the commonest new ones.
- Giants are rare and do not always last. In one seed of three a line of big bodies held for 10 generations and they made up 6% of the world; in the other two a big body was born 36 and 70 times but its line ended within four or five generations.
- Generations turn over about as fast as before in two seeds and a quarter slower in the third: only adults divide and growing costs, but a big parent can bud again sooner.
- An old world picks the grammar up, more slowly than a fresh one. A version 2 world of 325 beings at generation 36, loaded into the new code, went from no operators to 9% of bodies using one after 1,500 ticks, 27% after 3,000 and about 20% from then to 15,000, with 20 plans (3 common), 9 more generations, rafts as before, and a population between 333 and 563.
- Tick cost. The code itself costs nothing extra: the same old world run on both codes takes 52 to 55 microseconds per being per tick before and 51 to 56 after. What evolves can cost more or less, because a being's cost goes with the square of its sight and with how crowded it is. Over the 30,000-tick runs (each set of three run alone on the same machine) a being cost 5%, 3% and 4% more than before. A fresh full-size world over 4,000 ticks: 75 before, 73 after. A fresh small world over 8,000 ticks, side by side: 49 before, 58 after, the one measurement above the 10% aimed for.

Two rules came out of measuring. In the first round a heap of pads on one body was the best answer everywhere and the largest "giants" were flowers of 28 pads: own shade ended that. And big bodies had no reason to be tall until the taller one took the light.

## Not done yet

- Giants are possible but not yet common. The rules reward reach (height for light, levers for speed), not yet size itself: a big body cannot eat anything a small one cannot. Food that only a large mouth can take, and prey too large for a small hunter, are the next reasons to be big.
- A hand-written swimmer or crawler put into an evolved world often loses to the light-eaters around it; the plans that win are still mostly pads on stalks and rings. Hunting as a big body needs the same new food.
- Joints are drawn, not simulated: a leg's knee and a tail's wave are the renderer's. Nothing in the world yet depends on how a chain is bent, beyond where its parts end up.
- A raft's cells each grow their own body. Bodies and rafts do not yet share one plan.
- Metamorphosis is only what the order of growth gives: there is no gene that drops a larval part.
- Sight is not priced at what it costs the world, and how much of it evolves differs from run to run: the mean square of sight was 42 to 77 in worlds saved from the tuning rounds (52 to 77 in the last), against 42 in an old world. If the live tick grows, the first dial is the upkeep of sight (`0.012 * sight` in `express()`), then `MAX_SIGHT`.
- Level of detail is one step: a body of many parts is built from plainer pieces (a 58-part giant is about 8,000 triangles, the first cell 548). A far-off giant is still drawn whole.
