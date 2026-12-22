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

Blooms and showers are worked out from the tick alone, like the vents, so nothing is stored and the server, the offline client and the renderer agree. Each holds at most 40 uneaten pieces (`bloomHold`): one that nobody finds stops filling, so the world's food is not spent on empty places. There are 8 blooms and 8 showers, each giving 3 pieces a second at its height, against 86 a second from all the vents together.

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

`blooms`, `showers`, `bloomCycle`, `bloomRadius`, `bloomFood`, `bloomHold`, `bloomSmell`, `bloomReach`, `carcass`. All are in the `climate` object, in the console's World rules, and can be set with `--set` in the variety tool. `blooms=0 showers=0 carcass=0` gives the world as it was before.

## Measuring it

The variety tool reports five more things:

- `squares`: twenty-unit squares of the world with at least one being in them.
- `fed`: how full beings are on average.
- `roam` and `roamers`: the mean of the gene, and the share of beings above 0.4. Temperaments can coexist, so the mean alone hides them.
- `landWalkers`: beings ashore with legs worth the name, the ones that can get to where rain has fallen.
- `travelMedian` and `travelP90`: how far from where it was first seen a being died.

### What the runs showed

Starting from a copy of the live world at tick 393,054 (1,061 beings, room for 2,000) and running 15,000 ticks, 25 minutes of the world's time. Three seeds each way; the figures are means over the last third of each run.

| | Before | With finds and roaming |
| --- | --- | --- |
| Squares of the world in use | 50 to 59 | 66 to 78 |
| How full beings are | 28% to 35% | 28% to 32% |
| Effective number of ways of living | 7.7 to 8.8 | 10.5 to 13.0 |
| Effective number of colours | 5.7 to 6.1 | 6.1 to 8.2 |
| Share of beings that hunt | 5% to 37% | 29% to 56% |
| Mean urge to roam | (no gene) | 0.10 to 0.34, from 0.3 |
| Roamers (gene above 0.4) | (no gene) | 13% to 48% |
| Median distance from birth to death | 4.4 to 4.6 | 5.1 to 7.0 |
| Beings alive | 829 to 1,524 | 709 to 1,096 |
| Times life had to be restarted | 0 | 0 |

Life uses about a third more of the world, in more ways. Blooms in the sea are found within a minute or two by small fast swimmers and eaten down. There are more hunters and somewhat fewer beings: bigger carcasses and prey that moves about both feed a hunter. Beings are no fuller than before.

The urge to roam does not settle on one value. In two runs it held near 0.33 with a third to a half of beings roamers; in the third it fell to 0.1, and below zero at the end, during a boom of hunters. At this size the world swings widely from one ten minutes to the next (the population of one run ranged from 446 to 1,714), so three seeds give a direction, not a figure.

Two things barely moved. A typical being still dies 5 to 7 units from where it was born, because about half of all bodies can barely move at all. And the showers go mostly uneaten: land life today is light-eaters with stubs for legs, and walking has to evolve before rain is worth walking to.

An earlier round on the 560-being world gave the same direction (33 squares before, 45 to 51 after). A first setting with 4 blooms and 4 showers anywhere on the land left the showers never visited at all, so rain now falls on the lowlands around the sea.

## In the client

A bloom is a soft green stain just under the surface. A shower is a pale veil of rain over the ground it falls on. The panel has a Finds line. In the console, `blooms` lists them and `go bloom <n>` takes you to one. The chronicle notes the first bloom, the first shower, the first being to feed at a bloom and the first to eat what rain brought up on dry land.

What came next, for bodies that cannot move at all: young that need room and young that are carried. See [SPREAD.md](SPREAD.md).

## Not yet

- Beings remember nothing: not where they were born, not where they last ate. A pull toward home, boldness and curiosity about particular things need a memory. That is the next step.
- Finished structures cannot be seen from afar.
- About half of today's bodies can barely move (a light organ and a stub of a leg). The gene does nothing for them until moving pays enough for bigger tails and legs to evolve.
- Showers stand in for plant life. Later the fruit should come from rooted bodies that evolved to make it.
