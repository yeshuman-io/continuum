/** The air: a wind, and where it rises and sinks (see sim/wind.ts). */
import { describe, expect, it } from 'vitest';
import { AIR_CEILING, airAt, GLIDE_SINK, groundAt, SEA_LEVEL, thermalsNear, thermalStrength, WARM_SPEED, windAt, WORLD_RADIUS } from '../src/sim/index';

describe('the air', () => {
  it('has a wind that swings round and is slower near the ground and still under water', () => {
    const a = windAt(0), b = windAt(400);
    expect(Math.hypot(...a)).toBeGreaterThan(2);
    expect(Math.hypot(...a)).toBeLessThan(8);
    expect(Math.abs(Math.atan2(a[0], a[1]) - Math.atan2(b[0], b[1]))).toBeGreaterThan(0.5);
    const low = airAt(0, SEA_LEVEL + 0.5, 0, 0), high = airAt(0, SEA_LEVEL + 40, 0, 0);
    expect(Math.hypot(low[0], low[2])).toBeLessThan(Math.hypot(high[0], high[2]) * 0.6);
    expect(airAt(0, SEA_LEVEL - 3, 0, 0)).toEqual([0, 0, 0]);
  });

  it('rises where the wind blows up a slope and sinks in the lee', () => {
    const t = 0, [wx, wz] = windAt(t);
    let windward = 0, lee = 0, n = 0;
    for (let x = -WORLD_RADIUS; x <= WORLD_RADIUS; x += 7) for (let z = -WORLD_RADIUS; z <= WORLD_RADIUS; z += 7) {
      if (Math.hypot(x, z) > WORLD_RADIUS) continue;
      // away from any thermal that is up, so that only the slope is at work
      if (thermalsNear(x, z, 40).some((th) => thermalStrength(th, t) > 0 && Math.hypot(th.x - x, th.z - z) < th.radius * 2.3)) continue;
      const g = groundAt(x, z);
      if (g < SEA_LEVEL + 3) continue;
      // the air follows the water where the ground is under it
      const top = (px: number, pz: number) => Math.max(groundAt(px, pz), SEA_LEVEL);
      const climb = wx * (top(x + 4, z) - top(x - 4, z)) / 8 + wz * (top(x, z + 4) - top(x, z - 4)) / 8;
      const up = airAt(x, g + 5, z, t)[1];
      if (climb > 1.5) { expect(up).toBeGreaterThan(1); windward++; }
      if (climb < -1.5) { expect(up).toBeLessThan(-0.5); lee++; }
      n++;
    }
    expect(windward).toBeGreaterThan(20);
    expect(lee).toBeGreaterThan(20);
    expect(n).toBeGreaterThan(windward + lee);
  });

  it('has thermals over dry land only, each coming and going, strong enough to climb in', () => {
    const all = thermalsNear(0, 0, WORLD_RADIUS);
    expect(all.length).toBeGreaterThan(50);
    for (const th of all) expect(th.ground).toBeGreaterThan(SEA_LEVEL);
    const th = all[0];
    let on = 0, best = 0;
    for (let t = 0; t < th.period; t += th.period / 40) {
      const s = thermalStrength(th, t);
      if (s > 0) on++;
      // in the core, clear of the ground, and compared with the same place just outside it
      const core = airAt(th.x, th.ground + 20, th.z, t)[1] - airAt(th.x + th.radius * 2.5, th.ground + 20, th.z, t)[1];
      best = Math.max(best, core);
    }
    expect(on).toBeGreaterThan(15);
    expect(on).toBeLessThan(35);
    expect(best).toBeGreaterThan(GLIDE_SINK * 2);
  });

  it('settles over open water, rises over a warm place, and gives out at the ceiling', () => {
    expect(airAt(0, SEA_LEVEL + 20, 0, 0)[1]).toBeLessThan(0);
    const warm = [{ x: 0, z: 0, top: SEA_LEVEL + 6, radius: 5 }];
    expect(airAt(0, SEA_LEVEL + 20, 0, 0, warm)[1]).toBeGreaterThan(WARM_SPEED * 0.6);
    expect(airAt(45, SEA_LEVEL + 20, 0, 0, warm)[1]).toBeLessThan(0);
    const th = thermalsNear(0, 0, WORLD_RADIUS)[0];
    for (let t = 0; t < 400; t += 10) expect(airAt(th.x, AIR_CEILING + 5, th.z, t)[1]).toBeLessThan(0);
  });

  it('is nearly still inside a rising column, so what circles in one is not blown out of it', () => {
    const th = thermalsNear(0, 0, WORLD_RADIUS)[0];
    let t = 0;
    while (thermalStrength(th, t) < 1) t += 5;
    const inside = airAt(th.x, th.ground + 30, th.z, t), outside = airAt(th.x + th.radius * 3, th.ground + 30, th.z, t);
    expect(Math.hypot(inside[0], inside[2])).toBeLessThan(Math.hypot(outside[0], outside[2]) * 0.3);
  });
});
