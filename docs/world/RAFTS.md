# Rafts: a bud that does not let go

Until now every birth made two separate lives. A raft is what happens when a newborn stays joined to its parent, and its own young stay joined to it. The cells are still whole beings, each with its own genome, energy and death. What is new is that selection can now act on the shape of the group.

The rules are in `server/src/sim/raft.ts`. The bonds are world state (`World.bonds`, the `bond` table); everything else about a raft is worked out from the bonds and from where the cells are.

## What a raft is

A **bond** joins two cells. It is written once when it is made and deleted when it breaks; nothing about it ever changes in between, so it costs almost nothing to store or send. Two cells still joined are a pair (a bud that has not let go yet). Three or more are a raft:

- a **chain** if no cell holds more than two bonds,
- a **ring** if such a chain has closed on itself,
- a **sheet** if any cell holds three bonds or more.

A raft holds at most 24 cells, and a cell at most 4 bonds.

## The genes

| Gene | Where | What it does |
| --- | --- | --- |
| `adhesion` | `behaviour` | The chance (0 to 1) that this cell's newborn stays bonded to it. The first cells have 0 to 0.2. |
| `bend` | `raft` | The turn a bud makes from the line of its parent's oldest bond. 0 is a straight chain. A steady turn curls the chain until its ends meet: 60° closes a ring of six, 45° a ring of eight. |
| `slots` | `raft` | How many bonds the cell may hold, 1 to 4. Two gives chains and rings. Three with a 60° bend tiles a honeycomb; four with 90° a square mat. |
| `tissue` | `raft` | How much the cell's place in the raft changes what its organs are worth (see below). |

`raft` is one small optional block on the genome. A genome saved before rafts decodes as adhesion 0, a straight chain, no tissue: exactly the cell it was.

## The rules, and why each is there

| Rule | What it does | Why |
| --- | --- | --- |
| A bud stays on | When a bonded or free parent divides, the newborn stays with chance `adhesion`. With a bond to spare the parent buds outward, at its `bend`, the same way round as the raft already curls. With none to spare it buds into one of its bonds: the newborn takes its place between the parent and a neighbour. | Without the second way a chain could only grow at its two ends. With it every cell of a raft can still have young. |
| Bonds hold | After every being has moved, each bond pulls its two cells back to one rest length apart (the sum of their radii, each as big as it has grown so far: a larva sits closer to its parent, see [GROWTH.md](GROWTH.md)), the lighter cell giving way more. A new bond starts at half length and grows over two seconds, so a bud swells out of its parent's side. The raft is also held, more gently, to the angles its genes describe. | A raft has to be a body, not a crowd. |
| A raft moves as one | What one cell gains in speed along a bond the other loses, so a raft goes where the sum of its members' pushes sends it. Cells of one raft also roam on one shared heading. | Otherwise their wanderings cancel and a raft sits still and starves where a free cell would have moved on. |
| Bonds tear, the dead let go | A bond stretched past twice its rest length in one tick tears. A cell that dies lets go of all its neighbours. The pieces carry on as rafts of their own. | Size has a limit set by how well the cells pull together, and a raft can lose a part without dying. |
| Shared energy | Energy flows across each bond from the fuller cell to the emptier, toward equal fullness, half the difference a second. | A cell in a poor spot is carried by one in a good spot. This is the first reason to stay joined: bonded cells starve about half as often. |
| A bond costs | 0.01 energy a second from each cell it joins. | Nothing is free. |
| Cover | Each bond covers a third of a cell: one bond leaves two thirds of it open, three or more leave none. A predator has to beat up to three times the defence to take a covered cell. | The second reason to stay joined, and a reason to spread sideways into a sheet. |
| Thrift | A covered cell leaks less: with no side open its upkeep is 30% lower, with one bond 10% lower. | Without this the runs kept adhesion below where plain drift would leave it: sharing and cover did not pay for what a raft gives up (its cells cannot each chase their own food, and they crowd one place). With it, rafts with more bonds per cell are the ones that pay, so selection acts on shape. |
| Crust | On land a cell dries by its open share only; a cell with no side open still loses a tenth. | A crust can live on a shore where a lone cell dries out. |
| Shade | Light-eaters in a raft are neighbours like any others and share the light as the climate rules say. Nothing was changed here. | The price of a meadow: a raft of light-eaters earns less each than the same cells spread apart. |
| Tissue | With the `tissue` gene a cell's armour counts for more at the rim and its stores and light organs for more at the heart (up to half as much again, and the same amount less the other way round). A lone cell is unchanged. | One genome, read differently by position: the seed of tissues. |

Position is never read inside `express()`. A body's phenotype is the same wherever it sits; the rules that use armour, stores and light multiply by its place at the moment they apply.

## What you see

Bonds are drawn as twisted cords of living tissue between the cells' cores, leaning toward the lineage's colour (`client/src/rafts.ts`, two draw calls for every bond in the world). A cord is flushed when its two cells are well fed and grey when they starve. Swellings travel along it from the fuller cell to the emptier, faster and larger the bigger the difference, so you can watch a meal spread through a raft. The left panel counts rafts and bonded cells; clicking a cell says which raft it is in, how many bonds it holds and how much of it faces the open. The chronicle records the firsts: the first bud that stayed, the first raft, ring and sheet, long chains, a raft torn in two, a raft living ashore.

## The dials

All in one object, `raftRules`, changed with `setRaftRules({ ... })` and shown in the console as `raft.*`:

`adhesion` (scales every cell's gene; 0 is the world before rafts), `rest`, `stiffness`, `passes`, `shape`, `tear`, `touch`, `share`, `bondCost`, `cover`, `guard`, `thrift`, `crust`, `tissue`, `maxRaft`.

## Measuring

`npm run variety` now also reports, each time it prints: how many rafts, the largest, the mean size, how many are chains, rings and sheets, how many pairs, the share of beings bonded, and the mean adhesion gene. `--raft adhesion=0` runs the same world with no bonds, for comparison.

```
cd server
npm run variety -- --ticks 24000 --seed 1
npm run variety -- --ticks 24000 --seed 1 --raft adhesion=0
```

### What the runs showed

Three new worlds, 24,000 ticks each (40 minutes of world time), with rafts and with `adhesion=0`. Numbers are means over the last third of each run; "largest" is the largest raft seen in that third.

| | No rafts (seeds 1, 2, 3) | Rafts (seeds 1, 2, 3) |
| --- | --- | --- |
| Beings alive | 277, 254, 491 | 380, 210, 352 |
| Effective number of colours | 4.1, 3.0, 3.8 | 4.5, 4.3, 4.7 |
| Effective number of guilds | 4.4, 5.2, 6.7 | 7.6, 5.0, 7.3 |
| Highest generation | 74, 85, 51 | 70, 60, 63 |
| Times life had to be restarted | 0, 0, 0 | 0, 0, 0 |
| Share of beings bonded | 0 | 45%, 39%, 35% |
| Rafts alive at once | 0 | 18, 9, 11 |
| Largest raft | 0 | 20, 8, 13 cells |
| Mean raft | 0 | 4.8, 3.9, 4.1 cells |
| Chains, rings, sheets (mean alive at once) | 0 | 15.5 / 0 / 2.8, 7.5 / 0 / 1.8, 7.8 / 0.5 / 2.3 |
| Mean adhesion gene | 0.26, 0.42, 0.39 (drifting, it does nothing) | 0.36, 0.21, 0.25 |

What happened in them:

- The first bud stays on within the first minute, because the first cells already have a little adhesion. Pairs and chains of three to five are there from then on in every seed.
- Rafts of eight cells and more, and sheets, come later: by about tick 12,000 (20 minutes) in seeds 1 and 3, and only near the end in seed 2.
- Rafts do not take over. Two of the worlds were run on to 40,000 ticks: the bonded share moved between 14% and 54% and never settled at either end. In the last third it averaged 48% and 36%, with 21 and 10 rafts alive, the largest 24 and 7 cells.
- Most rafts are chains. Sheets are the next most common once thrift pays for a third bond. Rings close now and then (the first within two minutes in seed 3) but few last: a ring needs the bend to match its length, and one death opens it into a chain.
- A raft lives until its cells die. A chain breaks in two wherever a cell dies, so big chains are brief; sheets hold together longer.
- Rafts go ashore. In seed 3, once the shore was settled, a third to nearly a half of the cells on land were bonded (84 of 189 at tick 12,000). Light-eaters in a crust still shade each other, which is what keeps crusts small.
- A tick costs about the same per being with rafts as without: 72 to 78 microseconds against 64 to 78, measured one run at a time on the same seed.

An earlier setting without thrift gave rafts too, but small ones (chains of three to five, a bonded share of 22% to 33%, almost no sheets), and the adhesion gene sat lower than in a world where it does nothing.

## Not done yet

- Rafts are flat. Buds are placed in the plane of the water or the ground; nothing curls up into a tube or a globe.
- A raft has no say as a whole. Each cell still senses and steers for itself; only the roaming heading is shared.
- A raft divides only by being torn. There is no gene for letting go on purpose, and a torn piece does not heal back.
- The tissue gene is there and inherited but no run has shown selection for it yet. It needs bodies whose armour or stores matter more than they do now.
- Light-eaters pay full shade for their raft-mates. A sheet that spaced its cells to the light would need a gene for bond length.
- The pieces of a raft are not counted as one life anywhere: the population caps count cells.
