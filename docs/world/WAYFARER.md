# The wayfarer: the player's character

Until now the player was a camera. Now the player is a body in the world: a **wayfarer**, a faceted core of light inside two slow rings, with five vanes it rearranges for wherever it is. On the ground the vanes are legs and it strides; in water they trail behind and pulse; in the air they spread into wings and a tail.

A wayfarer is not one of the beings. It is not born, does not eat and cannot die. It abides by the same physics as everything else, and what it does to the world it pays for in light. The world does not say what a wayfarer is. The beings sense it, and what they make of it is in their genes, so each lineage comes to its own view.

## Physics

The body is a sphere of radius 0.6 simulated in the player's client by `stepWayfarer` (`server/src/sim/wayfarer.ts`), using the constants in `physics.ts` that the beings use.

- **Ground.** It accelerates against friction to a walking speed of 7 (sprinting 12), slows uphill, cannot climb ground steeper than 45 degrees and slides down it. It steps up onto anything up to 0.6 high and walks off anything bigger.
- **Jumping and falling.** A jump rises about 2.3 units. Landing faster than the safe speed knocks light out of it in proportion.
- **Water.** It is a little lighter than water, so it floats with most of itself under. It swims in any direction against the water's drag, dives only while it pushes down, and bobs back up when it stops. A kick at the surface (or a sprint up from the deep) throws it clear of the water.
- **Air.** A press of jump in the air spreads the vanes into a wing, and beats them for an upward kick if it has the light for it. See Flight below. Anything off the ground is carried by the wind.
- **Solid things.** Building pieces are solid and it can stand on them. Beings are eased out of its way by the simulation.

The client reports where the body is about five times a second (the `wander` reducer, table `wayfarer`). The world is not asked to trust more than that: acts must be made near where the body was last reported.

## Flight

Flight is not a mode that is switched on. A wayfarer with its vanes spread is a wing, and the wing obeys lift and drag (`fly` in `wayfarer.ts`):

- Air flowing over it lifts it square to the way it is moving, by the square of its speed and by how far its nose is tipped up into the flow. Drag holds it back by the same measures, and more the harder the wing is working.
- Nothing pushes it along. With the nose level in still air it settles at about 13 along and 1.75 down (1 down for 7.5 along). Nose down, it dives and gathers speed, up to about 28 where the vanes flutter. Nose up, the speed is spent on height. Each trade loses a little.
- Its nose can only be held so far from the way it flies. Pull up without the speed for it and it slows, sinks nose-first and flies on. It cannot hang in the air.
- It turns by banking: the lift tips over with the wing and pulls it round, at a cost in height.
- A beat of the vanes (4 light) gives a kick up and a little along. That is for getting off the ground and out of trouble. It will not keep a wayfarer up for long.

So the only way to stay up, or to climb, is to find air that is rising. The world now has air (`server/src/sim/wind.ts`), a formula like the ground, the same for every player:

- **Wind.** A prevailing wind blows across the world, slowly swinging round and gusting, slower near the ground.
- **Ridge lift.** Where the wind blows up a slope the air rises with it. In the lee of a ridge it sinks. The windward face of a mountain is a lift you can ride back and forth along.
- **Thermals.** Columns of warm air stand over dry land, each swelling and dying away on its own cycle of a few minutes, with a ring of sinking air round it. Circle inside one to climb. The air in a column is nearly still, so a circling flyer is not blown out of it. Over the sea the air sinks a little.
- **Warm places.** A finished structure gathers light and heats the air above it into a steady column. What the beings build becomes somewhere to launch from and climb over.
- **Ceiling.** Rising air gives out toward 230 above the sea, well over the highest peaks, and above that it sinks.

The air is drawn as motes with tails around the player: gold where it rises, blue where it sinks, pale for the wind. In flight the bar shows speed and what the air is doing.

In flight the wayfarer goes where the player looks. W tips the nose down and S up, A and D turn (hold one to circle), Space beats the vanes and C folds them to drop. Landing or touching water folds them.

## Looking and the camera

- **Mouse look.** A click on the world captures the mouse: moving it turns the view with no button held, a dot marks the middle of the view, and a click picks the being under the dot. Esc gives the pointer back for the panels. This can be turned off in Settings, which brings back hold and drag.
- **Camera.** Third person, over the right shoulder, the left, or overhead (V goes round them). Scrolling all the way in still looks through its eyes. The view widens a little with speed in flight.
- **Settings** (O, kept in the browser): mouse and controller sensitivity, invert Y (on by default: push forward to look down) and invert X, camera position, field of view, whether Shift is held or switches sprint, and whether the air is drawn.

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
| V | Camera | | Over the right shoulder, the left, overhead. Scrolling all the way in looks through its eyes. |
| O | Settings | | Sensitivity, inverted axes, camera, sprint, and which panels show. |
| H | Hide | | Hides everything laid over the world (panels, bar, frame rate, aiming dot); H again brings it back. Settings can put away one panel at a time. |
| F5 or ` | Console | | A log, the frame rate, dials and a command line: see [CONSOLE.md](CONSOLE.md). |
| Tab | Overview | | Leaves the body where it is for the old view from above. Moving takes the body up again. |
| B | Shore | | Back to the beach where it arrived. |

A gamepad works too: left stick to move, right stick to look, A to jump and (in the air) spread and beat the vanes, B to dive or fold them, left trigger to sprint, and the face buttons, bumpers and d-pad for the acts.

Acts are queued in the `deed` table by the `act` reducer and carried out by the next tick (`applyActs` in `world.ts`), so they change the one shared world and every player sees them. The first of each kind is written in the chronicle, as is a call that many beings answer.

## What the beings make of it

Each being's percept now includes the nearest wayfarer in sight, or one whose call or hush reaches it (`Percept.wayfarer`). A new behaviour gene, `heed`, says what that is to it: something to follow (positive) or to keep away from (negative). Every genome starts at zero and the gene drifts with mutation, so it is selection that decides: a lineage that follows a wayfarer who sows and shines will do well beside it. The chronicle notes the first lineage born drawn to wayfarers and the first born wary of them.

## Other players

Every connected player has a row in `wayfarer`, removed when they disconnect. Clients draw each other's bodies in the form (striding, swimming, gliding, falling) they last reported.

## Not yet

- The server does not check the physics of a reported position, only that acts happen near it.
- Wayfarers pass through each other, and nothing a being does can affect one.
- No touch controls.
- Beings with face-up plates now fly on the same wing model (`wingPush`) and in the same air (`airAt`): see [FLIGHT.md](FLIGHT.md). Floaters drift on the wind. Beings on the ground or in the water do not feel it.
- The server takes the client's word for where a flyer is, as it does on the ground.
- A wayfarer cannot yet be petitioned. Beings now petition the higher system at their people's finished structures, and a wayfarer can see those places as soft columns of light ([PETITIONS.md](PETITIONS.md)), but it cannot answer, ask or judge.
