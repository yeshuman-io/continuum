# The look

The world is drawn like a nature film: a low warm sun, air you can see, rock you could climb, a sea with weight. Everything is worked out from formulas as it is drawn. There are no image files.

## Parts and dials

The look is made of parts, each with a strength from 0 to 1 in the console (F5, group "The look", or `set look.haze 0.5`). At 0 a part draws nothing, and the world looks as it did before that part existed.

| Dial | What it does | Where |
| --- | --- | --- |
| `look.light` | A lower, warmer sun with deeper shade | `skyAt` in `scenery.ts` |
| `look.shafts` | Beams through gaps, and curtains of light under the sea | `look/post.ts` |
| `look.haze` | Air that thickens with distance and lies low. Under the sea, water that takes the light | `look/post.ts` |
| `look.sky` | Clouds with body, and the milky way | `Heavens` in `scenery.ts` |
| `look.contact` | Shade where things meet | `look/post.ts` |
| `look.ground` | Rock, cracks, pebbles, lichen | the land's material in `scenery.ts` |
| `look.water` | Swell, light through the crests, foam | the water in `scenery.ts` |
| `look.glowSea` | Living light in the sea at night | the water in `scenery.ts` |
| `look.cover` | Grass, kelp and stones near you | `look/cover.ts` |
| `look.motes` | Dust in the sun, fireflies, specks falling through the sea | `look/life.ts` |
| `look.flocks` | Far-off flocks and shoals: scenery, not Emergents | `look/life.ts` |
| `look.flesh` | Full detail on the few Emergents nearest you | `creature/wardrobe.ts` ([FLESH.md](FLESH.md)) |
| `look.skin` | Emergents' skin has a grain, lets light in and shifts colour at its edges | `bodyShader` in `bodies.ts` |
| `look.lens` | What is behind a picked Emergent goes soft when you are close to it | `look/post.ts` |
| `look.film` | Colour, contrast and a little shade at the edges | `look/post.ts` |

The strengths and the values every shader shares (the sun, the hour, the time) are uniforms in `look/look.ts`. A new part adds a line there, reads its uniform, and gets its dial by itself.

The look is only looks. The sun that feeds the beings is `sunAt` in the simulation, and the swell does not move anything: a floating wayfarer is drawn riding it (`seaLift`), but is where the server says.

## What it costs

- **Clouds** are painted onto a 1024 × 1024 picture of the sky, one sixteenth a frame, and all at once when the hour jumps. The sky and the sea's reflections then read that picture.
- **Rock** reads a small block of ready-made noise that holds its own slope (`look/noise.ts`), so a bumpy surface takes a few reads for each pixel and no repeated sums.
- **Shade** is worked out at half resolution and **beams** at a quarter.
- **Grass, kelp and stones** are one draw call a kind: a carpet that follows the eye. Each plant finds its place, its height and whether it grows at all from a picture of the ground (`look/land.ts`), on the graphics card, so the page does nothing for them. Above 60 metres they are not drawn.
- **Motes, flocks and shoals** move on the graphics card, one draw call each.
- A part at 0 skips its pass.

When frames come slowly, `render.autoResolution` first lowers the resolution. If it is still slow at the lowest, the look gives up its dearest parts one step at a time: first shade and lens, then ground, water, beams and the glowing sea (`NEEDS` in `look/look.ts`). They come back once there has been room for a while, and wait longer each time that proves too soon.

On December 22, 2026, on the live world with about 1,600 beings (software rendering), draw calls went from 286 to 290 a frame, and the page's own work did not grow. The cost on a real graphics card has not been measured yet: read it from the frame-rate reports (TELEMETRY.md).

## What the Emergents build

Pieces of structures and the Made are dressed stone (`client/src/look/stone.ts`), worked out in the shader from where a point lies on its piece: courses with mortar between on the big ones, worn edges, fluted columns, rain streaks, moss on land, weed and crust under the sea. The builders' colour leans the stone a third of the way toward it. The glow round a finished structure is a quarter of what it was, so the stone shows by day.
