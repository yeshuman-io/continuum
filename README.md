# Continuum: petri dish prototype

The first prototype of Continuum's "digital genesis": a 3D dish where simple cells live, eat, divide with mutation and die, so evolution happens where you can watch it. Bodies, senses and behaviour are all encoded in a small, editable genome, and new organs, predators and light-eaters appear on their own.

- **server/**: a SpacetimeDB module in TypeScript. It owns the world and ticks it 10 times a second. The simulation rules live in `server/src/sim/`, which is plain TypeScript with no dependencies.
- **client/**: a three.js browser client. It subscribes to the world and only renders it. If no SpacetimeDB server is reachable, it runs the same `sim/` code in the tab instead (offline mode).

Design decisions and next steps are in [docs/DESIGN.md](docs/DESIGN.md).

![](docs/screenshot.jpg)

## Quick look (no SpacetimeDB needed)

Requires Node.js 22 or later.

```bash
npm run setup          # installs server/ and client/ dependencies
npm run dev            # opens the client on http://localhost:5173
```

When no server is running, the client says "Offline: simulated in this tab" and runs the world locally. Set Speed to 16× to watch evolution happen faster. Click any being to see its genome.

## Full setup: server-authoritative world in SpacetimeDB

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

## Tests and headless runs

```bash
npm test                   # genome, evolution, module and bindings tests
npm run evolve -- 20000 3  # run 20,000 ticks with seed 3 and print the chronicle and a census
```

The module tests run the real module against SpacetimeDB's portable datastore, so they don't need a server.

## Client bindings

`client/src/module_bindings/` is written by hand in the shape that `spacetime generate` outputs, so the client builds before the CLI is installed. `server/test/bindings.test.ts` checks that it matches the module's tables column by column. When you have the CLI, you can switch to generated bindings with `npm --prefix server run generate`. If you do, update or delete that test.

## Layout

```
server/src/sim/genome.ts   genome format, mutation, expression (genome -> phenotype)
server/src/sim/decide.ts   Percept -> Decider -> Intent, Tier 0 reflexes, tier router
server/src/sim/world.ts    the dish: environment, tick, predation, chronicle milestones
server/src/schema.ts       SpacetimeDB tables
server/src/dish.ts         load world from tables -> step -> write back
server/src/index.ts        reducers: init, tick (scheduled), reset, pause, intend
client/src/render.ts       three.js scene; builds bodies from genomes
client/src/live.ts         SpacetimeDB subscription source
client/src/local.ts        offline source (same sim, in the tab)
client/src/hud.ts          stats, chart, chronicle, genome inspector
```
