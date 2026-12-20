/**
 * Run the world headless and print how life is doing.
 *   npm run evolve -- [ticks=30000] [seed=1]
 */
import { census, createWorld, describeRecipe, groundAt, mulberry32, onLand, phenotype, planOf, SEA_LEVEL, step, topOf } from '../src/sim/index';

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
    let ashore = 0, walkers = 0, plants = 0, highest = 0, landPieces = 0;
    for (const b of world.beings.values()) {
      const g = world.lineage.get(b.id)!.genome;
      if (!onLand(b, g)) continue;
      ashore++;
      if (phenotype(g).walk > 0) walkers++;
      if (phenotype(g).photo > 0) plants++;
      highest = Math.max(highest, b.y - SEA_LEVEL);
    }
    for (const p of world.pieces.values()) if (groundAt(p.x, p.z) >= SEA_LEVEL) landPieces++;
    console.log(`    on land: ${ashore} beings (${walkers} with legs, ${plants} light-eaters), highest ${highest.toFixed(1)} above the sea, ${landPieces} pieces`);
    let planners = 0;
    for (const l of world.lineage.values()) if (l.genome.recipe) planners++;
    const sites = [...world.sites.values()];
    console.log(`    ${planners} beings carry a plan; ${sites.filter((s) => s.done).length} structures standing, ${sites.filter((s) => !s.done).length} under way` +
      sites.filter((s) => s.done).map((s) => `\n      built: ${describeRecipe(s.recipe)} (${planOf(s).pieces.length} pieces, ${planOf(s).height.toFixed(1)} tall)`).join('') +
      sites.filter((s) => !s.done).map((s) => `\n      ${describeRecipe(s.recipe)}: ${s.progress}/${planOf(s).pieces.length}`).join(''));
  }
}
console.log(`${ticks} ticks in ${((Date.now() - t0) / 1000).toFixed(1)}s (${(ticks / ((Date.now() - t0) / 1000)).toFixed(0)} ticks/s)`);
