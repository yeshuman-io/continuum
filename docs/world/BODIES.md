# Readable bodies

How the parts become an animal's build, skin and hair is in [FLESH.md](FLESH.md).

How an Emergent is drawn (`client/src/bodies.ts`). Nothing here changes the simulation: the genome says how a body grows ([GROWTH.md](GROWTH.md)), and the renderer draws the parts it has grown so far, their shape, size and place. This is only how that reads to the eye, so that you can tell what a being is and how it is doing without clicking on it.

- **One body.** The parts are grown into one continuous animal, with joints, muscle and skin that runs over them all.
- **A tissue for each organ.**

| Organ | How it looks |
| --- | --- |
| Core | The barrel of the body. In the dark it shows through the flesh in the lineage's colour |
| Light organ | Leaves: one great leaf, a frond or a rosette, green, gold or wine, leaning toward the lineage's colour |
| Armour | A plated, spined shell; a ringed horn; or a sail of skin on spines |
| Mouth | Jaws with gums, teeth and a tongue; a beak; or a round mouth ringed with teeth |
| Eye | A wet eye with an iris and a pupil that opens in the dark, in a socket with lids that blink |
| Store | Swollen, lobed flesh, warm with fat |
| Tail | Long and tapering, with a fin when it is a blade |
| Leg | A haunch, a knee and a hock that bend against each other, a paw with claws |
| Lantern | A bulb on a short stalk in the lineage's own colour; it glows in the dark and in the deep, pulsing slowly |
| Ear | A grey cupped dish, open the way it faces |
| Voice | A banded throat sac |
| Grip | A jointed arm with a pair of dark claws; a nutrient it holds is drawn in them |
| Float | A taut, glassy bladder tinted with the lineage's colour, held in cords of flesh |
| Root | Thin pale cords splaying from the base into the ground |
| Lobe | A folded, rosy kernel; it pulses slowly, and shines while its being thinks |

The last seven and what they do are in [ORGANS.md](ORGANS.md). A call is drawn as a ring spreading from the caller in its lineage's colour. A flyer is drawn banking into its turns, its face-up plates (its wings) beating while it beats them, with a soft shadow on the ground or the water below it: see [FLIGHT.md](FLIGHT.md).

- **Pattern shows.** Soft tissue (core, flesh, tails, legs, stalks) carries the being's heritable pattern: bands, spots, a dark back, in dark or pale pigment, drawn as boldly as its ornament gene says. By day the lineage's colour only leans the skin its way and shows in full in fins and leaves; by night it shows in the light the body gives off. The dot beside a being's name is always its lineage's colour. A bold display costs its wearer and draws hunters, and pays only in mates. When two beings have a young together, a thread of light runs from each to it and a ring spreads from it. See [MATES.md](MATES.md).

The three newer shapes are drawn as what they are for: a **capsule** is a rounded segment, a **disc** a flat plate or pad, a **blade** a fin or a leaf.

- **Energy shows.** The core and the stores glow with how well fed the body is, and beat slowly. A starving body goes dull. Light organs glow while the sun is feeding them, and go dark at night.
- **Movement shows.** Tails wave and legs step, faster when the body moves. A chain of segments moves as one: a wave runs down a jointed tail or a tentacle, and whatever hangs from a segment rides with it. A jointed leg swings as one leg. Legs step in a gait: left against right, each pair a beat behind the one in front, the spokes of a ring in turn.
- **Symmetry shows.** Mirrored parts and the spokes of a ring are drawn alike, so a two-sided or a radial body reads as one at a glance, and in silhouette.
- **Growth shows.** A newborn is a larva: the core and the parts nearest it, small. It swells over its first 3 seconds, then adds parts stage by stage until it is grown; a new shape is grown for each stage (four per genome at most).
- **Near means more.** How finely a body is built goes by how big it looks from where you are, not by how many parts it has.

The part's shape gene still shows through: a cube-shaped tail is a square-sectioned tail, a cone-shaped pad is a pointed pad.

Not yet: skin that truly flows between parts (the concept renders used blended surfaces, which cost too much for hundreds of bodies), a fade when a being dies, and tissue wear with age.
