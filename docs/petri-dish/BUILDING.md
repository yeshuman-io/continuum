# Building: the first step toward architecture

The long-term vision is that Emergents organise and raise monumental places: temples, brutalist megastructures, shaped mountainscapes. This step gives today's petri-dish beings the smallest version of that: they can lay building pieces, and pieces stack. Building is a gene, so whether and how a lineage builds is something evolution decides.

Continuum is not a voxel game, and this is not a grid. A piece has a continuous position, a rotation (a quaternion) and its own size on each axis.

![Beings building around the nutrient vents](building.jpg)

## How it works

Code: `server/src/sim/build.ts` (geometry), `layPiece()` and `noticeBuilding()` in `server/src/sim/world.ts`, the `piece` table in `server/src/schema.ts`.

- **The urge to build** is a behaviour gene, `build` (0 to 1.5). It starts small and drifts like the other genes. A builder is drawn toward nearby pieces, its own lineage's most of all, and a well-fed builder sinks toward its work.
- **Laying a piece.** When a builder is well fed and within reach of a surface, the reflex tier may decide to `build`. The piece drops beneath the being and settles on the highest surface under its footprint: the floor or the top of other pieces. The builder ends up standing on what it laid, so towers lift their builders.
- **Style is heritable** (`genome.style`): piece shape (`block` or `column`), width, height and depth, a `turn` added to each piece's rotation, and `align`, which blends between facing where the builder swims (0) and lining up with the piece below (1). Mutation jitters all of these, so lineages develop their own architecture: neat aligned stacks, twisting spirals, scattered rubble.
- **Cost and benefit.** A piece costs 1.2 energy plus 2.5 per unit of volume. A being touching a structure is sheltered: predators need three times the bite to eat it. Pieces are solid, so beings swim around them.
- **Weathering.** A piece with nothing resting on it crumbles after 3,000 ticks (about 5 minutes), and the oldest loose pieces go first above 900 pieces. Structures last while they keep growing.
- **Nutrients** that well up inside a structure, or in a crack too narrow for a being to reach, come out on top of it instead. Without this, structures around the vents walled off the food and populations crashed.
- **Chronicle**: the first piece, the first stack, the first time relatives build on each other's work, and height records at 2, 4, 7, 10 and 13 units.

In headless runs (`npm run evolve`) the first piece appears within about 50 ticks and the first stack soon after. Structures cluster around the nutrient vents, reach 5 to 10 units within a few thousand ticks and sometimes touch the surface (14). Populations stay healthy. The `build` gene mostly hovers around 0.05 to 0.25, so building roughly pays for itself today but isn't strongly selected for.

## Deliberately simple for now

- Pieces only turn about the vertical axis. The table stores a full quaternion, so tilted pieces, arches and joints don't need a table change later.
- A piece rests on the highest surface under its footprint and never topples: think mortar, not physics. Cantilevers are allowed.
- Collision treats every piece as a box (a column uses a square footprint).
- Building is reflexive and local. No being plans a structure, and there is no notion yet of "a structure" as a whole.
- The dish is 14 units tall, which caps structures.

## Deploying

Adding the `piece` table is an additive migration. Tested locally with SpacetimeDB 2.18 standalone: publishing this module over a running world kept the world (the tick carried on) and building started straight away. Beings born before the change get the default style and a small `build` gene when their genome is read.

## Toward complex structures

These are the next steps toward architecture. A separate design thread covers the longer path.

1. **Pieces as a vocabulary, not cubes.** Add wedges, arches, slabs with openings, and later parametric or procedural pieces (lofted curves, extrusions), so geometry can grow complex without voxels.
2. **Joints and tilt.** Let pieces attach at angles to faces and edges, not only on top, so domes, buttresses and ramps become possible.
3. **Structures as things.** Group connected pieces into structures with an identity, an owner lineage and properties such as height, enclosure and symmetry. That gives the chronicle and selection something to talk about.
4. **Reasons to build.** Enclosed spaces that shelter better, heights that reach the light, structures that store food. Selection then favours building for a purpose.
5. **Blueprints.** Higher cognition tiers propose a plan (a small program or grammar of pieces) that many beings carry out together. That is where cooperation and monumental scale start.
6. **Bigger world, real physics.** Taller worlds and terrain, then stability checks so impossible structures fall.
