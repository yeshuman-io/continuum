# Continuum

Prototype for a **grid-constrained rolling cube**: authored locomotion (exact grounded poses, continuous motion for a physical feel) on a tiled board, using **Vite**, **React**, **TypeScript**, and **React Three Fiber**.

Simulation and types live under `web/src/world/`. The scene consumes the player’s `renderPose` from the store.

## Run the web app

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

## Repository layout

| Path | Role |
|------|------|
| `web/` | Vite client; `src/world/types.ts` and `src/world/rolling.ts` define the rolling controller |
| `web/src/store/worldStore.ts` | Client simulation step and input hooks |
| `web/src/components/Scene.tsx` | R3F scene, board tiles, player cube |
| `docs/` | Rolling-cube specification, chronology, and process conventions |
| `.cursor/` | Cursor project rules (committed for shared agent/editor guidance) |

Longer-term services (authoritative world, multiplayer, LLM hooks, etc.) are not wired yet; the store remains the client seam for stepping the player.

## Documentation

Start with the overview, then read the numbered series in order.

### Rolling cube spec (`docs/rolling-cube/`)

- [00-overview.md](docs/rolling-cube/00-overview.md) — how this doc set is organized
- [01-discussion-synthesis.md](docs/rolling-cube/01-discussion-synthesis.md) — design discussion and rejected vs chosen direction
- [02-ontology-and-glossary.md](docs/rolling-cube/02-ontology-and-glossary.md) — canonical terms: `supportPose`, `orientationTopology`, transitions, exact vs continuous
- [03-state-machine-and-transition-contracts.md](docs/rolling-cube/03-state-machine-and-transition-contracts.md) — normative locomotion behavior
- [04-development-chronology.md](docs/rolling-cube/04-development-chronology.md) — how the prototype evolved over time
- [05-current-implementation-gap-analysis.md](docs/rolling-cube/05-current-implementation-gap-analysis.md) — spec vs current code
- [06-phase-objectives-and-next-decisions.md](docs/rolling-cube/06-phase-objectives-and-next-decisions.md) — current phase notes and open decisions

### Process (`docs/process/`)

- [00-documentation-conventions.md](docs/process/00-documentation-conventions.md) — naming, roles, and update expectations
- [01-phase-capture-template.md](docs/process/01-phase-capture-template.md) — template for phase capture
- [02-ai-collaboration-notes.md](docs/process/02-ai-collaboration-notes.md) — how to keep docs current in agent-assisted work

## Cursor

Project rules for this repo live in `.cursor/rules/` (for example `development-phase-docs.mdc`). They are committed so collaborators get the same guidance.
