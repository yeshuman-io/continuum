# Ontology And Glossary

## Problem Statement

The rolling cube controller is an authored traversal system for a cube that moves on a square board while presenting a physics-like feel.

The controller must satisfy both of these constraints:

- it must feel forceful, momentum-aware, and physical
- it must remain exact in its grounded spatial outcomes

It is therefore not a free rigid body. It is a constrained gameplay actor whose transitions are authored and whose motion is rendered continuously.

## Core Design Principles

The controller must follow these principles:

- stable grounded outcomes must be exact
- transitions between grounded outcomes may be continuous
- the cube must remain grid-aligned in logical movement
- terrain may modify movement, but terrain may not make grounded results ambiguous
- visual motion must serve authoritative gameplay state rather than replace it

## Ontology

### Player Cube

The player cube is the authored locomotion entity. It has:

- a grounded support relationship to terrain
- an exact logical orientation
- a current logical facing direction
- transient motion quantities used for feel
- a committed transition when not fully at rest

### Surface Cell

A surface cell is the authored terrain unit occupying one board footprint. It includes:

- `anchor`
- `kind`
- `baseHeight`
- optional void semantics

Current encoded surface kinds are:

- `flat`
- `rampEast`
- `rampWest`
- `rampNorth`
- `rampSouth`

### Support Frame

A support frame is the local orthonormal basis for a supportable surface:

- `right`
- `up`
- `forward`

This allows the same rolling logic to operate on flat and ramped surfaces without losing local directional meaning.

### Support Pose

A `supportPose` is the canonical grounded result for the cube. It is more than a current cell.

It identifies:

- the support cell key
- the anchored board coordinate
- the surface kind
- the base support height
- the stable cube center
- the local support frame

This is the authoritative grounded output after completed roll, landing, or climb resolution.

### Orientation Topology

`orientationTopology` is the exact logical cube orientation.

It is defined by:

- `downFace`
- `forwardFace`
- `rightFace`

Each face is one of:

- `+X`
- `-X`
- `+Y`
- `-Y`
- `+Z`
- `-Z`

This topology is authoritative. It exists so that grounded outcomes and roll updates are exact and not dependent on floating-point closeness of quaternions.

### Logical Direction

Logical direction is the discrete intended traversal direction:

- `north`
- `south`
- `east`
- `west`

This is not camera-relative drift. It is the controller's authored movement direction.

### Render Pose

A `renderPose` is the visual transform currently presented to the scene.

It contains:

- world `position`
- rendered `quaternion`

This pose may be derived from a transition rather than from a stable grounded state. It is therefore presentational, not authoritative.

### Committed Transition

A committed transition is the currently executing movement contract. Once active, it removes ambiguity about what kind of motion is underway.

Current encoded transitions are:

- `resting`
- `roll`
- `settle`
- `airborne`
- `climbResolve`

The ontology also names `ledgeCatch` as a locomotion phase, but it is not currently represented by a dedicated transition contract.

## Motion Categories

The runtime model separates motion into these categories:

- stable grounded state
- grounded rolling transition
- grounded settling transition
- airborne ballistic transition
- climb resolution transition

These categories exist so the system can be exact in outcomes while still feeling dynamic in motion.

## Exact Versus Continuous Boundary

The controller must keep a strict line between exact and continuous values.

### Exact Quantities

These are authoritative and must not be left to emergent physics:

- `supportPose`
- `orientationTopology`
- logical direction intent
- whether a transition is valid
- the committed source and target of a transition
- the final grounded result of roll, landing, or climb

### Continuous Quantities

These exist to express feel and presentation:

- `rollPhase`
- `angularVelocity`
- settling amplitude
- transient `position`
- transient `quaternion`
- airborne linear velocity
- climb interpolation progress

Continuous quantities may vary during motion, but they must always resolve back into an exact grounded outcome.

## Input Concepts

The current design uses these input-facing terms:

- `heldDirection`
  The actively held movement intent.
- `queuedDirection`
  A deferred direction change requested during a currently active roll.
- `jumpQueued`
  A jump request waiting to be consumed by the current motion state.

These are not equivalent. They exist so chained rolling and jump timing can remain authored rather than ambiguous.

## Terrain Primitive Family

For rendering and authoring, the project treats terrain as a shared tile primitive family:

- floor tile
- raised block
- ramp tile

These should share:

- one-cell footprint conventions
- compatible anchor semantics
- a coherent material family
- visible seam or edge treatment

They do not have to share identical support math, but they should present as one authored system.
