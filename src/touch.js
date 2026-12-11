// ============================================================================
//  Touch — virtual stick + attack/dash/flask buttons for phones & tablets
// ============================================================================
export class TouchControls {
  constructor(input, root) {
    this.input = input;
    this.root = root;
    this.enabled = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    if (!this.enabled) return;
    this.build();
  }

  build() {
    document.body.classList.add('touch');
    const pad = document.createElement('div');
    pad.className = 'touch-stick';
    pad.innerHTML = '<div class="ts-knob"></div>';
    const actions = document.createElement('div');
    actions.className = 'touch-actions';
    actions.innerHTML = `
      <button class="ta ta-flask" data-act="flask">⬡</button>
      <button class="ta ta-dash" data-act="dash">⟫</button>
      <button class="ta ta-strike" data-act="strike">⚔</button>`;
    document.body.appendChild(pad);
    document.body.appendChild(actions);
    this.pad = pad;
    this.knob = pad.querySelector('.ts-knob');

    const setStick = (touch) => {
      const r = pad.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      let dx = (touch.clientX - cx) / (r.width / 2);
      let dy = (touch.clientY - cy) / (r.height / 2);
      const len = Math.hypot(dx, dy);
      if (len > 1) { dx /= len; dy /= len; }
      this.input.touch.active = true;
      this.input.touch.stickX = dx;
      this.input.touch.stickY = dy;
      this.knob.style.transform = `translate(${dx * 34}px, ${dy * 34}px)`;
    };

    pad.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      this.touchId = t.identifier;
      setStick(t);
    }, { passive: false });
    pad.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) if (t.identifier === this.touchId) setStick(t);
    }, { passive: false });
    const release = () => {
      this.touchId = null;
      this.input.touch.active = false;
      this.input.touch.stickX = 0;
      this.input.touch.stickY = 0;
      this.knob.style.transform = 'translate(0,0)';
    };
    pad.addEventListener('touchend', release);
    pad.addEventListener('touchcancel', release);

    actions.addEventListener('touchstart', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      e.preventDefault();
      const act = btn.dataset.act;
      if (act === 'strike') this.input.forceHit('KeyJ');
      if (act === 'dash') this.input.forceHit('ShiftLeft');
      if (act === 'flask') this.input.forceHit('KeyE');
      btn.classList.add('tap');
      setTimeout(() => btn.classList.remove('tap'), 120);
    }, { passive: false });
  }
}
