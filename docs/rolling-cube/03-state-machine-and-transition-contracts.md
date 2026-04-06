# State Machine And Transition Contracts

## Normative Intent

This document defines the intended movement behavior of the rolling cube controller.

Where the current prototype differs, the intended model remains the design truth unless explicitly revised.

## Locomotion States

The current named locomotion states are:

- `resting`
- `rolling`
- `settling`
- `airborne`
- `ledgeCatch`
- `climbResolve`

## State Invariants

### `resting`

The following must be true:

- the cube is in an exact valid `supportPose`
- the cube has an exact `orientationTopology`
- there is no unresolved partial roll in progress
- there is no ambiguous contact state
- the render pose corresponds to a stable grounded pose

The following must not be true:

- free drift
- halfway-through-quarter-turn contact
- unresolved multiple landing candidates

### `rolling`

The following must be true:

- exactly one roll direction is active
- exactly one pivot edge is active
- the current roll has a known source pose
- the current roll has a known target pose
- `rollPhase` advances toward a quarter-turn completion
- the target orientation is already known

The following must not be true:

- an unknown landing surface
- unconstrained yaw drift
- arbitrary collision-based resolution

### `settling`

The following must be true:

- the cube is already attached to a valid grounded pose
- the motion is a local settling oscillation around a valid support state
- settling amplitude decays over time
- the cube may restart into a roll if input reasserts during an acceptable window

The following must not be true:

- translation into a new cell without a new committed roll
- free rigid-body wobble independent of support

### `airborne`

The following must be true:

- edge-pivot support has been interrupted
- launch direction is fixed for the active jump
- air steering is not allowed
- rotation may continue visually
- landing must resolve back into an authored grounded outcome

The following must not be true:

- arbitrary steering
- ambiguous reattachment without a chosen support result

### `ledgeCatch`

The intended semantics are:

- this is a distinct contact-resolution phase between free airborne motion and final climb resolution
- it should represent a meaningful intermediate state, not a label with no contract

The current prototype does not yet define a dedicated transition contract for it.

### `climbResolve`

The following must be true:

- a valid target support pose has already been chosen
- the motion is a finite interpolation into that target support result
- completion must end in an exact grounded pose

The following must not be true:

- open-ended drift
- unresolved target ambiguity

## Transition Contracts

### `resting -> rolling`

This transition may begin only when:

- a `WASD` direction is held
- the target support in that direction exists
- the target support is reachable according to terrain rules

At commit time, the controller must determine:

- logical direction
- source pose
- target pose
- source orientation
- target orientation
- pivot position
- roll axis

Once committed, the roll must no longer be ambiguous.

### `rolling -> rolling`

This chained transition may begin only when:

- the current quarter-roll completes
- the new grounded result is valid
- there is sufficient carry speed and or held input
- the next target support is valid

On completion of one roll, the system must:

- snap to an exact grounded result
- update support pose and orientation topology
- optionally commit the next roll immediately

### `rolling -> settling`

This transition should occur when:

- a committed roll completes
- the cube has residual carry speed
- there is not enough valid continuation to begin another roll immediately

The resulting motion should read as residual rocking or rebalancing around the new stable pose rather than as a new translation.

### `rolling -> airborne`

This transition may begin when:

- jump is queued during a grounded roll

The following must be committed at jump start:

- launch direction
- launch position
- launch velocity
- angular continuity
- preserved orientation context

This should preserve motion continuity rather than reset the cube into a fresh jump-only state.

### `airborne -> resting`

This transition should occur when:

- a valid support pose is determined
- downward motion and landing conditions are satisfied
- no climb resolution is needed

The grounded result must be exact.

### `airborne -> ledgeCatch`

This is intended for a future fuller implementation when:

- the cube first establishes meaningful edge or ledge contact before final climb placement

The current prototype does not model this as a separate committed transition.

### `airborne -> climbResolve`

This transition should occur when:

- a higher valid target support is reached by jump contact
- direct grounded resolution is not the desired presentation
- the system instead resolves through a dedicated climb completion step

### `climbResolve -> rolling`

This transition may occur when:

- climb resolution completes into an exact support pose
- held input or continuation intent still exists
- a follow-on roll is valid

### `climbResolve -> settling`

This transition should occur when:

- climb resolution completes
- no immediate chained roll is begun
- residual energy remains that should be presented as a settle

## Input And Momentum Model

The intended input model is:

- `WASD` establishes one of four logical directions
- held direction may directly power the active roll
- a changed direction during rolling may be queued
- release should remove active driving force but not erase carry-through instantly

The intended momentum model is:

- angular speed can build through powered rolling
- angular speed must be capped
- carry-through may continue after release
- settling should dissipate residual motion into a clean grounded pose

## Terrain And Support Semantics

The intended support model is:

- flat cells provide stable axis-aligned support
- ramp cells provide stable support with a local frame
- steps and height changes may affect roll validity and modifiers
- climb behavior must end in an exact support result

Traversal should remain grid-aligned even when local support is not flat.

## Render Boundary

Render interpolation and display transforms may be continuous, but they must not redefine the authoritative grounded result.

In particular:

- visual smoothness must not introduce drift
- visual readability improvements must not alter support truth silently
- render geometry should reinforce rather than obscure the board and support model
