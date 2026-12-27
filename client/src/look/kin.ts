import * as THREE from 'three';

/**
 * The colour a people is drawn in. All life here comes from few founders and hue drifts slowly, so living peoples
 * sit close together on the wheel of the gene. Drawn as it is, that is one green world. So the wheel is run round
 * several times: a drift too small to see becomes a change of colour, kin still look like kin, and nothing in the
 * rules changes, which go by the gene itself.
 */
const TURNS = 7;
export const kinTint = (hue: number) => ((((hue * TURNS) % 1) + 1) % 1);

/** The same ring in pigments real animals carry, for skin: rust, sand, ochre, moss, sea green, slate blue, plum, maroon. */
const RING = ['#9a4a22', '#b98a4e', '#a8892c', '#66752c', '#3b7263', '#3f6480', '#5d4a5e', '#7a2f2c'].map((c) => new THREE.Color(c));
export function kinPigment(hue: number): THREE.Color {
  const at = kinTint(hue) * RING.length, i = Math.floor(at) % RING.length;
  return RING[i]!.clone().lerp(RING[(i + 1) % RING.length]!, at - Math.floor(at));
}
