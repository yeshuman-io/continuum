# Development Chronology

## Purpose

This document records the sequence in which the rolling cube controller and its surrounding presentation evolved.

It is intentionally more explanatory than a changelog. Each entry records not just what changed, but why the direction changed.

## Phase 0: Wrong Problem Detection

The work began with a review request around "Iso and Rapier 3D" and a sense that earlier code had been taken in the wrong direction.

The first important development outcome was negative: stop assuming the problem was "make Rapier feel right." The actual need was to clarify the gameplay contract first.

## Phase 1: Experience Before Implementation

The discussion moved into an explicit ask-first stage to define the intended feel before building.

The desired behavior was clarified as:

- `WASD`-driven cube motion
- forceful rolling feel
- exact edge-over-edge quarter-rolls
- clean alignment to the grid
- momentum carry-through and settling

This phase produced the crucial distinction between:

- free rigid-body physics
- authored traversal with a simulated feel

## Phase 2: Controller Reframe

The design was reframed as a grid-constrained rolling cube rather than a physics sandbox die.

This was the moment when the project stopped chasing emergent body simulation and instead committed to:

- four logical directions
- exact quarter-roll completion
- exact adjacent-cell grounded outcomes
- momentum and settling layered on top

This phase established the project's core architecture.

## Phase 3: Surface-Aware Extension

Once ramps and step-like terrain were introduced, the model was expanded from flat-grid rolling into surface-aware but still grid-aligned traversal.

This phase introduced the need for:

- support-local frames
- terrain-aware traversal modifiers
- climb and landing semantics
- a support concept richer than a flat cell

The vocabulary moved from simple board positions toward `supportPose`.

## Phase 4: Jump As Ballistic Interruption

Jump changed the ontology from purely grounded movement into a hybrid grounded and airborne controller.

The important design decision was that jump should not be a teleport or a separate arcade mode. It should be:

- constrained in launch direction
- non-steerable in air
- rotationally continuous
- resolved back into support through authored landing behavior

This phase introduced the need for:

- `airborne`
- `ledgeCatch`
- `climbResolve`

and for more precise thinking about landing and contact semantics.

## Phase 5: Formal Runtime Contracts

The next major development turn was to codify the ontology in runtime types and state machine logic.

This resulted in:

- `web/src/world/types.ts`
- `web/src/world/rolling.ts`

The runtime model formalized:

- `SupportPose`
- `OrientationTopology`
- `CommittedTransition`
- `LocomotionState`
- `PlayerCubeState`

This was the point where the discussion's conceptual model became a real implementation scaffold.

## Phase 6: Store And Simulation Wiring

The controller was then made authoritative inside the client store.

`web/src/store/worldStore.ts` was refactored so that the player cube state became the primary source of truth for:

- simulation stepping
- held direction
- jump queuing
- reset behavior

This phase connected the authored controller to the application state loop.

## Phase 7: Scene Integration

The scene moved away from placeholder visuals and toward consumption of the controller's render pose.

This produced:

- a render-driven cube component
- a simulation driver
- traversal input wiring
- camera targeting tied to player movement

At this point the runtime design and scene behavior were operating as one system.

## Phase 8: Runtime And Build Stabilization

During implementation, a set of concrete issues were fixed:

- unused types and imports that broke the TypeScript build
- stale dev server confusion that manifested as a blank page
- validation that `pnpm` was not the root cause of the rendering issue

This phase matters because it separated toolchain noise from actual controller and rendering problems.

## Phase 9: Board Truth Versus Visual Truth

The next major issue was perceptual mismatch:

- the board appeared larger than the actual traversable footprint
- the cube appeared centered relative to grid lines in a visually confusing way
- some terrain features were unreadable or missing-looking

The response was to derive more of the visible board from the same authoritative layout used by traversal.

This phase strengthened the principle that render-space presentation should not silently contradict support-space truth.

## Phase 10: Single-Surface Board Iteration

The board briefly moved toward a single dark plane with seam lines instead of a layered plane-plus-grid composition.

This was an important intermediate step because it removed some visual clutter and clarified where the support plane should read.

It also exposed that the project still wanted stronger tile identity rather than only a surface with overlays.

## Phase 11: Tile Primitive Family

The design then shifted more decisively toward a shared tile primitive family.

The board was reinterpreted as:

- visible `1x1` floor tiles
- raised blocks
- ramp tiles

all sharing:

- one-cell footprint logic
- dark material family
- seam or edge-line treatment

This was not only a rendering choice. It was also an authoring and future-systems choice.

## Phase 12: Ramp Readability Clarification

The user identified "small triangle things" in the scene. These were understood as ramps that did not yet read clearly as intended authored features.

That led to clearer terminology and more explicit ramp goals:

- half-cube diagonal-cut geometry
- same visual family as walls and floor
- visible edge lines

This phase improved the consistency between terrain semantics and terrain appearance.

## Phase 13: Support-Render Alignment

Additional work aligned the visible geometry with the support math:

- the visible floor height needed to match support assumptions
- ramps needed to sit correctly on the board
- the cube needed to stop appearing submerged

This reinforced the rule that support and rendering must share a consistent contract.

## Phase 14: Cube Readability Refinement

The cube presentation itself was then refined:

- slight transparency
- visible edge lines in its own color family
- reduced visual heaviness against the dark board

This was a readability and affordance pass rather than a controller logic change.

## Current State

The project now has:

- a coherent authored locomotion prototype
- formalized runtime contracts in code
- a clearer visual board and terrain language
- a known need for durable written specification and process capture

## Continuing Need

The current documentation pass exists because the project has reached the point where chat history alone is no longer an adequate source of truth.

Future phases should extend this chronology whenever:

- terminology changes
- a locomotion contract changes
- terrain semantics change
- rendering changes alter how support truth is perceived
