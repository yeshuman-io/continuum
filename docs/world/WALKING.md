# Learning to walk

A body with legs on real ground, which has to find out for itself how to walk. **It exists on the bench only** (the Walking ground room of `/bench.html#room=walk`). Nothing here touches the live world.

## The physics

`server/src/bench/walk.ts`, on [MuJoCo](https://github.com/google-deepmind/mujoco), a robotics engine, through its official browser build (`@mujoco/mujoco`, about 6 MB, loaded only when the room is opened). The engine is handed to `walk.ts` by its caller, so the simulation core does not depend on it.

`describe()` turns a grown body into the engine's own description. Every part has the weight the swimmers' parts have. A leg joins the body at a hip that turns two ways (fore and aft, up and down), and folds at each further segment. A leg that points steeply down swings from the hip like a pendulum, and its knees fold fore and aft, so a body can also stand on legs under it (the Stander). Every hinge has a motor whose strength is limited by the body's weight. Parts touch the ground but not one another, because genomes place parts inside each other. Shapes other than capsules touch the ground as spheres.

The ground is 48 m across, one height every quarter of a metre, and level in the middle. There are five kinds (`heights()`):

| Ground | What it is | Usual height |
| --- | --- | --- |
| Bumps | Wide humps with rubble on them | 0.4 m |
| Hills | Ridges in rings, 7 m from foot to top, so that every way out climbs (about 20 degrees at the usual height) | 2.5 m |
| Steps | Stairs in rings, 5 up and 5 down, 1.25 m deep. A rise takes a quarter of a metre, so it is steep rather than upright | 0.3 m each |
| Stones | Square stones up to 1.5 m wide thrown on level ground | 0.5 m |
| Boulders | Blocks 1.5 to 3 m wide on level ground, too high to climb, their middles at least 6 m apart | 2.5 m |

## A way of walking

14 numbers: a beat, how the legs take turns (across, and front to back), a reach, timing and held bend for the swing, the hip's lift and the knees, and how hard it steers. They are written for legs in general, so the same 14 can be tried in any body.

## Touch and balance

The last segment of each leg feels the weight on it, and the body feels how far and how fast it tilts. Nine more numbers (`REFLEXES`) say what it does about that, on top of the rhythm: the hip and knee of a corner that sinks push back, a leg steps out when the body is pushed sideways, the load on a foot holds back or hurries that leg's turn, and a leg answers when it strikes something in its swing or finds no ground. All nought is a body that feels nothing.

What the load does to a leg's turn fades in 1.5 s. Until December 23, 2026 it did not, and the legs drifted out of step: one Stander walked at 2.9 m/s in its first half-minute and 0.5 in its fourth. The tables here were measured before that, on walks too short for it to matter much: four walkers tried both ways over 9 s differed by at most 0.1 m/s.

Learning these together with the walk did worse than the walk alone. So a body practises its walk for 50 rounds first, and then its reflexes for the rest (`refine()`), being knocked sideways at up to 2 m/s twice in every walk.

What they are worth, in 36 matched tests (Trotter, Stander and an eight-legged body bred on bumps; bumps of 1 m, steps of 0.3 m, stones of 0.5 m; four seeds). Each learned one walk for 50 rounds, then practised 40 rounds more, either at the walk alone or with reflexes. 24 walks each on ground it never saw. The walk alone was tried with the same small variations too, so this is not the effect of a gentler search:

| | Walk alone | With reflexes | Better with, of 36 |
| --- | --- | --- | --- |
| Knocked as in practice | 2.55 m/s, 38 falls in 864 | 2.79 m/s, 29 falls | 26 |
| Knocked at up to 4.5 m/s | 2.46 m/s, 148 falls | 2.61 m/s, 109 falls | 23 |
| On bumps of 1.2 m, no knocks | 2.78 m/s, 60 falls | 3.09 m/s, 74 falls | 30 |
| On steps of 0.35 m, no knocks | 1.47 m/s, 96 falls | 1.67 m/s, 68 falls | 21 |
| One leg dead | 1.22 m/s, 79 falls | 1.19 m/s, 114 falls | 19 |

So they help a little nearly everywhere, and do not help a body that has lost a leg. A small neural network fed the same senses was tried before this, and after 20,000 tries fell as often as the plain rhythm.

In the room, a leg glows with the weight its foot feels, and **Numb it** takes away touch, balance and sight and leaves the rhythm.

## Seeing the ground ahead

A body looks along nine ways, up to 1.6 rad either side of where it is going, and takes the one that asks the least of it. Three numbers (`SIGHTS`) say how high a rise it takes for a wall, how far ahead it looks, and how little it minds going round. They are practised with the reflexes. A body that sees can also turn where it stands, its inner legs stepping back. Every body has this on the bench, with eyes or without.

Seeing the height of the ground ahead of each foot was tried first, on bumps, steps and stones. No setting of it moved the score by more than chance, so it is not here. What sight is for is the thing that has to be gone round, so there is now a ground with boulders.

In 12 matched pairs (Trotter, Stander and the eight-legged body, four seeds), each learned to walk and to balance on bumps and then practised 35 rounds on boulders, one able to see and one not:

| | Blind | Sees | Better seeing, of 12 |
| --- | --- | --- | --- |
| Boulders, 9 s walks | 0.81 m/s, 48 falls in 360 | 1.32 m/s, 28 falls | 9 |
| Boulders, 10 s walks on other ground | 0.72 m/s, 45 falls in 240 | 1.26 m/s, 27 falls | 11 |

Sent from mark to mark among boulders for 4 minutes, as in the room, six bodies reached 81 marks between them, and 9 with their sight switched off. One of the six (a Stander) reached none: its practice had come to little.

## Getting up

19 numbers (`RISE_GENES`) drive the legs of the side it lies on and those of the other side, each to its own beat, reach and held bend. `RisePractice` drops the body from nearly on its feet at first, and from its back by the end, and gives up a line that comes to nothing. Up means upright for 0.4 s within 4 s, and then a second of standing without falling again. (Judged on being upright alone, a Stander learned it in a few rounds, and toppled again 18 times in 20.)

After 150 rounds of 12 tries, each body fell 20 times on ground it had never fallen on:

| Body, four seeds each | Got up, of 20 | All together |
| --- | --- | --- |
| Stander (legs under it) | 9, 11, 20, 18 | 58 of 80, in about a second |
| Eight-legged body | 15, 6, 17, 8 | 46 of 80, in one to three seconds |
| Trotter (legs out to the sides) | 0, 0, 0, 1 | 1 of 80 |

So whether a line learns it depends a good deal on luck, and a low wide body hardly can. In the room a body that has learned it gets up by itself, trying again if it topples, and **Tip it over** drops it on its back. One that cannot is set on its feet after a while.

## Practice

`Practice` uses the swimmers' `Learner`. Each round makes 12 tries on two new courses, on ground that gets rougher over the first 32 rounds. Where the tries are heading is then judged on four grounds it never practises on, and kept only if it beats the best so far. The score is speed made good toward the goal, less straying, effort and falling.

On the page a worker practises on its own copy of the physics at steps of 0.01 s and hands over each better walk. The body on show runs at 0.005 s. Three gaits from the first experiment were run again at 0.001 s and kept their speed.

## A herd

`server/src/bench/herd.ts` breeds walkers the way the breeding pool breeds swimmers ([MOVING.md](MOVING.md)). Eight live from one generation to the next and have six young. A young has its parent's body with a few of the world's own mutations, starts from its parent's way of walking, and practises for 24 tries. Everyone is then judged on three grounds nobody has walked before, and stands on the mean of its days. Each part a body carries costs it 0.01 m/s.

In the room, **Breed walkers** breeds from the chosen body on the chosen ground in a worker, for 40 generations. The best walker of the generation the slider is on walks in front of you, on whatever ground is chosen now.

`npm run herd -- --land steps --gens 30 --seeds 1,2` (in `server/`) does the same without a page. `--scratch` makes every young learn from the first steps instead.

What came of 40 herds, five a kind, from the Trotter for 30 generations (about 4,000 tries each). Speeds are of each herd's last best walker in m/s, the mean of 12 walks of 4 s on ground it never saw:

| Bred on | Young start from their parent's walk | Young start from nothing |
| --- | --- | --- |
| Bumps | 3.59 (3.04 to 4.17) | 2.57 (2.07 to 3.24) |
| Hills | 1.56 (0.98 to 2.02) | 0.99 (0.78 to 1.16) |
| Steps | 1.55 (0.72 to 4.57) | 0.74 (0.55 to 1.16) |
| Stones | 1.69 (1.22 to 2.04) | 1.14 (0.83 to 2.02) |

- **Handing the walk down helps.** It won in 17 of 20 pairs with the same seed and ground. A first set of 40, before legs under the body swung as they do now, gave 17 of 20 as well.
- **More legs come up often, and sometimes pay.** On steps one herd repeated its trunk into ten legs and walked at 4.57, where the other four made 0.72 to 0.88. In the first set four herds grew eight legs and were four of the five fastest. But four herds that learned from nothing grew eight or ten here too, and only one of those did well.
- **Steps are the hardest** for a body that keeps four legs.
- **Reflexes did not pay in breeding.** 20 more herds whose young also practised and handed on reflexes (`--feel`) made 3.54, 1.73, 1.23 and 1.79, better in 12 of 20. 24 tries are few for so many numbers. So a herd breeds without them.

Five herds a kind is few, and two sets of the same experiment differed by up to 1 m/s: trust the direction, not the numbers.

## What was measured

- A physics step takes about 0.1 ms in Chromium. At 200 steps a second that is about 2% of a core for each body.
- 60 rounds (720 tries) of practice took 35 to 80 s on one core. On bumps up to half a metre the Trotter reached 2.4 and 3.6 m/s, the Crawler 2.5 and 2.7, the Strider 1.8 and 0.9 (two seeds each).
- One way of walking for many bodies: practised in 14 bodies, it walked 9 of them, and 2 of 6 it had never seen.

## Not here yet

Choosing where each foot goes, a low wide body that can right itself, sight that depends on having eyes, herds that hand on sight or getting up, a reason to walk other than speed, hunters on land, water and land in one body, and any of it in the live world.
