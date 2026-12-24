// Turns keys, mouse and touches into {forward, right, sprint, jump}, and dragging into turning.
//
// On touch screens there is a joystick in the corner. Touches that start anywhere else look
// around, and so does the mouse.

const WALK_RADIUS = 45; // px from the joystick's centre to full walking speed
const SPRINT_RADIUS = 70;

/** Joystick offset in px to movement. Slower than a full walk near the centre. */
export function joystick(dx, dy) {
  const distance = Math.hypot(dx, dy);
  const scale = 1 / Math.max(distance, WALK_RADIUS);
  return { right: dx * scale, forward: -dy * scale, sprint: distance > SPRINT_RADIUS };
}

/** The centre of the joystick if it is visible and (x, y) is on it, otherwise null. */
function stickAt(x, y) {
  const { left, top, width } = document.getElementById('stick').getBoundingClientRect();
  const centre = [left + width / 2, top + width / 2];
  return width > 0 && Math.hypot(x - centre[0], y - centre[1]) <= width / 2 ? centre : null;
}

export class Input {
  /** `onLook(dx, dy)` gets drags in px, `onWheel(steps)` turns of the wheel. */
  constructor(canvas, onLook, onWheel) {
    this.keys = new Set();
    this.pointers = new Map(); // id to {stick, x, y}: the joystick's centre, or where a look last was
    this.stick = null;
    this.jumping = false;
    this.listenToKeys();

    canvas.addEventListener('pointerdown', (event) => {
      const { clientX, clientY } = event;
      const touch = event.pointerType === 'touch';
      const taken = (stick) => [...this.pointers.values()].some((p) => p.stick === stick);
      const centre = touch && !taken(true) ? stickAt(clientX, clientY) : null;
      // Touching once swaps the instructions for the joystick and the jump button
      if (touch) document.body.classList.add('touch');
      const stick = centre !== null;
      if (taken(stick)) return;
      const [x, y] = centre ?? [clientX, clientY];
      this.pointers.set(event.pointerId, { stick, x, y });
      canvas.setPointerCapture(event.pointerId);
      if (stick) this.moveStick(clientX - x, clientY - y);
    });
    canvas.addEventListener('pointermove', (event) => {
      const pointer = this.pointers.get(event.pointerId);
      if (!pointer) return;
      const [dx, dy] = [event.clientX - pointer.x, event.clientY - pointer.y];
      if (pointer.stick) this.moveStick(dx, dy);
      else {
        onLook(dx, dy);
        [pointer.x, pointer.y] = [event.clientX, event.clientY];
      }
    });
    canvas.addEventListener('lostpointercapture', (event) => {
      if (this.pointers.get(event.pointerId)?.stick) this.releaseStick();
      this.pointers.delete(event.pointerId);
    });
    // Keep browsers from taking touches for their own gestures, such as pulling to refresh
    for (const type of ['touchstart', 'touchmove']) {
      canvas.addEventListener(type, (event) => event.preventDefault(), { passive: false });
    }
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('wheel', (event) => onWheel(-Math.sign(event.deltaY)), { passive: true });

    const jump = document.getElementById('jump');
    jump.addEventListener('pointerdown', () => (this.jumping = true));
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
      jump.addEventListener(type, () => (this.jumping = false));
    }
    jump.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  listenToKeys() {
    const { keys } = this;
    const inControl = (event) => event.target.closest?.('input, summary');
    addEventListener('keydown', (event) => {
      // Leave a focused slider its arrow keys, and never swallow browser shortcuts
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (inControl(event) && !/^(Key|Shift)/.test(event.code)) return;
      keys.add(event.code);
      if (event.code === 'Space' || event.code.startsWith('Arrow')) event.preventDefault();
    });
    addEventListener('keyup', (event) => keys.delete(event.code));
    addEventListener('blur', () => keys.clear());
    // After using a slider with the mouse, hand Space and the arrows back to the player
    addEventListener('pointerup', () => document.activeElement?.blur());
    addEventListener('click', (event) => inControl(event) && document.activeElement?.blur());
  }

  moveStick(dx, dy) {
    this.stick = joystick(dx, dy);
    const reach = Math.min(1, SPRINT_RADIUS / Math.max(1, Math.hypot(dx, dy)));
    const knob = `translate(${dx * reach}px, ${dy * reach}px)`;
    document.getElementById('stick').style.setProperty('--knob', knob);
  }

  releaseStick() {
    this.stick = null;
    document.getElementById('stick').removeAttribute('style'); // centre the knob
  }

  read() {
    const pressed = (...codes) => codes.some((code) => this.keys.has(code));
    const jump = this.jumping || pressed('Space');
    if (this.stick) return { ...this.stick, jump };
    return {
      forward: pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown'),
      right: pressed('KeyD', 'ArrowRight') - pressed('KeyA', 'ArrowLeft'),
      sprint: pressed('ShiftLeft', 'ShiftRight'),
      jump,
    };
  }
}
