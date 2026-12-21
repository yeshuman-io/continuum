# Self-shaping: castes, young designed by their parents, and grafts

Until now a body was whatever the genome grew, and only mutation and mating changed it ([GROWTH.md](GROWTH.md), [MATES.md](MATES.md)). This step lets a lineage take a hand in its own bodies, in three ways. Each is paid for in energy and none is scripted:

- **Castes.** One genome can grow several bodies. "Haulers, masons and thinkers of one hue" can be one lineage.
- **Breed by design.** Now and then a parent with a lobe designs its young instead of copying itself. It picks a change toward what its own life lacked. A parent that can use language may ask a language model instead.
- **Grafts.** A grown being may change its own body in its life. It can grow a part, drop one, or take an organ from a fresh carcass.

The rules are in `server/src/sim/shape.ts`: the `shapeRules` dials, the life a designer remembers, the rules mind that designs, the brood (a design put to a language model), and the graft rules. The body grammar these use (castes, edits, grafts, and their guards) is pure code in `server/src/sim/morph.ts`. The hooks in `step()` (world.ts) are small: one look per being now and then, one call when a young is born, and one when a being dies. Nothing new is added to decide.ts. A being does not steer toward a graft. It grafts where it already is.

## Castes: one genome, several bodies

A genome may carry `castes`: up to three other bodies besides its main one (2 to 4 in all). Each is a small change to the main body program:

| Change | What it does |
| --- | --- |
| `size` | every part this much bigger or smaller (0.6 to 1.6) |
| `swap` | up to three organs grown as others: every part of the first role grows as the second (a mason's plates grown as grips) |
| `more` | chains and rings this many segments or spokes longer or shorter (up to 3) |
| `add` | a small sub-body of up to 6 nodes grown on the core (a lobe, a pair of grips) |

Every caste shares the genome's hue, song, display, behaviour and recipe. Kin know each other across castes, and so do mates. A caste's body goes through the same `sanitizeBody` as every body, so it keeps the 64-part and 24-node limits.

**Which body a young grows** is decided once, at its birth, by heritable cues. Each body has `odds`, and three cues that move them, each from -1 to 1:

- `fed`: more often when the parent is well fed (+) or hungry (−);
- `land`: when the young is born on land (+) or in the water (−);
- `held`: when the young stays bonded to its parent in a raft (+) or drifts free (−).

The weight of each body is `odds × exp(2 × (fed·(2f−1) ± land ± held))`, where f is how full the parent is. The genome's `mix` gene (0 to 1) steers the young toward the bodies its kin nearby lack. The parent counts the bodies of kin of its hue within `mixRange` (12), and each body's weight is multiplied by `exp(−3 × mix × (its share − 1/n))`. One random draw then picks the body. A body the parent's colony has plenty of is chosen less often. That rule is inherited, so it can evolve.

The body a being grew is noted in its genome (`caste`: 0 for the main body, 1 to 3 for the others). It is a note, not a gene: a young chooses its own body again. A smaller caste is born with only what its larva can hold.

**Where castes come from.** Castes arise by mutation, rarely: a genome gains or loses a caste with chance `gain` (0.02) times its mutation rate. A mutated caste is a little bigger or smaller and may swap an organ, lengthen a chain or add a part. Castes also come from design (a mason caste, below). After that the odds, cues, sizes, swaps and parts drift like any other gene. In a mating, a young takes its castes whole from one parent.

**Forward reading.** A genome without `castes` grows one body, exactly as before. Older genomes read unchanged.

## Breed by design

At each birth by division, a parent may design its young instead of copying and mutating itself. To do so it must have a lobe of at least `designLobe` (0.05, the first rung of the ladder in [MINDS.md](MINDS.md)), and enough energy: `designCost` plus 30% of what it can hold.

**How often** is a dial, `design`. It is the share of births that are designed: 0.01 by default, about one in a hundred, as Daryl chose. The world counts recent births and the births to parents able to design. An able parent designs with chance `design × births / able`, capped at every time. So when able parents are rare, each designs more often. When able parents are fewer than 1% of births, every able parent designs and the share falls below the dial. The counts fade by half every 500 births, so they keep up as lobes spread.

**The rules mind.** A being that could design looks at its life every 50 ticks: was it hungry, hunted (a hunter of another hue in sight that could eat it), drying out, on land, in the dark, near a site its kin were building? When it designs, it picks the edit that answers what it went through most:

| Its life | Its young gets |
| --- | --- |
| hunted, or dried out on land (with little armour) | a plate of armour |
| hungry on land, slow on its feet | a pair of legs |
| hungry in the water | a pair of light pads (if light could feed it), otherwise stronger or more tails |
| its kin building, and it has no grip | **a mason caste**: a new body with a pair of grips, added to the genome's castes |
| on land with tails and legs | its tails dropped |
| in the dark with light pads | its pads dropped |
| nothing much lacking | more lobe |

The young is a clean copy of the parent's genome with the edit applied (no mutation that birth). It passes `sanitize()` like every genome from any source. It pays the same costs: the parent pays the usual birth share plus `designCost` (4). The young is marked in its genome as `birth.designed = { by, mind, why }`: who designed it, with which mind ("rules" or the model's name), and why. The chronicle tells of the first designed young and its reason, of the first designed by a language model, and of the first designed into a new caste.

**The language rung.** A parent whose lobe reaches the language rung may put the question to a language model, through the same kind of path as speech ([VOICES.md](VOICES.md)) and building designs ([../petri-dish/BUILDING.md](../petri-dish/BUILDING.md)):

1. The tick writes a row in the new `brood` table. The row holds a short JSON brief: the parent's body, its organs, the shares of its life spent hungry, hunted and so on, whether it builds, its own rules' design, the edit kinds allowed and the limits. The parent waits, as a parent looking for a mate does.
2. The worker (`worker/thinker.mjs`) sees the row and asks the model, with a JSON schema for the answer: up to 3 edits (`grow`, `drop`, `swap`, `scale`), whether it is a caste, and why. It sends the answer back through the new `breed` reducer.
3. The tick takes the answer only if it holds an edit that makes sense (`cleanDesign`). Anything else is dropped, and the young passes the one guard as always. If nothing comes within `wait` ticks (150, 15 s), the parent's own rules design.

At most one brood is open at a time, at most one is asked for every 600 ticks across the world, and the worker spends at most `GENOMES_PER_DAY` calls a day (50), `GENOME_SECONDS_BETWEEN` apart (120 s), on `GENOME_MODEL` (by default the thinker's Haiku). With `ask` at 0, or no worker, every design is the rules'.

## Grafts

Every `graftEvery` ticks (100), a grown being looks at its own body. If something it lacks could be met by a part, it may change:

| Its moment | The graft |
| --- | --- |
| hunted, or drying out on land, with little armour | grow a plate |
| on land, hungry and slow on its feet | grow a pair of legs |
| at its kin's building site, with no grip | grow a grip |
| on land, walking, with tails | drop its tails |
| in the dark, hungry, with light pads | drop its pads |

Whether it does is the `graft` gene (0 to 1): the chance it says yes when its body falls short. A lineage with the gene near 0 never grafts. Those are the purists, and they need no rule of their own. Old genomes read with 0.1, and the first beings start between 0 and 0.2.

**What it costs.**

- Every graft costs `graftFee` (2).
- Growing a part also costs its flesh at the rate of growing up: `GROW_COST` (3) × `graftCost` (1) × the mass added.
- Dropping a part gives back the flesh it sheds.
- A grafted part costs `GRAFT_UPKEEP` (0.02 a second) more to keep than the same part grown, for as long as the being lives (`graftUpkeep` in genome.ts, shown in the bench's upkeep bill).
- A being grafts only if it keeps at least `graftAt` (40%) of what it can hold after paying.
- A life holds at most `grafts` (3).

**Taking from the dead.** When a being dies, the largest part of each organ it had is left with its carcass for `carcass` ticks (300). The carcass's food is spread as before. A being that needs an organ the carcass has, within reach, takes it and pays only the fee. The part keeps the dead being's shape and size, and the graft notes the donor's id and hue. Each organ can be taken once. The chronicle tells of the first graft, the first part shed, the first organ taken from the dead, and the first taken from a being of another colour.

The grafts are kept in the genome's JSON (`grafts`), and the being's genome row is written again. The young inherit the genome, not the grafts. A graft is the being's own, like a scar. If the young inherited grafts, a lifetime change would become a heritable one without passing through selection on the genome. Grafts are stripped from every copy, and so are `caste` and `birth`.

## What you see

- **Castes** are drawn from the body each being grew. A colony shows two or three bodies of one colour: a grazer, a mason with grips, a small thinker with a lobe.
- A being that grafts is redrawn with its new body within a few seconds. In the live client, its genome row is updated.
- **The inspector** shows:
  - Caste: which body, of how many, and how far its kin's mix steers its young.
  - Designed by: the parent, the mind if it was a model, and why.
  - Grafts: what it grew, shed or took and from whom, or how readily it grafts.
  - The Body row shows the body it actually grew.
- **The census** counts beings that carry castes, beings grown as one, hues of several bodies, designed young alive, and grafted beings.
- **The chronicle** tells of the firsts, in lavender.
- The bench's upkeep bill has a row for grafted parts.


## The dials

All the dials are in `shapeRules`. Change them with `setShapeRules({ ... })`. The console shows them as `shape.*`, and the variety and invade tools take them as `--shape name=value`:

- `on` (1)
- `castes` (1)
- `gain` (0.02)
- `mixRange` (12)
- `design` (0.01)
- `designLobe` (0.05)
- `designCost` (4)
- `ask` (1)
- `wait` (150)
- `grafts` (3)
- `graftEvery` (100)
- `graftFee` (2)
- `graftCost` (1)
- `graftAt` (0.4)
- `carcass` (300)

With `on` 0 every young grows its main body, nobody designs or grafts, no caste arises, and mutation draws no randomness for castes. `castes` 0, `design` 0 and `grafts` 0 each switch one power off.

## What is stored

- **In the genome's JSON** (`genome.dna`): `castes`, `caste`, `grafts`, `birth.designed` and the `graft` gene. No column changed. A grafted being's genome row is written again.
- **`brood`**: a new table, so it joins a running world without resetting it. It has one row per parent whose design was put to a language model, and keeps at most 8 rows, each for about a minute after its young is born. The `breed` reducer only fills in an open row's reply. Nothing in an existing table changed.
- **In memory only** (`World.shape`): carcasses, the lives designers remember, and the counts the variety tool reads. They start empty after a restart.

## Measuring

`npm run variety` prints a `shape` line in each report:

- castes carried and grown;
- lineages of 2 and of 3 or more bodies, with their bodies;
- young born by body;
- designed young, by mind, and their reasons;
- grafts by kind and organ, organs taken from beings of another colour, refusals;
- the `graft` gene, purists (under 0.05) and keen grafters (over 0.5);
- how young born in the last two thirds of the run fared, as designed, copied, caste and main-body young (life length and young each).

`scripts/invade.ts` deals a bestiary entry with castes round its bodies and counts the bodies its line grows. **Colony**, in [bestiary.json](bestiary.json), is one: a small swimming grazer, a mason with a pair of grips, and a smaller thinker with a lobe.

### From cold, small world (seaBeings 320, landBeings 240, foodRate 24, foodMax 450, ventFood 70, seaMinerals 80, rain 260), 15,000 ticks

| | seed 1 on | seed 1 off | seed 2 on | seed 2 off | seed 3 on | seed 3 off |
| --- | --- | --- | --- | --- | --- | --- |
| Population at the end | 322 | 266 | 549 | 275 | 531 | 372 |
| Genomes carrying castes | 11.7% | – | 2.2% | – | 1.9% | – |
| Grown as a caste | 2.6% | – | 0.4% | – | 0.6% | – |
| Young by body over the run (main/2nd/3rd) | 402/96/0 | – | 115/40/0 | – | 43/14/0 | – |
| Lineages with 2+ bodies alive, 3+ bodies (mean over reports) | 1.0, 0.3 | – | 1.3, 0 | – | 1.8, 0.3 | – |
| Designed young (share of births) | 29 (0.44%) | – | 40 (0.55%) | – | 51 (0.85%) | – |
| ...of them into a new caste | 1 | – | 0 | – | 7 | – |
| Designed young: life, young each | 711, 0.48 | – | 563, 0.52 | – | 1210, 2.21 | – |
| Copied young: life, young each | 654, 0.91 | – | 812, 0.94 | – | 919, 0.96 | – |
| Grafts (grow/take/drop) | 170/13/0 | – | 230/13/7 | – | 346/25/3 | – |
| Organs grafted | grip 130, armour 53 | – | armour 123, grip 120, tails shed 7 | – | armour 257, grip 114, tails shed 3 | – |
| `graft` gene at the end | 0.39 | 0.11 | 0.13 | 0.28 | 0.15 | 0.09 |
| Purists (gene < 0.05) | 2% | 35% | 38% | 9% | 26% | 43% |

Reasons for design, all three seeds:

- "hungry in the water": 43
- "lacked nothing much: more mind": 46
- "hungry on land: legs": 12
- "kin were building: a mason caste": 8
- "dried out on land: armour": 6
- "on land, where tails are no use": 4
- "lived where no light reaches": 1

No design came from a language model in these runs, because there is no worker offline. Each time a parent asked (11 asks), its own rules' design went in after the wait.

An earlier round of the same three seeds ran on code whose design counts faded every 2,000 births rather than 500. That change shifts each world's random stream. The earlier round gave:

- castes carried by 2.7 to 5.7% of genomes;
- designed young at 0.25 to 1.41% of births, and they did better than copied young in the two seeds with enough of them (life 656 against 575 and 1012 against 902; young 1.02 against 0.93 and 1.65 against 0.96);
- a `graft` gene above the off runs in all three seeds (0.30, 0.41, 0.20).

### A hand-made caste lineage

40 Colony newcomers went into the sea of a full-size world that had evolved for 3,000 ticks (seed 1, about 900 beings). The run lasted 6,000 ticks, castes on against `--shape castes=0` (same newcomers, but every young grows the main body):

| | castes on | castes off |
| --- | --- | --- |
| Alive at t+750 / 3,000 / 6,000 | 332 / 713 / 497 | 246 / 492 / 505 |
| Bodies at t+6,000 (grazer/mason/thinker) | 224/175/96 (45/35/19%) | 505/0/0 |
| Births, deaths over the run | 6,206, 5,749 | 4,224, 3,759 |
| Descendants that lost their castes by mutation | 31 | 2 |

### What this shows

- **Castes arise from cold, but they did not take hold.** Mutation gives 2 to 12% of genomes a second body, and about one in five of their young grows it. Now and then a lineage reaches three bodies for a while (seeds 1 and 3), and parents designed 8 mason castes, but no second body stayed a large share of a lineage. They come and go. Nothing in these worlds made two bodies of one hue pay better than one: a grip saves 30% on building and carries food, and a lobe gives a better mind, but neither is worth a second body plan from cold.
- **Seeded, a three-body colony keeps its bodies.** The Colony took about half the world, with all three bodies kept in about the shares its cues and `mix` give. It grew faster than the same colony without castes for the first half (713 against 492 at t+3,000), but ended level (497 against 505). Its smaller, cheaper thinkers bred and died faster. So castes persist where they are planted and do not cost the lineage, but in this world they do not win either. That castes evolve on their own and spread is **not** shown.
- **Designed young are not reliably better.** In two of the three seeds above, designed young lived about as long as copied young but had half as many young. In the third they did much better, and in the earlier round they did a little better in two seeds. A design answers the parent's own life, which is not always the world its young meets. More mind is the commonest design, and a lobe costs upkeep. The share of births designed stayed under the dial (0.44 to 0.85%), because parents with a lobe were few.
- **Grafting is used, and the urge to graft is not reliably chosen.** Every on run grafted a few hundred times: grips at building sites, and armour when hunted. Organs were taken from the dead 13 to 45 times a run, now and then from a being of another colour. The `graft` gene ended above the off run in five of six on runs. But it ended below in one (seed 2 here, 0.13 against 0.28), and purists persisted at 2 to 38%.
- The wider worlds with shaping on and off went different ways (hunters, building, population). These worlds swing by that much between seeds and within one run, so that is not put down to shaping.

### Cost

Full-size world, 3,000 ticks, seed 1, main and this code side by side: main 91.2 µs a being-tick (75.4 ms a tick, 875 beings at the end), this code 93.4 µs (71.1 ms a tick, 899 beings). That is about 2% more, inside the noise of two runs on a shared machine. The CPU profile below shows how much of `step()` shaping takes.

A CPU profile of a full-size world (2,500 ticks, seed 1, about 830 to 2,000 beings) puts all of shaping's own code at about 0.2% of `step()`: 0.07% for graft looks (`graftLook`, mostly the trial `express` of the grafted body), 0.03% for leaving carcasses (`died`), 0.04% for body edits and the cached `bodyOf`, and the rest (designs, broods, kin shares, caste mutation) under 0.01% each. A being looks at its body once every 100 ticks and a designer at its life once every 50. Neither looks at pairs: the moment it reads (hunted, hungry, dry, a site) is what its turn already sensed.

## Not done yet

- **Alliances by exchanging organs.** The vision's lineages that trade organs, and splits between grafters and purists that refuse each other, are not built. A being takes from the dead only, and the `graft` gene does not bear on choosing mates or kin. Purists exist (the gene near 0), but nothing sets them apart socially.
- **Castes that work together.** Castes differ only in body. A mason does not build because it is a mason: it builds when its genes say so, a little cheaper for its grips. A hauler carries food in its grip when it is full, as any gripping body does. Division of labour by caste (a behaviour per caste) would make castes pay, and is the natural next step.
- **Designs that look ahead.** The rules mind answers what the parent's own life lacked, from a few counts. It does not see its kin's lives or its young's likely world. The language rung sees only the same brief.
- **Grafts toward a purpose it seeks.** A being grafts what its moment calls for, where it is. It does not go to a carcass for an organ, or keep an organ it took from a friend.
- **Live client and broods.** The client does not show open broods (the `brood` table) or a parent waiting for its design. The inspector shows a designed young once it is born.
- **Bodies past the genome's grammar.** Self-shaping only uses the organs the world already has. A people asking the higher system for a new kind is the next step: see [PETITIONS.md](PETITIONS.md). And a people may now make bodies that are not born at all: the Made, structures that walk, planned in their own architecture, with legs as many as their own bodies walked on, and a behaviour table copied from a living genome (see [MADE.md](MADE.md)).
