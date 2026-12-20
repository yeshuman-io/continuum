# The wayfarer: the player's character

Until now the player was a camera. Now the player is a body in the world: a **wayfarer**, a faceted core of light inside two slow rings, with five vanes it rearranges for wherever it is. On the ground the vanes are legs and it strides; in water they trail behind and pulse; in the air they spread into wings and a tail.

A wayfarer is not one of the beings. It is not born, does not eat and cannot die. It abides by the same physics as everything else, and what it does to the world it pays for in light. The world does not say what a wayfarer is. The beings sense it, and what they make of it is in their genes, so each lineage comes to its own view.

## Physics

The body is a sphere of radius 0.6 simulated in the player's client by `stepWayfarer` (`server/src/sim/wayfarer.ts`), using the constants in `physics.ts` that the beings use.

- **Ground.** It accelerates against friction to a walking speed of 7 (sprinting 12), slows uphill, cannot climb ground steeper than 45 degrees and slides down it. It steps up onto anything up to 0.6 high and walks off anything bigger.
- **Jumping and falling.** A jump rises about 2.3 units. Landing faster than the safe speed knocks light out of it in proportion.
- **Water.** It is a little lighter than water, so it floats with most of itself under. It swims in any direction against the water's drag, dives only while it pushes down, and bobs back up when it stops. A kick at the surface (or a sprint up from the deep) throws it clear of the water.
- **Air.** A press of jump in the air beats the vanes for an upward kick, at a cost in light. Holding jump spreads the vanes: the fall becomes a slow sink (about 1 down for 8 along at full speed) and the slower it flies the faster it sinks.
- **Solid things.** Building pieces are solid and it can stand on them. Beings are eased out of its way by the simulation.

The client reports where the body is about five times a second (the `wander` reducer, table `wayfarer`). The world is not asked to trust more than that: acts must be made near where the body was last reported.

## Light

A wayfarer holds up to 100 light. It gathers it from the sun: nothing in the deep, about 2.5 a second in the open air, more the higher it stands, and more again beside a finished structure (they gather light, as they do for the beings). The server only bounds the total by the fastest it could have been gathered; the client keeps the real figure.

## What it can do

| key | act | light | what happens |
|---|---|---|---|
| 1 | Sow | 10 | Scatters six nutrients around it. |
| 2 | Call | 5 | Felt by every being within 30 units, eyes or none, for 8 seconds. Most come; lineages wary of wayfarers keep away. |
| 3 | Hush | 5 | Everything near scatters, whatever its genes. |
| 4 | Gift | 12 | Gives energy to the picked being, or the nearest within reach. A being fed enough to divide will. |
| 5 | Raise | 15 | Puts energy toward the next piece of a structure the beings are raising nearby. |
| 6 | Stone | 14 | Sets a stone beneath it (7 changes the shape) and hops onto it. Stones stack. Like any loose piece they weather away unless built on, and builders are drawn to whatever stands. A site the beings have marked out is theirs: no stone can be set on it. |
| F | Shine | 3 a second | Light-eaters within 7 units gain almost twice as much from the light. |
| E | Attune | | Picks the nearest being, so its genome shows. |
| R | Ride | | Travels with the picked being and sees the world from beside it. |
| V | Eyes | | First person, and back. Scrolling all the way in does the same. |
| Tab | Overview | | Leaves the body where it is for the old view from above. Moving takes the body up again. |
| B | Shore | | Back to the beach where it arrived. |

A gamepad works too: left stick to move, right stick to look, A to jump, beat and glide, B to dive, left trigger to sprint, and the face buttons, bumpers and d-pad for the acts.

Acts are queued in the `deed` table by the `act` reducer and carried out by the next tick (`applyActs` in `world.ts`), so they change the one shared world and every player sees them. The first of each kind is written in the chronicle, as is a call that many beings answer.

## What the beings make of it

Each being's percept now includes the nearest wayfarer in sight, or one whose call or hush reaches it (`Percept.wayfarer`). A new behaviour gene, `heed`, says what that is to it: something to follow (positive) or to keep away from (negative). Every genome starts at zero and the gene drifts with mutation, so it is selection that decides: a lineage that follows a wayfarer who sows and shines will do well beside it. The chronicle notes the first lineage born drawn to wayfarers and the first born wary of them.

## Other players

Every connected player has a row in `wayfarer`, removed when they disconnect. Clients draw each other's bodies in the form (striding, swimming, gliding, falling) they last reported.

## Not yet

- The server does not check the physics of a reported position, only that acts happen near it.
- Wayfarers pass through each other, and nothing a being does can affect one.
- No touch controls.
- A wayfarer cannot yet be petitioned. That is the next step toward the totems in the wider design: beings asking something of it.
