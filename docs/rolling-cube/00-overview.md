# Rolling Cube Documentation Set

This folder is the canonical written record for the rolling cube controller.

It exists to preserve three things at once:

- the intended design truth
- the reasoning that led to that design
- the current implementation status and gaps

Read the files in numeric order.

## Reading Order

1. `01-discussion-synthesis.md`
   Explains how the problem was framed and why free rigid-body behavior was rejected.
2. `02-ontology-and-glossary.md`
   Defines the core concepts and shared terminology.
3. `03-state-machine-and-transition-contracts.md`
   Defines the normative behavior of the controller.
4. `04-development-chronology.md`
   Records how the design and prototype evolved over time.
5. `05-current-implementation-gap-analysis.md`
   Explains where the prototype matches the intended model and where it remains approximate.
6. `06-phase-objectives-and-next-decisions.md`
   Captures the current phase goals, open questions, and likely next work.

## Canonical Status

The normative source of design intent in this documentation set is:

- `02-ontology-and-glossary.md`
- `03-state-machine-and-transition-contracts.md`

The supporting historical and implementation-facing sources are:

- `01-discussion-synthesis.md`
- `04-development-chronology.md`
- `05-current-implementation-gap-analysis.md`
- `06-phase-objectives-and-next-decisions.md`

## Code Anchors

The current runtime contracts are primarily expressed in:

- `web/src/world/types.ts`
- `web/src/world/rolling.ts`
- `web/src/store/worldStore.ts`
- `web/src/components/Scene.tsx`

## Intent

This documentation set should let a future contributor understand the controller without reconstructing the full chat history.
