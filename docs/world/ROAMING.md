# Reasons to leave

Life in this world sat where the food was. On a copy of the live world at tick 361,800, all 516 beings stood in about 30 of the world's twenty-unit squares, and a being died a median of 7 units from where it was born. Nothing paid for going anywhere, so nothing went.

This note describes the first step toward beings that explore: things worth finding away from the vents, and an urge to go and look that is carried in the genes. The thinking behind it is in the design note "What motivates Emergents". The rule it follows is that a motive is only real when there is something to sense, something to win and something to lose.

Code: `bloomsAt()` and the dials in `server/src/sim/climate.ts`; the `roam` gene in `genome.ts`; `restlessness()`, `journeyHeading()` and the reflex in `decide.ts`; the bloom block, the scent and `kill()` in `world.ts`. No table changed.

## Things to find

| Find | What it is | Who it feeds |
| --- | --- | --- |
| A bloom | A patch of open water, 9 units in radius, that turns rich for a few minutes, fades, and appears somewhere else | Anything that reaches the food drifting in it. For a light organ the water at its heart is as rich as a vent's plume, with nobody yet sharing it |
| A shower | Rain on a patch of the lowlands around the sea. The ground fruits: food lies on dry land | Anything ashore that can get to it. The ground is as wet as the shore while it rains, which is worth most on higher, drier land |
| A carcass | A dead body now leaves what its flesh is worth and half of the energy it still held, in up to six pieces | Whoever finds it first |

Blooms and showers are worked out from the tick alone, like the vents, so nothing is stored and the server, the offline client and the renderer agree. Each holds at most 45 uneaten pieces: one that nobody finds stops filling, so the world's food is not spent on empty places. The world as a whole now holds up to 600 pieces (it was 450).

A bloom can be smelled from 48 units by anything in the water, and rain from as far by anything ashore. That is nearer than a vent's 72.

## The urge to roam

`roam` is a behaviour gene from -1 to 1. It does three things, and only for a body that can move.

- **A full belly sets a roamer off.** Until now hunger was the only thing that made a being search, so only the starving moved. A roamer that is well fed heads for a scent it can smell, or failing that holds a course of its own for minutes at a time. Food in reach holds it less. A journey takes effort, and effort is paid for in energy.
- **The young leave home.** For the first fifth of its life a roamer pushes off from its kin. Kin of one colour share light worst of all, so leaving pays at once for a light-eater.
- **How far to go for a bloom.** A hungry being with nothing to eat in sight follows a scent. It chooses a bloom over a vent when the bloom is near enough, and how near is the gene: a strong roamer goes for a bloom twice as far off as the vent, a stay-at-home only for one much nearer.

A negative value is a stay-at-home: it never sets out, and it holds closer to its kin.

Beings born before the gene existed get 0.3, so an old world stirs at once and selection takes it from there. New life starts between -0.2 and 0.6.

## What it costs

Roaming is paid for three ways, which is what keeps the gene from simply rising to its cap. Effort burns energy. A fed roamer spends on travel what it could have spent on dividing. And most journeys find nothing.

Because a find feeds only so many, roaming pays less the more beings do it. The gene should settle at a level where roamers and stay-at-homes both get by, and shift as the world does.

## Dials

`blooms`, `showers`, `bloomCycle`, `bloomRadius`, `bloomFood`, `bloomSmell`, `bloomReach`, `carcass`. All are in the `climate` object, in the console's World rules, and can be set with `--set` in the variety tool. `blooms=0 showers=0 carcass=0` gives the world as it was before.

## Measuring it

The variety tool reports five more things:

- `squares`: twenty-unit squares of the world with at least one being in them.
- `fed`: how full beings are on average.
- `roam` and `roamers`: the mean of the gene, and the share of beings above 0.4. Temperaments can coexist, so the mean alone hides them.
- `landWalkers`: beings ashore with legs worth the name, the ones that can get to where rain has fallen.
- `travelMedian` and `travelP90`: how far from where it was first seen a being died.

### What the runs showed

Starting from a copy of the live world at tick 361,800 (516 beings, generation 213) and running 18,000 ticks, half an hour of the world's time:

| | Before (one seed) | With finds and roaming (three seeds) |
| --- | --- | --- |
| Squares of the world in use | 33 | 45 to 51 |
| How full beings are | 40% | 42% to 49% |
| Effective number of ways of living | 6.4 | 6.9 to 7.3 |
| Effective number of colours | 4.5 | 4.0 to 6.0 |
| Mean urge to roam | (no gene) | 0.19 to 0.21, from 0.3 |
| Roamers (gene above 0.4) | (no gene) | 15% to 22% |
| Median distance from birth to death | 7.3 | 7.0 to 8.1 |
| Beings alive | 511 | 520 to 530 |
| Times life had to be restarted | 0 | 0 |

Life uses about half as much of the world again, and is a little better fed. Blooms in the sea are found within a minute or two by small fast swimmers and eaten down. The gene settles near 0.2 with roamers a steady minority, which is what a find that feeds only a few should give.

Two things did not move. A typical being still dies about 8 units from where it was born, because about half of all bodies can barely move at all. And the showers went mostly uneaten: land life today is light-eaters with stubs for legs, and walking has to evolve before rain is worth walking to. In one run of three it began to: by the end 74 of 191 land beings had legs worth the name, against a dozen in the others.

An earlier setting with 4 blooms and 4 showers anywhere on the land gave 41 to 52 squares, and the showers were never visited at all, so rain now falls on the lowlands around the sea. The world's food sits near its cap of 600 throughout: most of what is uneaten lies on land.

## In the client

A bloom is a soft green stain just under the surface. A shower is a pale veil of rain over the ground it falls on. The panel has a Finds line. In the console, `blooms` lists them and `go bloom <n>` takes you to one. The chronicle notes the first bloom, the first shower, the first being to feed at a bloom and the first to eat what rain brought up on dry land.

## Not yet

- Beings remember nothing: not where they were born, not where they last ate. A pull toward home, boldness and curiosity about particular things need a memory. That is the next step.
- Finished structures cannot be seen from afar.
- About half of today's bodies can barely move (a light organ and a stub of a leg). The gene does nothing for them until moving pays enough for bigger tails and legs to evolve.
- Showers stand in for plant life. Later the fruit should come from rooted bodies that evolved to make it.
