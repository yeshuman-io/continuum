# Discussion Synthesis

## Initial Problem Framing

The work did not begin from a settled mechanics model. It began from a practical concern around "Iso and Rapier 3D" and a sense that earlier attempts were solving the wrong problem.

The key clarification was that the desired behavior was not a physically free die tumbling across a scene. The target behavior was a cube that:

- responds to `WASD`
- feels force-driven and momentum-aware
- rolls edge-over-edge
- stays perfectly aligned to the grid
- comes to rest in clean authored poses

This reframe was decisive because it separated the desired player experience from the naive implementation strategy.

## Rejected Model

The early conversation rejected the idea that a pure rigid-body simulation should be the authority for movement.

The reason was not that physics was unwanted. The reason was that emergent rigid-body behavior conflicts with the design requirements:

- drift away from cell centers
- accumulated rotational error
- inconsistent edge contact
- skewed landing poses
- unstable alignment relative to the grid

The desired "physics feel" was therefore retained as a presentation and tuning goal, not as the authoritative source of gameplay truth.

## Chosen Model

The chosen model was an authored traversal controller with a simulated feel.

The cube is best understood as:

- a grid-constrained rolling actor
- surface-aware but still grid-aligned
- exact in its grounded outcomes
- continuous only in the motion between exact poses

This is the conceptual foundation for the current runtime model.

## Terminology Shift

Several important terminology shifts happened during the discussion.

### From "cell" to `supportPose`

The idea of a current cell was not expressive enough once ramps, steps, and future terrain were considered. The better concept was an exact grounded support result that includes:

- the local anchor
- the support surface kind
- the stable center
- the local frame

This became `supportPose`.

### From raw quaternion to `orientationTopology`

Quaternion-only reasoning was judged too weak for a cube whose faces matter. The preferred representation became a logical topology:

- which face is down
- which face is forward
- which face is right

This became `orientationTopology`.

### From movement tick to committed transition

The design moved toward the idea that once a roll, jump, or climb is initiated, it should become an authored transition with known source, target, and completion conditions. This removed ambiguity and made future terrain resolution tractable.

## Movement Intent

The intended ground behavior was described as:

- `WASD` adds rolling energy in one of four logical directions
- the cube pivots around a leading bottom edge
- angular speed can build up but should have a cap
- held input can chain exact quarter-rolls
- release should allow carry-through and settling
- the cube may nearly tip into a further roll and rock back before stabilizing

This was not framed as a discrete tile hop. It was framed as constrained rolling with authored exactness.

## Jump Intent

Once jump was introduced, the design changed from a grounded-only controller to a hybrid locomotion model.

The desired jump behavior was:

- no air steering
- constrained launch direction
- continued rotation while airborne
- one or two cells of travel depending on speed and constants
- reattachment to valid support on landing
- possible ledge or step catch leading into a climb

The important conceptual conclusion was that jump is not a separate arcade mechanic. It is a ballistic interruption of the same rolling system.

## Terrain Intent

Terrain discussions established that the controller should eventually support:

- flat surfaces
- ramps
- steps
- ledge or climb behavior

At the same time, the board and terrain needed to stay visually coherent. That led to the later idea of a shared tile primitive family:

- floor tiles
- raised blocks
- ramp tiles

These should share footprint, material language, and edge treatment even if their support math is not identical.

## Rendering And Readability Decisions

Later discussion shifted toward scene readability and visual truthfulness. Several visual changes were motivated by mismatches between gameplay logic and what the scene appeared to show:

- the visible board footprint needed to match the actual traversable area
- the cube should appear to sit within the grid rather than ambiguously on top of lines
- ramps and raised blocks needed to read as intentional authored features
- the board should read as tiled dark cells rather than a plane with unrelated overlays
- the cube should be slightly transparent with visible edge lines in its own color family

These refinements did not change the ontology, but they did reinforce the requirement that visual representation must not undermine the controller's authoritative spatial model.

## Outcome

The discussion produced a coherent design direction:

- gameplay-authentic motion with a simulated feel
- exact grounded outcomes
- continuous visual motion between those outcomes
- terrain-aware rolling rather than free-body physics
- a documentation need that extends beyond code into ontology, chronology, and implementation gap tracking
