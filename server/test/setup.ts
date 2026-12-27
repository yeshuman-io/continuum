/**
 * The tests check the rules, not the size of the shipped world. They run on the small
 * world the rules were first written for (560 beings and what feeds that many), so a
 * test that lets life run for thousands of ticks stays fast. A test that wants the
 * shipped numbers calls `resetClimate()`. The rules that decide where a young one comes to
 * rest (`room`, `carry`) are off here, so a test of any other rule gets every birth it expects
 * and beside the parent; test/spread.test.ts turns them on.
 */
import { beforeEach } from 'vitest';
import { setClimate, type Climate } from '../src/sim/climate';

export const SMALL_WORLD: Partial<Climate> = { seaBeings: 320, landBeings: 240, foodRate: 24, foodMax: 450, ventFood: 70, seaMinerals: 80, rain: 260, showers: 8, bloomFood: 1, bloomHold: 12, room: 0, carry: 0, sky: 0, blight: 0, hides: 0, soak: 0, landfall: 0, graze: 0, grazers: 0 };

setClimate(SMALL_WORLD);
beforeEach(() => setClimate(SMALL_WORLD));
