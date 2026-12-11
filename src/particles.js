// ============================================================================
//  Particles & damage text — fast pooled effects with additive glow sprites
// ============================================================================
const glowCache = new Map();

export function glowSprite(color, size = 64) {
  const key = color + size;
  if (glowCache.has(key)) return glowCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, color);
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  glowCache.set(key, c);
  return c;
}

export class Particles {
  constructor(max = 900) {
    this.max = max;
    this.items = [];
    this.texts = [];
  }

  spawn(opts) {
    if (this.items.length >= this.max) this.items.shift();
    this.items.push({
      x: opts.x, y: opts.y, vx: opts.vx || 0, vy: opts.vy || 0,
      life: 0, ttl: opts.ttl || 0.6, size: opts.size || 4, color: opts.color || '#fff',
      drag: opts.drag ?? 0.92, grav: opts.grav || 0, glow: opts.glow !== false,
      shape: opts.shape || 'dot', spin: opts.spin || 0, rot: opts.rot || 0,
    });
  }

  burst(x, y, n, color, opts = {}) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (opts.speed || 140) * (0.4 + Math.random() * 0.8);
      this.spawn({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (opts.lift || 0),
        ttl: (opts.ttl || 0.55) * (0.6 + Math.random() * 0.7),
        size: (opts.size || 3.4) * (0.6 + Math.random()),
        color, grav: opts.grav ?? 0, shape: opts.shape || 'dot', drag: opts.drag ?? 0.9,
      });
    }
  }

  ring(x, y, color, n = 26, radius = 20, opts = {}) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const sp = opts.speed || 180;
      this.spawn({
        x: x + Math.cos(a) * radius, y: y + Math.sin(a) * radius,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.6,
        ttl: opts.ttl || 0.5, size: opts.size || 3, color, drag: 0.88,
      });
    }
  }

  trail(x, y, color, opts = {}) {
    this.spawn({
      x: x + (Math.random() - 0.5) * (opts.spread || 8),
      y: y + (Math.random() - 0.5) * (opts.spread || 8),
      vx: (Math.random() - 0.5) * 30, vy: -20 - Math.random() * 40,
      ttl: 0.4 + Math.random() * 0.3, size: opts.size || 2.6, color, drag: 0.94,
    });
  }

  text(x, y, str, { color = '#fff', size = 20, crit = false, ttl = 0.9 } = {}) {
    this.texts.push({ x, y, str, color, size, crit, life: 0, ttl, vy: crit ? -70 : -46 });
  }

  coinPop(x, y, amount) {
    this.text(x, y, `+${amount} ◈`, { color: '#ffe9a6', size: 15, ttl: 0.85 });
  }

  update(dt) {
    const items = this.items;
    for (let i = items.length - 1; i >= 0; i--) {
      const p = items[i];
      p.life += dt;
      if (p.life >= p.ttl) { items.splice(i, 1); continue; }
      p.vy += p.grav * dt;
      p.vx *= Math.pow(p.drag, dt * 60);
      p.vy *= Math.pow(p.drag, dt * 60);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
    }
    const tx = this.texts;
    for (let i = tx.length - 1; i >= 0; i--) {
      const t = tx[i];
      t.life += dt;
      if (t.life >= t.ttl) { tx.splice(i, 1); continue; }
      t.y += t.vy * dt;
      t.vy *= Math.pow(0.9, dt * 60);
    }
  }

  draw(ctx, camera) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.items) {
      const k = 1 - p.life / p.ttl;
      if (p.shape === 'spark') {
        ctx.strokeStyle = p.color;
        ctx.globalAlpha = k;
        ctx.lineWidth = Math.max(1, p.size * k);
        ctx.beginPath();
        ctx.moveTo(p.x - camera.x, p.y - camera.y);
        ctx.lineTo(p.x - camera.x - p.vx * 0.04, p.y - camera.y - p.vy * 0.04);
        ctx.stroke();
      } else {
        const s = p.size * (0.5 + k) * 2.6;
        ctx.globalAlpha = Math.min(1, k * 1.4) * 0.9;
        const sprite = glowSprite(p.color);
        ctx.drawImage(sprite, p.x - camera.x - s / 2, p.y - camera.y - s / 2, s, s);
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  drawTexts(ctx, camera) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const t of this.texts) {
      const k = 1 - t.life / t.ttl;
      ctx.globalAlpha = Math.min(1, k * 2.4);
      ctx.font = `${t.crit ? '900' : '800'} ${t.size * (1 + (t.crit ? (1 - k) * 0.35 : 0))}px Cinzel, Georgia, serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(4,6,12,0.85)';
      ctx.strokeText(t.str, t.x - camera.x, t.y - camera.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.str, t.x - camera.x, t.y - camera.y);
    }
    ctx.restore();
  }
}
