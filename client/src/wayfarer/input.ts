/**
 * What the player is asking for this frame, from the keyboard or a gamepad.
 *
 *   move        W A S D or the arrow keys (left and right arrows turn the view) · left stick
 *   sprint      Shift · left trigger
 *   jump        Space: jump, kick out of the water, beat the vanes in the air; hold in the air to glide · A / Cross
 *   dive        C (swim down) · B / Circle
 *   look        drag with the mouse, wheel to zoom · right stick
 *   acts        the keys in ACT_KEYS · X, Y, bumpers and the d-pad
 */
export type Command =
  | 'sow' | 'call' | 'hush' | 'gift' | 'raise' | 'lay' | 'stone' | 'shine' | 'attune' | 'ride' | 'view' | 'overview' | 'shore';

export const COMMAND_KEYS: Record<string, Command> = {
  Digit1: 'sow', Digit2: 'call', Digit3: 'hush', Digit4: 'gift', Digit5: 'raise', Digit6: 'lay', Digit7: 'stone',
  KeyF: 'shine', KeyE: 'attune', KeyR: 'ride', KeyV: 'view', Tab: 'overview', KeyB: 'shore',
};

/** Gamepad buttons (standard mapping) to commands. */
const PAD_COMMANDS: Record<number, Command> = {
  2: 'sow', 3: 'call', 4: 'hush', 5: 'gift', 12: 'raise', 13: 'lay', 14: 'stone', 15: 'attune', 7: 'shine', 11: 'view', 9: 'overview', 8: 'ride',
};

const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyC', 'ShiftLeft', 'ShiftRight']);

export interface Frame {
  /** Forward (+) and back, and right (+) and left, 0..1. */
  forward: number;
  strafe: number;
  /** Swim up (+1) or down (-1). */
  rise: number;
  sprint: boolean;
  /** Jump was pressed since the last frame. */
  jump: boolean;
  /** Jump is being held. */
  glide: boolean;
  /** Turn the view: radians per second about the vertical, and up and down. */
  lookX: number;
  lookY: number;
  commands: Command[];
  /** Anything that means "I want to move". */
  active: boolean;
}

export class Input {
  private down = new Set<string>();
  private jumpPressed = false;
  private queued: Command[] = [];
  private padHeld = new Set<number>();
  /** True once a gamepad has been used, for the hints. */
  gamepad = false;

  constructor(canvas: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = document.activeElement;
      if (el instanceof HTMLSelectElement || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return;
      const command = COMMAND_KEYS[e.code];
      if (!command && !MOVE_KEYS.has(e.code)) return;
      // a focused button would otherwise be pressed again by Space
      if (el instanceof HTMLElement && el !== document.body) el.blur();
      e.preventDefault();
      if (e.repeat) return;
      if (command) this.queued.push(command);
      else {
        this.down.add(e.code);
        if (e.code === 'Space') this.jumpPressed = true;
      }
    });
    addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      if (e.code === 'Space') e.preventDefault();
    });
    addEventListener('blur', () => this.down.clear());
    canvas.addEventListener('pointerdown', () => {
      const el = document.activeElement;
      if (el instanceof HTMLElement && el !== document.body) el.blur();
    });
  }

  /** Ask for a command as if its key had been pressed (the on-screen buttons). */
  press(command: Command) {
    this.queued.push(command);
  }

  private key(code: string) {
    return this.down.has(code) ? 1 : 0;
  }

  poll(): Frame {
    const f: Frame = {
      forward: Math.max(this.key('KeyW'), this.key('ArrowUp')) - Math.max(this.key('KeyS'), this.key('ArrowDown')),
      strafe: this.key('KeyD') - this.key('KeyA'),
      rise: this.key('Space') - this.key('KeyC'),
      sprint: this.down.has('ShiftLeft') || this.down.has('ShiftRight'),
      jump: this.jumpPressed,
      glide: this.down.has('Space'),
      lookX: (this.key('ArrowRight') - this.key('ArrowLeft')) * 1.9,
      lookY: 0,
      commands: this.queued,
      active: false,
    };
    this.jumpPressed = false;
    this.queued = [];

    const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p && p.connected && p.axes.length >= 2);
    if (pad) {
      const dead = (v: number | undefined) => (v !== undefined && Math.abs(v) > 0.16 ? v : 0);
      const lx = dead(pad.axes[0]), ly = dead(pad.axes[1]), rx = dead(pad.axes[2]), ry = dead(pad.axes[3]);
      const held = (i: number) => !!pad.buttons[i]?.pressed;
      if (lx || ly) { f.strafe += lx; f.forward -= ly; }
      f.lookX += rx * 2.6;
      f.lookY += ry * 1.8;
      f.sprint ||= held(6) || held(10);
      f.glide ||= held(0);
      f.rise += (held(0) ? 1 : 0) - (held(1) ? 1 : 0);
      const fresh = (i: number) => {
        const now = held(i), was = this.padHeld.has(i);
        if (now) this.padHeld.add(i); else this.padHeld.delete(i);
        return now && !was;
      };
      if (fresh(0)) f.jump = true;
      fresh(1);
      for (const [button, command] of Object.entries(PAD_COMMANDS)) if (fresh(Number(button))) f.commands.push(command);
      if (lx || ly || rx || ry || pad.buttons.some((b) => b.pressed)) this.gamepad = true;
    }
    const len = Math.hypot(f.forward, f.strafe);
    if (len > 1) { f.forward /= len; f.strafe /= len; }
    f.rise = Math.max(-1, Math.min(1, f.rise));
    f.active = len > 0.05 || f.jump || f.rise !== 0;
    return f;
  }
}
