# How an Emergent becomes an animal on the screen

Nothing is sculpted. The genome grows parts ([GROWTH.md](GROWTH.md)); the client reads those parts as anatomy, grows one continuous body from them, and covers it. Every Emergent in the world is drawn this way, at every distance.

| Step | File in `client/src/creature/` | What it does |
| --- | --- | --- |
| Skin genes to pigment | `skin.ts` | What covers it, what colours it, how wet, how hairy |
| Parts to anatomy | `anatomy.ts` | Soft volumes that run into each other (a thigh out of a haunch, a jaw out of a skull) and the hard or thin things set into them (eyes, teeth, claws, leaves, fins) |
| Anatomy to a surface | `flesh.ts`, `form.ts` | Finds the surface of all the volumes on a grid; works out colour, shade in the folds, and what each point is made of |
| Packing | `pack.ts` | 80 bytes a point instead of 152 |
| Motion | `motion.ts`, `material.ts` | Swimming, stepping, wing beats, blinking: done in the shader from numbers each point carries |
| Surface to light | `skinShader.ts`, `hide.ts` | Scales, plates, warts, wrinkles, pores, marks, wet film, light through thin skin, eyes, horn, leaf veins, living light |
| Who wears what | `wardrobe.ts`, `fleshWorker.ts`, `batch.ts` | Grows shapes in workers and picks how fine each body is drawn |

## What decides the look

- **Pigment, not paint.** Animals are coloured by a few pigments: a dark back, a pale belly, dark or pale marks. The lineage's hue leans the whole skin its way and shows in full only where it is meant to be seen: fins, light organs, the rim of an eye, living light.
- **Covering.** One of eight: pores, leather, warts, beads, scales, plates, chitin or hair. Skin has genes of its own (`server/src/sim/skin.ts`), inherited and crossed like the rest; a genome from before them has a skin made up from its body plan. They are worn in steps, so close kin still share one grown shape. What a hide is good for is in [BALANCE.md](BALANCE.md).
- **No plain blobs.** A core with nothing growing ahead of it narrows to a snout with a small lipped mouth and feelers, and every core has gill slits down its flanks. An armour plate is a low shield let into the skin with lesser scutes round its edge.
- **Shape genes choose the build.** A mouth is jaws, a beak or a round mouth with rings of teeth; a light organ is a great leaf, a frond or a rosette; armour is a horn, a sail or a spined plate.
- **Song and display** set folds, ribs, crest and how bold the marks are, as before.
- **In the dark** the core shows through the flesh, lights lie in swarms in the skin (more of them the bolder the display), and leaves are lit along their veins. A starving body goes dim.

## How fine

| Cells along the body | Who | Triangles, median | Time to grow, median |
| --- | --- | --- | --- |
| 130 | up to 6 whose edge is within 16 m, with hair | 80,000 | 340 ms |
| 56 | the 40 that look biggest | 17,000 | 76 ms |
| 20 | everyone else | 2,200 | 20 to 30 ms |
| 11 | those a few pixels across | 760 | 15 ms |

The 56 and 20 rows also have a budget of points (`MID_POINTS`, `FAR_POINTS` in `wardrobe.ts`), spent on the biggest first: a leafy plant has several times the points of an animal, and a mat of them could fill the frame alone.

(December 27, 2026, Node on a shared cloud machine, grown bodies of the bestiary and the live world.) At a normal distance the 56-cell body can hardly be told from the 130-cell one, because scales and pores are drawn per pixel, not built.

Two beings that grow the same parts in the same skin share one shape (`shapeKey`): 1,500 live beings needed about 1,200. A new page grows them in 2 to 4 workers, what you look at first, and has them all in about 15 seconds on two workers; a being is not drawn until its first shape is there. If workers can't start, the page grows the plainer shapes itself, one a frame.

The dial `look.flesh` is how many wear full detail; 0 is none.

## On the bench

The body studio draws at 56 cells, and at 130 with **Full detail** ticked. The tanks and the lab draw at 34.

## Heads

A chain of mouths is drawn as a neck, and only its end opens. The head at the end of a curled neck is carried level. On a two-sided body, eyes that grow from the trunk are drawn on the nearest head, behind the jaws and on the side they grew on; this is only looks, the rules still see them where they grew. Any eye finds its way out to the surface of the flesh round it, and is at least half the size of what bears it. Disc and cube mouths are broad jaws, a blade is a beak, a cylinder is a round lamprey mouth. Snouts are longer on a fine hide and blunter on a coarse one.

## The colour of a people

Living hues sit close together on the gene's wheel, so `client/src/look/kin.ts` runs that wheel round seven times when it draws: a small drift becomes a change of colour, and kin still match. Skin takes it from a ring of animal pigments (`kinPigment`: rust, sand, ochre, moss, sea green, slate blue, plum, maroon), lights and marks from the full wheel (`kinTint`). Buildings, rafts and the panels use the same tint, so a people can be matched to what it made. Rules go by the gene itself.

## How a walker is built

The rules grow every part straight off one round core. In the water that makes a fair fish. On legs it made a face painted on an egg, which is most of what looked wrong about the first herds. `carriage.ts` moves the parts of a two-sided body with legs to where an animal has them: a trunk slung between shoulders and hips, pairs of legs shared out along it, a neck, a head level at its end, the eyes on that head, and a tail if none has grown. How long the neck, trunk and tail are comes from the skin genes, so kin look alike. Only the look moves: what a body can do, where it is hit and what the rules see are as grown.

- No head outgrows the chest that carries it, and mouths are nearly shut at rest.
- A chain of eyes is a stalk with one eye at its end, standing up from the head.
- Hair thins out hair by hair where a coat ends, and none grows close round an eye.
- The surface grid (`surface` in `flesh.ts`) leaves room for soft volumes to swell where they melt together. Without that room the highest point of a body was sliced flat.

## How a swimmer is built

Lineages in the sea had shrunk their cores to almost nothing and swelled what hung on them, since the rules pay for organs and not for a trunk. Drawn as grown, that was a lump on drooping tails. A two-sided body that swims by its tails is now one smooth length from snout to tail (`swimmer` in `carriage.ts`):

- The trunk is sized by the whole body, and no organ looks bigger beside it than `MOST` allows.
- A tail on the midline runs straight behind; paired ones are held out as flippers. A body with no middle tail ends in one, and every tail ends in a fin.
- An eye on the midline is worn as a pair. Every being sees a little without an eye (the least `sight` in `genome.ts`), so one that grew none has small plain eyes.
- A body noses up or down as it climbs or sinks, but no steeper than `STEEPEST` (`render.ts`). They used to hang head down.

Animals that are not two-sided are drawn as grown.

## How a plant is built

About half of all life has light organs and nothing to go about with (`rooted` in `carriage.ts`: no tail, leg or bladder). Until December 28 these had an animal's trunk, snout and gill slits with leaves stuck on, and read as lumps. Now (`plant`):

- The core is a stem (`standing` in `anatomy.ts`) that swells at its foot, with young leaves at its top. Its height, girth and swelling come from the skin genes.
- Roots spring from the foot, whatever part they grew on. Light organs are boughs shared out round the top.
- A mouth on a plant is a trap: two hinged leaves, red inside, with a comb of teeth. The rules already let such a plant bite what touches it.

A plant takes 20 to 30% fewer triangles this way than it did.

## Feet that go somewhere

Legs used to step on a clock, so a creature that stood still marched on the spot. `gait.ts` now steps them by the ground covered: a stride's length moves the step on by one stride, jostling back and forth cancels out, and a body at rest stands. Tails keep a clock of their own, since swimming in place is what a tail does. The bench is a treadmill, so there the legs step at the speed you set.
