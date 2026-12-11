// ============================================================================
//  Input — keyboard + mouse + touch, as a single virtual gamepad
// ============================================================================
export class Input {
  constructor(target, canvas) {
    this.target = target;
    this.canvas = canvas;
    this.keys = new Set();
    this.pressed = new Set();
    this.mouse = { x: 0, y: 0, down: false, clicked: false, active: false };
    this.touch = { active: false, stickX: 0, stickY: 0, aimX: 0, aimY: 0, id: null };
    this.enabled = true;
    this.enabledInput = null;

    this.onKeyDown = (e) => {
      if (!this.enabled) return;
      const code = e.code;
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(code);
      this.pressed.add(code);
      this.enabledInput && this.enabledInput();
    };
    this.onKeyUp = (e) => { this.keys.delete(e.code); };
    this.onMouseMove = (e) => {
      const r = this.canvas.getBoundingClientRect();
      this.mouse.x = ((e.clientX - r.left) / r.width) * this.canvas.width;
      this.mouse.y = ((e.clientY - r.top) / r.height) * this.canvas.height;
    };
    this.onMouseDown = (e) => {
      if (!this.enabled) return;
      if (e.button === 0) { this.mouse.down = true; this.mouse.clicked = true; }
      this.enabledInput && this.enabledInput();
    };
    this.onMouseUp = (e) => { if (e.button === 0) this.mouse.down = false; };
    this.onBlur = () => { this.keys.clear(); this.mouse.down = false; };

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    canvas.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('blur', this.onBlur);
  }

  axis() {
    let x = 0, y = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y += 1;
    if (x === 0 && y === 0 && this.touch.active) { x = this.touch.stickX; y = this.touch.stickY; }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x, y, len: Math.min(1, len) };
  }

  down(code) { return this.keys.has(code); }
  hit(code) { return this.pressed.has(code); }
  consume() { this.pressed.clear(); this.mouse.clicked = false; }
  setEnabled(v) { this.enabled = v; }

  forceHit(code) { this.pressed.add(code); }
}
