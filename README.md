# Continuum

Continuum is a living-universe game idea: a world that builds itself, where beings emerge, evolve and leave their own history. This repository holds two early prototypes that explore different parts of it.

| Prototype | What it explores | Code | Docs |
|-----------|------------------|------|------|
| [Petri dish](#petri-dish-prototype) | "Digital genesis": simple cells that live, eat, divide with mutation and die, in a server-authoritative SpacetimeDB world with a three.js client | `server/`, `client/`, `deploy/` (npm) | [docs/petri-dish/](docs/petri-dish/DESIGN.md) |
| [Rolling cube](#rolling-cube-prototype) | Grid-constrained rolling cube with authored locomotion, in React Three Fiber | `web/` (pnpm) | [docs/rolling-cube/](docs/rolling-cube/00-overview.md) |

The two prototypes are independent. The root `package.json` scripts belong to the petri dish.

## Petri dish prototype

The first prototype of Continuum's "digital genesis": a 3D dish where simple cells live, eat, divide with mutation and die, so evolution happens where you can watch it. Bodies, senses and behaviour are all encoded in a small, editable genome, and new organs, predators and light-eaters appear on their own.

- **server/**: a SpacetimeDB module in TypeScript. It owns the world and ticks it 10 times a second. The simulation rules live in `server/src/sim/`, which is plain TypeScript with no dependencies.
- **client/**: a three.js browser client. It subscribes to the world and only renders it. If no SpacetimeDB server is reachable, it runs the same `sim/` code in the tab instead (offline mode).

- **worker/**: an optional Node service for the minds outside the tick. It lets a few beings design building plans with Claude ([docs/petri-dish/BUILDING.md](docs/petri-dish/BUILDING.md)), and answers beings that are unsure what to do next with a decision model and, now and then, Claude ([docs/world/MINDS.md](docs/world/MINDS.md)), now and then puts a speaker's words better with Claude ([docs/world/VOICES.md](docs/world/VOICES.md)), now and then helps a parent design its young ([docs/world/SHAPING.md](docs/world/SHAPING.md)), and now and then judges a petition to the higher system ([docs/world/PETITIONS.md](docs/world/PETITIONS.md)). Without it beings work all of these out by rules.

Design decisions and next steps are in [docs/petri-dish/DESIGN.md](docs/petri-dish/DESIGN.md).

The dish has since grown into a first world: a sea with land and mountains around it, where life can come ashore. See [docs/world/DESIGN.md](docs/world/DESIGN.md). The world changes: day and night, seasons, vents that die and reopen, and light that has to be shared, so there is more than one way to live in it. See [docs/world/CLIMATE.md](docs/world/CLIMATE.md). There are things to find away from the vents, and an urge to go looking that is carried in the genes: see [docs/world/ROAMING.md](docs/world/ROAMING.md). Life spreads out: a young one needs room where it comes to rest, some young are carried far on the wind or the current, and there are seeps in the outer waters: see [docs/world/SPREAD.md](docs/world/SPREAD.md). Bodies are drawn so that each organ and how well fed a being is can be read at a glance: see [docs/world/BODIES.md](docs/world/BODIES.md). A genome now says how a body grows (repeat, mirror, ring, branch) and a being grows up from a larva: see [docs/world/GROWTH.md](docs/world/GROWTH.md). Beings that grow a lobe remember a few places and decide where to go: see [docs/world/MINDS.md](docs/world/MINDS.md). You are in it too, as a wayfarer: a body of light that walks, swims and glides, and can feed, call and build alongside the beings. See [docs/world/WAYFARER.md](docs/world/WAYFARER.md). A newborn can stay joined to its parent: chains, rings and sheets of bonded cells that share what they eat. See [docs/world/RAFTS.md](docs/world/RAFTS.md). Seven more organs (lantern, ear, voice, grip, float, root, lobe) open new ways to live, rooted plants and floaters in the air among them, and a mind is now grown from a lobe: see [docs/world/ORGANS.md](docs/world/ORGANS.md). Beings can now have young with a mate as well as by dividing: the young is built from both parents, a cross between two colours makes a third, and beings choose their mates by a pattern worn on the body: see [docs/world/MATES.md](docs/world/MATES.md). Calls now carry a heritable song that kin can learn to trust over colour, lineages sing at dusk in their own rhythm, beings remember who fed them and who ate their kin, and a very few speak: their words go into the chronicle. See [docs/world/VOICES.md](docs/world/VOICES.md). Beings whose flat parts face the sky can now fly on the wayfarer's wing model: they glide, climb on thermals and ridge lift, beat their wings at a price, and can cross between sea and land or come down on prey. See [docs/world/FLIGHT.md](docs/world/FLIGHT.md). A lineage can now take a hand in its own bodies: one genome can grow several bodies of one colour (castes), a parent with a lobe now and then designs its young toward what its own life lacked (about one birth in a hundred, a dial), and a grown being can graft a part on or off in its life, or take an organ from the dead, each at a price in energy. See [docs/world/SHAPING.md](docs/world/SHAPING.md). A people can now petition the higher system, at a finished structure of theirs, for what its genome cannot say. The higher system is neutral and answers by rules no being can see. A grant adds a new kind of organ, from a small grammar of effects, that any lineage may come to grow, and the petitioner's next young is its first bearer. Asks beyond the grammar are queued for new code. See [docs/world/PETITIONS.md](docs/world/PETITIONS.md). Last, a people can make a Made: a structure that walks, planned by one of them in their own architecture (stilt-legged striders of stacked drums for a column people, low block haulers, walking domes), raised at a site piece by piece like a monument, powered by panels that bask or a furnace fed at the vents, and steered by reflex weights copied from a living genome. Haulers bring loose pieces to their people's rising structures, wardens drive off hunters, arks carry young to new ground, and a Made with energy to spare copies its own plan with errors, so the Made can outlive their makers. See [docs/world/MADE.md](docs/world/MADE.md).

![](docs/petri-dish/screenshot.jpg)

### Quick look (no SpacetimeDB needed)

Requires Node.js 22 or later.

```bash
npm run setup          # installs server/ and client/ dependencies
npm run dev            # opens the client on http://localhost:5173
```

When no server is running, the client says "Offline: simulated in this tab" and runs the world locally. Set Speed to 16× to watch evolution happen faster. Click any being to see its genome.

### Full setup: server-authoritative world in SpacetimeDB

1. **Install the SpacetimeDB CLI.** It's free and runs locally. A cloud account is not required. See https://spacetimedb.com/install
   - macOS / Linux: `curl -sSf https://install.spacetimedb.com | sh`
   - Windows (PowerShell): `iwr https://windows.install.spacetimedb.com -useb | iex`
2. **Start a local server** in its own terminal. It listens on `localhost:3000`:
   ```bash
   spacetime start
   ```
3. **Publish the module** as a database called `continuum`:
   ```bash
   npm run publish:local
   ```
   This builds `server/` and publishes it. `--delete-data=on-conflict` wipes the dish when the table layout changes.
4. **Run the client**:
   ```bash
   npm run dev
   ```
   The badge should now read "Live: SpacetimeDB continuum @ localhost:3000". Open a second browser window and both show the same world, because the server owns it.

Useful commands:

```bash
spacetime logs --server local continuum                  # module logs
spacetime sql --server local continuum "SELECT * FROM chronicle"
spacetime call --server local continuum pause true      # or false
spacetime call --server local continuum reset
```

Client URL options: `?mode=local` forces offline mode, `?seed=5` sets the offline world's seed, and `?server=ws://host:3000&db=continuum` points the client at another server.

### Tests and headless runs

```bash
npm test                   # genome, evolution, module and bindings tests
npm run evolve -- 20000 3  # run 20,000 ticks with seed 3 and print the chronicle and a census
```

The module tests run the real module against SpacetimeDB's portable datastore, so they don't need a server.

### Client bindings

`client/src/module_bindings/` is written by hand in the shape that `spacetime generate` outputs, so the client builds before the CLI is installed. `server/test/bindings.test.ts` checks that it matches the module's tables column by column. When you have the CLI, you can switch to generated bindings with `npm --prefix server run generate`. If you do, update or delete that test.

### Layout

```
server/src/sim/genome.ts   genome format, mutation, expression (genome -> phenotype)
server/src/sim/decide.ts   Percept -> Decider -> Intent, Tier 0 reflexes, tier router
server/src/sim/world.ts    the dish: environment, tick, predation, chronicle milestones
server/src/schema.ts       SpacetimeDB tables
server/src/dish.ts         load world from tables -> step -> write back
server/src/index.ts        reducers: init, tick (scheduled), reset, pause, intend
client/src/render.ts       three.js scene; builds bodies from genomes
client/src/look/          the look: dials, light, air, film (docs/world/LOOK.md)
client/src/sound/         the sound: voices, wind and sea, the score (docs/world/SOUND.md)
client/src/live.ts         SpacetimeDB subscription source
client/src/local.ts        offline source (same sim, in the tab)
client/src/hud.ts          stats, chart, chronicle, genome inspector
```

### Deploy

The dish runs on Railway as two services, both built from the repository root:

- `deploy/spacetimedb/Dockerfile`: SpacetimeDB with the module baked in. It publishes the module on every start and keeps data on a volume mounted at `/stdb`.
- `deploy/web/Dockerfile`: a static build of the client served by Caddy. Set `VITE_SPACETIME_URL` to the SpacetimeDB service's public `wss://` URL at build time.

## Rolling cube prototype

Prototype for a **grid-constrained rolling cube**: authored locomotion (exact grounded poses, continuous motion for a physical feel) on a tiled board, using **Vite**, **React**, **TypeScript**, and **React Three Fiber**.

Simulation and types live under `web/src/world/`. The scene consumes the player’s `renderPose` from the store.

### Run the web app

```bash
cd web
pnpm install
pnpm dev
```

Build and preview:

```bash
cd web
pnpm build
pnpm preview
```

### Repository layout

| Path | Role |
|------|------|
| `web/` | Vite client; `src/world/types.ts` and `src/world/rolling.ts` define the rolling controller |
| `web/src/store/worldStore.ts` | Client simulation step and input hooks |
| `web/src/components/Scene.tsx` | R3F scene, board tiles, player cube |
| `docs/rolling-cube/`, `docs/process/` | Rolling-cube specification, chronology, and process conventions |
| `.cursor/` | Cursor project rules (committed for shared agent/editor guidance) |

The rolling cube is not wired to the authoritative world yet (the petri dish has one in SpacetimeDB); the store remains the client seam for stepping the player.

### Documentation

Start with the overview, then read the numbered series in order.

#### Rolling cube spec (`docs/rolling-cube/`)

- [00-overview.md](docs/rolling-cube/00-overview.md) — how this doc set is organized
- [01-discussion-synthesis.md](docs/rolling-cube/01-discussion-synthesis.md) — design discussion and rejected vs chosen direction
- [02-ontology-and-glossary.md](docs/rolling-cube/02-ontology-and-glossary.md) — canonical terms: `supportPose`, `orientationTopology`, transitions, exact vs continuous
- [03-state-machine-and-transition-contracts.md](docs/rolling-cube/03-state-machine-and-transition-contracts.md) — normative locomotion behavior
- [04-development-chronology.md](docs/rolling-cube/04-development-chronology.md) — how the prototype evolved over time
- [05-current-implementation-gap-analysis.md](docs/rolling-cube/05-current-implementation-gap-analysis.md) — spec vs current code
- [06-phase-objectives-and-next-decisions.md](docs/rolling-cube/06-phase-objectives-and-next-decisions.md) — current phase notes and open decisions

#### Process (`docs/process/`)

- [00-documentation-conventions.md](docs/process/00-documentation-conventions.md) — naming, roles, and update expectations
- [01-phase-capture-template.md](docs/process/01-phase-capture-template.md) — template for phase capture
- [02-ai-collaboration-notes.md](docs/process/02-ai-collaboration-notes.md) — how to keep docs current in agent-assisted work

### Cursor

Project rules for this repo live in `.cursor/rules/` (for example `development-phase-docs.mdc`). They are committed so collaborators get the same guidance.
