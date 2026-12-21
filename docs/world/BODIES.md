# Readable bodies

How an Emergent is drawn (`client/src/bodies.ts`). Nothing here changes the simulation: the genome says how a body grows ([GROWTH.md](GROWTH.md)), and the renderer draws the parts it has grown so far, their shape, size and place. This is only how that reads to the eye, so that you can tell what a being is and how it is doing without clicking on it.

- **One body.** Every part is rounded, and a blob of flesh fuses each part to the one it grows from. The whole body is one mesh (one draw call a being; it used to be one per part).
- **A tissue for each organ.**

| Organ | How it looks |
| --- | --- |
| Core | A glowing kernel in the lineage's colour, in every body at every size |
| Light organ | A flat pad in the lineage's colour: the colour of the light it drinks, which kin share and other colours don't |
| Armour | A pale, matte plate |
| Mouth | Dark red, with lips |
| Eye | A glossy white ball with a pupil |
| Store | Amber |
| Tail | Long and tapering |
| Leg | Thin, with a knee and a dark foot |
| Lantern | A bulb on a short stalk in the lineage's own colour; it glows in the dark and in the deep, pulsing slowly |
| Ear | A grey cupped dish, open the way it faces |
| Voice | A banded throat sac |
| Grip | A jointed arm with a pair of dark claws; a nutrient it holds is drawn in them |
| Float | A clear, taut bladder tinted with the lineage's colour; the body hangs under it |
| Root | Thin pale cords splaying from the base into the ground |
| Lobe | A folded, rosy kernel; it pulses slowly, and shines while its being thinks |

The last seven and what they do are in [ORGANS.md](ORGANS.md). A call is drawn as a ring spreading from the caller in its lineage's colour. A flyer is drawn banking into its turns, its face-up plates (its wings) beating while it beats them, with a soft shadow on the ground or the water below it: see [FLIGHT.md](FLIGHT.md).

- **Pattern shows.** Soft tissue (core, flesh, tails, legs, stalks) carries the being's heritable pattern: bands, spots, a dark back, in dark or pale marks of its lineage's own colour, drawn as boldly as its ornament gene says. Colour still says ancestry alone; the pattern says species and individual. A bold display costs its wearer and draws hunters, and pays only in mates. When two beings have a young together, a thread of light runs from each to it and a ring spreads from it. See [MATES.md](MATES.md).

The three newer shapes are drawn as what they are for: a **capsule** is a rounded segment, a **disc** a flat plate or pad, a **blade** a fin or a leaf.

- **Energy shows.** The core and the stores glow with how well fed the body is, and beat slowly. A starving body goes dull. Light organs glow while the sun is feeding them, and go dark at night.
- **Movement shows.** Tails wave and legs step, faster when the body moves. A chain of segments moves as one: a wave runs down a jointed tail or a tentacle, and whatever hangs from a segment rides with it. A jointed leg swings as one leg. Legs step in a gait: left against right, each pair a beat behind the one in front, the spokes of a ring in turn.
- **Symmetry shows.** Mirrored parts and the spokes of a ring are drawn alike, so a two-sided or a radial body reads as one at a glance, and in silhouette.
- **Growth shows.** A newborn is a larva: the core and the parts nearest it, small. It swells over its first 3 seconds, then adds parts stage by stage until it is grown; the mesh is rebuilt at each stage (four per genome at most) and the old one freed.
- **Big means more.** A body of many parts is built from plainer pieces. The first cell is 548 triangles (it was 780), a giant of 58 parts about 8,000, and the bodies of an evolved world average 1,750 to 2,000 each, where the old ones averaged 2,300.

The part's shape gene still shows through: a cube-shaped tail is a square-sectioned tail, a cone-shaped pad is a pointed pad.

Not yet: skin that truly flows between parts (the concept renders used blended surfaces, which cost too much for hundreds of bodies), a fade when a being dies, and tissue wear with age.
