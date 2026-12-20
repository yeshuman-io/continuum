# Petri dish prototype: design decisions

This prototype tests one idea: a world where beings start as simple cells and evolve themselves into surprising forms. It also fixes the three decisions that are hard to change later. Everything else is kept cheap and replaceable.

## Decision 1: the genome

A being is fully described by a small JSON document (`server/src/sim/genome.ts`). Everything measurable about it is derived from the genome, so evolution, whether random or directed, only ever edits this document.

```jsonc
{
  "v": 1,                       // format version
  "hue": 0.62,                  // heritable colour; drifts slowly, so similar colour = close kin
  "body": [                     // a tree of primitive parts; parts always come after their parent
    { "shape": "sphere", "role": "core",      "size": 0.9, "parent": -1, "dir": [0,0,0] },
    { "shape": "cone",   "role": "flagellum", "size": 0.5, "parent": 0,  "dir": [0,0,-1] },
    { "shape": "cube",   "role": "eye",       "size": 0.3, "parent": 0,  "dir": [0.4,0.2,0.9] }
  ],
  "behaviour": { "seek": 0.9, "flee": 0.3, "hunt": 0.1, "flock": 0.2, "wander": 0.3, "climb": 0.1, "splitAt": 0.7 },
  "cognition": { "tier": 0 },
  "mutationRate": 0.2,          // heritable, so evolvability itself evolves
  "lifespan": 2000              // ticks
}
```

- **Organs are parts.** A part's `role` decides what it does: `flagellum` gives thrust, `mouth` lets it eat other beings, `eye` gives sight range, `photo` harvests light, `armor` resists being eaten, `store` raises energy capacity. Senses come from organs rather than a separate list, so growing an eye is something evolution can discover.
- **Expression** (`express()`) turns the genome into a phenotype: mass, radius, thrust, sight, bite, armour, capacity and upkeep. Every part costs upkeep, so complexity has to pay for itself.
- **Mutation** (`mutate()`) jitters sizes, directions and behaviour weights. It can also add an organ, lose one, change a part's role or shape, or mirror a part to the other side, so bilateral symmetry can emerge.
- **Limits:** at most 12 parts, and sizes and weights are clamped. `sanitize()` enforces this for any genome from any source. That matters once an LLM proposes mutations ("directed evolution"): its output goes through the same guard.
- **Shared layout:** `layout()` places parts in body space. The simulation uses it for collision radius and the renderer uses it to build the mesh, so what you see is what the simulation uses. An Unreal client would do the same.

## Decision 2: the server owns the world

SpacetimeDB is the world. A scheduled reducer, `tick`, runs every 100 ms. It loads the world from the tables, calls `step()` from the pure simulation core and writes the changes back. Clients subscribe and render, and they can only ask for things through reducers (`reset`, `pause`, `intend`).

Tables (`server/src/schema.ts`):

| table | what | changes |
|---|---|---|
| `world` | clock, id counter, vent phase, milestones | every tick |
| `being` | position, velocity, energy, age | every tick |
| `genome` | the DNA, parent, generation | written once at birth |
| `food` | nutrient particles | inserted and deleted |
| `chronicle` | notable events in plain language | appended |
| `stat` | census every 5 s | appended |
| `intent` | instructions from higher cognition tiers | written by AI workers |
| `piece` | building pieces: free-form position, rotation, size | written once when laid, deleted when weathered |
| `site` | planned structures: a recipe, a place, progress | when a piece is paid for |
| `design` | plans beings work out on purpose: brief, answer, who answered | two or three times per design |

Splitting `genome` from `being` keeps per-tick traffic small, because the DNA is sent once and not 10 times a second.

The simulation core has no SpacetimeDB imports. That keeps it testable, lets the browser run it offline, and makes it portable. If the world later needs a different host, or a C++ port for Unreal, the rules are in one place.

## Decision 3: one "decide" interface for every cognition tier

`server/src/sim/decide.ts`:

```ts
interface Percept { tick; self: { energy, capacity, age, lifespan, depth, light }; food: SeenFood[]; beings: SeenBeing[] }
interface Intent  { thrust: [x,y,z]; reproduce: boolean; tier: CognitionTier; note?: string }
interface Decider { tier: CognitionTier; decide(p: Percept, g: Genome, rng): Intent }
```

- **Tier 0 (reflex)** runs inside the tick. It is a weighted sum of urges, and the weights are genes.
- **Tiers 1 to 3** (decision model such as Jev, LLM, reasoning model) are too slow to run inside a 100 ms tick. They run outside it: an AI worker reads the same Percept (all of it is derivable from the subscribed tables), decides, and calls the `intend` reducer with the same Intent shape and a time-to-live. The tick uses a fresh external intent when there is one and falls back to Tier 0 otherwise, so a slow or offline model never stalls the world.
- `DeciderRouter` picks a decider by tier and falls back down the ladder. This is where the second axis goes later: where a model runs (player client, self-hosted, paid API).
- `note` is free text for language tiers. It is the natural source for NPC speech and news.

In this prototype every genome is clamped to Tier 0 for moment-to-moment behaviour. The first use of higher tiers is design: a few beings work out building plans by rules or with a language model (see [BUILDING.md](BUILDING.md)). Unlocking higher tiers by body complexity ("minds grow with bodies") is the first planned extension.

## The ecology (why evolution happens)

- **Two energy sources.** Nutrients well up from three vents on the floor that slowly drift, and light is strongest at the surface. Only beings with `photo` organs use light, so there is a niche at the top and another at the bottom.
- **Predation.** A big enough mouth can eat a smaller, less armoured non-relative. Kin are recognised by colour.
- **Costs.** Upkeep grows with mass, part count, sight, thrust and bite. Moving costs extra.
- **Limits.** Lifespan, a population cap of 320 and food caps. If life almost dies out, new cells arise spontaneously.

In a typical headless run (`npm run evolve`), the first armour, mouths, eyes and light organs appear within the first few hundred ticks. Predation starts around tick 400 to 1,200, generations pass 50 within about 10,000 ticks, and mean body complexity rises from 2 parts to about 6 to 8. Populations of predators and light-eaters rise and fall against each other.

## Building

Beings lay free-form pieces that settle on the floor or on other pieces, so structures can grow out of many small acts. Each lineage has a heritable building style, and shelter against a structure makes a being harder to eat. Details, limits and the path toward complex architecture: [BUILDING.md](BUILDING.md).

## The chronicle

`world.ts` notices milestones, such as the first organ of each kind, the first predation, record body complexity, generation marks and near-extinctions, and writes them as plain sentences. This is a deliberately small seed for the NPC-published news feed. Later, beings with language tiers could write their own entries.

## Deferred on purpose

- Final engine. three.js is the prototype client. The server and rules carry over to Unreal through the SpacetimeDB Unreal SDK.
- Hosting and scale. The world is one module ticking ~300 beings at 10 Hz, at roughly 2 to 5 ms per tick in tests. Spatial sharding comes later.
- Art style, animation and meshing beyond primitives.
- Which models run at which tier.
- Access control. Anyone connected can `reset` or `pause`, which is fine for local use only.

## Suggested next steps

1. **Minds grow with bodies:** unlock Tier 1 when a genome passes a complexity threshold, and add a stub AI worker (Node) that subscribes, builds Percepts and calls `intend`.
2. **Directed evolution:** an "evolve" request where an LLM proposes a genome edit for a lineage, validated by `sanitize()` and recorded in the chronicle.
3. **Fossil record:** keep dead genomes (or a sample of them) so the client can show a family tree.
4. **Sexual reproduction / crossover** between kin, to speed up innovation.
5. **Environment events**, such as vent shutdowns and light cycles, to push evolution off plateaus.
