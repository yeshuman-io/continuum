# The Emergent bench

A page beside the game, at [`/bench.html`](../../client/bench.html), for looking at, changing and testing Emergents without a deploy and without waiting for the live world to evolve them. It runs entirely in the browser with the world's own rules (the client imports the sim core as `@sim`), and it never writes to the live world.

The plan has three rooms, built in this order. The design and the reasoning behind it are in the "Emergent bench" Claude Doc linked from the project notes.

1. **Body studio** (built): summon a genome, see it at every stage of growing up, read what the rules make of it, edit its body program, breed it by picking from a litter.
2. **Trial tanks** (next): small fenced scenarios run fast and side by side, with checks that double as tests.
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
