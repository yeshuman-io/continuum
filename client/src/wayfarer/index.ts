/**
 * The player's character: a wayfarer (see sim/wayfarer.ts for what it is and
 * the physics it abides by, body.ts for what it looks like).
 *
 * This file is the player's side of it: turning keys, the mouse and sticks
 * into movement, keeping the camera with the body (over a shoulder, overhead,
 * or through its eyes), the air it flies in, the light it gathers and spends,
 * its acts, and other players' wayfarers.
 */
import * as THREE from 'three';
import {
  ACT_COST, airAt, arrivalPoint, CALL_RANGE, describeRecipe, FLAP_COST, FORMS, GIFT_REACH, GRAVITY, groundAt, landingCost, LIGHT_MAX, lightGain, newWayfarerBody,
  planOf, plannedInWorld, RAISE_REACH, SEA_LEVEL, SHINE_COST, SHINE_RADIUS, siteBase, stepWayfarer, stonePlace, STONE_SHAPES, TICK_SECONDS, titleOf, WAYFARER_RADIUS, WORLD_RADIUS,
  type ActKind, type Form, type Piece, type Warm, type WayfarerBody,
} from '@sim';
import type { DishView } from '../render';
import type { SiteView, WorldSource } from '../source';
import { world } from '../look/look';
import { seaLift } from '../scenery';
import { AirStreaks } from './air';
import { WayfarerLook } from './body';
import { Effects } from './effects';
import { Input, type Command, type Frame } from './input';
import { applyPanels, bindSettings, FRAMING_WORDS, FRAMINGS, loadSettings, saveSettings } from './settings';

type Mode = 'embodied' | 'overview' | 'ride';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const FORM_WORDS: Record<Form, string> = { stride: 'striding', swim: 'swimming', glide: 'flying', fall: 'falling' };
const STORE = 'continuum.wayfarer';
const THIRD_PERSON = 9.5;
const FIRST_PERSON = 0.07;
/** Radians the view turns for each pixel the mouse moves, at a sensitivity of 1. */
const MOUSE_LOOK = 0.0024;
/** In flight the nose is level when the camera looks this far down at the body from behind (radians). */
const FLIGHT_TRIM = 0.35;
/** How fast A and D swing the view round in flight, radians per second. */
const FLIGHT_TURN = 1.2;
const sat = (v: number) => Math.min(1, Math.max(0, v));
/** Where on the shore of the Cradle wayfarers arrive (an angle around the sea). */
const ARRIVAL = 0.32;

interface Other { look: WayfarerLook; x: number; y: number; z: number; speed: number; vy: number }

export class WayfarerControl {
  readonly body: WayfarerBody;
  /** 0..LIGHT_MAX: gathered in the sun, spent on acts. */
  light = LIGHT_MAX * 0.6;
  mode: Mode = 'embodied';
  hue: number;
  shine = false;
  readonly settings = loadSettings();
  /** Called with everything the wayfarer is told (the line above the bar), for the console's log. */
  onSay: (text: string) => void = () => {};

  private look: WayfarerLook;
  private streaks: AirStreaks;
  /** How the air is moving where the body is, and the places warming it. */
  private air: [number, number, number] = [0, 0, 0];
  private warm: Warm[] = [];
  private fov = 0;
  private flown = false;
  private showSettings: () => void = () => {};
  private effects: Effects;
  private input: Input;
  private others = new Map<string, Other>();
  private stone = 0;
  private riding: number | null = null;
  private zoom = THIRD_PERSON; // camera distance to come back to in third person
  private head = new THREE.Vector3();
  private color = new THREE.Color();
  private t = 0;
  private sentAt = -1e9;
  private sent = '';
  private savedAt = 0;
  private glow = 0;
  private glowAt = -1e9;
  private hudAt = -1e9;
  private toastUntil = 0;
  private near: Piece[] = [];
  private nearAt = -1e9;

  constructor(private view: DishView, private source: WorldSource) {
    let saved: { x?: number; y?: number; z?: number; hue?: number } = {};
    try { saved = JSON.parse(localStorage.getItem(STORE) ?? '{}'); } catch { /* private mode, or nonsense */ }
    this.hue = Number.isFinite(saved.hue) ? (saved.hue as number) : Math.random();
    // each player arrives on the same stretch of beach, a little apart
    const [ax, az] = arrivalPoint(ARRIVAL + (Math.random() - 0.5) * 0.3);
    this.body = newWayfarerBody(ax, az);
    const { x, y, z } = saved;
    if ([x, y, z].every(Number.isFinite) && Math.hypot(x!, z!) < WORLD_RADIUS && y! >= groundAt(x!, z!)) {
      Object.assign(this.body, { x, y: Math.min(y!, groundAt(x!, z!) + 60), z });
    }
    this.look = new WayfarerLook(this.hue, view.scene);
    this.effects = new Effects(view.scene);
    this.streaks = new AirStreaks(view.scene);
    this.input = new Input(view.renderer.domElement, () => this.settings.capture && this.mode !== 'overview', () => this.settings.sprintToggle);
    this.showSettings = bindSettings($('settings'), this.settings, () => applyPanels(this.settings));
    applyPanels(this.settings);
    $('settingsClose').addEventListener('click', () => $('settings').classList.add('hidden'));
    this.color.setHSL(this.hue, 0.8, 0.62);

    for (const b of document.querySelectorAll<HTMLElement>('[data-wf]')) {
      b.addEventListener('click', () => {
        this.input.press(b.dataset.wf as Command);
        b.blur();
      });
    }
    $('wfDot').style.background = `hsl(${this.hue * 360} 80% 62%)`;
    this.enter(true);
    this.report(true);
    // hidden panels are kept between visits: say how to get them back
    if (!this.settings.hud) this.say('Everything is hidden. H shows it again.');
  }

  // ------------------------------------------------------------------ each frame

  update(dt: number) {
    dt = Math.min(dt, 0.1);
    this.t += dt;
    const frame = this.input.poll();
    for (const c of frame.commands) this.command(c);
    // moving takes the body back: out of the overview, or off the being it was riding with
    if (this.mode !== 'embodied' && frame.active) this.enter();

    this.move(frame, dt);
    this.gather(dt);
    this.camera(frame, dt);

    const b = this.body;
    // afloat, the body rides the swell (what is drawn, not where it is: the swell is only looks)
    const afloat = Math.min(1, b.submerged * 3) * sat(1 - (SEA_LEVEL - b.y) / 3);
    this.look.group.position.set(b.x, b.y + (afloat > 0 ? afloat * seaLift(b.x, b.z, SEA_LEVEL - groundAt(b.x, b.z)) : 0), b.z);
    this.look.group.rotation.y = b.yaw;
    world.walker.value.set(b.x, b.y, b.z);
    this.look.update({ form: b.form, speed: Math.hypot(b.vx, b.vz), vy: b.vy, shine: this.shine, light: this.light / LIGHT_MAX, pitch: b.pitch, roll: b.roll }, this.t, dt);
    const cam = this.view.camera.position, eye = this.view.controls.target;
    this.streaks.update(b, Math.atan2(eye.x - cam.x, eye.z - cam.z), this.now(), this.warm, !b.grounded && b.submerged < 0.5, this.settings.showAir && this.mode !== 'overview', dt);
    this.drawOthers(dt);
    this.effects.update(dt);

    this.report();
    if (this.t - this.hudAt > 0.12) this.drawHud();
    if (this.t - this.savedAt > 3) {
      this.savedAt = this.t;
      try { localStorage.setItem(STORE, JSON.stringify({ x: b.x, y: b.y, z: b.z, hue: this.hue })); } catch { /* private mode */ }
    }
  }

  /** The world's time in seconds: the wind and the thermals run on it, so every player has the same air. */
  private now() {
    return this.source.tick() * TICK_SECONDS;
  }

  private move(frame: Frame, dt: number) {
    const b = this.body;
    // which way "forward" is: where the camera looks, flattened onto the ground
    const cam = this.view.camera.position, at = this.view.controls.target;
    let fx = at.x - cam.x, fz = at.z - cam.z;
    const flat = Math.hypot(fx, fz), far = Math.hypot(fx, at.y - cam.y, fz);
    // how far up or down the player is looking; from behind the body, a little downward counts as level
    const lookPitch = Math.atan2(at.y - cam.y, Math.max(flat, 1e-3)) + FLIGHT_TRIM * sat((far - 1.2) / 3.5);
    if (flat > 1e-3) { fx /= flat; fz /= flat; } else { fx = Math.sin(b.yaw); fz = Math.cos(b.yaw); }
    const driving = this.mode === 'embodied';
    this.air = airAt(b.x, b.y, b.z, this.now(), this.warm);
    const forward = driving ? frame.forward : 0, strafe = driving ? frame.strafe : 0;

    // structures close enough to touch (looked up a few times a second, not every frame)
    if (this.t - this.nearAt > 0.15) {
      this.nearAt = this.t;
      this.near = [];
      for (const p of this.source.pieces()) if (Math.abs(p.x - b.x) < 7 && Math.abs(p.z - b.z) < 7 && Math.abs(p.y - b.y) < 9) this.near.push(p);
    }

    const ev = stepWayfarer(b, {
      moveX: fx * forward - fz * strafe,
      moveZ: fz * forward + fx * strafe,
      rise: driving ? frame.rise : 0,
      sprint: frame.sprint,
      jump: driving && frame.jump,
      fold: driving && frame.fold,
      canFlap: this.light >= FLAP_COST,
      // in flight it goes where the player looks; W and S tip the nose down and up, A and D lean it over
      aimX: driving ? fx : Math.sin(b.yaw),
      aimZ: driving ? fz : Math.cos(b.yaw),
      aimPitch: driving ? lookPitch - frame.forward * 0.45 : 0,
      bank: driving ? frame.strafe : 0,
      air: this.air,
    }, this.near, dt);

    if (ev.spread && !this.flown) {
      this.flown = true;
      this.say('Vanes spread: you fly where you look. Gold streaks are rising air, which is the only way up. C folds your vanes.');
    }

    if (ev.flapped) {
      this.light -= FLAP_COST;
      this.effects.ring(this.at(-0.3), this.color, 2.2, 0.5, 0.5);
    }
    if (ev.landed > 2) {
      const cost = landingCost(ev.landed);
      this.effects.ring(this.at(-WAYFARER_RADIUS + 0.08), this.color, 1 + ev.landed * 0.25, 0.6);
      if (cost > 0) {
        this.light = Math.max(0, this.light - cost);
        this.say(`A hard landing knocked ${Math.round(cost)} light out of you. Spread your vanes (Space in the air) to glide down.`);
      }
    }
    if (ev.splashed > 2.5) this.effects.ring(new THREE.Vector3(b.x, SEA_LEVEL + 0.06, b.z), new THREE.Color(0xcfe9ff), 1.5 + ev.splashed * 0.35, 1.1);
    if (ev.surfaced) this.effects.ring(new THREE.Vector3(b.x, SEA_LEVEL + 0.06, b.z), new THREE.Color(0xcfe9ff), 2.4, 0.9);
  }

  /** Light comes from the sun, and from what the beings have finished building. */
  private gather(dt: number) {
    const b = this.body;
    if (this.t - this.glowAt > 0.3) {
      this.glowAt = this.t;
      this.glow = 0;
      this.warm = [];
      for (const s of this.source.sites()) {
        if (!s.done) continue;
        const plan = planOf(s);
        const d = Math.hypot(s.x - b.x, s.z - b.z) - plan.radius - 4;
        this.glow = Math.max(this.glow, Math.min(1, 1 - d / 6));
        // what gathers light warms the air above it
        if (d < 150) this.warm.push({ x: s.x, z: s.z, top: siteBase(s) + plan.height, radius: plan.radius });
      }
    }
    this.light = Math.min(LIGHT_MAX, this.light + (lightGain(b.y, this.glow) - (this.shine ? SHINE_COST : 0)) * dt);
    if (this.light <= 0) {
      this.light = 0;
      if (this.shine) {
        this.shine = false;
        this.say('Your light is spent. It comes back in the sun.');
      }
    }
  }

  // ------------------------------------------------------------------ the camera

  private camera(frame: Frame, dt: number) {
    const c = this.view.controls, cam = this.view.camera, set = this.settings;
    this.zoomLens(dt);
    if (this.mode === 'overview') return;
    const b = this.body;
    const off = cam.position.clone().sub(c.target);
    const dist = off.length();
    let snap = 1 - Math.exp(-dt * 16);
    if (this.mode === 'ride') {
      const being = this.riding !== null ? this.source.being(this.riding) : undefined;
      if (!being) return this.enter();
      this.head.set(being.x, being.y, being.z);
      snap = 1 - Math.exp(-dt * 6);
    } else {
      // the camera looks past the body, not at it: over a shoulder, or over its head.
      // Further back it stands further aside; through its own eyes, not at all.
      const side = set.framing === 'right' ? 1 : set.framing === 'left' ? -1 : 0;
      const k = sat((dist - 1.2) / 3.5);
      const aside = side * Math.min(2.6, 0.12 * dist) * k, raise = (side ? 0.04 : 0.15) * Math.min(dist, 22) * k;
      const flat = Math.hypot(off.x, off.z) || 1;
      // to the right of where the camera looks (looking along +z, that is -x)
      const rx = off.z / flat, rz = -off.x / flat;
      this.head.set(b.x + rx * aside, b.y + this.look.headHeight + 0.3 + raise, b.z + rz * aside);
    }
    // carry the camera along with what it follows
    const dx = (this.head.x - c.target.x) * snap, dy = (this.head.y - c.target.y) * snap, dz = (this.head.z - c.target.z) * snap;
    c.target.x += dx; c.target.y += dy; c.target.z += dz;
    cam.position.x += dx; cam.position.y += dy; cam.position.z += dz;

    // look around: the mouse (when it is captured), the right stick, the arrow keys
    let right = frame.lookX * set.stick * dt + frame.mouseX * MOUSE_LOOK * set.mouse;
    let up = -frame.lookY * set.stick * dt - frame.mouseY * MOUSE_LOOK * set.mouse;
    if (set.invertX) right = -right;
    if (set.invertY) up = -up;
    right += frame.turn * dt;
    // in flight A and D turn the view as well as leaning the wing, so that holding one circles
    if (this.mode === 'embodied' && this.body.form === 'glide') right += frame.strafe * FLIGHT_TURN * dt;
    if (right || up) {
      const sph = new THREE.Spherical().setFromVector3(off);
      sph.theta -= right;
      // looking up puts the camera lower
      sph.phi = Math.min(c.maxPolarAngle, Math.max(0.08, sph.phi + up));
      cam.position.copy(c.target).add(off.setFromSpherical(sph));
    }
    // never under the ground
    const floor = groundAt(cam.position.x, cam.position.z) + 0.35;
    if (cam.position.y < floor) cam.position.y = floor;

    if (this.mode === 'embodied') {
      this.look.visible = dist > 1.2;
      if (dist > 1.5) this.zoom = dist;
    }
  }

  /** The field of view the player chose, opening out with speed in flight. */
  private zoomLens(dt: number) {
    const b = this.body, cam = this.view.camera;
    const rush = b.form === 'glide' && this.mode === 'embodied' ? Math.min(14, Math.max(0, (Math.hypot(b.vx, b.vy, b.vz) - 13) * 0.9)) : 0;
    const want = this.settings.fov + rush;
    this.fov = this.fov ? this.fov + (want - this.fov) * (1 - Math.exp(-dt * 4)) : want;
    if (Math.abs(cam.fov - this.fov) > 0.02) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
  }

  /** Take up the body again, with the camera behind it. */
  private enter(first = false) {
    const c = this.view.controls, cam = this.view.camera, b = this.body;
    const was = this.mode;
    this.mode = 'embodied';
    this.riding = null;
    c.enablePan = false;
    c.minDistance = FIRST_PERSON;
    c.maxDistance = 90;
    c.maxPolarAngle = Math.PI - 0.2;
    this.look.visible = true;
    this.head.set(b.x, b.y + 0.85, b.z);
    // keep the direction the player was looking in, unless there is none yet
    const off = cam.position.clone().sub(c.target);
    if (first) off.set(-Math.sin(b.yaw), 0.42, -Math.cos(b.yaw));
    else if (was === 'overview') off.y = Math.min(off.y, off.length() * 0.5);
    off.setLength(this.zoom);
    c.target.copy(this.head);
    cam.position.copy(this.head).add(off);
  }

  private overview() {
    const c = this.view.controls, cam = this.view.camera;
    this.mode = 'overview';
    this.riding = null;
    this.input.release();
    this.look.visible = true;
    c.enablePan = true;
    c.minDistance = 0;
    c.maxDistance = 1600;
    c.maxPolarAngle = 1.52;
    // step back and up for a wide look at the world, still centred on the body
    const off = cam.position.clone().sub(c.target);
    off.y = Math.max(off.y, 0.45 * Math.hypot(off.x, off.z));
    off.setLength(Math.max(off.length(), 110));
    cam.position.copy(c.target).add(off);
  }

  private ride() {
    const id = this.view.selected;
    const being = id !== null ? this.source.being(id) : undefined;
    if (!being) return this.say('Pick a being first (E picks the nearest, or click one), then R to travel with it.');
    if (this.mode === 'ride' && this.riding === id) return this.enter();
    const c = this.view.controls, cam = this.view.camera;
    this.mode = 'ride';
    this.riding = id;
    this.look.visible = true;
    c.enablePan = false;
    c.minDistance = 0.6;
    c.maxDistance = 40;
    c.maxPolarAngle = Math.PI - 0.2;
    const off = cam.position.clone().sub(c.target).setLength(5);
    c.target.set(being.x, being.y, being.z);
    cam.position.copy(c.target).add(off);
    this.say(`Travelling with #${id}. Move to return to your own body.`);
  }

  /** Move the camera: over the right shoulder, the left, overhead. (Scrolling all the way in looks through its eyes.) */
  private flipView() {
    if (this.mode !== 'embodied') this.enter();
    const c = this.view.controls, cam = this.view.camera, set = this.settings;
    const off = cam.position.clone().sub(c.target);
    if (off.length() <= 1.2) {
      // through its eyes: step back out to where the camera was
      cam.position.copy(c.target).add(off.setLength(this.zoom));
    } else set.framing = FRAMINGS[(FRAMINGS.indexOf(set.framing) + 1) % FRAMINGS.length];
    saveSettings(set);
    this.showSettings();
    this.say(`Camera ${FRAMING_WORDS[set.framing]}.`);
  }

  /** H: everything laid over the world, away or back. */
  private toggleHud() {
    this.settings.hud = !this.settings.hud;
    this.settingsChanged();
    this.say(this.settings.hud ? 'Panels shown. H hides everything.' : 'Everything is hidden. H shows it again.');
  }

  private toggleSettings() {
    const hidden = $('settings').classList.toggle('hidden');
    if (!hidden) this.input.release(); // the panel needs the pointer
  }

  /** With the mouse captured there is no pointer: a click picks the being in the middle of the view. */
  private pickAhead() {
    const cam = this.view.camera;
    const dir = cam.getWorldDirection(new THREE.Vector3());
    let best: number | null = null, bestOff = 0.06;
    for (const o of this.source.beings()) {
      const x = o.x - cam.position.x, y = o.y - cam.position.y, z = o.z - cam.position.z;
      const along = x * dir.x + y * dir.y + z * dir.z;
      if (along < 0.5 || along > 120) continue;
      // how far off the line of sight it is, as a share of how far away (with some room for its size)
      const aside = Math.max(0, Math.sqrt(Math.max(0, x * x + y * y + z * z - along * along)) - 0.7) / along;
      if (aside < bestOff) { bestOff = aside; best = o.id; }
    }
    this.view.selected = best;
    this.view.onSelect(best);
  }

  /** Give the pointer back to the page, if looking around had captured it. */
  releasePointer() {
    this.input.release();
  }

  /** A setting was changed from outside the Settings panel: keep it and show it there. */
  settingsChanged() {
    saveSettings(this.settings);
    this.showSettings();
    applyPanels(this.settings);
  }

  /** How the air is moving where the body is: east, up, south. */
  get airHere(): readonly [number, number, number] {
    return this.air;
  }

  /**
   * Put the body somewhere else at once (the console's `goto`). With no height
   * it stands on the ground there, or floats if that is sea.
   */
  teleport(x: number, z: number, y?: number) {
    const far = Math.hypot(x, z), edge = WORLD_RADIUS - 2;
    if (far > edge) { x *= edge / far; z *= edge / far; }
    const fresh = newWayfarerBody(x, z);
    if (y !== undefined) fresh.y = Math.max(y, groundAt(x, z) + WAYFARER_RADIUS);
    Object.assign(this.body, fresh);
    this.look.cutTrail();
    this.enter(true);
    this.report(true);
  }

  /** Turn the camera to face a place (a structure picked in the panel). */
  lookToward(x: number, z: number) {
    if (this.mode !== 'embodied') return;
    const c = this.view.controls, cam = this.view.camera;
    const off = cam.position.clone().sub(c.target);
    const flat = Math.hypot(off.x, off.z), dx = x - c.target.x, dz = z - c.target.z, far = Math.hypot(dx, dz);
    if (far < 1) return;
    off.x = (-dx / far) * flat;
    off.z = (-dz / far) * flat;
    cam.position.copy(c.target).add(off);
  }

  // ------------------------------------------------------------------ what it can do

  private command(c: Command) {
    switch (c) {
      case 'overview': return this.mode === 'overview' ? this.enter() : this.overview();
      case 'view': return this.flipView();
      case 'settings': return this.toggleSettings();
      case 'hud': return this.toggleHud();
      case 'pick': return this.pickAhead();
      case 'ride': return this.ride();
      case 'attune': return this.attune();
      case 'shore': return this.toShore();
      case 'stone':
        this.stone = (this.stone + 1) % STONE_SHAPES.length;
        return this.say(`Next stone: a ${STONE_SHAPES[this.stone].shape}.`);
      case 'shine':
        if (!this.shine && this.light < 5) return this.say('Not enough light to shine. It comes back in the sun.');
        this.shine = !this.shine;
        if (this.shine) this.effects.ring(this.at(-WAYFARER_RADIUS + 0.1), this.color, SHINE_RADIUS, 1.4);
        return this.say(this.shine ? 'Shining: beings that live on light feed around you.' : 'You stop shining.');
      default: return this.act(c);
    }
  }

  private at(dy = 0) {
    return new THREE.Vector3(this.body.x, this.body.y + dy, this.body.z);
  }

  private act(kind: ActKind) {
    const b = this.body, cost = ACT_COST[kind];
    if (this.light < cost) return this.say(`Not enough light to ${kind === 'lay' ? 'set a stone' : kind} (${cost}). It comes back in the sun.`);
    let target = 0;
    switch (kind) {
      case 'sow':
        this.effects.ring(this.at(-0.2), new THREE.Color(0xc8ff7a), 3.2, 0.9);
        this.say('You scatter nutrients.');
        break;
      case 'call':
        this.effects.shell(this.at(), this.color, CALL_RANGE, 2.2);
        this.effects.ring(this.at(-0.3), this.color, CALL_RANGE, 2.2);
        this.say('You call. Whether to come is each being\'s own to decide.');
        break;
      case 'hush':
        this.effects.shell(this.at(), new THREE.Color(0x9fd0ff), CALL_RANGE * 0.6, 0.9);
        this.say('You hush the world around you: everything near scatters.');
        break;
      case 'gift': {
        const id = this.giftTarget();
        const being = id !== undefined ? this.source.being(id) : undefined;
        if (!being) return this.say('No being within reach to give light to.');
        target = being.id;
        this.effects.beam(this.at(this.look.headHeight), new THREE.Vector3(being.x, being.y, being.z), this.color);
        this.say(`You give some of your light to #${being.id}.`);
        break;
      }
      case 'raise': {
        const site = this.raiseTarget();
        if (!site) return this.say('No rising structure within reach to lend light to.');
        const plan = planOf(site), next = plannedInWorld(site, plan.pieces[site.progress]);
        this.effects.beam(this.at(this.look.headHeight), new THREE.Vector3(next.x, next.y, next.z), new THREE.Color().setHSL(site.hue, 0.8, 0.65), 1.1);
        this.say(`You lend light to ${site.recipe.name ? titleOf(site.recipe) : `the ${describeRecipe(site.recipe)}`} (${site.progress} of ${plan.pieces.length} pieces laid).`);
        break;
      }
      case 'lay': {
        const st = STONE_SHAPES[this.stone];
        const place = stonePlace(this.near, this.source.sites(), b.x, b.y, b.z, this.stone, this.hue);
        if (typeof place === 'string') return this.say(`No stone can be set here: ${place}.`);
        target = this.stone;
        // hop, so the stone arrives under it
        b.vy = Math.sqrt(2 * GRAVITY * (st.sy + 0.55));
        b.grounded = false;
        this.say(`You set a ${st.shape}. Builders are drawn to whatever stands.`);
        break;
      }
    }
    this.report(true); // the world must know where the act is being done from
    this.source.act(kind, b.x, b.y, b.z, target);
    this.light -= cost;
  }

  /** The picked being if it is in reach, otherwise the nearest that is. */
  private giftTarget(): number | undefined {
    const b = this.body;
    const picked = this.view.selected !== null ? this.source.being(this.view.selected) : undefined;
    if (picked && Math.hypot(picked.x - b.x, picked.y - b.y, picked.z - b.z) <= GIFT_REACH) return picked.id;
    return this.nearestBeing(GIFT_REACH);
  }

  private nearestBeing(reach: number): number | undefined {
    const b = this.body;
    let best: number | undefined, bestD = reach;
    for (const o of this.source.beings()) {
      const d = Math.hypot(o.x - b.x, o.y - b.y, o.z - b.z);
      if (d < bestD) { bestD = d; best = o.id; }
    }
    return best;
  }

  private raiseTarget(): SiteView | undefined {
    const b = this.body;
    let best: SiteView | undefined, bestD = RAISE_REACH;
    for (const s of this.source.sites()) {
      if (s.done) continue;
      const next = planOf(s).pieces[s.progress];
      if (!next) continue;
      const at = plannedInWorld(s, next);
      const d = Math.min(Math.hypot(at.x - b.x, at.y - b.y, at.z - b.z), Math.hypot(s.x - b.x, s.z - b.z, siteBase(s) - b.y));
      if (d < bestD) { bestD = d; best = s; }
    }
    return best;
  }

  /** Pick the nearest being, so its genome shows; again to let it go. */
  private attune() {
    const id = this.nearestBeing(16);
    if (id === undefined) return this.say('No being near enough to attune to.');
    this.view.selected = this.view.selected === id ? null : id;
    this.view.onSelect(this.view.selected);
  }

  private toShore() {
    const [x, z] = arrivalPoint(ARRIVAL);
    Object.assign(this.body, newWayfarerBody(x, z));
    this.look.cutTrail();
    this.enter(true);
    this.say('Back on the shore where you arrived.');
  }

  // ------------------------------------------------------------------ the world's side

  /** Tell the world where the body is: a few times a second while it changes, and now and then regardless. */
  private report(now = false) {
    const b = this.body;
    const state = `${b.x.toFixed(1)},${b.y.toFixed(1)},${b.z.toFixed(1)},${b.yaw.toFixed(1)},${b.form},${this.shine}`;
    const since = this.t - this.sentAt;
    if (!now && since < 0.2) return;
    if (!now && state === this.sent && since < 20) return;
    this.sentAt = this.t;
    this.sent = state;
    this.source.wander({ x: b.x, y: b.y, z: b.z, yaw: b.yaw, hue: this.hue, form: FORMS.indexOf(b.form), shine: this.shine });
  }

  private drawOthers(dt: number) {
    const seen = new Set<string>();
    const k = 1 - Math.exp(-dt * 7);
    for (const w of this.source.wayfarers()) {
      if (w.mine) continue;
      seen.add(w.id);
      let o = this.others.get(w.id);
      if (!o) {
        o = { look: new WayfarerLook(w.hue, this.view.scene, false), x: w.x, y: w.y, z: w.z, speed: 0, vy: 0 };
        o.look.group.position.set(w.x, w.y, w.z);
        this.others.set(w.id, o);
      }
      // reports come a few times a second: ease toward the latest, and read its speed off how far it moved
      if (w.x !== o.x || w.y !== o.y || w.z !== o.z) {
        o.speed = Math.min(14, Math.hypot(w.x - o.x, w.z - o.z) / 0.2);
        o.vy = (w.y - o.y) / 0.2;
        o.x = w.x; o.y = w.y; o.z = w.z;
      } else o.speed *= Math.exp(-dt * 2);
      const g = o.look.group;
      g.position.lerp(this.head.clone().set(w.x, w.y, w.z), k);
      let turn = w.yaw - g.rotation.y;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      g.rotation.y += turn * k;
      o.look.update({ form: FORMS[w.form] ?? 'stride', speed: o.speed, vy: o.vy, shine: w.shine, light: 1 }, this.t, dt);
    }
    for (const [id, o] of this.others) {
      if (seen.has(id)) continue;
      o.look.dispose();
      this.others.delete(id);
    }
  }

  // ------------------------------------------------------------------ the bar at the bottom of the screen

  private say(text: string) {
    const el = $('wfToast');
    el.textContent = text;
    el.classList.add('on');
    this.toastUntil = this.t + 4.5;
    this.onSay(text);
  }

  private drawHud() {
    this.hudAt = this.t;
    const b = this.body;
    if (this.toastUntil && this.t > this.toastUntil) {
      $('wfToast').classList.remove('on');
      this.toastUntil = 0;
    }
    const light = Math.round(this.light);
    $('wfLight').style.width = `${(this.light / LIGHT_MAX) * 100}%`;
    $('wfLightN').textContent = String(light);
    const gain = lightGain(b.y, this.glow) - (this.shine ? SHINE_COST : 0);
    $('wfGain').textContent = this.light >= LIGHT_MAX ? 'full' : `${gain >= 0 ? '+' : ''}${gain.toFixed(1)}/s`;
    const altitude = b.y - WAYFARER_RADIUS - SEA_LEVEL;
    const where = this.mode === 'overview' ? 'watching from above' : this.mode === 'ride' ? `travelling with #${this.riding}` : FORM_WORDS[b.form];
    const level = Math.round(altitude);
    let text = `${where} · ${level > 0 ? `${level} above the sea` : level < 0 ? `${-level} under the surface` : 'at the waterline'}`;
    if (b.form === 'glide') {
      const lift = this.air[1];
      text += ` · speed ${Math.round(Math.hypot(b.vx, b.vy, b.vz))} · ${lift > 0.5 ? `air rising ${lift.toFixed(1)}` : lift < -0.5 ? `air sinking ${(-lift).toFixed(1)}` : 'still air'}`;
    }
    $('wfForm').textContent = text;

    const able: Partial<Record<Command, boolean>> = {
      sow: true, call: true, hush: true, lay: true,
      gift: this.giftTarget() !== undefined,
      raise: this.raiseTarget() !== undefined,
    };
    for (const el of document.querySelectorAll<HTMLElement>('[data-wf]')) {
      const c = el.dataset.wf as Command;
      const cost = (ACT_COST as Record<string, number>)[c];
      el.classList.toggle('off', cost !== undefined && (this.light < cost || able[c] === false));
      if (c === 'shine') el.classList.toggle('lit', this.shine);
      if (c === 'overview') el.classList.toggle('lit', this.mode === 'overview');
      if (c === 'ride') el.classList.toggle('lit', this.mode === 'ride');
    }
    $('wfStone').textContent = STONE_SHAPES[this.stone].shape;
    const look = this.input.captured ? 'Esc frees the mouse' : this.settings.capture && this.mode !== 'overview' ? 'click the world to look with the mouse' : 'drag to look';
    $('wfKeys').textContent = this.input.gamepad
      ? b.form === 'glide' ? 'Right stick: look where you want to fly · left stick tips and turns · A beat your vanes (4 light) · B fold them'
        : 'Left stick move · right stick look · A jump, again in the air to spread your vanes and fly · B dive · LT sprint'
      : b.form === 'swim' ? `W A S D swim · Space up (at the surface: leap out) · C dive · Shift faster · ${look}`
      : b.form === 'stride' ? `W A S D move · Shift sprint · Space jump, again in the air to spread your vanes and fly · ${look}, scroll to zoom`
      : b.form === 'glide' ? `Look where you want to fly · W nose down, S nose up, A D turn · Space beat your vanes (4 light) · C fold them · gold streaks are rising air · ${look}`
      : `Space spread your vanes and fly · W A S D steer · ${look}`;
  }
}
