# The Emergent bench

A page beside the game, at [`/bench.html`](../../client/bench.html), for looking at, changing and testing Emergents without a deploy and without waiting for the live world to evolve them. It runs entirely in the browser with the world's own rules (the client imports the sim core as `@sim`), and it never writes to the live world.

The plan has three rooms, built in this order. The design and the reasoning behind it are in the "Emergent bench" Claude Doc linked from the project notes.

1. **Body studio** (built): summon a genome, see it at every stage of growing up, read what the rules make of it, edit its body program, breed it by picking from a litter.
2. **Trial tanks** (built): small fenced scenarios run fast and side by side, with checks that double as tests.
3. **Behaviour lab and forked worlds** (after): step one being tick by tick and see what it senses, remembers, wants and spends; copy the live world and try a change on it.

## Body studio

| Part of the page | What it does |
| --- | --- |
| Summon | A bestiary body (`docs/world/bestiary.json`), a being from the live world by number (read through the database's anonymous SQL endpoint), a fresh first cell, twenty random generations from the body on the bench, or pasted JSON (a whole genome, or just a body program). |
| View | The four growth stages side by side, or one stage; day, night or deep sea; a wayfarer beside it for scale. Motion and Thinking drive the same shader as the game (tails and legs move; a lobe glows). Drag to orbit. |
| Full detail | The same genome as one continuous skin with scales, folds, veins, eyes, teeth and claws ([FLESH.md](FLESH.md)). |
| What the rules make of it | `express()` in words: reach, growth, swimming and walking power, buoyancy (sinks, floats, rises into the air), senses, food, armour, stores, mind. |
| Upkeep bill | `upkeepBill(ph)` from the sim, one bar per organ, against the light it could catch at best (alone, on open land, at noon). The bill adds up exactly to the upkeep the world charges (a test checks it). |
| Growing up | Parts, upkeep and stores at each stage. |
| Body program | The tree of parts and operators. Pick a node to change its shape, organ, size, direction, count, taper, bend, twist or axis. Chain, Pair and Ring wrap a node in an operator; Unwrap takes one away. Every change passes through `sanitize()`, the guard every genome meets, and the page says when the guard had to change something. |
| Litter | Twelve children made by the world's own `mutate()`. Pick one to carry on: breeding by hand. |
| Shelf | Bodies kept in this browser. |

**Bench links.** The address bar always holds a link to what is on the bench: the genome (deflated and base64url-encoded, about 1 KB for a 64-part body), the stage, the light and the litter's seed. Copy bench link copies it. Other forms: `#bestiary=Crawler`, `#being=1234`.

**From the game.** The being inspector has an "Open on the bench" button that opens the being's genome in a new tab. It packs the genome into the link, so it works offline too.

The code is in `client/src/bench/`: `main.ts` (the page), `stage.ts` (3D view and litter pictures, built with the game's own `buildBody`), `tree.ts` (editing a body program), `readout.ts` (the facts and the bill), `link.ts` (bench links).

## Trial tanks

A tank is a small fenced piece of the real terrain (32 by 32) with a cast of copies of one genome, food on a fixed plan, and nothing else alive. It steps the world's own `step()`; the only changes are dials: no genesis, no respawn (`climate.respawn = 0`, the one dial added for the bench), no vent food, blooms or showers, and at most 80 beings. Glass walls keep everything inside. The core is `server/src/bench/tank.ts`, shared by the page, the command line and the tests.

| Scenario | Arena | What it asks |
| --- | --- | --- |
| `open-water` | open sea, 14 deep | Can it find food drifting near the surface and keep its line going? |
| `deep-night` | the deep, 43 deep, from midnight | In the dark on the sea floor, can it find a little food? |
| `sunlit` | sunlit shallows, no food | Can it live on light alone? |
| `shore` | half water, half low land | Starting in the water, does it get onto dry land? |
| `walk` | flat lowland | Can it walk to food scattered on the ground? |
| `hill` | hillside | Starting at the foot, with food only near the top, can it climb? |
| `sky` | lowland, released 8 to 12 up | Does it stay aloft? |
| `cliff` | top of a 25-unit drop | With food only at the bottom, does it get down and live? |

Each scenario has checks, judged on the line (the cast and its young), because a parent that divides gives most of itself away: "its line holds: half as many alive at the end as at the start", "some stand on dry land", "most of the time, most are aloft".

**On the page.** Trial tanks (a room beside the studio) runs two tanks side by side with the same scenario and seed. Each has its own body (the studio's, the shelf's or a bestiary body) and its own dials (`organ.lobe=0`, `nightRest=1`; names from the console's climate and organ dials), so A against B is a fair comparison. Each tank runs in its own Web Worker at 1x to flat out, drawn with the game's body renderer, with a chart of the living (blue) and their energy (orange) and the checks at the end.

**From the command line.** `npm run bench` (in `server/`) lists the scenarios; `npm run bench -- walk --body Strider --seeds 5 --organ root=0` runs one, and `all` with no `--body` runs every bestiary body through every scenario. A whole scenario takes well under a second for most bodies. `--genome file.json` takes any genome; `--json` prints the reports.

What the bestiary showed on the first run (3 seeds): the light-eaters (Sunsail, Bell) fill every sunlit tank; the Dart and Needle keep a line going in open water; walkers make it ashore but struggle on the hill; nothing in the bestiary yet stays aloft, which is what the `sky` scenario is waiting for.

## Behaviour lab

The third room runs one tank in the page itself, tick by tick, and watches one being in it closely. Click any being to watch it.

| Panel | What it shows |
| --- | --- |
| In the tank | What it can see (a wire sphere of its sight), lines to everything it senses (food green, hunters red, prey amber, kin blue, scents, sounds, calls, lanterns), an arrow for each pull on it in the panel's colours and a white arrow for the way it chose to swim, pins for the places it remembers (plenty green, danger red, home gold, landmark violet; fainter as they fade) and a dashed line to its goal. |
| Watching | Age, depth or height, energy against its store, and its mind: how much lobe, how many places it can hold, the highest rung it may ask. |
| Senses | The percept its mind decided on this tick, in words. |
| Why it moves | The reflex heading pull by pull (`Decider.decide(..., why)`): food, scent of a vent, flee hunters, its goal, roaming, jitter and the rest, each with its strength. The pulls add up to the heading exactly (a test checks it). |
| Energy | Where every bit of its energy went this tick, per second (light, food, prey, roots, upkeep, moving, organs, drying, falls, what it gave kin, what spilled over a full store, and the rest: building and dividing), with the mean over the last ten seconds. The terms add up to the change exactly (a test checks it). |
| Mind | How well this place pays (ease), its goal and which mind chose it (with the mind's own words), the places it remembers and how vivid each is. |
| Thoughts | Every question it put to a mind outside the tick: the scene in words, the options with the rules' scores and Jev's probabilities, which option the rules, Jev and Haiku each chose, how long the answer took, and whether the being took it. |

**Time.** Play at a quarter speed to 20x, or step a tick, a second, or on to its next time of taking stock. Go back a tick, a second or ten seconds, or drag the time bar: the lab keeps a saved moment every second (`Tank.save()`/`load()`, a resumable random stream), and everything done to the world from outside (a mind's answer, a planted memory, a question asked by hand) is kept as an event at its tick, so going back and forward again replays the run exactly, answers included. Doing something new at an earlier moment starts a new branch from there.

**Real minds.** A being with a lobe asks when its rules are unsure, as in the world. The lab sends the watched being's question to the same Jev and Haiku the world uses: through the live database (table `musing`, reducers `muse` and `answer`), answered by `worker/thinker.mjs` under the bench's own daily caps (`BENCH_JEV_PER_DAY` 2000, `BENCH_THOUGHTS_PER_DAY` 150, at least `BENCH_THOUGHT_SECONDS_BETWEEN` 5 s apart), so testing never uses the world's allowance. Choose the ladder as the world climbs it (Jev, then Haiku when Jev is unsure), Jev only or Haiku only. With "Wait while it thinks" on, the lab pauses until the answer comes, so the being hears it at the tick it asked, as a fast mind would; off, the world runs on and the answer may come too late, as it can in the world.

**Setting up a test.** Mind adds a lobe to any body for the lab (small: asks Jev; large: asks Jev, then Haiku), so a bestiary body can be given a mind without editing it. Plant a memory (plenty, danger, home, landmark) by clicking the ground: a being that remembers a good place 20 units away and stands somewhere poor has a real choice to make. Ask now puts its question to the minds at once, whatever its rules think. Dials take `mind.` names as well (`mind.askEvery=20`, `mind.memory=0`).

**Forking the live world.** Type a live being's number and press Fork the live world (or press "Watch in the lab" in the game's being inspector): the lab copies the live world around it, 48 by 48 (smaller where it is crowded: 28 above 300 beings, 20 above 600), with every being there, their genomes and what they remember, the food, building pieces and sites, at the live world's own tick, so the same time of day and season. Nothing spawns outside the fence. The live world's food is always full and every meal there is replaced somewhere, so in a fork the food is kept at the level the live world had in that piece, each new mote laid where a live one lay. Bodies run as bred. The builder is `server/src/bench/fork.ts` (`forkFromRows`), the tank's `fork` option runs it.

The code: `client/src/bench/lab.ts` (the room), `client/src/bench/minds.ts` (the line to the minds); in the sim, `World.watch` and `TickTrace` (world.ts) and `Pulls` (decide.ts).

## Breeding pool

The fourth room breeds swimmers that move with their own muscles and learn how, two pools side by side. Each pool lives for something: speed, plenty of food, food far apart, or food and a hunter. The page plays the best swimmer's life in water it has never seen; **Another water** gives it a different one. It has its own physics, not the world's. See [MOVING.md](MOVING.md).

## Walking ground

The fifth room stands one body on uneven ground with real weight, joints and motors, and lets it learn to walk while you watch. Click the ground to send it somewhere, shove it, cut the power to a leg, tip it over, or take away its senses. It can also breed walkers on bumps, hills, steps, stones or boulders, and show the best of any generation. See [WALKING.md](WALKING.md).
