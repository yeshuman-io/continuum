# Many kinds, not one

On December 27, 2026 about 95 of every 100 Emergents were one yellow-green people, and most were leafy drifters with no eyes and no mouth. The rules that were meant to prevent this ([CLIMATE.md](CLIMATE.md)) were still there. Two things had got round them.

1. **The sky had no limit.** Light in the water is shared out from what the vents give, and light on land from the rain. Light in the open air, which came later with floats, was shared by nobody: every body up there earned the same however many there were. Over half of all life hung in it.
2. **Nothing minded how common a kind was.** With both realms full, births are a draw, and a draw always ends with one winner.

## The rules

| Rule | Where | What it does |
| --- | --- | --- |
| The sky is finite | `climate.sky`, `skySupply` | All the light-eaters in the air together take no more than this. Whoever hangs highest is served first. |
| Blight | `climate.blight`, `blightFree`, `sim/blight.ts` | A being pays more upkeep the larger the share of all life its kind has become: by build (its chief organs, and whether it grows in chains, pairs or rings) and, at half weight each, by colour and by the look of its hide (`lookOf`: covering, tone and warmth). Under 8% of life costs nothing. |
| Two sides | `sides` on the core, `twoSided` in `sim/grow.ts` | One gene. A body with it puts what is near the midline on it, and gives what stands to one side a twin. New life starts with it. Old genomes that swim, walk or bite were given it when they were read; those that only drift were not. |
| Which way an organ faces | `measure` in `sim/genome.ts` | A mouth that opens forward bites best, an eye sees most looking ahead or up, a tail drives best from behind. So heads come to be in front. |
| A front and a back | `LEAN` in `sim/grow.ts` | On a two-sided body, mouths and eyes lean forward, tails back and legs down. It is a lean, not a place: where the genome puts an organ still shows. |
| A mouthful | `climate.soak` | A body with no mouth gets 65% of what it eats; one with a mouth gets half as much again as the food is worth. |
| Hides | `sim/skin.ts`, `climate.hides` | Skin has eight genes of its own. Scales, plates and shell hold water on dry land; hair keeps out the cold and drags in the water; a slick skin dries. |

Blight, two sides and hides draw from no shared stream of chance, so turning them off gives back the world as it was.

## What the runs showed

Each from the same copy of the live world (tick 5,500,695), about 6,000 to 7,200 ticks on. "Old rules" is the first row.

| | Ways of living (effective) | Peoples (effective) | Can hunt others | With eyes and mouth | In the air |
| --- | --- | --- | --- | --- | --- |
| Old rules (stopped at 4,800) | 3.6 | 4.5 | 0% | 68 of 1,813 | 868 |
| Finite sky alone | 5.0 | 2.6 | 0% | 39 of 1,201 | 5 |
| Blight alone (stopped at 4,800) | 3.6 | 5.1 | 0% | 44 of 1,767 | 760 |
| Sky and blight | 7.5 | 4.6 | 3% (17% at its height) | 212 of 935 | 27 |
| All of the rules, two seeds | 7.2 and 7.9 | 5.6 and 7.6 | 9% and 13% | 63 of 822, 118 of 1,055 | about 30 |

Neither of the first two works alone. The last two rows ran with slightly different settings from the shipped ones (sky 160 and blight 3 above, sky 250 and blight 4 below).

The first ten minutes are hard: life falls to a third or so of what it was as the sky empties, then fills again with other kinds. The world then holds about 900 to 1,100 beings instead of 1,500, and a tick costs about a third less.

## Faces

The rules above gave tails and eyes but few mouths, because food was worth the same to a body without one. Later the same day a mouth was made worth having (`soak`), showers went from 8 to 24, blooms and showers feed twice as much, and blight eased from 4 to 2.5. From a copy of the live world at about noon UTC on December 27:

| | With eyes and mouth | Can hunt others | Alive |
| --- | --- | --- | --- |
| Without `soak`, showers and blight as now (3,200 ticks) | 13% | 12% | 765 |
| As shipped, three seeds (4,800 ticks) | 46%, 43%, 42% | 11%, 9%, 4% | 701, 782, 784 |

These were taken at one moment. Longer runs (9,600 ticks) showed the share with a face swinging between about 10% and 35% as the world goes through its days and seasons, with or without small changes to the rules, so the table above caught a peak. Compare means over a whole run, not one reading.

## The empty land

Two hours after the change the live world had 2 beings with legs, and 57% of all uneaten food lay on dry land, where 1 to 3 beings could walk to it. Food is capped (`foodMax`), so what rots on land is taken from the sea: tripling the showers had made this worse. Swimmers do not grow legs in time to use it, because a leg is worth little until the body is ashore.

So land gets the rule the vents already had. Where a shower has fed the ground to the full and nothing that walks is near, `landfall` (4) small crawlers arise there (`crawlerGenome`): two-sided, one to three pairs of legs, eyes, a mouth, a skin that holds water, all else at random. Showers went from 24 to 12.

| 4,800 ticks from a copy of the live world | Walkers on land | Peoples (effective) | Alive at the end |
| --- | --- | --- | --- |
| Before (control) | 0 to 2 | 4.8 to 5.7 | 1,211 |
| `landfall` 4, 24 showers | 237 to 416 | 8.6 to 12.0 | 1,501 |
| `landfall` 4, 12 showers, two seeds | 176 to 268 | 7.1 to 8.8 | 1,493 and 1,495 |

They live on their own: of about 260 walkers at the end, 1 to 6 had arisen from the ground and the rest were born, 5 generations in at the median and up to 14.

Tried and left out, since neither beat the control: a mouth that needs an eye to feed well, and legs that grip the sea floor.

Food at distant seeps still goes uneaten.

## Grazing

Four hours after `landfall` shipped, walkers in the live world had fallen from 253 to 78, and 944 of its 1,502 beings were plants (538 of the 631 on land). A plant could only be eaten whole, and a mouth's strength (about 1.2) never came near a grown plant's defence (5.9 in the sea, 7.9 on land). The two did not even meet: no animal with a mouth lived within 160 units of a plant. The land holds 640 beings, so every plant that nothing eats is a place no animal can be born into.

- **Bites** (`graze`, 6): a mouth on a body that gets about bites leaves off the nearest plant it touches: energy a second, for a whole mouth. The plant loses it and lives if it can grow it back. Armour keeps most of it, and 0.7 of what is bitten does the grazer good. Hunger draws a grazer to the nearest leaves it can see.
- **A thin plant gives a thin mouthful**: the bite shrinks with what the plant has left, so a stripped plant is not worth the time.
- **Grazers arise** (`grazers`, 4): where six or more plants stand within 12 units and no animal lives within 40, small grazers arise: crawlers on land (`crawlerGenome`), in the water two-sided swimmers with a tail, fins, eyes and a mouth (`swimmerGenome`).

All runs are 7,200 ticks from the same copy of the live world (18:03 UTC, December 27). Means of 11 readings from tick 2,700 on; the lowest reading of plants in brackets.

| | Plants | Movers with a mouth | Walkers | Swimmers with eyes | Peoples (effective) |
| --- | --- | --- | --- | --- | --- |
| Before (control), seed 1 | 985 (690) | 267 | 140 | 123 | 8.2 |
| Before (control), seed 2 | 1,101 (858) | 200 | 108 | 140 | 7.1 |
| As shipped, seed 1 | 695 (479) | 598 | 190 | 372 | 10.4 |
| As shipped, seed 2 | 736 (436) | 458 | 196 | 241 | 10.2 |
| As shipped, seed 3 | 799 (499) | 502 | 183 | 246 | 10.9 |
| Seed 1 run on for 7,200 more | 566 (227) | 788 | 235 | 421 | 11.1 |

Cost: a world run on under these rules takes 8 to 17% more time a tick than the control, because more animals have eyes and look at more neighbours. The budget on the live world as it was passed at 67.9 ms of 75.

Plants and animals swing against each other, as they should. Watch the plants over days: the longest run had fewer than the shorter ones, and its lowest reading was near its end.

Tried and left out:

- The same bite however thin the plant: more animals still (walkers 250 to 353), but plants kept thinning, to about 45 of 1,500 after 13,600 ticks. Turned to the shipped rule, a world grazed that far stopped losing plants and slowly gained them.
- Stubble (a share of the plant no mouth can reach, 0.3 or 0.5): kept the plants, and most of the gain in walkers was lost.
