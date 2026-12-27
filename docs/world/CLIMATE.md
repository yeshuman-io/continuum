# A world with more than one answer

The first world had an endless noon and three vents that never tired. There was one best way to live in it, and after eighty generations the whole sea had found it: one green lineage of floating light-eaters, with no hunters and almost nothing on the floor. This note describes the rules that changed that, why each one is there, and how to tell whether they work.

Everything here is in `server/src/sim/climate.ts` and is a pure function of the world's tick (and of a place). Nothing is stored and no table changed, so an existing world simply wakes up under a moving sun.

## Why the old world converged

Two things, found by measuring a copy of the live world:

1. **Light was free and limitless in the water.** A light organ earned the same wherever it floated and however many others floated beside it, about nine times what its body cost. Nothing that ate any other way could keep up.
2. **Births went to whoever was first in line.** With the sea at its cap, the next free place went to the oldest being ready to divide, so body differences hardly mattered and one lineage drifted to fixation. One colour also meant no predation, because kin don't eat kin.

## The rules

| Rule | What it does | What it asks of a body |
| --- | --- | --- |
| Day and night | A day is 1,200 ticks (two minutes). Light organs earn nothing in the dark. Every body burns at less than half its pace at night. | Reserves, or another way to eat |
| Seasons | A year is 16 days. North (-z) and south take turns at long days and long nights; the cold comes down the hills in winter and a little every night. | Move with the season, or be built for it |
| Vents live and die | Five vents on the deep sea floor and one seep in a lake. Each wells up for a while, goes quiet for a quarter of its cycle (about 15 minutes in all), and opens again somewhere else. The first stays near the old heart of the sea. A vent nobody feeds at silts up until something eats there. | Follow the vents (any body in the water can smell a living one), or don't depend on them |
| Rich and thin water | A light organ works fully in the plume over a living vent, a quarter as well in the open sea, a little better in the shallows. | Be where the minerals are |
| Light is shared | Light-eaters within 3.5 of each other in the water share the light (as they already did on land). Neighbours of the same colour take the most from each other, because they drink the same light. | Spread out, or be a different colour |
| Minerals and rain | All the light-eaters in the water together can take no more than the living vents' minerals allow, and those on land no more than the rain allows. The richest places are served first: plumes before open sea, wet lowland before dry heights. The last-served still get a thin share, so a shortage starves slowly. | Hold a good place, or live on something else |
| Drier heights | Land dries a body faster the higher it stands, and less at night. | Armour up high, or stay by the water |
| A fair draw | When more beings are ready to divide than there is room for, chance decides among them. | (nothing: it removes an accident) |
| New life at empty vents | When a vent opens with nothing living near it, eight simple cells arise there, unrelated to anything else alive. | (it gives every empty place a fresh start) |

The last rule matters most for an old world. A lineage that has spent eighty generations becoming a floating sail is slow to become anything else, but a new vent on an empty stretch of floor is an open invitation, and the simple cells that arise there become grazers and then hunters within minutes.

Because the light can no longer feed a full sea, the caps (`seaBeings` in the water, `landBeings` on land) are now a backstop that is reached only some of the time. The world holds fewer beings than before, and what limits each kind is its own food.

## The dials

All the numbers live in one object, `climate`, and can be changed with `setClimate({ ... })`. `setClimate(CALM)` gives back the old unchanging world, which is how the comparison below is made.

`dayTicks`, `yearDays`, `tilt`, `seaVents`, `lakeSeeps`, `ventCycle`, `ventRest`, `plumeRadius`, `openSea`, `shelf`, `shareWater`, `shareRange`, `otherColour`, `dryWithHeight`, `seaMinerals`, `rain`, `nightRest`, `leastShare`, `ventSmell`, `genesis`, and the size of the world's life: `seaBeings`, `landBeings`, `foodRate`, `foodMax`, `ventFood`. Where the young come to rest (`room`, `roomRange`, `carry`, `carryCost`) is in [SPREAD.md](SPREAD.md).

## How many

The world holds 1,500 beings: `seaBeings` 860 in the water and `landBeings` 640 on land. It held 560 (320 and 240) until the map grew to a radius of 520, then 2,000 (1,150 and 850) from December 20 until December 21, 2026, when the tick outgrew its budget (see below). What feeds them is scaled by the same factor, so the balance the rules were tuned for is unchanged: `foodRate` 65 a second (was 24 at 560), `foodMax` 1,200 (450), `ventFood` 188 (70), `seaMinerals` 214 (80). `rain` was scaled with them to 698 (260), and since December 27, 2026 is kept lower, at 450, so that plants leave room on land for what walks (see [BALANCE.md](BALANCE.md), "Grazing"). To change the size of the world's life, scale all seven together.

The limit is the server's tick: ten a second, so 100 ms each, on one processor core. Measured in Node on a copy of the live world (December 2026), a tick cost about 22 ms at 525 beings and 120 ms at 2,000, because each being looks at every neighbour in sight and they crowd at the vents. Four hot spots in that loop were rewritten without changing a rule (`Math.hypot` replaced by a square root in three places, each body's genome and traits looked up once a tick instead of once a pair), which halved it: 45 to 70 ms at 1,500 to 1,900 beings. Extrapolating from those runs (not measured), a tick stops fitting somewhere near 3,000, and past that the world would run slow rather than break.

That guess was wrong once later steps added work per being (rafts, grown bodies, organs, mates, voices, flight): on December 21 the live world sat at 2,000 and a tick took about 137 ms, so the world ran at about five ticks a second. A finer grid for the beings (PR 51) brought it to about 84 ms. The cost also jumps with crowding rather than growing evenly: on a copy of the live world, about 100 ms at 2,000 beings and 60 ms at 1,600. So the world was cut to 1,500, which leaves room for what comes next.

The tests run on the old small world (`server/test/setup.ts`), so they stay fast and check the rules, not the size.

## Measuring variety

`server/src/sim/variety.ts` asks how many ways of living there are, not how many beings. Each being is given a guild: where it lives (land, surface, midwater, floor), how it eats (light, grazing, hunting, or light and hunting) and how it moves (drifts, swims, walks). It reports the guilds held by at least 3% of beings, the effective number of guilds and of colours (the exponential of the Shannon entropy, so one crowd and a few stragglers scores near 1), how different two bodies picked at random are, and the share of beings that can eat at least one in ten of the others.

Run it headless:

```
cd server
npm run variety -- --ticks 36000 --seed 1            # a new world, new rules
npm run variety -- --ticks 36000 --seed 1 --calm     # the old rules, for comparison
npm run variety -- --from snapshot.json              # start from a copy of a live world
npm run variety -- --set seaMinerals=120 --set dayTicks=1800
```

`--from` takes a JSON file of the live tables' rows (`world`, `being`, `genome`, `food`, `piece`, `site`), which can be read from the database with plain SQL.

### What the runs showed

Starting from a copy of the live world at tick 204,006 (generation 87, one green lineage) and running 24,000 to 30,000 ticks:

| | Old rules (one seed) | New rules (three seeds) |
| --- | --- | --- |
| Ways of living held by 3% or more | 4 | 4 to 9 |
| Effective number of guilds | 4.6 | 6 to 11 |
| Effective number of colours | 1.6 | 2.7 to 5.4 |
| Difference between two random bodies | 0.16 | 0.39 to 0.60 |
| Beings that can hunt others | 1% | 9% to 51%, rising and falling |
| Beings alive | 562 (both caps full) | 420 to 500 |
| Times life had to be restarted | 0 | 0 |

The first few minutes are hard on the old crowd. The light stops paying for all of them at once, and within two and a half minutes about five in six have starved. By the fourth minute the world is back to about 470 beings, but not the same ones: the old lineage holds the plumes, the shallows and the low wet land, its swimmers and walkers gaining on its drifters, while new cells have filled the floor around the vents and the first hunters are among them.

A softer setting (cheaper nights, a bigger share for the last-served) was tried and rejected: the crowd crept back to both caps within half an hour and the hunters faded.

## What you see

The client reads the same functions. The sun rises in the east, stands in the north at noon and sets in the west; dusk warms the sky, and at night a moon lights the world under stars. A living vent glows and sends a plume up through the water (teal for a lake seep); a dormant one is a dark scar on the floor. The panel shows the hour, the day of the year, the season in the north, and how many vents are flowing. The chronicle notes the first night, each midsummer and midwinter, vents opening, and new life arising.

## Since then

By late December one people held nearly everything again, by way of the sky, whose light nobody had limited. What was added against that is in [BALANCE.md](BALANCE.md).

## Known simplifications

- Minerals and rain are each one pool for the whole world, shared by how good a place each body is in. Water does not carry them from place to place.
- A lake seep draws on the same pool as the sea.
- The season depends only on how far north or south a place is, and reaches full strength half way to the world's edge.
- Nutrients still don't drift. Food away from the vents (blooms at sea, showers on land) came later: see [ROAMING.md](ROAMING.md).
- Beings cannot yet sense which way the light is better, only which way a living vent lies.
