# Learning to walk

A body with legs on real ground, which has to find out for itself how to walk. **It exists on the bench only** (the Walking ground room of `/bench.html#room=walk`). Nothing here touches the live world.

## The physics

`server/src/bench/walk.ts`, on [MuJoCo](https://github.com/google-deepmind/mujoco), a robotics engine, through its official browser build (`@mujoco/mujoco`, about 6 MB, loaded only when the room is opened). The engine is handed to `walk.ts` by its caller, so the simulation core does not depend on it.

`describe()` turns a grown body into the engine's own description. Every part has the weight the swimmers' parts have. A leg joins the body at a hip that turns two ways (fore and aft, up and down), and folds at each further segment. Every hinge has a motor whose strength is limited by the body's weight. Parts touch the ground but not one another, because genomes place parts inside each other. Shapes other than capsules touch the ground as spheres.

The ground is 48 m across: wide humps with rubble on them, up to the height asked for, level in the middle.

## A way of walking

14 numbers: a beat, how the legs take turns (across, and front to back), a reach, timing and held bend for the swing, the hip's lift and the knees, and how hard it steers. They are written for legs in general, so the same 14 can be tried in any body.

It has no sense of balance: it does not feel the ground. A small neural network that felt tilt and the load on each foot was tried. After 20,000 tries it fell as often as the plain rhythm on humps over a metre high (6 walks in 20 each), so it is not here.

## Practice

`Practice` uses the swimmers' `Learner`. Each round makes 12 tries on two new courses, on ground that gets rougher over the first 32 rounds. Where the tries are heading is then judged on four grounds it never practises on, and kept only if it beats the best so far. The score is speed made good toward the goal, less straying, effort and falling.

On the page a worker practises on its own copy of the physics at steps of 0.01 s and hands over each better walk. The body on show runs at 0.005 s. Three gaits from the first experiment were run again at 0.001 s and kept their speed.

## What was measured

- A physics step takes about 0.1 ms in Chromium. At 200 steps a second that is about 2% of a core for each body.
- 60 rounds (720 tries) of practice took 35 to 80 s on one core. On bumps up to half a metre the Trotter reached 2.4 and 3.6 m/s, the Crawler 2.5 and 2.7, the Strider 1.8 and 0.9 (two seeds each).
- One way of walking for many bodies: practised in 14 bodies, it walked 9 of them, and 2 of 6 it had never seen.

## Not here yet

Balance, steps and slopes, bodies that evolve on land, a walk handed from parent to child, water and land in one body.
