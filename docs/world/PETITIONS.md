# Petitions: asking the higher system for what the genome cannot say

The vision: "They ask the higher system for what the genome cannot say: a new kind of organ, a new material, a sense for something nobody senses. A grant arrives as a real change to the world's rules. Its first bearer looks like nothing before it, and the chronicle records the day."

Two rules from the vision hold all of it:

- **Every power is paid for in energy.** A petition costs an offering, and every granted organ costs upkeep for as long as a body carries it.
- **Grant kinds, not outcomes.** A grant adds a new kind of organ to the whole world. Any lineage may come to grow it by mutation, and selection decides what becomes of it. The petitioner's people get one small part of it in their next young, and nothing more. No lineage is handed a finished body.

The higher system is neutral. It answers a petition, or it does not, by rules no Emergent can see. Nothing in the world explains it, and each culture is free to make of it what it will (the vision's stances, from Weather to Silence, are examples, not lore written into the world).

The rules are in `server/src/sim/petition.ts` (who may petition, the judge, grants, first bearers, fading) and `server/src/sim/kinds.ts` (the grammar of grants: the primitives, their effects and costs, and the registry of live kinds the body code reads). The hooks in `step()` (world.ts) are small: one look at its troubles per able being every 50 ticks, one call when a young is born, one when a being dies, and a few lines where each primitive bends a rule that already exists.

## Petition places

A being may petition when all of these hold:

- Petitions are on, and its genome's `petition` gene is above 0.
- It is grown, and it has a mind (a lobe of at least `lobe`, 0.05, the first rung of the ladder in [MINDS.md](MINDS.md)) or a voice ([VOICES.md](VOICES.md)).
- It stands at a **finished structure of its own people** (a site of its hue, within the structure's reach plus `reach`, 3). These are the petition places. No new building rules: any finished structure will do, and a tall one is no different from a low one, except that the hidden rules favour a place of many pieces.
- One of its **troubles** has weighed on it long enough. Every `look` ticks (50) it notes which troubles came up; each adds to a count that fades by 15% a look. A trouble whose count reaches `persist` (4) is one its life keeps running into.
- It can pay the **offering** (`offering`, 4 energy) and keep `keep` (10%) of what it can hold.
- The world is not already waiting on `open` (2) petitions, and none was made in the last `gap` ticks (600, a minute).
- Its `petition` gene says yes (the gene is the chance it asks when all the rest hold).

The troubles, each read from what the tick already worked out for the being:

| Trouble (need) | When it comes up | The grammar can answer it with |
| --- | --- | --- |
| `dark` | hungry, in the sea, where almost no light reaches | `vent` or `dark` |
| `shaded` | hungry, with light organs, in a neighbour's shade | `shade` |
| `cold` | the cold of the heights is costing it more than 15% extra | `warm` |
| `dry` | ashore and drying out | `moist` |
| `hunted` | a hunter of another hue that could eat it is in sight | `sting` |
| `unfed` | hungry with no food in sight | `scent` |
| `stone` | hungry while touching a structure (stone it cannot eat) | `stone` |
| `sunk` | hungry, too heavy for the water, lying on the floor in the dark | `buoy` |
| `crowded` | hungry where the sea or the land is full | nothing: **beyond** |

A petition is recorded: who asked, its generation and hue, the place, the need, and a short brief of the facts of its life (how much each trouble weighed, its body, its organs, the structure). The chronicle tells of the first petition, the first grant, each later grant, the first bearers, a kind that spreads to three peoples, and a kind that fades. Its kind is `petition`, in pale amber.

**The `petition` gene** (0 to 1) is heritable and drifts like any other behaviour gene. The first cells start between 0 and 0.2. A lineage with the gene near 0 never petitions: these are the Silence, and they need no rule of their own. Genomes written before the gene read as 0.05.

## The higher system answers

Each open petition waits at least `slow` ticks (300). Then it is answered, by a mind outside the tick if one answered in time, otherwise by the hidden rules.

**The hidden rules** (`rulesVerdict`), which no being can see:

1. If no primitive answers the need, the ask is **beyond** the grammar (below).
2. If every primitive that answers it is already live, or no slot is free (`grants`, at most 12), or the last grant was less than `grantEvery` ticks ago, it is **denied**.
3. Otherwise it is granted with chance `odds` (0.3), plus half as much again for each other petition about the same need lately (a chorus of asks is heard more readily), times a factor of the place's size (0.5 for one piece, up to 1.5 for twenty or more), never above 0.9.

`grantEvery` is 216,000 ticks by default: six hours of world time, at most four grants a day. Turn it down to see grants in a short run.

**A language model** may judge instead. With `ask` 1 a petition is marked for the thinker (`worker/thinker.mjs`). The worker reads open petitions, gives the model the brief, the menu and the kinds already granted, and asks for one verdict with a JSON schema: `grant` (a primitive from the menu, a name of its own, a form, a hue, a glow, a power from 0.5 to 1.5, and why), `deny` (and why), or `beyond` (and a short spec of what new code the world would need). It sends the answer back through the new `judge` reducer. The tick takes the answer only through `cleanVerdict`: the primitive must be on the menu, the name is cleaned to letters, spaces and hyphens (at most 24 characters), the hue, glow and power are clamped, and a model's grant is held to the same limits as the rules' (a free slot, `grantEvery`, not a primitive already live); a grant it cannot give becomes a denial. If nothing comes within `wait` ticks (1,200), the hidden rules answer. The worker spends at most `PETITIONS_PER_DAY` calls a day (20), `PETITION_SECONDS_BETWEEN` apart (300 s), on `PETITION_MODEL` (by default the thinker's Haiku). Without a worker, or with `ask` 0, every answer is the rules'.

Beings never see why. A denial reads in the chronicle as "No answer came".

## The grammar of grants

A grant is a kind, as data: a name, a look, and one effect from a menu of nine primitives. Each primitive bends a rule the world already has, in proportion to the body's **strength** in it: the sum over its parts of that kind of the kind's power × the part's size² (a part of size 0.5 at power 1 gives 0.25).

| Primitive | What it does | The rule it hooks | Upkeep per unit of strength, a second |
| --- | --- | --- | --- |
| `vent` | draws energy from a living vent's plume, in the dark water | feeding: up to 1.2 energy a second per unit at the heart of a flowing plume, less with light and distance | 0.4 |
| `dark` | sees in the dark as eyes see in the light | sight: the darkness penalty falls away, fully at strength 0.3 | 0.12 |
| `shade` | lets light organs work in dim water and in a neighbour's shade | light: dimness and shading count for less, fully at 0.3 | 0.3 |
| `warm` | keeps out the cold of the heights | height upkeep: up to 90% of the extra cost held back, fully at 0.3 | 0.2 |
| `moist` | keeps a body from drying out on land and in the air | drying: up to 90% held back, fully at 0.3 | 0.2 |
| `stone` | draws energy from the stone of the structures it touches | feeding: 1 energy a second per unit while touching a structure | 0.3 |
| `scent` | smells food far beyond sight | perception: with no food in sight, it notices the nearest food up to 16 further than sight (a labelled pull in decide.ts, "a far scent") | 0.15 |
| `sting` | stings what bites it, and makes it harder to take | predation: defence × (1 + 2 × strength); a hunter that bites it anyway loses 30 × strength energy | 0.3 |
| `buoy` | holds a body up in the water without gas | density: 1.2 × strength off, never below 0.6 (never light enough to fly) | 0.1 |

A granted kind's **look** is a form (spike, frond, bulb, ridge, whorl or veil), its own hue (not the bearer's) and a glow. The rules pick a form and hue that suit the primitive, and a name from a short list for it (the "grit-gizzard", the "night-eye", the "wind-feather"); a model names its own.

**How a grant enters the world.**

- It takes one of 12 slots. Each slot is a body part role, `g0` to `g11`. A part with a granted role is an organ of that kind for as long as its slot holds it.
- From then on **every lineage's mutation may turn a part into it**: when mutation picks a role for a new or changed part, each live granted kind weighs `spread` (0.15) against 1 for each of the first organs. That is all the help a kind gets; selection decides the rest.
- **The first bearer.** The petitioner's people's next young (the next birth to a parent of its hue, within 6,000 ticks) is born with one part of it: a single part of size 0.5 on its core, of the kind's form. If its body has no room, the part takes the place of the last plain organ on its core. The young is marked `birth.granted` with the grant's id; the chronicle records the day. Nothing else of its body changes.
- **Fading.** A kind nothing has borne for `fade` ticks (36,000, an hour) fades. Its slot is freed for another grant, and any part still carrying the slot's role is an inert husk of flesh until the slot holds a new kind.
- **The guard.** A genome from any source passes `sanitize()`. A part's role must be one of the first organs or a granted slot `g0`..`g11`; any other role becomes a store. A part in an empty slot is drawn and counted as plain flesh and does nothing.

The upkeep of granted organs goes into the phenotype's upkeep, and the bench's bill shows it as its own row ("granted organs").

## Asks beyond the grammar: the queue

A petition judged **beyond** is kept in the `petition` table with status `beyond`, and in its `answer`, the judge's words for what new code would be needed (the rules have a spec for `crowded`; a model writes its own). Beyond-asks about the same need are merged into one row that counts how many times it was asked (`times`). At most 40 are kept.

Nothing in the world writes code or touches GitHub. To read the queue:

```
cd server
npx tsx scripts/petitions.ts                       # the live world, through its SQL endpoint
npx tsx scripts/petitions.ts --file snapshot.json  # a snapshot: { petition: [rows], grant: [rows] }, or an SQL answer
npx tsx scripts/petitions.ts --all                 # every kept petition, not only the asks beyond
```

It prints a Markdown brief: the kinds already granted, and for each ask beyond the grammar the need, how many times it was asked, by whom and where, the facts of the petitioner's life, and the judge's spec. A person, or a coding session, can turn one into a pull request that adds a primitive (a new organ effect or rule) for review. Once merged and deployed, the new primitive is on the menu for the next petition.

## What you see

- **Petition places** are marked by a soft column of light rising over each structure where petitions were made. It grows with the number of petitions, and turns bright, in the granted kind's own colour, where the higher system granted one.
- **Granted organs** are drawn from their kind's look: a spike, a feathery frond, a glowing bulb on a stalk, a low ridge of nubs, a whorl of rings round a disc, or a thin wide veil, in the kind's own hue. A husk is a plain nub of flesh.
- **The inspector** shows a being's granted parts (name, what they do, power and upkeep), whether it was a first bearer and of what, and its people's `petition` gene.
- **The census panel** counts petitions waiting, granted, denied and asked beyond the grammar, and lists the grants with how many beings bear each now.
- **The console**: `petitions` lists the grants and the latest petitions; the dials are `petition.*`.
- **The chronicle** tells of the petitions, grants, first bearers, spread and fading, in pale amber.

## The dials

All the dials are in `petitionRules`. Change them with `setPetitionRules({ ... })`. The console shows them as `petition.*`, and the variety and invade tools take them as `--petition name=value`:

- `on` (1)
- `lobe` (0.05; 0 lets any grown being petition)
- `look` (50)
- `persist` (4)
- `offering` (4)
- `keep` (0.1)
- `reach` (3)
- `gap` (600)
- `open` (2)
- `slow` (300)
- `ask` (1)
- `wait` (1200)
- `odds` (0.3)
- `grantEvery` (216000)
- `grants` (12)
- `spread` (0.15)
- `fade` (36000)

With `on` 0 nobody petitions, nothing is granted, and mutation draws no randomness for the `petition` gene or granted roles: from cold, the world runs exactly as it did before petitions (checked: the same population, structures and generations as main in three seeds, below).

## What is stored

- **In the genome's JSON** (`genome.dna`): the `petition` gene, granted roles (`g0`..`g11`) on body parts, and `birth.granted` on a first bearer. No column changed.
- **`petition`**: a new table, so it joins a running world without resetting it. One row per petition kept: id, tick, being, hue, generation, site, place, need, the JSON brief, status (`open`, `granted`, `denied`, `beyond`), the model's reply, the answer, which mind answered, when, the grant it led to, and how many times a beyond-ask was made. The world keeps the last 24 answered petitions and 40 beyond-asks. The `judge` reducer only fills in an open row's reply (at most 2,000 characters); the tick cleans it.
- **`grant`**: a new table. One row per kind ever granted, never deleted: id, slot, tick, primitive, name, a JSON spec (power, upkeep, look, need, why), the petition, the petitioner and its hue, the place, the mind, status (`live` or `faded`), bearers now, the most there have been, of how many peoples, the first bearer, and the last tick anything bore it. On start the module loads the grants first and puts the live ones back into the rules (`syncGrants`), so granted organs keep working across restarts.
- **In memory only** (`World.petition`): beings' troubles, the pending first bearer, the recent asks the hidden rules weigh, and the counts the variety tool reads. They start empty after a restart.

Nothing in an existing table changed.

## Measuring

`npm run variety` prints a `petitions` line in each report: petitions by need, granted (by primitive), denied, beyond (and the queue), how many a model answered, each kind with the share of beings bearing it, of how many peoples, and its peak, first bearers, energy the `vent` and `stone` kinds drew, hunters stung, the `petition` gene, the Silence (gene under 0.02) and the keen (over 0.5), and how young born in the last two thirds of the run fared as bearers of a granted kind and as others.

### From cold, small world (seaBeings 320, landBeings 240, foodRate 24, foodMax 450, ventFood 70, seaMinerals 80, rain 260), 15,000 ticks

Grants at the default rate (four a day) would not happen in 15,000 ticks, so `grantEvery` was 1,500 in the on runs. "Fast" also let any grown being petition (`lobe=0`); "dials" kept the default lobe.

| | seed 1 | seed 2 | seed 3 |
| --- | --- | --- | --- |
| **Fast** (`grantEvery=1500 lobe=0`): petitions | 6 (stone 3, dark 2, unfed 1) | 21 (dark 14, stone 4, hunted 2, unfed 1) | 19 (dark 14, unfed 2, stone 2, crowded 1) |
| granted / denied / beyond | 1 / 5 / 0 | 4 / 15 / 0 | 2 / 15 / 1 |
| kinds granted (peak bearers; share at the end) | quarry-ridge, stone (2; 0) | wind-feather, scent (2; 0.3%); smoke-lung, vent (7; 0); **dusk-pearl, dark (47; 14.8%, 2 peoples)**; slab-tongue, stone (granted at t14,164; 0) | ember-whorl, vent (4; 0); deep-lens, dark (1; 0) |
| energy drawn by vent / stone kinds | – / 12 | 215 / 1 | 84 / – |
| bearers' young vs others' (life, young each) | 256, 0 vs 412, 0.86 (6 bearers) | 511, 0.88 vs 713, 0.96 (164 bearers) | 1 bearer |
| `petition` gene at the end, Silence | 0.28, 5% | 0.18, 4% | 0.08, 31% |
| population at the end | 306 | 343 | 323 |
| **Dials** (`grantEvery=1500`): petitions | 0 | 0 | 2 (unfed 1, cold 1) |
| granted | – | – | wind-feather, scent (4; 0 at the end) |
| `petition` gene at the end, Silence | 0.10, 28% | 0.14, 20% | 0.10, 28% |
| population at the end | 283 | 274 | 499 |
| **Off** (`on=0`): population, finished structures, highest generation | 346, 55, 44 | 338, 23, 37 | 401, 23, 57 |
| main (before petitions) | 346, 55, 44 | 338, 23, 37 | 401, 23, 57 |

The one ask beyond the grammar (seed 3, `crowded`) went into the queue with the rules' spec: "A new kind of place to live: room past the full sea and the full land ... new world code (terrain, or a new medium with its own rules), not a new organ."

### What this shows

- **Off is today's world.** With `on` 0 all three seeds match main exactly.
- **Petitions come from real trouble at real places.** Hunger in the dark was the commonest ask by far (30 of 46 in the fast runs), then hunger among stone, then hunger with nothing in sight. Asks came only where a people had finished a structure, so worlds that built little petitioned little (seed 1).
- **With the default lobe, petitions are rare in a small world.** Beings with a lobe or a voice were under 1% of the population in most of these worlds, and few of those stood at their people's finished structure while a trouble weighed on them: 0, 0 and 2 petitions in 15,000 ticks. A full-size world has more of both, and the live world runs for days.
- **Most granted kinds faded; one spread.** Of 7 kinds granted in the fast runs, 5 reached at most 7 bearers and were gone, or nearly, by the end, and one came too late to be borne. The **dusk-pearl** (dark sight, seed 2) spread to 47 beings of 2 peoples, 15% of the world, by inheritance and mutation. The vent kinds drew real energy (84 and 215 over their runs) but their bearers did not last. The stone kinds barely fed anyone: a hungry being touching a structure is rare. No sting, warm, moist, shade or buoy kind was granted: two asks about hunters were denied, and nobody asked about the other troubles at a petition place in these worlds.
- **Bearers did not fare better on the whole.** Young bearing a granted kind lived shorter lives and had fewer young than others in the two seeds with enough of them (seed 2: 511 against 713 ticks, 0.88 against 0.96 young). A granted part costs upkeep, and a part of the right kind is no help in the wrong place. Seed 3 with the default dials was the exception, narrowly (9 bearers: 806 against 790 ticks, though fewer young).
- **The Silence arises.** Lineages that never petition (gene under 0.02) were 4% to 31% of the world at the end, and the gene drifted in both directions. Nothing here shows asking paying off enough for selection to favour it.
- These worlds swing between seeds and runs; the populations with petitions on (283 to 499) against off (338 to 401) are within that swing.

### Cost

Full-size world, 3,000 ticks, seed 1, main and this code in turn, twice: main 72.9 and 69.0 µs a being-tick (43.2 and 40.9 ms a tick, 709 beings at the end), this code 62.3 and 61.0 µs (36.7 and 35.9 ms a tick, 710 beings). This code was not slower. That it measured faster is because the two worlds go different ways (the `petition` gene shifts the random stream), not because of anything petitions save.

A CPU profile of a full-size world (2,500 ticks, seed 1, with `lobe=0` so that every grown being looks at its troubles: an upper bound) puts petition.ts and kinds.ts at 0.16% of `step()`: 0.13% for the troubles looks (`petitionLook`, once every 50 ticks per able being), and under 0.01% each for finding the places, answering, counting bearers (every 600 ticks) and the kinds registry. The troubles themselves are read from what the tick already worked out for the being; no pair of beings is looked at for petitions.

## Not done yet

- **Grants that write code.** The design's orchestrator, which turns an ask beyond the grammar into a pull request, is a queue and a brief for now (`scripts/petitions.ts`). A person or a coding session must act on it; nothing does so on its own.
- **Places built for petitioning.** Any finished structure of a people is a petition place. A tall piece, a totem, or a structure built to petition at is not a separate kind, and petitioning does not shape what beings build.
- **Cultures that interpret.** The higher system is neutral and its rules are hidden, but beings do not yet explain it: speakers do not talk about petitions, and a people's stance (Weather, Ledger, Puzzle, Kin, Silence) is only its `petition` gene.
- **The wayfarer.** A wayfarer sees petition places, but cannot be petitioned, cannot petition, and cannot judge.
- **Live client details.** The client shows grants and petitions from the new tables. It does not show a petition being judged or a being waiting at its place.

The step after petitions is the Made ([MADE.md](MADE.md)): structures that walk, planned in a people's own architecture and raised at a site like a monument. They follow the same two rules: every power paid in energy, and nothing handed to a lineage finished.
