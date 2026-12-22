# Emergents in full detail

`client/src/flesh.ts` draws the body a genome grows as one continuous skin instead of joined pieces. In the world the few Emergents nearest you wear it (see below); all others are the plain bodies of `bodies.ts`. On the bench, tick **Full detail** in the body studio.

Nothing is sculpted. Every part the genome grows becomes a soft volume, volumes that touch run into each other, and the surface of them all is found on a grid. The surface then gets its relief, by what each part is: plates on armour, taut lobes on stores, rings on tails, folds where two parts meet, a crest down the back. Eyes, teeth, claws, leaves and light pads are pieces of their own, set into the flesh.

**Which genes set the relief.** No new genes yet. The four notes of a lineage's song set its scales (how strong, how large), folds and tail rings. Its display's pattern sets its veins and its eyes, and how bold the display is sets the crest. So kin share a skin, and a mutation can change it. Genes of their own for skin would let it evolve apart from song and display.

**Movement.** Each point carries the same animation values as the plain body, so the same material draws it and it walks and swims the same way.

## What it costs

Measured on December 22, 2026 in Node on a shared cloud machine: 15 bestiary bodies (larva and adult) and 58 bodies living in the world, all built without a bad number. The table counts the 73 grown ones.

| Grown body | Median | 9 in 10 under | Worst |
| --- | --- | --- | --- |
| Time to build | 0.64 s | 1.1 s | 1.6 s |
| Triangles | 110,000 | 149,000 | 211,000 |
| Memory | 6.8 MB | 9.2 MB | 13.3 MB |

So it suits the few Emergents near you, not all 1,500.

## In the world

`client/src/closeUp.ts` picks up to six whose edge is within 16 m: the one you picked first, then those that look biggest from where you are, with far less weight on what is out of view. One already in detail has to be clearly outdone to lose its place, and stays out to 20 m, so bodies don't flicker between the two.

The skins are grown one at a time in a worker (`fleshWorker.ts`), so the page doesn't wait. Until a skin is ready the plain body is drawn. Then the skin fades in over it, and the plain one is hidden. The last 12 skins are kept for when you come back. A body that reaches its next stage of life keeps its old skin until the new one has grown. If the worker can't start, everything stays plain.

The dial is `look.flesh` in the console (F5): lower is fewer bodies, 0 is none. When frames come slowly it is among the parts the game gives up by itself (`NEEDS` in `look/look.ts`).

Measured on December 22, 2026 with 1,500 Emergents, drawing stubbed: page work a frame was 4.0 ms with none in detail and 4.2 to 4.3 ms with six. Each one adds a draw call or two, and about 110,000 triangles (again for its shadow). The cost on a real graphics card has not been measured.
