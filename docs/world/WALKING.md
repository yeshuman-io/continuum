# Learning to walk

A body with legs on real ground, which has to find out for itself how to walk. **It exists on the bench only** (the Walking ground room of `/bench.html#room=walk`). Nothing here touches the live world.

## The physics

`server/src/bench/walk.ts`, on [MuJoCo](https://github.com/google-deepmind/mujoco), a robotics engine, through its official browser build (`@mujoco/mujoco`, about 6 MB, loaded only when the room is opened). The engine is handed to `walk.ts` by its caller, so the simulation core does not depend on it.

`describe()` turns a grown body into the engine's own description. Every part has the weight the swimmers' parts have. A leg joins the body at a hip that turns two ways (fore and aft, up and down), and folds at each further segment. Every hinge has a motor whose strength is limited by the body's weight. Parts touch the ground but not one another, because genomes place parts inside each other. Shapes other than capsules touch the ground as spheres.

The ground is 48 m across, one height every quarter of a metre, and level in the middle. There are four kinds (`heights()`):

| Ground | What it is | Usual height |
| --- | --- | --- |
| Bumps | Wide humps with rubble on them | 0.4 m |
| Hills | Ridges in rings, 7 m from foot to top, so that every way out climbs (about 20 degrees at the usual height) | 2.5 m |
| Steps | Stairs in rings, 5 up and 5 down, 1.25 m deep. A rise takes a quarter of a metre, so it is steep rather than upright | 0.3 m each |
| Stones | Square stones up to 1.5 m wide thrown on level ground | 0.5 m |

## A way of walking

14 numbers: a beat, how the legs take turns (across, and front to back), a reach, timing and held bend for the swing, the hip's lift and the knees, and how hard it steers. They are written for legs in general, so the same 14 can be tried in any body.

It has no sense of balance: it does not feel the ground. A small neural network that felt tilt and the load on each foot was tried. After 20,000 tries it fell as often as the plain rhythm on humps over a metre high (6 walks in 20 each), so it is not here.

## Practice

`Practice` uses the swimmers' `Learner`. Each round makes 12 tries on two new courses, on ground that gets rougher over the first 32 rounds. Where the tries are heading is then judged on four grounds it never practises on, and kept only if it beats the best so far. The score is speed made good toward the goal, less straying, effort and falling.

On the page a worker practises on its own copy of the physics at steps of 0.01 s and hands over each better walk. The body on show runs at 0.005 s. Three gaits from the first experiment were run again at 0.001 s and kept their speed.

## A herd

`server/src/bench/herd.ts` breeds walkers the way the breeding pool breeds swimmers ([MOVING.md](MOVING.md)). Eight live from one generation to the next and have six young. A young has its parent's body with a few of the world's own mutations, starts from its parent's way of walking, and practises for 24 tries. Everyone is then judged on three grounds nobody has walked before, and stands on the mean of its days. Each part a body carries costs it 0.01 m/s.

In the room, **Breed walkers** breeds from the chosen body on the chosen ground in a worker, for 40 generations. The best walker of the generation the slider is on walks in front of you, on whatever ground is chosen now.

`npm run herd -- --land steps --gens 30 --seeds 1,2` (in `server/`) does the same without a page. `--scratch` makes every young learn from the first steps instead.

What came of 40 herds, five a kind, from the Trotter for 30 generations (about 4,000 tries each). Speeds are of each herd's last best walker in m/s, the mean of 12 walks of 4 s on ground it never saw:

| Bred on | Young start from their parent's walk | Young start from nothing | Falls (inheriting), in 60 walks |
| --- | --- | --- | --- |
| Bumps | 4.69 (3.28 to 5.42) | 2.32 (1.11 to 3.40) | 0 |
| Hills | 1.37 (1.15 to 1.64) | 0.75 (0.61 to 0.82) | 0 |
| Steps | 0.91 (0.56 to 1.44) | 0.76 (0.40 to 1.10) | 3 |
| Stones | 1.94 (1.16 to 3.32) | 1.21 (0.77 to 1.68) | 2 |

- **Handing the walk down helps.** It won in 17 of 20 pairs with the same seed and ground. On steps it was close to even (3 of 5).
- **Eight legs.** Four of the 20 inheriting herds doubled their legs, by repeating the trunk with its pair. They are four of the five fastest. No herd that learned from nothing did.
- **Steps grew long front legs** of three to six joints in 3 of 5 herds. **Hills** made two walkers with one pair of legs and a pair of tails.
- **Bumps are a good school.** Walkers bred on bumps were on average also the fastest on hills, steps and stones: they had simply become faster. Steps bred nothing that was better on steps than they were.
- Every winner was walked again at steps of 0.001 s. Speeds moved by at most 0.25 m/s, so none of them lives off an error in the physics.

Five herds a kind is few: trust the direction, not the second decimal.

## What was measured

- A physics step takes about 0.1 ms in Chromium. At 200 steps a second that is about 2% of a core for each body.
- 60 rounds (720 tries) of practice took 35 to 80 s on one core. On bumps up to half a metre the Trotter reached 2.4 and 3.6 m/s, the Crawler 2.5 and 2.7, the Strider 1.8 and 0.9 (two seeds each).
- One way of walking for many bodies: practised in 14 bodies, it walked 9 of them, and 2 of 6 it had never seen.

## Not here yet

Balance (nothing here feels the ground), a reason to walk other than speed, hunters on land, water and land in one body, and any of it in the live world.
