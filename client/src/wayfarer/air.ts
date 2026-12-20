/**
 * The air made visible: motes with short tails that drift the way the air is
 * moving around the player. Pale ones show the wind; warm bright ones show air that
 * is rising (over a windward slope, in a thermal, above a finished structure)
 * and dim blue ones air that is sinking. A flyer reads them to find lift.
 *
 * The air itself is sim/wind.ts; this only samples it.
 */
import * as THREE from 'three';
import { airAt, groundAt, SEA_LEVEL, thermalsNear, thermalStrength, type Warm } from '@sim';

const COUNT = 900;
/** How far around the player streaks are drawn, and how many new ones are tried each frame. */
const REACH = 85;
const TRIES = 26;

const RISING = new THREE.Color(1, 0.78, 0.36), SINKING = new THREE.Color(0.35, 0.55, 1), WIND = new THREE.Color(0.75, 0.86, 1);

export class AirStreaks {
  private pos = new Float32Array(COUNT * 3);
  private vel = new Float32Array(COUNT * 3);
  private age = new Float32Array(COUNT).fill(1e9);
  private life = new Float32Array(COUNT).fill(1);
  private tint = new Float32Array(COUNT * 3);
  private next = 0;
  private lines: THREE.LineSegments;
  private motes: THREE.Points;
  /** 0..1: fainter on the ground, full in the air. */
  private level = 0;

  constructor(scene: THREE.Scene) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 6), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(COUNT * 6), 3));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 3;
    scene.add(this.lines);

    // a soft dot for the head of each streak: a hairline alone is hard to see against the land
    const dot = document.createElement('canvas');
    dot.width = dot.height = 32;
    const g = dot.getContext('2d')!;
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.4, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
    const heads = new THREE.BufferGeometry();
    heads.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
    heads.setAttribute('color', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
    this.motes = new THREE.Points(heads, new THREE.PointsMaterial({ size: 1.0, map: new THREE.CanvasTexture(dot), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.motes.frustumCulled = false;
    this.motes.renderOrder = 3;
    scene.add(this.motes);
  }

  /**
   * `at` is the player's body, `facing` the way the camera looks (an angle
   * about the vertical), `t` the world's time in seconds, `airborne` whether
   * the player is off the ground (the streaks are stronger then).
   */
  update(at: { x: number; y: number; z: number }, facing: number, t: number, warm: readonly Warm[], airborne: boolean, shown: boolean, dt: number) {
    this.lines.visible = this.motes.visible = shown;
    if (!shown) return;
    this.level += ((airborne ? 1 : 0.4) - this.level) * (1 - Math.exp(-dt * 2));

    // the columns of rising air in reach: half the streaks are put in them, so that they stand out as columns
    const columns: { x: number; z: number; radius: number; floor: number }[] = [];
    for (const th of thermalsNear(at.x, at.z, REACH)) if (thermalStrength(th, t) > 0.15) columns.push({ x: th.x, z: th.z, radius: th.radius, floor: th.ground });
    for (const w of warm) if (Math.hypot(w.x - at.x, w.z - at.z) < REACH) columns.push({ x: w.x, z: w.z, radius: w.radius + 10, floor: w.top });

    for (let k = 0; k < TRIES; k++) {
      const i = this.next;
      if (this.age[i] < this.life[i]) { this.next = (i + 1) % COUNT; continue; } // still alive: leave it
      let x: number, z: number, spread: number;
      const a = Math.random() * Math.PI * 2;
      if (columns.length && Math.random() < 0.5) {
        const col = columns[Math.floor(Math.random() * columns.length)];
        const r = col.radius * Math.sqrt(Math.random());
        x = col.x + Math.sin(a) * r; z = col.z + Math.cos(a) * r;
        spread = 90;
      } else {
        // somewhere around the player, more often near than far and more often ahead than behind
        const r = 6 + REACH * Math.random() ** 1.5, b = Math.random() < 0.65 ? facing + (Math.random() - 0.5) * 1.8 : a;
        x = at.x + Math.sin(b) * r; z = at.z + Math.cos(b) * r;
        spread = 60;
      }
      // mostly around the player's own height, the rest anywhere from the ground up
      const floor = Math.max(groundAt(x, z), SEA_LEVEL);
      const y = Math.max(floor + 0.8, Math.random() < 0.6 ? at.y - 20 + Math.random() * 45 : floor + 1 + Math.random() * spread);
      const [ax, ay, az] = airAt(x, y, z, t, warm);
      const lift = Math.abs(ay);
      // calm air is mostly left empty, so that what is rising stands out
      if (lift < 0.9 && Math.random() > 0.1) continue;
      this.pos.set([x, y, z], i * 3);
      this.vel.set([ax, ay, az], i * 3);
      const c = ay > 0.9 ? RISING : ay < -0.9 ? SINKING : WIND;
      const strength = ay > 0.9 ? Math.min(1.6, 0.6 + ay / 5) : ay < -0.9 ? 0.4 : 0.3;
      this.tint.set([c.r * strength, c.g * strength, c.b * strength], i * 3);
      this.age[i] = 0;
      this.life[i] = 3 + Math.random() * 3;
      this.next = (i + 1) % COUNT;
    }

    const p = this.lines.geometry.attributes.position as THREE.BufferAttribute;
    const c = this.lines.geometry.attributes.color as THREE.BufferAttribute;
    const hp = this.motes.geometry.attributes.position as THREE.BufferAttribute;
    const hc = this.motes.geometry.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < COUNT; i++) {
      const j = i * 3;
      this.age[i] += dt;
      const f = this.age[i] / this.life[i];
      if (f >= 1) {
        c.setXYZ(i * 2, 0, 0, 0);
        c.setXYZ(i * 2 + 1, 0, 0, 0);
        hc.setXYZ(i, 0, 0, 0);
        continue;
      }
      const vx = this.vel[j], vy = this.vel[j + 1], vz = this.vel[j + 2];
      const x = (this.pos[j] += vx * dt), y = (this.pos[j + 1] += vy * dt), z = (this.pos[j + 2] += vz * dt);
      // a tail as long as the air travels in half a second: its length is its speed
      p.setXYZ(i * 2, x, y, z);
      p.setXYZ(i * 2 + 1, x - vx * 0.5, y - vy * 0.5, z - vz * 0.5);
      hp.setXYZ(i, x, y, z);
      const fade = Math.sin(Math.PI * f) * this.level;
      c.setXYZ(i * 2, this.tint[j] * fade, this.tint[j + 1] * fade, this.tint[j + 2] * fade);
      c.setXYZ(i * 2 + 1, 0, 0, 0);
      hc.setXYZ(i, this.tint[j] * fade, this.tint[j + 1] * fade, this.tint[j + 2] * fade);
    }
    p.needsUpdate = c.needsUpdate = hp.needsUpdate = hc.needsUpdate = true;
  }
}
