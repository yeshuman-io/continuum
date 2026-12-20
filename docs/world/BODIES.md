# Readable bodies

How an Emergent is drawn (`client/src/bodies.ts`). Nothing here changes the simulation: the genome still says which parts a body has, their shape, size and place. This is only how that reads to the eye, so that you can tell what a being is and how it is doing without clicking on it.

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

- **Energy shows.** The core and the stores glow with how well fed the body is, and beat slowly. A starving body goes dull. Light organs glow while the sun is feeding them, and go dark at night.
- **Movement shows.** Tails wave and legs step, faster when the body moves.
- **Growth shows.** A newborn is a bud that swells to full size over its first 18 seconds.

The part's shape gene still shows through: a cube-shaped tail is a square-sectioned tail, a cone-shaped pad is a pointed pad.

Not yet: skin that truly flows between parts (the concept renders used blended surfaces, which cost too much for hundreds of bodies), a fade when a being dies, and tissue wear with age.
