// ============================================================================
//  Bosses — telegraphed, cyclic attack patterns with phases and enrage.
//  Every attack uses a shared hazard system (circles, cones, rings, lines,
//  projectiles) so telegraphs and damage always agree.
// ============================================================================

export class BossFight {
  constructor(def, slug, areaId, arena, hooks) {
    this.def = def;
    this.slug = slug;
    this.areaId = areaId;
    this.arena = arena;           // {x, y, r}
    this.hooks = hooks;           // {particles, audio, damagePlayer, spawnAdd, shake, toast}
    this.maxHp = def.hp;
    this.hp = def.hp;
    this.x = arena.x;
    this.y = arena.y + 120;
    this.angle = 0;
    this.hurt = 0;
    this.enraged = false;
    this.phase = 0;
    this.t = 0;
    this.state = 'idle';
    this.timer = 1.6;
    this.cycle = 0;
    this.bonus = [];              // active hazards
    this.marks = [];              // telegraph list
    this.done = false;
    this.spawnedAt = performance.now();
  }

  get hpFrac() { return Math.max(0, this.hp / this.maxHp); }

  start() {
    this.state = 'wind';
    this.timer = 0;
  }

  damage(amount) {
    if (this.done) return 0;
    this.hp -= amount;
    this.hurt = 1;
    this.hooks.particles.burst(this.x, this.y - 30, 8, this.def.hue, { speed: 160, size: 4 });
    if (this.hp <= 0) {
      this.hp = 0;
      this.done = true;
      this.state = 'dead';
      this.timer = 1.4;
      return amount;
    }
    for (const cut of this.def.phaseAt || []) {
      if (this.hpFrac <= cut && this.phase < (this.def.phaseAt.length - Math.floor(cut * 10))) {
        // phase transitions trigger once by comparing thresholds passed
      }
    }
    const passed = (this.def.phaseAt || []).filter((c) => this.hpFrac <= c).length;
    if (passed > this.phase) {
      this.phase = passed;
      this.hooks.particles.ring(this.x, this.y, this.def.hue, 40, 40, { speed: 320, ttl: 0.8, size: 4 });
      this.hooks.shake(14, 0.5);
      this.hooks.audio.play('boss_roar', { volume: 0.9 });
      this.hooks.toast(`${this.def.name} shifts — phase ${this.phase + 1}!`, 'warn');
      this.state = 'roar';
      this.timer = 1.1;
      this.bonus.length = 0;
      this.marks.length = 0;
    }
    if (this.hpFrac <= 0.25 && !this.enraged) {
      this.enraged = true;
      this.hooks.toast(`${this.def.name} is ENRAGED`, 'warn');
    }
    return amount;
  }

  update(dt, player, game) {
    this.t += dt;
    this.hurt = Math.max(0, this.hurt - dt * 4);

    // arena clamp
    const distArena = Math.hypot(this.x - this.arena.x, this.y - this.arena.y);
    if (distArena > this.arena.r - 40) {
      const a = Math.atan2(this.y - this.arena.y, this.x - this.arena.x);
      this.x = this.arena.x + Math.cos(a) * (this.arena.r - 40);
      this.y = this.arena.y + Math.sin(a) * (this.arena.r - 40);
    }

    this.updateMarks(dt, player);
    this.updateProjectiles(dt, player);
    this.updateTrails(game);

    if (this.t > (this.spawnedAt ? 0.2 : 0)) this.spawnedAt = 0;

    if (this.state === 'dead') {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.hooks.particles.ring(this.x, this.y, this.def.hue, 60, 30, { speed: 420, ttl: 1, size: 5 });
        game.onBossDefeated(this);
        this.state = 'gone';
      }
      return;
    }

    this.timer -= dt;
    if (this.state === 'roar') {
      if (this.timer <= 0) this.chooseAttack(player, game);
      return;
    }

    if (this.state === 'idle' || this.state === 'recover' || this.state === 'wind') {
      // drift toward the player between attacks
      const speed = this.def.speed * (this.enraged ? 1.6 : 1) * dt;
      const a = Math.atan2(player.y - this.y, player.x - this.x);
      this.angle = a;
      if (this.state !== 'idle') {
        this.x += Math.cos(a) * speed;
        this.y += Math.sin(a) * speed;
      }
      if (this.timer <= 0) {
        if (this.state === 'wind') this.chooseAttack(player, game);
        else if (this.state === 'recover') { this.state = 'idle'; }
      }
      return;
    }

    // attack-specific movement is resolved in the attack handler
    const fn = ATTACKS[this.currentAttack];
    if (fn) {
      if (fn.update) fn.update(this, dt, player, game);
      if (this.timer <= 0) {
        this.state = 'recover';
        this.timer = this.enraged ? 0.55 : 0.95;
        this.currentAttack = null;
      }
    }
  }

  chooseAttack(player, game) {
    const pool = this.def.attacks.filter((a) => ATTACKS[a]);
    const next = pool[this.cycle % pool.length];
    this.cycle += 1;
    this.currentAttack = next;
    this.state = 'attack';
    const atk = ATTACKS[next];
    this.timer = atk.duration;
    atk.start && atk.start(this, player, game);
  }

  // ------------------------------------------------------------- marks --
  mark(m) {
    this.marks.push({
      type: 'circle', delay: 1, radius: 60, damage: this.def.dmg * 0.6, x: this.x, y: this.y,
      color: this.def.hue, progress: 0, ...m,
    });
  }

  updateMarks(dt, player) {
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i];
      m.progress += dt / m.delay;
      if (m.progress >= 1) {
        this.explodeMark(m, player);
        this.marks.splice(i, 1);
      }
    }
  }

  explodeMark(m, player) {
    const { particles, audio } = this.hooks;
    if (m.type === 'circle' || m.type === 'ring') {
      particles.ring(m.x, m.y, m.color, m.type === 'ring' ? 44 : 26, m.radius || 10, {
        speed: (m.radius || 60) * 3.4, ttl: 0.5, size: 4,
      });
      particles.burst(m.x, m.y, 14, m.color, { speed: 240, ttl: 0.5 });
      if (m.type === 'circle' && Math.hypot(player.x - m.x, player.y - m.y) < m.radius + 12) {
        this.hooks.damagePlayer(m.damage, m.x, m.y);
      }
      if (m.type === 'ring') {
        const d = Math.hypot(player.x - m.x, player.y - m.y);
        if (Math.abs(d - m.radius) < 26 && player.invuln <= 0) this.hooks.damagePlayer(m.damage, m.x, m.y);
      }
    } else if (m.type === 'cone') {
      particles.burst(player.x, player.y, 3, m.color, { speed: 30, ttl: 0.1 });
      const a = Math.atan2(player.y - m.y, player.x - m.x);
      const diff = Math.abs(wrapAngle(a - m.angle));
      if (diff < m.spread / 2 && Math.hypot(player.x - m.x, player.y - m.y) < m.length) {
        this.hooks.damagePlayer(m.damage, m.x, m.y);
      }
    } else if (m.type === 'beam') {
      const dx = m.x2 - m.x1, dy = m.y2 - m.y1;
      const len2 = dx * dx + dy * dy;
      const tt = Math.max(0, Math.min(1, ((player.x - m.x1) * dx + (player.y - m.y1) * dy) / len2));
      const px = m.x1 + dx * tt, py = m.y1 + dy * tt;
      if (Math.hypot(player.x - px, player.y - py) < m.width + 10 && player.invuln <= 0) {
        this.hooks.damagePlayer(m.damage, px, py);
      }
      particles.ring(m.x1, m.y1, m.color, 30, 8, { speed: 380, ttl: 0.4 });
    } else if (m.type === 'pool') {
      this.trails = this.trails || [];
      this.trails.push({ x: m.x, y: m.y, r: m.radius, life: 5, color: m.color, dps: m.damage * 0.4 });
    }
    audio.play(m.sfx || 'hit', { volume: 0.7, rate: 0.7 });
  }

  projectile(opts) {
    this.bonus.push({
      x: this.x, y: this.y, vx: 0, vy: 0, r: 12, damage: this.def.dmg * 0.5, life: 3,
      color: this.def.hue, ...opts,
    });
  }

  updateProjectiles(dt, player) {
    for (let i = this.bonus.length - 1; i >= 0; i--) {
      const p = this.bonus[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.homing) {
        const a = Math.atan2(player.y - p.y, player.x - p.x);
        const sp = Math.hypot(p.vx, p.vy);
        p.vx += Math.cos(a) * p.homing * dt;
        p.vy += Math.sin(a) * p.homing * dt;
        const ns = Math.hypot(p.vx, p.vy);
        if (ns > sp) { p.vx *= sp / ns; p.vy *= sp / ns; }
      }
      if (p.life <= 0 || Math.hypot(p.x - this.arena.x, p.y - this.arena.y) > this.arena.r + 200) {
        this.bonus.splice(i, 1);
        continue;
      }
      this.hooks.particles.trail(p.x, p.y, p.color, { size: 3, spread: 6 });
      if (Math.hypot(player.x - p.x, player.y - p.y) < p.r + 16 && player.invuln <= 0) {
        this.hooks.damagePlayer(p.damage, p.x, p.y);
        this.hooks.particles.burst(p.x, p.y, 12, p.color, { speed: 200, ttl: 0.4 });
        this.bonus.splice(i, 1);
      }
    }
  }

  updateTrails(game) {
    this.trails = this.trails || [];
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const t = this.trails[i];
      t.life -= game.dt;
      if (t.life <= 0) { this.trails.splice(i, 1); continue; }
      if (Math.hypot(game.player.x - t.x, game.player.y - t.y) < t.r + 14) {
        this.hooks.damagePlayer(t.dps * game.dt * 4, t.x, t.y, true);
      }
    }
  }

  drawUnder(ctx) {
    // hazards rendered beneath actors
    for (const m of this.marks) {
      const p = Math.min(1, m.progress);
      ctx.save();
      if (m.type === 'circle') {
        ctx.fillStyle = rgba(m.color, 0.12 + p * 0.18);
        ctx.beginPath(); ctx.arc(m.x, m.y, m.radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = rgba(m.color, 0.7);
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(m.x, m.y, m.radius * p, 0, Math.PI * 2); ctx.stroke();
      } else if (m.type === 'ring') {
        ctx.strokeStyle = rgba(m.color, 0.25 + p * 0.5);
        ctx.lineWidth = 10;
        ctx.beginPath(); ctx.arc(m.x, m.y, m.radius, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = rgba(m.color, 0.9);
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(m.x, m.y, m.radius * (1 - p * 0.9) + 2, 0, Math.PI * 2); ctx.stroke();
      } else if (m.type === 'cone') {
        const cg = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.length);
        cg.addColorStop(0, rgba(m.color, 0.34 + p * 0.3));
        cg.addColorStop(0.55, rgba(m.color, 0.14 + p * 0.14));
        cg.addColorStop(1, rgba(m.color, 0));
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.moveTo(m.x, m.y);
        ctx.arc(m.x, m.y, m.length, m.angle - m.spread / 2, m.angle + m.spread / 2);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = rgba(m.color, 0.35 + p * 0.3);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.length, m.angle - m.spread / 2, m.angle + m.spread / 2);
        ctx.stroke();
      } else if (m.type === 'beam') {
        ctx.strokeStyle = rgba(m.color, 0.2 + p * 0.34);
        ctx.lineWidth = m.width * 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(m.x1, m.y1); ctx.lineTo(m.x2, m.y2);
        ctx.stroke();
        ctx.strokeStyle = rgba(m.color, 0.9);
        ctx.lineWidth = 3;
        ctx.setLineDash([12, 12]);
        ctx.lineDashOffset = -performance.now() / 40;
        ctx.beginPath();
        ctx.moveTo(m.x1, m.y1); ctx.lineTo(m.x2, m.y2);
        ctx.stroke();
      } else if (m.type === 'pool') {
        ctx.fillStyle = rgba(m.color, 0.3);
        ctx.beginPath(); ctx.arc(m.x, m.y, m.radius, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
    for (const t of this.trails || []) {
      ctx.save();
      ctx.fillStyle = rgba(t.color, 0.22 * Math.min(1, t.life));
      ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    // projectiles
    for (const p of this.bonus) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.9;
      ctx.drawImage(glowSpriteLocal(p.color), p.x - p.r * 2.4, p.y - p.r * 2.4, p.r * 4.8, p.r * 4.8);
      ctx.restore();
      ctx.fillStyle = '#fffbe8';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 0.4, 0, Math.PI * 2); ctx.fill();
    }
  }
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function rgba(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

let _sprite = null;
function glowSpriteLocal(color) {
  if (!_sprite) {
    import('./particles.js').then((m) => { _sprite = m.glowSprite; }).catch(() => {});
    return document.createElement('canvas');
  }
  return _sprite(color);
}

// ------------------------------------------------------------------ attacks --
const ATTACKS = {
  // Verdant Hollow ---------------------------------------------------------
  rootSpikes: {
    duration: 3.4,
    start(b, player) {
      b.hooks.audio.play('boss_roar', { volume: 0.5, rate: 1.4 });
      for (let i = 0; i < 9; i++) {
        const a = b.t + i * 0.62;
        const delay = 0.55 + i * 0.22;
        const dist = 70 + ((i * 137) % 260);
        const ang = a + i * 1.2;
        b.mark({ x: b.x + Math.cos(ang) * dist, y: b.y + Math.sin(ang) * dist, radius: 64, delay, damage: b.def.dmg * 0.8 });
      }
    },
  },
  charge: {
    duration: 1.9,
    start(b, player) {
      b.chargeAngle = Math.atan2(player.y - b.y, player.x - b.x);
      b.state = 'attack';
      b.vx = Math.cos(b.chargeAngle) * 420;
      b.vy = Math.sin(b.chargeAngle) * 420;
      b.hooks.audio.play('dash', { volume: 0.8 });
      b.hooks.shake(6, 0.3);
    },
    update(b, dt, player) {
      b.x += (b.vx || 0) * dt;
      b.y += (b.vy || 0) * dt;
      b.hooks.particles.trail(b.x, b.y + 20, b.def.hue, { size: 5, spread: 20 });
      if (Math.hypot(player.x - b.x, player.y - b.y) < b.def.r + 24 && player.invuln <= 0) {
        b.hooks.damagePlayer(b.def.dmg * 1.1, b.x, b.y);
      }
    },
  },
  summonThorns: {
    duration: 2.6,
    start(b, player, game) {
      const ang = Math.atan2(player.y - b.y, player.x - b.x);
      for (let i = 0; i < 3; i++) {
        const a = ang + (i - 1) * 0.7;
        b.hooks.spawnAdd('thornling', b.x + Math.cos(a) * 90, b.y + Math.sin(a) * 90);
      }
      b.hooks.particles.ring(b.x, b.y, b.def.hue, 26, 50, { speed: 200 });
      for (let i = 0; i < 5; i++) {
        b.mark({ x: b.arena.x + Math.cos(b.t + i * 1.26) * 200, y: b.arena.y + Math.sin(b.t + i * 1.26) * 140, radius: 70, delay: 0.6 + i * 0.24, damage: b.def.dmg * 0.7 });
      }
    },
  },
  slamRing: {
    duration: 2.8,
    start(b, player) {
      for (let i = 1; i <= 3; i++) {
        b.mark({ type: 'ring', x: b.x, y: b.y, radius: 90 + i * 95, delay: 0.6 + i * 0.45, damage: b.def.dmg * 0.7 });
      }
      b.hooks.audio.play('boss_roar', { volume: 0.6, rate: 1.2 });
    },
  },

  // Ember Wastes -----------------------------------------------------------
  leapSlam: {
    duration: 2.2,
    start(b, player) {
      b.jumpX = player.x; b.jumpY = player.y;
      b.jumpT = 0;
      b.mark({ x: b.jumpX, y: b.jumpY, radius: 130, delay: 0.9, damage: b.def.dmg });
    },
    update(b, dt) {
      b.jumpT += dt;
      const p = Math.min(1, b.jumpT / 0.9);
      b.x += ((b.jumpX ?? b.x) - b.x) * Math.min(1, dt * 14);
      b.y += ((b.jumpY ?? b.y) - b.y) * Math.min(1, dt * 14);
      b.hooks.particles.trail(b.x, b.y + 30, b.def.hue, { size: 4, spread: 30 });
      if (p > 0.95 && !b.slammed) {
        b.slammed = true;
        b.hooks.shake(16, 0.4);
        b.hooks.audio.play('boss_roar', { volume: 0.8, rate: 0.8 });
        b.hooks.particles.ring(b.x, b.y, b.def.hue, 48, 20, { speed: 380, ttl: 0.7, size: 5 });
      }
    },
  },
  fireRing: {
    duration: 3,
    start(b) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + b.t * 0.4;
        b.projectile({ vx: Math.cos(a) * 170, vy: Math.sin(a) * 170, r: 11, damage: b.def.dmg * 0.45, life: 4 });
      }
      b.projectile({ vx: 0, vy: 0, r: 30, damage: 0, life: 0.1 });
      b.hooks.audio.play('fire', { volume: 0.8 });
    },
  },
  emberSpray: {
    duration: 2.6,
    start(b, player) {
      const base = Math.atan2(player.y - b.y, player.x - b.x);
      for (let i = 0; i < 10; i++) {
        const a = base + (i - 4.5) * 0.09;
        b.projectile({ vx: Math.cos(a) * 260, vy: Math.sin(a) * 260, r: 10, damage: b.def.dmg * 0.4, life: 2.2 });
      }
    },
  },

  // Frostveil ---------------------------------------------------------------
  iceVolley: {
    duration: 2.8,
    start(b, player) {
      for (let i = 0; i < 5; i++) {
        const a = Math.atan2(player.y - b.y, player.x - b.x) + (i - 2) * 0.2;
        b.projectile({ vx: Math.cos(a) * 300, vy: Math.sin(a) * 300, r: 9, damage: b.def.dmg * 0.5, life: 2, homing: 40 });
      }
      b.hooks.audio.play('swing', { volume: 0.7, rate: 0.6 });
    },
  },
  blizzard: {
    duration: 3.6,
    start(b) {
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * Math.PI * 2;
        const d = Math.random() * b.arena.r * 0.9;
        b.mark({ x: b.arena.x + Math.cos(a) * d, y: b.arena.y + Math.sin(a) * d, radius: 55, delay: 0.7 + Math.random() * 1.8, damage: b.def.dmg * 0.6 });
      }
    },
  },

  // Abyssal ------------------------------------------------------------------
  beamSweep: {
    duration: 3.2,
    start(b, player) {
      b.sweepFrom = Math.atan2(player.y - b.y, player.x - b.x) - 0.7;
      b.sweepTo = b.sweepFrom + 1.4;
      b.sweepT = 0;
      b.mark({ type: 'beam', x1: b.x, y1: b.y, x2: b.x + Math.cos(b.sweepFrom) * b.arena.r, y2: b.y + Math.sin(b.sweepFrom) * b.arena.r, width: 26, delay: 1.1, damage: b.def.dmg * 0.9 });
    },
    update(b, dt) {
      b.sweepT += dt;
      const p = Math.min(1, b.sweepT / 2.2);
      const a = b.sweepFrom + (b.sweepTo - b.sweepFrom) * p;
      const m = b.marks.find((mm) => mm.type === 'beam');
      if (m) {
        m.x2 = b.x + Math.cos(a) * b.arena.r;
        m.y2 = b.y + Math.sin(a) * b.arena.r;
        m.delay = 0.15;
        m.progress = Math.min(m.progress, 0.92);
      }
      b.hooks.particles.trail(b.x + Math.cos(a) * 120, b.y + Math.sin(a) * 120, b.def.hue, { size: 5 });
    },
  },
  voidPools: {
    duration: 3.4,
    start(b, player) {
      for (let i = 0; i < 6; i++) {
        const a = Math.random() * Math.PI * 2;
        const d = 80 + Math.random() * 240;
        b.mark({ type: 'pool', x: b.x + Math.cos(a) * d, y: b.y + Math.sin(a) * d, radius: 60, delay: 0.8 + i * 0.15, damage: b.def.dmg * 0.5 });
      }
      b.mark({ x: player.x, y: player.y, radius: 90, delay: 1, damage: b.def.dmg });
    },
  },
  teleportSlam: {
    duration: 2.4,
    start(b, player) {
      b.fade = 1;
      b.tpX = player.x + (Math.random() - 0.5) * 80;
      b.tpY = player.y + (Math.random() - 0.5) * 80;
      b.mark({ x: b.tpX, y: b.tpY, radius: 120, delay: 0.7, damage: b.def.dmg * 1.1 });
    },
    update(b, dt) {
      b.fade = Math.max(0, b.fade - dt * 2);
      b.x += (b.tpX - b.x) * Math.min(1, dt * 10);
      b.y += (b.tpY - b.y) * Math.min(1, dt * 10);
    },
  },
  radialShot: {
    duration: 2.6,
    start(b) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        b.projectile({ vx: Math.cos(a) * 200, vy: Math.sin(a) * 200, r: 10, damage: b.def.dmg * 0.45, life: 3, homing: 26 });
      }
    },
  },

  // Aetherwyrm ----------------------------------------------------------------
  breath: {
    duration: 3.2,
    start(b, player) {
      b.breathT = 0;
      b.breathAngle = Math.atan2(player.y - b.y, player.x - b.x);
      b.mark({ type: 'cone', x: b.x, y: b.y, angle: b.breathAngle, spread: 0.9, length: 420, delay: 0.9, damage: b.def.dmg });
    },
    update(b, dt, player) {
      b.breathT += dt;
      const a = Math.atan2(player.y - b.y, player.x - b.x);
      const m = b.marks[0];
      if (m) {
        m.x = b.x; m.y = b.y;
        m.angle = b.breathAngle * 0.4 + a * 0.6;
        m.progress = Math.min(m.progress, 0.85);
        m.delay = 0.2;
      }
      if (Math.random() < 0.5) b.hooks.particles.trail(b.x + Math.cos(a) * 200, b.y + Math.sin(a) * 160, b.def.hue, { size: 6 });
    },
  },
  meteorRain: {
    duration: 3.8,
    start(b, player) {
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * Math.PI * 2;
        const d = Math.random() * 320;
        b.mark({ x: player.x + Math.cos(a) * d, y: player.y + Math.sin(a) * d, radius: 70 + Math.random() * 30, delay: 1 + i * 0.24, damage: b.def.dmg * 0.8 });
      }
    },
  },
  starRing: {
    duration: 3,
    start(b) {
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2;
        b.projectile({ vx: Math.cos(a) * 190, vy: Math.sin(a) * 190, r: 9, damage: b.def.dmg * 0.5, life: 4, homing: 12 });
      }
      for (let i = 1; i <= 2; i++) b.mark({ type: 'ring', x: b.x, y: b.y, radius: 120 + i * 120, delay: 0.7 + i * 0.5, damage: b.def.dmg * 0.8 });
    },
  },
  diveBomb: {
    duration: 2.6,
    start(b, player) {
      b.diveX = player.x;
      b.diveY = player.y;
      b.mark({ x: b.diveX, y: b.diveY, radius: 150, delay: 0.9, damage: b.def.dmg * 1.2 });
    },
    update(b, dt) {
      b.x += (b.diveX - b.x) * Math.min(1, dt * 8);
      b.y += (b.diveY - b.y) * Math.min(1, dt * 8);
    },
  },
};

export function drawBossHud(ctx, boss, view) {
  const w = 560;
  const x = view.w / 2 - w / 2;
  const y = 26;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '800 19px Cinzel, Georgia, serif';
  ctx.fillStyle = '#f3eede';
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = 8;
  ctx.fillText(`${boss.def.name} — ${boss.def.epithet}`, view.w / 2, y - 6);
  ctx.restore();

  ctx.save();
  ctx.fillStyle = 'rgba(8,10,18,0.82)';
  roundRect(ctx, x - 3, y + 4, w + 6, 20, 10);
  ctx.fill();
  ctx.strokeStyle = boss.enraged ? 'rgba(255,90,60,0.9)' : 'rgba(255,211,110,0.65)';
  ctx.lineWidth = 1.6;
  roundRect(ctx, x - 3, y + 4, w + 6, 20, 10);
  ctx.stroke();

  const frac = boss.hpFrac;
  const grd = ctx.createLinearGradient(x, 0, x + w, 0);
  if (boss.enraged) {
    grd.addColorStop(0, '#ff8a4d'); grd.addColorStop(0.5, '#ff4d3c'); grd.addColorStop(1, '#ffb45e');
  } else {
    grd.addColorStop(0, '#9fe6ff'); grd.addColorStop(0.5, '#ffd36e'); grd.addColorStop(1, '#ff9d5c');
  }
  ctx.fillStyle = grd;
  roundRect(ctx, x, y + 7, Math.max(0, w * frac), 14, 8);
  ctx.fill();
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  roundRect(ctx, x, y + 7, Math.max(0, w * frac), 6, 4);
  ctx.fill();
  ctx.restore();

  // phase pips
  for (let i = 0; i < (boss.def.phaseAt?.length || 0); i++) {
    const px = x + w * (1 - boss.def.phaseAt[i]);
    ctx.fillStyle = 'rgba(6,8,14,0.9)';
    ctx.fillRect(px - 1, y + 4, 3, 20);
  }
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
