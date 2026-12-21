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
