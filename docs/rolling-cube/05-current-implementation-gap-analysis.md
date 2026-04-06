# Current Implementation Gap Analysis

## Scope

This document compares the intended rolling cube specification against the current prototype implementation in:

- `web/src/world/types.ts`
- `web/src/world/rolling.ts`
- `web/src/store/worldStore.ts`
- `web/src/components/Scene.tsx`

## Strong Matches

### Exact Grounded Contracts Exist

The current code strongly reflects the intended model in its use of:

- `SupportPose`
- `OrientationTopology`
- `CommittedTransition`
- `PlayerCubeState`

This means the implementation is already centered on authored outcomes rather than raw rigid-body simulation.

### Render Truth Is Derived

The code derives `renderPose` from the active transition or from stable grounded state, which aligns well with the intended render boundary.

### The Main Motion Phases Exist

The prototype already supports:

- resting
- rolling
- settling
- airborne
- climb resolution

This is enough to express the basic controller arc discussed in the design conversation.

### Input Intent Is Explicit

Held direction, queued direction, and jump queueing are already modeled explicitly rather than left implicit in frame timing.

### Terrain Awareness Exists

The current implementation already contains:

- ramp surface kinds
- support frames for ramps
- terrain modifiers based on climb or descent
- a roll validity gate based on height difference

## Partial Matches

### Jump Is Coherent But Prototype-Grade

The current jump model fits the intended architecture well:

- it begins from rolling
- it preserves direction
- it carries angular continuity
- it resolves back into support

However, its landing logic is still approximate in important ways.

### Climb Resolve Exists Without Full Ledge Semantics

`climbResolve` is modeled and functional as a transition, but the richer ledge-contact semantics discussed earlier are not yet present.

### Terrain Primitive Family Is Mostly Visual

The board, ramps, and raised blocks now share a coherent visual family, but the deeper documentation of how visual primitives relate to support math still needed to be written until this documentation pass.

## Known Gaps

### `ledgeCatch` Is Named But Not Fully Implemented

The locomotion enum includes `ledgeCatch`, but there is no dedicated transition payload for it and no unique behavior path assigning it as a first-class state.

In practice:

- `LocomotionState` names `ledgeCatch`
- `advancePlayer()` routes `ledgeCatch` through the same handler as `climbResolve`
- the current implementation behaves as though `ledgeCatch` is reserved for future work

This is the clearest gap between ontology and implementation.

### Airborne Landing Resolution Is Still Approximate

The intended design discussed edge-aware landing and correct first contact after continued rotation. The prototype instead resolves landing by:

- rounding world position to a candidate anchor
- checking support at that anchor
- comparing against height thresholds

This is a practical prototype solution, but it is not the same as an exact contact-resolution model.

### State And Transition Types Are Not Jointly Enforced

The intended model implies tight pairings such as:

- `rolling` with `transition.type === 'roll'`
- `settling` with `transition.type === 'settle'`
- `airborne` with `transition.type === 'airborne'`

The current type model does not enforce these pairings at the type-system level. They are upheld by runtime code discipline instead.

### Tunables Are Not Yet Documented As Formal Gameplay Constants

The controller has many meaningful constants, including:

- roll acceleration and drag
- terminal angular speed
- chain threshold
- settle amplitude and damping
- jump vertical and forward speeds
- climb resolve speed

These are implemented, but before this documentation pass they were not described in a formal written contract with gameplay intent and units.

### Board Data Is Still Demo-Oriented

`DEMO_SURFACES` and the default board fill are suitable for a prototype, but they are not yet a generalized authored content pipeline.

This is acceptable for the current stage, but it should be understood as prototype scaffolding.

### Tests Do Not Yet Encode The Specification

Vitest is configured, but there are currently no controller tests in `web/src/**/*.test.ts`.

This means the written spec is now the strongest explicit statement of behavior, but it is not yet backed by executable contract tests.

## Rendering-Related Observations

The current scene now does a better job of reflecting support truth than earlier iterations:

- the board is tiled
- terrain features share a coherent material family
- edge lines are explicit
- the cube has readable silhouette lines

Even so, render correctness remains dependent on maintaining alignment between:

- support plane assumptions
- geometry placement
- tile heights
- ramp placement

That alignment should be treated as part of the locomotion contract, not as a purely cosmetic concern.

## Summary

The current implementation is a strong prototype of the intended design rather than a rough contradiction of it.

Its largest remaining gaps are:

- missing dedicated `ledgeCatch` semantics
- approximate airborne landing resolution
- lack of executable contract tests
- prototype-only terrain authoring data
