/**
 * Run the petri dish headless and print how life is doing.
 *   npm run evolve -- [ticks=30000] [seed=1]
 */
import { census, createWorld, mulberry32, step, topOf } from '../src/sim/index';

const ticks = Number(process.argv[2] ?? 30000);
const seed = Number(process.argv[3] ?? 1);
const rng = mulberry32(seed);
const world = createWorld(rng);
const t0 = Date.now();
for (let i = 1; i <= ticks; i++) {
  const d = step(world, rng);
  for (const c of d.chronicle) console.log(`  [tick ${c.tick}] ${c.text}`);
  if (i % Math.max(1, Math.floor(ticks / 15)) === 0) {
    const c = census(world);
    let tallest = 0, stacked = 0;
    for (const p of world.pieces.values()) {
      tallest = Math.max(tallest, topOf(p));
      if (p.restsOn) stacked++;
    }
    console.log(
      `tick ${i}: pop ${c.population} food ${c.food} gen ${c.maxGeneration} parts ${c.meanParts.toFixed(2)} species ${c.species} predators ${c.predators} producers ${c.producers}` +
        ` pieces ${world.pieces.size} (${stacked} stacked, tallest ${tallest.toFixed(1)})`,
    );
  }
}
console.log(`${ticks} ticks in ${((Date.now() - t0) / 1000).toFixed(1)}s (${(ticks / ((Date.now() - t0) / 1000)).toFixed(0)} ticks/s)`);
