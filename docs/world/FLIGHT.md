# Flight: wings from flat parts, gliding, climbing on rising air, and hunting from the sky

Until now only a float bladder took a being into the air, and then the wind had it: it drifted where it was blown ([ORGANS.md](ORGANS.md), Float). This step lets a being fly. Its lift comes from air moving over flat parts it holds out. The wing model is the wayfarer's ([WAYFARER.md](WAYFARER.md)) and the air is the same (`airAt`: wind, ridge lift, thermals, warm columns over structures). A winged being glides, climbs on rising air, beats its wings to speed up or rise, stalls and falls when it is too slow, and lands on the ground or in the water. Nothing about where it flies is scripted. A being flies when its body can, and goes where its usual pulls send it.

The rules are in `server/src/sim/flight.ts`: the pure rules (`wingStep`), the `flightRules` dials, and `FlightTick`, which runs each flyer's turn once a tick. The wing strength is `wingOf` in genome.ts. The shared wing force is `wingPush` in wayfarer.ts, which the wayfarer's own `fly` now calls too. The hooks are small and sit in `step()` (world.ts) and in one new pull in decide.ts.

## A wing is a flat part held face up

There is no new organ. A wing is any flat plate a body holds with its face to the sky. That way wings come from body plans the world already has, and they look like wings where they are drawn.

| Part | Counts as wing |
| --- | --- |
| A light pad that is a disc | its full area (`size²`), times how face-up it is |
| A light pad of another shape | 0.6 of that (`PAD_WING`) |
| An armour plate (not a blade) | as a light pad |
| A leaf (a light pad that is a blade) | its full area, times how level it lies |
| Anything else: tails, fins, legs, eyes, the core | nothing |

A part on the midline counts half. A mirrored pair, or a ring, counts in full: a lone plate on one side pulls the body round. A lopsided body loses wing as it loses thrust (`trim`). The sum is `wing` in the phenotype. What matters in the air is **loading**, `wing / mass`. A wing under `least` (0.25 a unit of mass) does nothing. So a big body with one small pad is not a flyer, and nothing changes for the many bodies that have a few pads.

A pair of discs of size 1 turned up and out on a small body gives a loading of about 1.4 to 2. A sideways fin, or a disc held edge-on, gives almost nothing.

## The rules

- **Weight.** Gravity times the body's *heft*: the share of its weight its flesh still has once a part-filled float bladder has taken some off (`gas` on). A body a third gas or more floats outright and drifts as before. The share of it still in the water is held up by the water.
- **Lift and drag.** Lift is `WING_LIFT × lift × loading × speed² × cl`, square to the air flowing past it (its own speed less the air's, from `airAt`). `cl` is how hard the wing works: up to the wayfarer's steepest (1.1), normally its best glide (0.78, where lift costs least drag), more to climb and less to dive. Drag is the wayfarer's profile and induced drag for that `cl`, plus the body's own (`body`). The wing banks into a turn as the wayfarer's does. A fast flyer eases its wing so it does not loop: lift is held to 1.25 times its weight, more to climb or turn, never more than 3.5 times.
- **Its own steps.** A flyer's weight, lift and drag are applied in three short steps a tick. One step of 0.1 s made gliding look nearly free, because a too-coarse step hands a falling body energy it never had.
- **Speeds.** With the default `lift` 2, a winged body with a loading of 2 stalls below about 4.8 units a second, glides best at about 5.7, and sinks about 1.1 a second: a glide of about 5 forward for 1 down. A lighter loading, or a float bladder, flies slower. The Glider below (loading 1.4, 22% of its weight left) stalls at 2.7.
- **Stall.** Slower than its stall speed, the wing keeps half its lift (`stall`). The body falls nose first until it has the speed again.
- **Wing beats.** A flyer beats its wings when it is slower than 0.9 of its best glide, stalled, taking off, or wanting to climb. A beat pushes `4 × (beat × wing + tail × thrust) / mass` in the direction it wants to go. Tails help a little in the air. Beats cost `beatCost` energy a second per unit of push at full effort. Gliding costs only `wingCost` a second per unit of wing (`wingUpkeep`).
- **Rising air.** Ridge lift, thermals over land, and the warm column over a finished structure lift a glider as they lift the wayfarer. A flyer feels the nearest strong thermal (or warm column it is above) within `feel` units and is drawn to it (the `rising air` pull, `seek`, stronger the more it likes to climb).
- **Floaters with wings.** A floater still drifts, but with wings it can beat its way across the wind (and pays for it).
- **Taking off.** A winged body on the ground lifts off only when the air over its wings would hold it up, nose high: a fast run, a headwind, or both. One that walks off a cliff or is lifted on a ridge glides. A swimmer that leaps clear of the water (half of it out) is on its wings. In the water a wing does nothing.
- **Landing.** Coming down on the ground or into the water is a landing. A hard one hurts as any fall does (physics.ts). There is no special crash rule.
- **The off switch.** With `on` 0 no `FlightTick` is made, no being flies, wings do nothing, and `wingUpkeep` is 0. Floaters drift as before. The world steps exactly as it did before this step.

## Why fly, and what it costs

Flight has no reward of its own. It pays only through rules the world already had:

- **The air's light.** The open air has the strongest light, unshaded (organs.ts). A light-eater that glides or circles in a thermal eats well.
- **Out of reach.** Nothing that cannot fly reaches a being in the air.
- **Far food and the crossing.** A glider covers ground quickly and cheaply, and can cross between the sea and the land.
- **Prey from above.** A hunter that flies sees further (the air gives the same view a floater has) and comes down on prey.

The costs: drying 1.25 times as fast as on land (unless armoured), the cold above the snow line, wing beats, holding the wings out, and the flesh of the plates themselves. In the water, plates are only drag and upkeep.

## What you see

- **Banking.** A flyer is drawn rolled into its turns. Offline the world says how far it banks. Live, the turn is read from its heading, as for the wayfarer. Both are drawn gentler than the sim's bank, because a small body steeply rolled reads as tumbling.
- **Wings.** The flat parts that count as wings beat while a flyer is beating and lift a little while it glides (`uFly` in the body shader).
- **A shadow.** A soft dark patch on the ground or the water below anything in the air, spreading the higher it is. One draw for up to 256.
- **The inspector.** Under its organs, a winged being shows `wings 1.97 (1.42 a unit of mass, 22% of its weight in the air): stalls below 2.7, glides at 3.2` and what it is doing: **gliding**, **climbing on rising air**, **flying**, **stalled, falling** or **drifting**. A wing too small for its weight says so.
- **The census.** `In the air`: how many are drifting, gliding and flying.
- **The bench.** A `Wings` fact, and a bill row for holding the wings out in the air (`wingUpkeep`).
- **The chronicle.** The first glide (15 units without a beat), the first climb on rising air (5 units of height without a beat), the first flock that flies (6 or more on their own wings in one 16-unit patch), the first hunter from the air, and the first crossing from sea to land by air.

## The dials

All in `flightRules`, changed with `setFlightRules({ ... })`, shown in the console as `flight.*`, and given to the variety and invade tools as `--flight name=value`: `on`, `lift` (2), `least` (0.25), `body` (0.5), `beat` (0.25), `tail` (0.15), `beatCost` (0.6), `wingCost` (0.02), `gas` (1), `seek` (1), `feel` (40), `stall` (0.5).

## What is stored

Nothing new in the tables and nothing in the genome: a wing is read from the body plan. Each flyer's current flight and the counts the variety tool reads live in memory (`World.flight`) and start empty after a restart. Whether a body is flying is worked out every tick.

## Measuring

`npm run variety` prints a `flight` line in each report: beings in the air by state, the share of beings whose wings could carry them, mean wing and loading, the lineages with the most wing, and the tally (flights of a second or more, glides, climbs, crossings each way, kills from the air, the longest flight and the highest climb). The summary adds beings in the air (mean over the run and over its last third, and the most at once), air-ticks by state, and the tally. `scripts/invade.ts` does the same for newcomers. Two flyers are in the bestiary for it: **Glider** (a pair of up-turned light discs, a float bladder that takes most of its weight, a tail) and **Kite** (a pair of up-turned armour plates, a mouth, paired tail blades and legs: a dense hunter).

Small world (`--set seaBeings=320 --set landBeings=240 --set foodRate=24 --set foodMax=450 --set ventFood=70 --set seaMinerals=80 --set rain=260`), 15,000 ticks (25 minutes of world time), with flight and with `--flight on=0`. Shares and means are at the end of each run. Counts are over the whole run.

| | With flight (seeds 1, 2, 3) | Flight off (seeds 1, 2, 3) |
| --- | --- | --- |
| Beings alive | 317, 261, 324 | 328, 267, 420 |
| Colours | 2.4, 2.0, 2.3 | 2.8, 1.8, 4.2 |
| Hunters | 7%, 2%, 0.1% | 5%, 2%, 19% |
| Mean wing | 0.18, 0.01, 0.03 | 0.02, 0.01, 0.32 |
| Share whose wings could carry them | 28%, 1%, 18% | 4%, 1%, 34% |
| In the air at once, last third (most) | 0.6 (4), 0.05 (1), 1.4 (5) | |
| Flights, glides, climbs | 7, 2, 1 / 1, 0, 0 / 285, 44, 5 | |
| Longest flight, highest climb (units) | 155, 6.7 / 9.5, 0 / 145, 15 | |
| Crossings, kills from the air, flying flocks | 0, 0, 0 in every seed | |
| First glide, first climb (tick) | 10,627, 10,642 / none / 3,657, 5,661 | |

Seeded: the world saved at the end of seed 1 (with flight), run on for 6,000 more ticks with the default (full-size) dials, 20 newcomers put in the places of beings living there. Both worlds grew to about 2,000 beings.

| 6,000 ticks | With flight | Flight off |
| --- | --- | --- |
| 20 Gliders at sea: alive at the end | 756 | 869 |
| their mean wing (from 1.97) | **4.88** | 2.82 |
| their air-ticks: glide, climb, fly, stall | 125k, 111k, 107k, 17k | |
| 20 Kites on land: alive at the end | 0 (gone by t+600) | 31 |
| The world's tally (Gliders' run) | 1,785 flights, 680 glides, 266 climbs, 184 crossings sea to land and 84 back, 29 kills from the air, longest 511 units, highest 73 | |
| The world's tally (Kites' run, all from the natives) | 222 flights, 37 glides, 27 crossings land to sea, a flock that flies | |

So, honestly:

- **Gliding and climbing evolved on their own, rarely.** In two seeds out of three a lineage with face-up plates began to glide and climb on rising air within 25 minutes. Seed 3 got there by minute 6 and made 285 flights. But only a few beings are in the air at any moment: about one at a time, five at most. In seed 2 almost nothing has wings.
- **Selection for wings is clear once flyers exist.** In seed 1 mean wing was eight times higher with flight on (0.18 against 0.02). In the seeded run the Gliders' wings grew from 1.97 to 4.9 with flight on and drifted to 2.8 with it off: big wings are being chosen. Seed 3 went the other way (wing 0.03 with flight on against 0.32 off). Those were different worlds by then, and the off world's wings came from a large leafy lineage of pads that never flew.
- **Flying is dear.** The Gliders did not end up more numerous with flight on than off (756 against 869, both swinging by hundreds through the run). Their wings got bigger, but beats cost nearly twice a resting body's upkeep, and a third of their time aloft is spent beating. A dense flyer pays more: the Kites (stall speed 6) barely got off the ground in either run. Twenty newcomers on land are near extinction either way: they died out with flight on and in one of two other seeds with it off. Over 750 ticks their flights cost the twenty of them under 6 energy in all, so the dying is the noise of a tiny population, not the wings.
- **Everything on the list happened in a world where flyers were common.** Crossings both ways, kills from the air, flying flocks and climbs to 73 units all happened in the seeded worlds. None of them happened in the 25-minute runs from cold.

Cost, full-size world, 3,000 ticks, seed 1, main and this code side by side on an otherwise quiet machine: main 50.8 ms a tick (61.4 µs a being), with flight 51.2 ms (62.0 µs). Both worlds ended with the same 875 beings: nobody flew in the first 5 minutes from cold, so the worlds stayed identical, and the difference (under 1%) is the check every being now gets. A CPU profile of the seeded Gliders' world (2,500 ticks, about 2,000 beings, 20 to 50 of them in the air at a time) puts all of flight at about 1.1% of `step()`: 0.8% for flyers' turns (half of it in `airAt`), 0.2% for the flight logs and 0.1% for feeling rising air. There is no new loop over pairs: a flyer's turn is arithmetic and one `airAt` call, and a non-flyer pays one comparison of loading.

`AIR_CEILING` (230 above the sea) still fits. Floaters settle within 9 units of the surface, and the highest climb seen was 73 units. Rising air fades over the last 20 units under the ceiling, so a circling glider tops out there.

## Not done yet

- **Flapping as a body plan.** A wing beat is a force, not a motion of the parts. A body cannot evolve better strokes, only bigger plates.
- **Dense flyers.** The numbers allow a dense body with big plates and strong tails to take off from a run or a cliff, but none did. The Kite shows it is too dear to pay where it was tried.
- **Choosing to fly.** A being flies when its body can and its pulls take it fast enough or off an edge. There is no gene for taking to the air, or for staying aloft rather than landing.
- **Hunting from the air on purpose.** A flying hunter takes prey it comes down on, with its usual hunting pull. Nothing makes it dive.
- **Flyers in the live client.** The live client works out whether a being is gliding or flying from its height and speed, and its bank from its turn. The server's own flight state is not sent: that would need a column.
