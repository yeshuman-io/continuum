# Learning to move

In the live world a being is told how it moves: its speed is `thrust / mass`, worked out from the area of its tails, and the wave of a tail is only drawn. This is the other way: a body with muscles in water that pushes back, which has to find out for itself how to swim. **It exists on the bench only** (the Breeding pool room of `/bench.html`, and `npm run pool`). Nothing here touches the live world.

## The water

`server/src/bench/swim.ts`. Every tail and leg part is a hinge; a tail or leg on its own is a whip of three hinged pieces. A stroke is a rhythm: one beat for the body, and six numbers for each muscle group (reach, timing, lag down the chain, left against right, a held bend, a steering bend). The copies a pair or a ring makes of one gene are one group, so a stroke stays small and can be handed down. Each part drags on the water, more across its length than along it. Momentum is conserved, so any travel comes from pushing water.

A body is asked to swim straight ahead, and a fifth of a turn to either side, for six seconds each. Its score is its speed toward where it was asked to go, less 0.02 for each unit of work its muscles did per unit of mass.

**Evolution finds errors in the water.** The first version took thirty steps a second and worked out each push at the end of a step. Pools bred bodies that whirled, swimming at 1.7 units a second on the rounding error (0.5 with finer steps). The step is now worked out at its middle: the winners of eight pools score within 11% of what they do with sixteen times finer steps. After any change to the water, breed a few pools and check their winners again at `DT / 16`.

## Practice

`Learner` is a small evolution strategy (separable CMA-ES): it holds a best guess at the stroke and how unsure it is of each number, tries twelve variations, and moves toward the ones that went best. No neural network and no model outside the page.

## The breeding pool

`server/src/bench/pool.ts`. A pool keeps 12 swimmers. Each generation has 8 young; a young's body is its parent's with the world's own mutations, it practises (24 tries), and the best 12 of old and young live on. Each part costs 0.002 of score, and a body of more than 48 parts is not raised. What a young starts its practice from is the pool's schooling:

| Schooling | A young starts from |
| --- | --- |
| `inherit` | the stroke its parent ended with |
| `scratch` | flailing |
| `told` | one fixed stroke for everybody, never practised |

**On the page** two pools breed side by side from the same body and seed. The slider goes back to the best swimmer of any generation; the grey swimmer is the body the pool began with. Open in the studio carries the body over (its stroke stays behind: the studio draws the world's own wave).

**From the command line:** `npm run pool -- --body Mote --gens 40 --seeds 1,2,3 --schooling inherit`. `able` is what the winning body can do after a long schooling of its own.

## What the pools showed

Six pools of each kind, bred from the first cell (Mote). Mean speed of the best, in units a second after effort:

| Schooling | generation 10 | generation 40 | parts at 40 | strokes tried |
| --- | --- | --- | --- | --- |
| `inherit` | 0.78 | 1.31 | 5.7 | 7,300 |
| `scratch` | 0.39 | 0.82 | 5.5 | 7,350 |
| `told` | 0.15 | 0.72 | 9.5 | 300 |
| `told`, 900 generations | | 1.82 (at 900) | 13.5 | 7,100 |

- **Learning changes which bodies evolve.** Learners stay simple: a core and one good tail, used well. Bodies that are told how grow more and longer tails to suit the stroke they are given.
- **Inheriting the stroke matters more than practising.** Practice from nothing did little better than no practice at all by generation 40.
- **Learning saves generations, not effort.** Given as many tries as the learners had, spent on 900 generations of bodies, the pools that are told how end up faster. Learning is worth it where births are scarce, as in the world.
- Six pools a kind is few, and they vary a lot (`inherit` ended between 0.88 and 1.67).

## Not here yet

Reasons to move other than speed (food, hunters), currents, walking and flying. A larva's muscles are not schooled as it grows.
