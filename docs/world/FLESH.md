# Emergents in full detail

`client/src/flesh.ts` draws the body a genome grows as one continuous skin instead of joined pieces. So far it is on the bench only: tick **Full detail** in the body studio. The world still draws the plain bodies of `bodies.ts`.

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

So it suits the few Emergents near you, not all 1,500. To use it in the world it has to be built in a worker, a body at a time, and swapped in as you come close.
