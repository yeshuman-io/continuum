# Spreading out

Life bunches. On a copy of the live world at tick 1,213,790, half of its 1,499 beings lived in 12 of the world's roughly 2,100 twenty-unit squares. Everything in the water sat within 80 units of the middle of the sea, around five vents and the structures by them. Everything on land was rooted in one stretch of the south-east lowlands. A typical being had 34 others within 10 units of it.

Some of that is right: life gathers where the living is good. But three things held it there that had nothing to do with how good the living was, and this note is about them.

Code: the `room`, `roomRange`, `carry` and `carryCost` dials in `server/src/sim/climate.ts`; the `cast` gene in `genome.ts`; `carriedFrom()` and `roomAt()` in the birth lottery of `step()` in `world.ts`. No table changed.

## What held life in place

1. **Births took no account of room.** The water and the land each hold only so many (`seaBeings`, `landBeings`), and both are full nearly all the time. When more are ready to divide than there is room for, chance picks among them. A parent in the thick of a crowd was as likely to be picked as one at the edge of open ground, so the crowd refilled itself for ever.
2. **A young one came to rest beside its parent.** In the water a bud lets go 0.6 units away; on land a seed falls 3.5 units off (more from a rooted parent). All of today's land life is rooted and cannot walk, so the land's only way anywhere was a few units a generation.
3. **There was nowhere else worth being in the water.** Water is rich for a light organ over a living vent, and the five sea vents open within 72 units of the middle. There was one seep in the outer waters, and it stayed empty: new life arises at a vent that opens with nothing living near it, but only when the sea has room, and the sea is always full.

## Room

A young one needs room where it comes to rest. The world counts the others of its realm (water or land) within `roomRange` (8 units) of that spot. With `room` (6) others there it has an even chance of taking; the chance falls with the square of the crowd, so among 30 it is about one in 26, and in open ground it nearly always takes. A young one that does not take costs its parent nothing: the parent tries again the next tick.

The parent's own raft does not count as a crowd. A raft is one body, and a bud that stays joined to it is that body growing.

Both realms are still full, so what the rule changes is who fills each place that a death leaves: mostly whoever has room around it. The thick of a crowd thins as its dead are not replaced, and the edges and the far places fill.

At most 48 young are tried for room in a tick (`ROOM_TRIES`); the rest wait a tick. That bounds what the rule costs.

## Carried young

A parent can cast a young one off to be carried instead of letting it settle beside it. How often is the `cast` gene, from 0 to 1: the chance for each young. Genomes from before the gene get 0.15, and new life starts between 0 and 0.3.

- **On land** it goes downwind like a seed, give or take about 35 degrees. The wind is the one the flyers ride (`windAt()`), and it swings right round every 25 minutes, so a people's seeds go every way in time.
- **In the water** it goes with the current, any way, but never across dry land.
- **How far**: at least 6 units, and on average `carry` (30) beyond that. Most go less far and a few go much further: one in twenty goes more than 95 units.

What it costs: a carried young arrives with a quarter of its energy gone (`carryCost`). One that would come down where it cannot live (a seed in the water, a bud on the shore) is tried again twice, and then it is lost, and its parent is out the cost of the journey.

Casting pays when there is open ground to land on, and costs when the world around is full or hostile, so the gene should move as the world fills.

A raft's bud that is cast off has let go: it starts alone.

## More places to live

There are three seeps in the outer waters now, not one (`lakeSeeps`). The sea vents did not move. And new life arising at a vent that nobody lives by no longer waits for room in the sea: it may overfill the sea by up to 40 (`GENESIS_OVER`), so a far seep is seeded with cells of its own, unrelated to anything else alive.

The vents share one flow of nutrients, so each of the old ones gives a little less than it did.

## Measuring it

The variety tool reports two more things, beside the count of squares in use:

- `halfSquares`: the fewest twenty-unit squares that together hold half of all beings. More means more spread out.
- `crowd`: how many others a typical being has within 10 units of it (the median).

### What it did

Measured on a copy of the live world taken at tick 1,213,790 (1,499 beings, both caps full), run on for 12,000 ticks, which is 20 minutes of the world's time. Each figure is the mean over the last third of a run. "Before" is main at 72afaac.

| | before | `room` 6 (shipped) | `room` 4 | `room` 3 | `room` 4, `carry` 60 |
|---|---|---|---|---|---|
| runs | 1 | 2 | 2 | 1 | 1 |
| twenty-unit squares in use | 72 | 102, 105 | 103, 126 | 122 | 136 |
| squares that hold half of all beings | 12 | 15.5, 16 | 18.5, 19 | 21 | 18 |
| neighbours within 10 units | 38 | 27, 25 | 25, 23 | 20 | 21 |
| fed (energy over capacity) | 0.86 | 0.58, 0.69 | 0.55, 0.48 | 0.42 | 0.47 |
| ways of living (effective) | 3.8 | 5.2, 4.5 | 6.4, 4.7 | 7.7 | 6.1 |
| hunters | 3% | 20%, 15% | 27%, 3% | 32% | 39% |
| births | 6,477 | 15,713, 11,317 | 17,394, 17,074 | 20,310 | 19,459 |
| bonded in rafts | 78% | 67%, 64% | 56%, 54% | 52% | 54% |
| structures finished | 87 | 74, 139 | 77, 88 | 46 | 58 |
| fewest beings at any time | 1,490 | 1,189, 1,485 | 1,177, 1,194 | 1,074 | 1,174 |

How to read it:

- Life uses about 45% more of the world and a typical being has about a third fewer neighbours. The far seeps are settled, the land people reach along the shore and across to the small lakes, and a few seeds come down far inland.
- More ways of living, and in most runs far more hunters: a young one that takes in open water is as often a grazer or a hunter as a light-eater.
- The price is turnover and hunger. About twice as many are born and die in the same time, because the young now start where there is room and not where the living is best, and beings are less full on average. The world dips below its caps now and then (to about 1,180 in most runs) and refills.
- Rafts loosen a little (a carried bud starts alone) and building holds at `room` 6. At `room` 3 life spreads a fifth further, but half as many structures are finished and only half of sea life is bonded. `room` is the dial: lower is more spread and less society.
- Carrying young twice as far (`carry` 60) puts life in the most squares of all, but in one run only, with less building.
- The runs differ a good deal from one another (structures finished 74 and 139 under the same rules), and "before" is one run. Treat a difference of a fifth between two columns as noise.

The tick costs about the same with these rules as without. Timed alone with `npm run budget` on main at 6982b81: on the copy of the live world, 81.0 ms with these rules and 81.0 ms without (over the budget of 75 ms either way; that copy was taken while the server was slow); on the worlds that had lived 20 minutes, 60.6 and 60.7 ms with these rules and 58.7 ms without, all passes. The rule itself is cheap: at most 48 counts of neighbours a tick.

What these rules cannot do is make the empty sea liveable. Under all of them the sea people still sit in knots at the vents and the seeps, only more knots, and smaller. See "Not yet".

## Dials

`room`, `roomRange`, `carry`, `carryCost`, `lakeSeeps`. All are in the `climate` object and in the console's World rules. `room=0 carry=0 lakeSeeps=1` gives the world as it was before. The tests run with `room` and `carry` off (see `server/test/setup.ts`), so a test of any other rule gets every birth it expects, beside the parent; `server/test/spread.test.ts` turns them on.

## Not yet

- Light in the water is one pool for the whole sea, served to the richest water first. A plume holds as many light-eaters as it has room for, however many that is, and the open sea gets what is left, which is nearly nothing. Sea life can now reach new plumes and blooms, but it still cannot live between them. Giving each stretch of water its own share would be the next step, and it changes how the whole sea feeds.
- Nothing walks on land. Land life spreads as seeds only.
- A being feels no urge to keep its distance from its own kind: `flock` only ever draws kin together.
