/** What a being is doing in the air (see sim/flight.ts), for drawing it and for the panels. */
import { aloft, glideSpeed, inFlight, type FlightState, type Phenotype } from '@sim';
import type { BeingView, WorldSource } from './source';

/**
 * What a being is doing in the air, if it is up there, and how it is banked. Offline the world says so
 * itself; the live world keeps it on the server, so here it is worked out from where the being is and how
 * it moves: a winged body slower through the air than its best glide is beating its wings.
 */
export function airborne(src: WorldSource, b: BeingView, ph: Phenotype): { state: FlightState; roll: number } | undefined {
  const known = src.flight?.(b.id);
  if (known) return known;
  if (aloft(b, ph)) return { state: 'drift', roll: 0 };
  if (src.flight || !inFlight(b, ph)) return undefined;
  const s = Math.hypot(b.vx, b.vy, b.vz), glide = glideSpeed(ph);
  return { state: s < glide * 0.9 ? 'fly' : b.vy > 0.3 ? 'climb' : 'glide', roll: 0 };
}
