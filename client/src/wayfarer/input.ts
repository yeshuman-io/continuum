/**
 * What the player is asking for this frame, from the keyboard or a gamepad.
 *
 *   move        W A S D or the arrow keys (left and right arrows turn the view) · left stick
 *   sprint      Shift · left trigger
 *   jump        Space: jump, kick out of the water; in the air, spread the vanes and beat them · A / Cross
 *   dive        C (swim down; in the air, fold the vanes) · B / Circle
 *   look        the mouse, once a click on the world has captured it (Esc frees it), wheel to zoom · right stick
 *   acts        the keys in ACT_KEYS · X, Y, bumpers and the d-pad
 *   panels      H hides everything laid over the world, and shows it again
 */
export type Command =
  | 'sow' | 'call' | 'hush' | 'gift' | 'raise' | 'lay' | 'stone' | 'shine' | 'attune' | 'ride' | 'view' | 'overview' | 'shore' | 'settings' | 'hud' | 'pick';

export const COMMAND_KEYS: Record<string, Command> = {
  Digit1: 'sow', Digit2: 'call', Digit3: 'hush', Digit4: 'gift', Digit5: 'raise', Digit6: 'lay', Digit7: 'stone',
  KeyF: 'shine', KeyE: 'attune', KeyR: 'ride', KeyV: 'view', Tab: 'overview', KeyB: 'shore', KeyO: 'settings', KeyH: 'hud',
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
  /** Dive was pressed since the last frame (in the air: fold the vanes). */
  fold: boolean;
  /** Turn the view with the arrow keys: radians per second to the right. */
  turn: number;
  /** Turn the view with a stick: radians per second to the right, and downward. */
  lookX: number;
  lookY: number;
  /** Turn the view with the mouse: how far it moved since the last frame, to the right and toward the player, in pixels. */
  mouseX: number;
  mouseY: number;
  commands: Command[];
  /** Anything that means "I want to move". */
  active: boolean;
}

export class Input {
  private down = new Set<string>();
  private jumpPressed = false;
  private foldPressed = false;
  private sprinting = false;
  private mouseX = 0;
  private mouseY = 0;
  private queued: Command[] = [];
  private padHeld = new Set<number>();
  /** True once a gamepad has been used, for the hints. */
  gamepad = false;

  /**
   * `capture` says whether a click on the world should take the mouse for
   * looking (the player's setting, and only while in a body); `sprintToggle`
   * whether Shift switches sprinting rather than being held.
   */
  constructor(private canvas: HTMLElement, private capture: () => boolean, private sprintToggle: () => boolean) {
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
        if (e.code === 'KeyC') this.foldPressed = true;
        if (e.code.startsWith('Shift')) this.sprinting = !this.sprinting;
      }
    });
    addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      if (e.code === 'Space') e.preventDefault();
    });
    addEventListener('blur', () => this.down.clear());
    // Capture phase, so that while the mouse is captured a click is ours alone: the pointer is
    // frozen wherever it was captured, and the world's own picking and dragging would act there.
    canvas.addEventListener('pointerdown', (e) => {
      const el = document.activeElement;
      if (el instanceof HTMLElement && el !== document.body) el.blur();
      if (this.captured) {
        e.stopImmediatePropagation();
        if (e.button === 0) this.queued.push('pick');
      }
    }, { capture: true });
    // the click that captures the mouse still picks or drags as it always did: the capture comes as it ends
    canvas.addEventListener('click', (e) => {
      if (!this.captured && e.button === 0 && this.capture()) this.lock();
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.captured) return;
      // browsers now and then report one enormous jump; no hand moves that far in a frame
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.mouseX += e.movementX;
      this.mouseY += e.movementY;
    });
    document.addEventListener('pointerlockchange', () => {
      this.mouseX = this.mouseY = 0;
      document.body.classList.toggle('captured', this.captured);
    });
  }

  /** The mouse is captured: moving it looks around, and there is no pointer. */
  get captured() {
    return document.pointerLockElement === this.canvas;
  }

  private lock() {
    try {
      // a browser may refuse (straight after Esc, for a second or so): the next click asks again
      const asked = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      asked?.catch?.(() => {});
    } catch { /* not supported */ }
  }

  /** Give the pointer back (for the panels). */
  release() {
    if (this.captured) document.exitPointerLock();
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
      fold: this.foldPressed,
      turn: (this.key('ArrowRight') - this.key('ArrowLeft')) * 1.9,
      lookX: 0,
      lookY: 0,
      mouseX: this.mouseX,
      mouseY: this.mouseY,
      commands: this.queued,
      active: false,
    };
    this.jumpPressed = this.foldPressed = false;
    this.mouseX = this.mouseY = 0;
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
      f.rise += (held(0) ? 1 : 0) - (held(1) ? 1 : 0);
      const fresh = (i: number) => {
        const now = held(i), was = this.padHeld.has(i);
        if (now) this.padHeld.add(i); else this.padHeld.delete(i);
        return now && !was;
      };
      if (fresh(0)) f.jump = true;
      if (fresh(1)) f.fold = true;
      if (fresh(6) || fresh(10)) this.sprinting = !this.sprinting;
      for (const [button, command] of Object.entries(PAD_COMMANDS)) if (fresh(Number(button))) f.commands.push(command);
      if (lx || ly || rx || ry || pad.buttons.some((b) => b.pressed)) this.gamepad = true;
    }
    const len = Math.hypot(f.forward, f.strafe);
    if (len > 1) { f.forward /= len; f.strafe /= len; }
    f.rise = Math.max(-1, Math.min(1, f.rise));
    f.active = len > 0.05 || f.jump || f.rise !== 0;
    // sprint as a switch: on until Shift is pressed again or the player stops
    if (len < 0.05) this.sprinting = false;
    if (this.sprintToggle()) f.sprint = this.sprinting;
    return f;
  }
}
