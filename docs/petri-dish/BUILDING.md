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

## Plans: recipes that kin build together

Code: `server/src/sim/recipe.ts` (the recipe language), `foundSite()`, `workOnSite()` and `noticeSite()` in `server/src/sim/world.ts`, the `site` table in `server/src/schema.ts`.

Free-form building drops one piece where a being happens to be. A **recipe** is a heritable plan for a whole structure, written as a small tree of operators that expands into an ordered list of pieces. Complexity lives in the recipe, not in the data: a ring of twelve columns under a slab is three nodes.

```json
{ "v": 1, "root": { "op": "stack", "of": [
  { "op": "ring", "n": 6, "r": 2.5, "of": { "op": "piece", "shape": "column", "w": 0.6, "h": 2, "d": 0.6 } },
  { "op": "piece", "shape": "block", "w": 1, "h": 0.35, "d": 1, "fit": true }
] } }
```

| Operator | What it does |
|---|---|
| `piece` | One piece. With `fit`, it is sized to cover whatever is below it in a stack (a lintel, a roof slab) |
| `stack` | Children on top of each other |
| `row` | `n` copies side by side with a `gap` |
| `ring` | `n` copies around a circle of radius `r`, each facing along it |
| `tower` | `n` levels of the same thing, each scaled by `shrink` and turned by `turn` |

- **Recipes are genes** (`genome.recipe`, optional). About a third of primordial cells start with a simple one (a gate, a ring of columns, a stepped pile, a wall). Mutation jitters its numbers and sometimes changes its structure, by wrapping part of it in a new operator (a wall becomes a ring of walls, a ring gets a roof) or unwrapping one. A lineage can also gain its first recipe or lose it.
- **Sites.** A being with a recipe may mark out a site on the floor beneath it, from whatever height it lives at. (At first a site could only be founded down on the floor. The live world then evolved into light-eaters that never leave the upper water, and although most of them carried a plan, almost none was ever started.) The plan then lives at the site, not in the being, so it outlives its founder.
- **Kin build it together.** Well-fed builders sense the next piece wanted at a nearby kin site and swim to it. Each visit puts spare energy toward that piece, and it appears once it is paid for, so a big lintel takes several visits or several builders. Pieces go exactly where the plan says, lowest first.
- **Protection.** A site's pieces don't weather while it is being worked on. An unfinished site nobody visits for 4,000 ticks is abandoned. A finished structure is protected for an hour (36,000 ticks), up to 16 at once, and then left to the elements.
- **Budgets.** `sanitizeRecipe()` clamps every recipe, and expansion stops at 72 pieces, scales a plan down to a radius of 8 and keeps it below the surface. A recipe from any source, including a future language tier, goes through the same guard.
- **Client.** Pieces still to be built show as faint ghosts, with the next one pulsing. The Plans panel has three sections, each entry with a small picture of the finished thing: structures rising now, structures built (while they are protected), and the plans living beings carry, most common first. Click a rising or built structure to mark it in the dish with a ring and a beam and turn the camera to it. Click a carried plan to select a being that carries it: its plan is drawn on the floor beneath it and described in the inspector.
- **Chronicle**: the first site, the first time someone other than the founder adds a piece, the first completed structure, and every completed structure of 8 pieces or more.

In headless runs the first planned structure is usually complete within a few hundred ticks, and a dozen or more stand after 10,000. Populations are about the same as without plans.

Adding the `site` table is additive, like `piece` was. Beings born before this change have no recipe; their descendants can gain one by mutation.

## Deliberately simple for now

- Pieces only turn about the vertical axis. The table stores a full quaternion, so tilted pieces, arches and joints don't need a table change later.
- A piece rests on the highest surface under its footprint and never topples: think mortar, not physics. Cantilevers are allowed.
- Collision treats every piece as a box (a column uses a square footprint).
- Free-form building is reflexive and local. Plans are inherited and mutated, never reasoned about: no being designs a structure yet.
- The dish is 14 units tall, which caps structures.

## Deploying

Adding the `piece` table is an additive migration. Tested locally with SpacetimeDB 2.18 standalone: publishing this module over a running world kept the world (the tick carried on) and building started straight away. Beings born before the change get the default style and a small `build` gene when their genome is read.

## Toward complex structures

These are the next steps toward architecture. A separate design thread covers the longer path.

1. **Pieces as a vocabulary, not cubes.** Add wedges, arches, slabs with openings, and later parametric or procedural pieces (lofted curves, extrusions), so geometry can grow complex without voxels.
2. **Joints and tilt.** Let pieces attach at angles to faces and edges, not only on top, so domes, buttresses and ramps become possible.
3. **Structures as things.** Group connected pieces into structures with an identity, an owner lineage and properties such as height, enclosure and symmetry. That gives the chronicle and selection something to talk about.
4. **Reasons to build.** Enclosed spaces that shelter better, heights that reach the light, structures that store food. Selection then favours building for a purpose.
5. **Authored plans.** Recipes exist now, but only mutation writes them. Next, a higher cognition tier proposes a recipe (through a reducer, validated by `sanitizeRecipe()`), and the recipe language gains operators: mirrored wings, arches, solids that cut into other solids.
6. **Bigger world, real physics.** Taller worlds and terrain, then stability checks so impossible structures fall.
