// Turns keys, mouse and touches into {forward, right, sprint, jump}, and dragging into turning.
//
// On touch screens the left half of the view is a joystick that starts wherever the thumb
// lands, and the right half looks around. A mouse looks around everywhere.

const WALK_RADIUS = 45; // px from where the thumb landed to full walking speed
const SPRINT_RADIUS = 70;

/** Joystick offset in px to movement. Slower than a full walk near the centre. */
export function joystick(dx, dy) {
  const distance = Math.hypot(dx, dy);
  const scale = 1 / Math.max(distance, WALK_RADIUS);
  return { right: dx * scale, forward: -dy * scale, sprint: distance > SPRINT_RADIUS };
}

export class Input {
  /** `onLook(dx, dy)` gets drags in px, `onWheel(steps)` turns of the wheel. */
  constructor(canvas, onLook, onWheel) {
    this.keys = new Set();
    this.pointers = new Map(); // id to {stick, x, y}: where a stick started, or a look last was
    this.stick = null;
    this.jumping = false;
    this.listenToKeys();

    canvas.addEventListener('pointerdown', (event) => {
      const touch = event.pointerType === 'touch';
      // Touching once swaps the instructions for the joystick and the jump button
      if (touch) document.body.classList.add('touch');
      const stick = touch && event.clientX < innerWidth / 2;
      if ([...this.pointers.values()].some((p) => p.stick === stick)) return;
      this.pointers.set(event.pointerId, { stick, x: event.clientX, y: event.clientY });
      canvas.setPointerCapture(event.pointerId);
      if (stick) this.moveStick(event.clientX, event.clientY, 0, 0);
    });
    canvas.addEventListener('pointermove', (event) => {
      const pointer = this.pointers.get(event.pointerId);
      if (!pointer) return;
      const [dx, dy] = [event.clientX - pointer.x, event.clientY - pointer.y];
      if (pointer.stick) this.moveStick(pointer.x, pointer.y, dx, dy);
      else {
        onLook(dx, dy);
        [pointer.x, pointer.y] = [event.clientX, event.clientY];
      }
    });
    canvas.addEventListener('lostpointercapture', (event) => {
      if (this.pointers.get(event.pointerId)?.stick) this.releaseStick();
      this.pointers.delete(event.pointerId);
    });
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

  moveStick(x, y, dx, dy) {
    this.stick = joystick(dx, dy);
    const reach = Math.min(1, SPRINT_RADIUS / Math.max(1, Math.hypot(dx, dy)));
    const { style } = document.getElementById('stick');
    style.left = `${x}px`;
    style.top = `${y}px`;
    style.setProperty('--knob', `translate(${dx * reach}px, ${dy * reach}px)`);
  }

  releaseStick() {
    this.stick = null;
    document.getElementById('stick').removeAttribute('style'); // back to its corner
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
