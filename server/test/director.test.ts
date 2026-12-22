/** Which music plays when (client/src/sound/director.ts). */
import { describe, expect, it } from 'vitest';
import { Director, wishes, type Scene } from '../../client/src/sound/director';

const calm: Scene = { deep: 0, flying: false, hour: 0.5, night: false };
/** Ask four times a second from `from` to `to`; the cues in the order they came. */
function run(d: Director, scene: Scene, from: number, to: number): string[] {
  const heard: string[] = [];
  for (let t = from; t < to; t += 0.25) {
    const cue = d.choose(scene, t)?.cue ?? 'rest';
    if (heard[heard.length - 1] !== cue) heard.push(cue);
  }
  return heard;
}

describe('the music director', () => {
  it('puts what is happening before the place, and the place before the hour', () => {
    const all = wishes({ made: { id: 1, far: 10 }, great: { id: 2, grand: 1 }, kin: { id: 3, song: [0, 1, 0, 1] }, deep: 9, flying: true, hour: 0.25, night: true });
    expect(all.map((w) => w.cue)).toEqual(['danger', 'monument', 'kin', 'deep', 'flight', 'dawn', 'night', 'explore']);
  });

  it('rests between stretches of wandering music', () => {
    expect(run(new Director(), calm, 0, 300)).toEqual(['explore', 'rest', 'explore']);
  });

  it('greets a structure once, then lets it be', () => {
    const d = new Director();
    expect(run(d, { ...calm, great: { id: 5, grand: 0.5 } }, 0, 120)).toEqual(['monument', 'explore']);
  });

  it('does not pass the same music from one structure to the next', () => {
    const d = new Director();
    run(d, { ...calm, great: { id: 5, grand: 0.5 } }, 0, 82);
    expect(run(d, { ...calm, great: { id: 6, grand: 0.5 } }, 82, 200)).toEqual(['explore']);
    expect(d.choose({ ...calm, great: { id: 6, grand: 0.5 } }, 300)?.cue).toBe('monument');
  });

  it('does not flicker between cues, but danger cuts in at once', () => {
    const d = new Director();
    d.choose(calm, 0);
    expect(d.choose({ ...calm, flying: true }, 5)?.cue).toBe('explore');
    expect(d.choose({ ...calm, made: { id: 1, far: 8 } }, 6)?.cue).toBe('danger');
    expect(d.choose(calm, 10)?.cue).toBe('danger');
    expect(d.choose(calm, 40)?.cue).toBe('explore');
  });

  it('grows more dangerous as a Made comes nearer', () => {
    const far = wishes({ ...calm, made: { id: 1, far: 25 } })[0]!, near = wishes({ ...calm, made: { id: 1, far: 8 } })[0]!;
    expect(near.intensity!).toBeGreaterThan(far.intensity!);
  });
});
