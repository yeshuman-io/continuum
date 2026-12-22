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

## Reasons to swim

`server/src/bench/life.ts`. A pool can live for something other than speed. A life is 14 seconds, starts with 10 energy, and pays the body's upkeep (the world's own price) and its muscles' work. Reflexes choose the direction (the nearest food it can see, away from a hunter it notices, otherwise a slow wandering line); the learned stroke has to get it there. Two more learned numbers say how hard it swims when searching and when going for food.

| Life | What is in the water |
| --- | --- |
| `speed` | nothing: the test above |
| `grazing` | 40 morsels of 4 energy, close together |
| `sparse` | 10 morsels of 14, at least 6 apart |
| `hunted` | as `grazing`, and a hunter that sprints 4 s, rests 3 s, and takes 5 energy a bite, less armour |

Sight, hearing, armour, upkeep and how far a body reaches come from `express()`, as in the world. The hunter is a script, not a bred body. Everything happens on the flat.

The score is the energy gained a second, less a penalty for dying early, plus a little for getting near a first meal (or no stroke that has yet to eat could be told from another).

**Pools learn the test by heart.** With three fixed courses, winners scored 0.87 on them and -0.27 in other waters, and were blind. So the waters are new every generation, a young is judged in waters it did not practise in, and everybody is judged again each generation and stands on the mean. The numbers below are from waters no pool ever swam in.

### What they bred

Six pools a life from Dart (which starts with a pair of eyes), 40 generations, `inherit`. Mean score of the winners in each kind of water:

| Bred for | in `grazing` | in `sparse` | in `hunted` | eyes in a pair or row | armoured |
| --- | --- | --- | --- | --- | --- |
| `grazing` | 1.14 | 0.98 | 0.62 | 2 of 6 | 3 of 6 |
| `sparse` | 0.65 | 0.93 | -0.03 | 5 of 6 | 1 of 6 |
| `hunted` | 1.06 | 0.28 | 0.84 | 3 of 6 | 4 of 6 |

- **What they live for shapes them.** Food far apart keeps the eyes, and those bodies do badly under a hunter. Hunted ones are bigger and plated, and four of the six lose energy where food is far apart. `grazing` bodies are the all-rounders, and no worse than the specialists in `sparse`.
- **Hunted bodies take the bites.** Under the same hunter they are bitten more often than `grazing` bodies (0.8 times a life against 0.5), and win by eating more and by armour. Getting away is not what was bred.
- **Senses are hard to find from nothing.** From Mote (four pools a life) only 1 of 12 grew eyes, though sight is worth a great deal: a `sparse` winner scored 0.60 seeing 12 away and -0.29 seeing 2.5. The others ate what they bumped into.
- Six pools a kind is few. Treat a difference of 0.2 as noise.
- With steps eight times finer the 11 winners checked moved by less than 0.1.

The page opens on seed 5, `sparse` beside `hunted`, because the difference is plain to see there. Seed 2 ends blind in `sparse`.

`npm run pool -- --body Dart --gens 40 --life hunted` breeds one and tries it in all three waters.

## Not here yet

Hunters that are bred too, currents, depth and flying. Walking has its own physics and its own page: [WALKING.md](WALKING.md). A larva's muscles are not schooled as it grows.
