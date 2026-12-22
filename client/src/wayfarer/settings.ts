/**
 * How the player likes to look and move: kept in this browser, changed in the
 * Settings panel (every input in it carries a `data-set` naming one of these).
 */
export type Framing = 'right' | 'left' | 'over';
export const FRAMINGS: readonly Framing[] = ['right', 'left', 'over'];
export const FRAMING_WORDS: Record<Framing, string> = { right: 'over the right shoulder', left: 'over the left shoulder', over: 'overhead' };

export interface Settings {
  /** Looking with the mouse needs no button: a click on the world captures it, Esc frees it. */
  capture: boolean;
  /** Mouse and stick look speed, 1 = normal. */
  mouse: number;
  stick: number;
  /** Pushing the mouse or stick forward looks down, as with a flight stick. */
  invertY: boolean;
  invertX: boolean;
  /** Shift switches sprinting on and off, instead of having to be held. */
  sprintToggle: boolean;
  /** Where the camera sits behind the body. */
  framing: Framing;
  /** Field of view, degrees. */
  fov: number;
  /** The wind and rising air drawn as streaks. */
  showAir: boolean;
  /** The world's sound at all, and how loud each part of it is, 0..1. */
  sound: boolean;
  volume: number;
  music: number;
  voices: number;
  nature: number;
  /** The frame rate stays on screen, in a corner. */
  showFps: boolean;
  /** Everything laid over the world is shown: the panels, the frame rate, the aiming dot. H switches it. */
  hud: boolean;
  /** Each panel on its own (see PANELS). */
  panelWorld: boolean;
  panelChronicle: boolean;
  panelStructures: boolean;
  panelBeing: boolean;
  panelBar: boolean;
}

/**
 * The panels that can each be put away: the setting that keeps the choice, the
 * word for it in the console (`ui.<word>`, `hud <word> off`), what to call it,
 * and the element. A panel that is off gets the class `off-<element id>` on
 * <body> (the rules are in style.css).
 */
export const PANELS = [
  { key: 'panelWorld', word: 'world', label: 'world panel', el: 'panel' },
  { key: 'panelChronicle', word: 'chronicle', label: 'chronicle', el: 'chronicle' },
  { key: 'panelStructures', word: 'structures', label: 'structures panel', el: 'plans' },
  { key: 'panelBeing', word: 'being', label: 'being panel', el: 'inspector' },
  { key: 'panelBar', word: 'bar', label: 'wayfarer bar', el: 'wayfarer' },
] as const satisfies readonly { key: keyof Settings; word: string; label: string; el: string }[];

/** Put away or bring back what the settings say, by classes on <body>. */
export function applyPanels(s: Settings) {
  const body = document.body.classList;
  body.toggle('no-hud', !s.hud);
  for (const p of PANELS) body.toggle(`off-${p.el}`, !s[p.key]);
}

export const DEFAULTS: Settings = { capture: true, mouse: 1, stick: 1, invertY: true, invertX: false, sprintToggle: false, framing: 'right', fov: 50, showAir: true, sound: true, volume: 0.7, music: 0.8, voices: 0.9, nature: 0.8, showFps: false, hud: true, panelWorld: true, panelChronicle: true, panelStructures: true, panelBeing: true, panelBar: true };

const STORE = 'continuum.settings';

export function loadSettings(): Settings {
  const s = { ...DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, unknown>;
    for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) {
      const v = saved[k];
      if (typeof v !== typeof DEFAULTS[k]) continue;
      if (typeof v === 'number' && !Number.isFinite(v)) continue;
      if (k === 'framing' && !FRAMINGS.includes(v as Framing)) continue;
      (s as Record<string, unknown>)[k] = v;
    }
  } catch { /* private mode, or nonsense */ }
  s.mouse = Math.min(4, Math.max(0.1, s.mouse));
  s.stick = Math.min(4, Math.max(0.1, s.stick));
  for (const k of ['volume', 'music', 'voices', 'nature'] as const) s[k] = Math.min(1, Math.max(0, s[k]));
  s.fov = Math.min(100, Math.max(35, s.fov));
  return s;
}

export function saveSettings(s: Settings) {
  try { localStorage.setItem(STORE, JSON.stringify(s)); } catch { /* private mode */ }
}

/**
 * Wire the Settings panel to `s`: show what is set, and write changes back
 * (calling `changed` after each). Returns a function that shows the current
 * values again, for when something else changes them.
 */
export function bindSettings(panel: HTMLElement, s: Settings, changed: () => void): () => void {
  const inputs = [...panel.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-set]')];
  const show = () => {
    for (const el of inputs) {
      const v = s[el.dataset.set as keyof Settings];
      if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = v as boolean;
      else el.value = String(v);
      const out = panel.querySelector<HTMLElement>(`[data-shows="${el.dataset.set}"]`);
      if (out) out.textContent = typeof v === 'number' ? (el.dataset.set === 'fov' ? `${v}°` : `${v.toFixed(1)}×`) : '';
    }
  };
  for (const el of inputs) {
    el.addEventListener('input', () => {
      const k = el.dataset.set as keyof Settings;
      const v = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : typeof DEFAULTS[k] === 'number' ? Number(el.value) : el.value;
      (s as unknown as Record<string, unknown>)[k] = v;
      saveSettings(s);
      show();
      changed();
    });
  }
  // a focused slider or box would swallow the movement keys
  for (const el of inputs) el.addEventListener('change', () => el.blur());
  panel.querySelector('[data-reset]')?.addEventListener('click', () => {
    Object.assign(s, DEFAULTS);
    saveSettings(s);
    show();
    changed();
  });
  show();
  return show;
}
