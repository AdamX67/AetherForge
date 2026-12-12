// ============================================================================
//  Game — the playable engine. Owns the player, monsters, projectiles,
//  hazards, particles, camera, the area lifecycle and the boss arena.
// ============================================================================
import {
  AREAS, BOSSES, MONSTERS, WORLD, PALETTES, swordDamage, maxHpFor, xpNext, areaById,
  areaIndex, FORGE, TIPS,
} from './config.js';
import { buildArea, renderLandscape, areaSeed, drawProp, hexA } from './worldgen.js';
import { Particles, glowSprite } from './particles.js';
import { drawPlayer, drawMonster, drawBoss, drawLandscape, drawGlow, drawShadow } from './render.js';
import { BossFight, drawBossHud } from './boss.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a, b, t) => a + (b - a) * t;

export class Game {
  constructor(app, opts = {}) {
    this.app = app;                    // { audio, net, ui }
    this.audio = app.audio;
    this.net = app.net;
    this.canvas = opts.canvas;
    this.ctx = this.canvas.getContext('2d');
    this.dpr = opts.dpr || 1;
    this.particles = new Particles();
    this.run = opts.run;
    this.wallet = opts.wallet;
    this.settings = opts.settings || {};
    this.input = opts.input;
    this.clock = 0;
    this.dt = 0;
    this.camera = { x: 0, y: 0, shake: 0 };
    this.paused = false;
    this.area = null;
    this.world = null;
    this.landscape = null;
    this.monsters = [];
    this.projectiles = [];
    this.shockwaves = [];
    this.ghosts = [];
    this.players = new Map();
    this.boss = null;
    this.bossCleared = false;
    this.toasts = [];
    this.loot = [];
    this.hurtFlash = 0;
    this.help = null;           // { status, call, helper, ... }
    this.journal = [];
    this.onToast = opts.onToast || (() => {});
    this.onPrompt = opts.onPrompt || (() => {});
    this.onState = opts.onState || (() => {});
    this.onExit = opts.onExit || (() => {});
    this.spawnTimer = 2;
    this.tipTimer = 14;
    this.ambientT = 0;
    this.dead = false;
    this.running = false;
    this.lastFrame = performance.now();
    this.areaEnteredAt = performance.now();
    this.attackCursor = null;

    // Zoom: the view is expressed in world units. zoom 1 means one world unit
    // per CSS pixel; 1.5 shows half again as much world in every direction.
    // The canvas backing store is in device pixels, so prefer the requested
    // CSS size from the caller; fall back to the backing store, then to a
    // sane default. Using canvas.width here directly would report the 300x150
    // HTML default whenever a caller forgets to pass w/h.
    const cssW = (this.canvas.clientWidth || 0) || window.innerWidth || 1280;
    const cssH = (this.canvas.clientHeight || 0) || window.innerHeight || 720;
    this.screen = { w: cssW, h: cssH };
    this.zoom = 1;
    this.applyZoom(this.settings.zoom || 1);

    this.player = {
      x: WORLD.w / 2, y: WORLD.h / 2, r: 16, facing: 0, moving: false,
      hp: 100, maxHp: 100, level: this.run.level || 1, xp: this.run.xp || 0,
      invuln: 0, swing: 0, swingDur: 0.3, dashCd: 0, dash: 0, dashDir: { x: 1, y: 0 },
      flasks: 1, maxFlasks: 1, name: app.net?.profile?.callsign || 'Wanderer',
      isSelf: true, down: false, reviveT: 0, bladeLen: 4, bladeColor: '#cfeaff', aura: '#ffd36e',
      hurtFlash: 0, combo: 0, comboT: 0, coins: this.wallet.coins || 0, status: 'wander',
      hue: 0, id: 1,
    };
    this.applyBuild();
    this.player.hp = this.player.maxHp;
    this.raf = null;
  }

  // ------------------------------------------------------------------- view --
  // The whole engine — camera clamp, culling, mouse→world, ambient spawn —
  // reads this.view, so zoom is a single multiplication here rather than a
  // transform sprinkled through the renderer.
  applyZoom(z) {
    // 0.5 shows a 2x2 screenful of the world; 2.4 is close enough to see
    // the blade detail without the art going soft.
    const [min, max] = [0.5, 2.4];
    this.zoom = clamp(Number(z) || 1, min, max);
    this.view = {
      w: this.screen.w / this.zoom,
      h: this.screen.h / this.zoom,
    };
    // When the view is wider/taller than the world, draw() centres the world
    // and leaves a margin. Cache that offset so mouse→world can undo it.
    this.viewOffX = Math.max(0, (this.view.w - WORLD.w) / 2);
    this.viewOffY = Math.max(0, (this.view.h - WORLD.h) / 2);
    this.settings.zoom = this.zoom;
    return this.zoom;
  }

  // Called from App.resize(); keeps the zoom level while the window changes.
  setScreen(w, h) {
    this.screen = { w: w || this.screen.w, h: h || this.screen.h };
    this.applyZoom(this.zoom);
  }

  // ------------------------------------------------------------------ build --
  applyBuild() {
    const run = this.run;
    const forge = run.forge || {};
    const p = this.player;
    p.maxHp = Math.round(maxHpFor(run.level || 1, forge.vital || 0));
    p.maxFlasks = 1 + (forge.flask || 0);
    p.flasks = Math.min(p.flasks ?? p.maxFlasks, p.maxFlasks) || p.maxFlasks;
    p.dmg = swordDamage(run.level || 1, forge);
    p.crit = 0.06 + (forge.crit || 0) * FORGE.crit.per;
    p.speed = 236 * (1 + (forge.swift || 0) * FORGE.swift.per);
    p.bladeLen = 4 + (forge.weapon || 0) * 0.6;
    const aspect = (forge.aspects || [])[(forge.aspects || []).length - 1];
    p.aspect = aspect || null;
    p.bladeColor = aspect === 'flame' ? '#ffb45e' : aspect === 'frost' ? '#9fe6ff' : aspect === 'void' ? '#c39bff' : '#cfeaff';
    if (p.hp > p.maxHp) p.hp = p.maxHp;
  }

  // ------------------------------------------------------------------ setup --
  mount(run) {
    this.run = run;
    this.applyBuild();
    this.loadArea(run.area || 'verdant-hollow', { quiet: true });
    this.running = true;
    this.lastFrame = performance.now();
    cancelAnimationFrame(this.raf);
    this.loop();
    this.emitState();
  }

  unmount() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  loadArea(id, { quiet = false, at = null } = {}) {
    const area = areaById(id);
    this.area = area;
    this.run.area = id;
    this.world = buildArea(id, areaSeed(id));
    this.landscape = renderLandscape(this.world, this.dpr, this.settings.quality || 1);
    this.monsters = [];
    this.projectiles = [];
    this.shockwaves = [];
    this.loot.length = 0;
    this.boss = null;
    this.bossCleared = !!(this.run.bossKills || {})[area.boss]?.length || !!(this.run.bossKills || {})[area.boss];

    const p = this.player;
    const spawn = at || { x: this.world.portal.x, y: this.world.portal.y - 40 };
    p.x = spawn.x;
    p.y = spawn.y;
    p.status = 'wander';
    p.down = false;
    if (!quiet) {
      this.audio.playMusic(area.music, { fade: 1.6 });
      this.onToast(`${area.name} — ${area.subtitle}`, 'area');
      this.entryShade = 1;
      this.net?.bountyProgress?.('wander', 1);
    }
    this.areaEnteredAt = performance.now();
    this.spawnMonsters(area.cap);
    this.emitArea();
  }

  emitArea() {
    const idx = areaIndex(this.area.id);
    const next = AREAS[idx + 1];
    const bossKilled = !!(this.run.bossKills || {})[this.area.boss];
    this.onState({
      kind: 'area', area: this.area, unlocked: this.isUnlocked(idx),
      bossKilled, next, player: this.player, run: this.run, wallet: this.wallet,
    });
  }

  isUnlocked(idx) {
    if (idx <= 0) return true;
    const prev = AREAS[idx - 1];
    return !!(this.run.bossKills || {})[prev.boss];
  }

  // --------------------------------------------------------------- spawning --
  spawnMonsters(n) {
    const area = this.area;
    const zone = this.world.zone;
    for (let i = 0; i < n; i++) {
      this.spawnMonsterAt(
        area.monsters[Math.floor(Math.random() * area.monsters.length)],
        zone.x + 120 + Math.random() * (zone.w - 240),
        zone.y + 140 + Math.random() * (zone.h - 280),
      );
    }
  }

  spawnMonsterAt(spec, x, y) {
    const [key, weight] = Array.isArray(spec) ? spec : [spec, 1];
    const def = MONSTERS[key];
    if (!def) return null;
    const scale = this.area.scale;
    const elite = Math.random() < 0.06 + this.area.level * 0.004 && this.area.level > 1;
    const m = {
      key, def, seed: Math.random() * 10, x, y, angle: 0,
      hp: def.hp * scale * (elite ? 1.9 : 1),
      maxHp: def.hp * scale * (elite ? 1.9 : 1),
      dmg: def.dmg * (0.75 + scale * 0.22) * (elite ? 1.25 : 1),
      speed: def.speed * (elite ? 1.12 : 1),
      xp: Math.round(def.xp * scale * (elite ? 2.2 : 1)),
      coins: [Math.round(def.coins[0] * scale), Math.round(def.coins[1] * scale * (elite ? 2 : 1))],
      r: def.r, elite, hurt: 0, frozen: 0, burn: 0, burnT: 0, slow: 0,
      state: 'idle', stateT: 0, fireCd: 1 + Math.random() * 2, dashCd: 2, wanderA: Math.random() * TAU,
      add: false,
    };
    this.monsters.push(m);
    return m;
  }

  // ------------------------------------------------------------- boss arena --
  startBoss(slug) {
    const def = BOSSES[slug];
    if (!def) return;
    const lair = this.world.lair;
    this.boss = new BossFight(def, slug, this.area.id, { x: lair.x, y: this.world.zone.y + 380, r: mathH(lair) }, {
      particles: this.particles,
      audio: this.audio,
      damagePlayer: (dmg, sx, sy) => this.damagePlayer(dmg, sx, sy),
      spawnAdd: (key, x, y) => { const m = this.spawnMonsterAt([key, 1], x, y); if (m) m.add = true; },
      shake: (amt, dur) => this.shake(amt, dur),
      toast: (msg, kind) => this.toast(msg, kind),
    });
    this.boss.start();
    // frame the arena the instant the fight begins
    this.camera.x = Math.max(0, this.boss.x - this.view.w / 2);
    this.camera.y = Math.max(0, this.boss.y - this.view.h / 2);
    this.audio.bossMusic(true);
    this.audio.play('boss_roar', { volume: 1 });
    this.shake(18, 0.8);
    this.onState({ kind: 'boss-start', def, slug });
    this.player.status = 'boss';
  }

  onBossDefeated(boss) {
    const def = boss.def;
    const idx = areaIndex(this.area.id);
    this.audio.bossMusic(false);
    this.audio.play('victory', { volume: 1 });
    this.run.bossKills = this.run.bossKills || {};
    this.run.bossKills[boss.slug] = true;
    this.bossCleared = true;
    this.boss = null;
    this.player.status = 'wander';
    this.gainCoins(def.reward, this.player.x, this.player.y - 40, 'boss');
    this.gainXp(def.xp);
    this.onState({ kind: 'boss-killed', def, slug: boss.slug, area: this.area, idx, hasNext: idx < AREAS.length - 1 });
    this.net?.slayBoss(boss.slug, `${def.name} — ${def.epithet}`, this.area.id, def.reward).catch(() => {});
    this.particles.ring(boss.x, boss.y, def.hue, 70, 20, { speed: 460, ttl: 1.2, size: 6 });
    this.particles.burst(boss.x, boss.y, 60, '#ffd36e', { speed: 320, ttl: 1.4, size: 5 });
  }

  // ------------------------------------------------------------------ harms --
  damagePlayer(amount, sx, sy, chip = false) {
    const p = this.player;
    if (p.invuln > 0 || this.dead || p.down) return;
    if (!chip) p.invuln = 0.85;
    const dmg = Math.max(1, Math.round(amount * (chip ? 1 : 1)));
    p.hp -= dmg;
    p.hurtFlash = 1;
    this.hurtFlash = chip ? 0.25 : 0.7;
    this.shake(8, 0.25);
    this.audio.play('hurt', { volume: 0.9 });
    this.particles.burst(p.x, p.y - 10, 12, '#ff6b6b', { speed: 170, ttl: 0.4 });
    this.particles.text(p.x, p.y - 42, `-${dmg}`, { color: '#ff8a8a', size: 17 });
    this.damageDir = Math.atan2(p.y - (sy ?? p.y), p.x - (sx ?? p.x));
    if (p.hp <= 0) {
      p.hp = 0;
      this.knockDown();
    }
    this.emitState({ kind: 'hp' });
  }

  knockDown() {
    const p = this.player;
    p.down = true;
    p.status = 'downed';
    this.audio.play('hurt', { volume: 1, rate: 0.6 });
    this.shake(16, 0.6);
    this.audio.duck(true);
    this.onState({ kind: 'downed', area: this.area });
    // the app opens the rescue dialog and files the call
  }

  deadAuto() {
    this.dead = true;
    this.onState({ kind: 'dead', reason: 'alone' });
  }

  revive(full = true) {
    const p = this.player;
    p.down = false;
    p.hp = full ? p.maxHp : Math.ceil(p.maxHp * 0.5);
    p.invuln = 2.2;
    p.status = 'wander';
    this.audio.duck(false);
    this.particles.ring(p.x, p.y, '#ffd36e', 40, 10, { speed: 300, ttl: 0.9 });
  }

  // ---------------------------------------------------------------- rewards --
  gainCoins(n, x, y, why = 'kill') {
    this.wallet.coins += n;
    this.wallet.lifetimeEarned += n;
    this.player.coins = this.wallet.coins;
    if (x != null) this.particles.coinPop(x, y ?? 0, n);
    if (why === 'kill') this.audio.play('coin', { volume: 0.7, rate: 0.9 + Math.random() * 0.3 });
    this.onState({ kind: 'coins' });
    this.app.saveWallet?.();
  }

  gainXp(n) {
    const p = this.player;
    p.xp += n;
    this.run.xp = p.xp;
    let leveled = false;
    while (p.xp >= xpNext(this.run.level)) {
      p.xp -= xpNext(this.run.level);
      this.run.level += 1;
      leveled = true;
    }
    if (leveled) {
      p.level = this.run.level;
      this.applyBuild();
      p.hp = p.maxHp;
      this.run.xp = p.xp;
      this.audio.play('levelup', { volume: 1 });
      this.particles.ring(p.x, p.y, '#ffe9a6', 46, 12, { speed: 280, ttl: 1 });
      this.toast(`Level ${this.run.level} — you feel the Aether sharpen.`, 'good');
      this.net?.chronicleAdd('level', `reached level ${this.run.level}`, this.area.id).catch(() => {});
      this.onState({ kind: 'level', level: this.run.level });
    }
    this.onState({ kind: 'xp' });
  }

  // --------------------------------------------------------------- combat --
  swing() {
    const p = this.player;
    if (p.swing > 0 || (p.dmgCd || 0) > 0 || p.dash > 0 || p.down) return;
    p.swing = p.swingDur;
    const cost = 0.62;
    p.dmgCd = cost;
    this.audio.play('swing', { volume: 0.8, rate: 0.95 + Math.random() * 0.15 });
    const reach = 78 + p.bladeLen * 2.4;
    const arc = 1.5;
    let any = false;
    for (const m of this.monsters) {
      const d = Math.hypot(m.x - p.x, m.y - p.y);
      if (d > reach + m.r) continue;
      const a = Math.atan2(m.y - p.y, m.x - p.x);
      if (Math.abs(wrap(a - p.facing)) > arc / 2) continue;
      this.hitMonster(m, p.dmg);
      any = true;
    }
    if (this.boss) {
      const b = this.boss;
      const d = Math.hypot(b.x - p.x, b.y - p.y);
      if (d < reach + b.def.r) {
        const a = Math.atan2(b.y - p.y, b.x - p.x);
        if (Math.abs(wrap(a - p.facing)) < arc / 2 + 0.2) {
          this.hitBoss(b, p.dmg);
          any = true;
        }
      }
    }
    // finishing flourish
    const fx = p.x + Math.cos(p.facing) * (reach * 0.7);
    const fy = p.y + Math.sin(p.facing) * (reach * 0.7);
    this.particles.burst(fx, fy, 5, any ? '#ffe9a6' : '#8fd8ff', { speed: 120, ttl: 0.28, size: 3 });
  }

  hitMonster(m, base) {
    const p = this.player;
    let dmg = base * (0.92 + Math.random() * 0.16);
    const crit = Math.random() < p.crit;
    if (crit) dmg *= 1.9;
    dmg = Math.round(dmg);
    m.hp -= dmg;
    m.hurt = 1;
    m.knock = { x: Math.cos(p.facing) * 150, y: Math.sin(p.facing) * 150 };
    this.particles.burst(m.x, m.y, crit ? 16 : 8, crit ? '#ffe9a6' : '#ffd9a0', { speed: crit ? 260 : 170, ttl: 0.4 });
    this.particles.text(m.x, m.y - m.r - 8, String(dmg), { color: crit ? '#ffe9a6' : '#fff', size: crit ? 24 : 17, crit });
    this.audio.play(crit ? 'crit' : 'hit', { volume: 0.75 });
    if (p.aspect === 'flame') { m.burn = 6; m.burnT = 3; }
    if (p.aspect === 'frost') { m.slow = 2.5; }
    if (p.aspect === 'void' && p.hp < p.maxHp) { p.hp = Math.min(p.maxHp, p.hp + dmg * 0.12); }
    if (m.hp <= 0) this.killMonster(m);
  }

  hitBoss(b, base) {
    const p = this.player;
    const crit = Math.random() < p.crit;
    const dmg = Math.round(base * (0.92 + Math.random() * 0.16) * (crit ? 1.9 : 1));
    b.damage(dmg);
    this.audio.play(crit ? 'crit' : 'hit', { volume: 0.8, rate: 0.85 });
    this.particles.text(b.x + (Math.random() - 0.5) * 60, b.y - b.def.r * 0.4, String(dmg), {
      color: crit ? '#ffe9a6' : '#fff', size: crit ? 26 : 18, crit,
    });
    if (p.aspect === 'void' && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + dmg * 0.1);
  }

  killMonster(m) {
    const idx = this.monsters.indexOf(m);
    if (idx >= 0) this.monsters.splice(idx, 1);
    const coins = m.coins[0] + Math.floor(Math.random() * (m.coins[1] - m.coins[0] + 1));
    this.gainCoins(coins, m.x, m.y);
    this.gainXp(m.xp);
    this.run.kills = (this.run.kills || 0) + 1;
    this.particles.burst(m.x, m.y, 18, m.def.color, { speed: 220, ttl: 0.6, size: 4 });
    this.audio.play('hit', { volume: 0.5, rate: 0.7 });
    if (Math.random() < 0.03) this.toast('A shimmer of bonus AetherCoins!', 'good'), this.gainCoins(15, m.x, m.y - 30);
    this.spawnTimer = Math.min(this.spawnTimer, 3);
    this.monstersSlainSinceSave = (this.monstersSlainSinceSave || 0) + 1;
    this.coinsSinceSave = (this.coinsSinceSave || 0) + coins;
  }

  // ------------------------------------------------------------- shooting --
  fireProjectile(x, y, ang, speed, dmg, color, opts = {}) {
    this.projectiles.push({
      x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
      r: opts.r || 7, dmg, color, from: opts.from || 'enemy', life: opts.life || 2.6,
      angle: ang, homing: opts.homing || 0,
    });
    this.audio.play(opts.sfx || 'swing', { volume: 0.35, rate: 0.6 });
  }

  // -------------------------------------------------------------- main loop --
  loop() {
    if (!this.running) return;
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    if (!this.paused) this.update(dt);
    this.draw();
    this.raf = requestAnimationFrame(() => this.loop());
  }

  update(dt) {
    this.clock += dt;
    this.dt = dt;
    const p = this.player;

    this.updatePlayer(dt);
    if (this.settings.autoAttack) this.updateAutoAttack();
    this.updateMonsters(dt);
    this.updateProjectiles(dt);
    this.updateShockwaves(dt);
    if (this.boss) this.boss.update(dt, p, this);
    this.updateGhosts(dt);
    this.particles.update(dt);
    this.camera.shake = Math.max(0, this.camera.shake - dt * 30);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.2);
    if (this.entryShade) this.entryShade = Math.max(0, this.entryShade - dt * 1.5);

    // camera follow — drift toward the boss so the duel stays framed
    let focusX = p.x, focusY = p.y;
    if (this.boss) {
      const d = Math.hypot(this.boss.x - p.x, this.boss.y - p.y);
      const w = d > 200 ? 0.3 : 0.18;
      focusX = p.x + (this.boss.x - p.x) * w;
      focusY = p.y + (this.boss.y - p.y) * w;
    }
    const targetX = focusX - this.view.w / 2;
    const targetY = focusY - this.view.h / 2;
    // When the view is wider/taller than the world there is nothing to scroll:
    // pin to 0 (draw() centres the world in the leftover space). Without the
    // Math.max the upper bound goes negative and clamp() returns it, dragging
    // the camera off the map.
    this.camera.x = lerp(this.camera.x, clamp(targetX, 0, Math.max(0, WORLD.w - this.view.w)), 1 - Math.pow(0.001, dt));
    this.camera.y = lerp(this.camera.y, clamp(targetY, 0, Math.max(0, WORLD.h - this.view.h)), 1 - Math.pow(0.001, dt));

    // ambient particles
    this.ambientT += dt;
    if (this.ambientT > 0.08) {
      this.ambientT = 0;
      this.spawnAmbient();
    }

    // respawn monsters when the wild grows thin
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.area) {
      const organic = this.monsters.filter((m) => !m.add);
      if (organic.length < this.area.cap && !this.boss) {
        const zone = this.world.zone;
        let x = 0, y = 0, tries = 0;
        do {
          x = zone.x + 100 + Math.random() * (zone.w - 200);
          y = zone.y + 100 + Math.random() * (zone.h - 200);
          tries++;
        } while (Math.hypot(x - p.x, y - p.y) < 420 && tries < 12);
        this.spawnMonsterAt(this.area.monsters[Math.floor(Math.random() * this.area.monsters.length)], x, y);
      }
      this.spawnTimer = 2.4 + Math.random() * 2.2;
    }

    // tips
    if (this.settings.showTips !== false) {
      this.tipTimer -= dt;
      if (this.tipTimer <= 0) {
        this.tipTimer = 30 + Math.random() * 20;
        this.toast(TIPS[Math.floor(Math.random() * TIPS.length)], 'tip');
      }
    }

    // toasts fade
    for (let i = this.toasts.length - 1; i >= 0; i--) {
      this.toasts[i].life -= dt;
      if (this.toasts[i].life <= 0) this.toasts.splice(i, 1);
    }

    // boss lair proximity hint
    if (!this.boss && !this.bossCleared && this.world) {
      const d = Math.hypot(p.x - this.world.lair.x, p.y - (this.world.zone.y + 380));
      if (d < 260 && !this.lairHintShown) {
        this.lairHintShown = true;
        this.toast('You feel watched. Press <b>H</b> if you need help before the gate.', 'tip');
      }
    }
  }

  spawnAmbient() {
    const pal = this.world?.palette;
    if (!pal) return;
    const kind = this.area.ambient;
    const cam = this.camera;
    const x = cam.x + Math.random() * this.view.w;
    const y = cam.y + Math.random() * this.view.h;
    if (kind === 'leaves') {
      this.particles.spawn({
        x, y: y - 20, vx: 18 + Math.random() * 20, vy: 26 + Math.random() * 16,
        ttl: 3.4, size: 2.4, color: Math.random() < 0.5 ? '#8ff0b8' : '#7dffd4', drag: 1, glow: true,
      });
    } else if (kind === 'embers') {
      this.particles.spawn({
        x, y: cam.y + this.view.h + 10, vx: (Math.random() - 0.5) * 24, vy: -40 - Math.random() * 40,
        ttl: 2.8, size: 2.6, color: Math.random() < 0.4 ? '#ffd36e' : '#ff8a4d', drag: 1,
      });
    } else if (kind === 'snow') {
      this.particles.spawn({
        x, y: cam.y - 10, vx: (Math.random() - 0.5) * 30, vy: 30 + Math.random() * 30,
        ttl: 3.2, size: 2.2, color: '#dff4ff', drag: 1, glow: true,
      });
    } else if (kind === 'motes') {
      this.particles.spawn({
        x, y, vx: (Math.random() - 0.5) * 10, vy: -8 - Math.random() * 20,
        ttl: 3, size: 3, color: Math.random() < 0.5 ? '#c39bff' : '#9d7bff', drag: 1,
      });
    } else {
      this.particles.spawn({
        x, y: y - 140, vx: 0, vy: 30 + Math.random() * 30, ttl: 4, size: 2.6,
        color: Math.random() < 0.5 ? '#ffe9a6' : '#ffd36e', drag: 1,
      });
    }
  }

  // ----------------------------------------------------------------- player --
  updatePlayer(dt) {
    const p = this.player;
    const input = this.input;
    p.invuln = Math.max(0, p.invuln - dt);
    p.hurtFlash = Math.max(0, p.hurtFlash - dt * 4);
    p.swing = Math.max(0, p.swing - dt);
    p.dmgCd = Math.max(0, (p.dmgCd || 0) - dt);
    p.dashCd = Math.max(0, (p.dashCd || 0) - dt);
    if (p.dash > 0) {
      p.dash -= dt;
      const sp = 620;
      p.x = clamp(p.x + p.dashDir.x * sp * dt, 40, WORLD.w - 40);
      p.y = clamp(p.y + p.dashDir.y * sp * dt, 40, WORLD.h - 40);
      this.particles.trail(p.x, p.y + 8, '#9fe6ff', { size: 3, spread: 10 });
      if (p.dash <= 0) p.invuln = Math.max(p.invuln, 0.12);
      return;
    }
    if (p.down) return;

    const ax = input.axis();
    p.moving = ax.len > 0.05;
    if (p.moving) {
      p.x = clamp(p.x + ax.x * p.speed * dt, 36, WORLD.w - 36);
      p.y = clamp(p.y + ax.y * p.speed * dt, 36, WORLD.h - 36);
      if (!input.keys.has('KeyJ') && !input.mouse.down) p.facing = Math.atan2(ax.y, ax.x);
    }
    // facing toward the mouse when fighting
    if (input.mouse.active && (input.mouse.down || input.keys.has('KeyJ'))) {
      // mouse is in CSS pixels; drop the centring offset and camera to reach world units
      const wx = input.mouse.x / this.scaleX - this.viewOffX + this.camera.x;
      const wy = input.mouse.y / this.scaleY - this.viewOffY + this.camera.y;
      p.facing = Math.atan2(wy - p.y, wx - p.x);
    }
    // sword key press
    if (input.hit('KeyJ') || input.hit('Space') || input.mouse.clicked) {
      this.trySwing();
    }
    // dash
    if (input.hit('ShiftLeft') || input.hit('ShiftRight') || input.hit('KeyK')) {
      if ((p.dashCd || 0) <= 0) {
        const d = ax.len > 0.05 ? { x: ax.x, y: ax.y } : { x: Math.cos(p.facing), y: Math.sin(p.facing) };
        p.dashDir = d;
        p.dash = 0.16;
        p.dashCd = 0.9;
        p.invuln = 0.24;
        this.audio.play('dash', { volume: 0.7 });
      }
    }
    // flask
    if (input.hit('KeyE')) this.drink();
    // call for help (also opens the rescue dialog while downed)
    if (input.hit('KeyH')) this.openHelpCall();
    // forge — F toggles from anywhere
    if (input.hit('KeyF')) this.onState({ kind: 'forge-modal' });
    // interact with shrine / chest / portal
    if (input.hit('KeyG')) this.interact();
    // portal leave
    if (input.hit('ArrowUp') && p.y < 60) this.toast('The road north is blocked by the lair.', 'warn');
    // regenerate life slowly outside of combat
    if (p.hp < p.maxHp && !this.boss) p.hp = Math.min(p.maxHp, p.hp + dt * 0.9);

    // interactable prompts
    const prompt = this.promptFor();
    this.onPrompt(prompt);
  }

  trySwing() {
    const p = this.player;
    if (p.swing > 0 || (p.dmgCd || 0) > 0) return;
    this.swing();
  }

  // True when a swing would actually connect with something right now.
  reachOf() {
    return 78 + this.player.bladeLen * 2.4;
  }

  // Nearest target the blade could reach, preferring whatever is in front.
  // Returns null when the player is idle with nothing to fight, which is what
  // keeps auto-attack from swinging at empty air and stun-locking movement.
  autoTarget() {
    const p = this.player;
    if (p.down) return null;
    const reach = this.reachOf();
    let best = null;
    let bestScore = Infinity;
    const consider = (t, r) => {
      if (t.hp != null && t.hp <= 0) return;
      const d = Math.hypot(t.x - p.x, t.y - p.y);
      if (d > reach + (r || 0)) return;
      const a = Math.atan2(t.y - p.y, t.x - p.x);
      const off = Math.abs(wrap(a - p.facing));
      // in front beats closer-but-behind, then nearest wins
      const score = d + (off > 0.9 ? 220 : 0);
      if (score < bestScore) { bestScore = score; best = { x: t.x, y: t.y }; }
    };
    for (const m of this.monsters) consider(m, m.r);
    if (this.boss) consider(this.boss, this.boss.def?.r || 0);
    return best;
  }

  // Auto-attack: face the target and swing whenever the cooldown allows.
  // Deliberately does not move the player — dodging stays a manual act.
  updateAutoAttack() {
    const p = this.player;
    if (p.down || p.dash > 0) return;
    const target = this.autoTarget();
    if (!target) return;
    p.facing = Math.atan2(target.y - p.y, target.x - p.x);
    if (p.swing <= 0 && (p.dmgCd || 0) <= 0) this.swing();
  }

  drink() {
    const p = this.player;
    if (p.flasks <= 0 || p.hp >= p.maxHp) {
      if (p.flasks <= 0) this.toast('Your flask is dry. Find a shrine.', 'warn');
      return;
    }
    p.flasks -= 1;
    const heal = Math.round(p.maxHp * 0.38);
    p.hp = Math.min(p.maxHp, p.hp + heal);
    this.particles.text(p.x, p.y - 44, `+${heal}`, { color: '#8ff0b8', size: 18 });
    this.audio.play('help_arrive', { volume: 0.5, rate: 1.3 });
    this.emitState({ kind: 'hp' });
  }

  refreshFlasks() {
    this.player.flasks = this.player.maxFlasks;
    this.emitState({ kind: 'hp' });
  }

  promptFor() {
    const p = this.player;
    const w = this.world;
    if (!w) return null;
    if (Math.hypot(p.x - w.portal.x, p.y - w.portal.y) < 130) {
      return { key: 'F', text: 'Enter the Forge' };
    }
    if (Math.hypot(p.x - w.shrine.x, p.y - w.shrine.y) < 90) {
      return { key: 'G', text: 'Rest at the Shrine — refill flasks & heal' };
    }
    if (Math.hypot(p.x - w.chest.x, p.y - w.chest.y) < 90 && !this.chestLooted) {
      return { key: 'G', text: 'Open the Aether Cache' };
    }
    const lair = { x: w.lair.x, y: w.zone.y + 380 };
    if (!this.bossCleared && !this.boss && Math.hypot(p.x - lair.x, p.y - lair.y) < 200) {
      return { key: 'G', text: `Challenge ${BOSSES[this.area.boss].name}` };
    }
    return null;
  }

  interact() {
    const p = this.player;
    const w = this.world;
    if (Math.hypot(p.x - w.shrine.x, p.y - w.shrine.y) < 90) {
      this.refreshFlasks();
      p.hp = p.maxHp;
      this.audio.play('help_arrive', { volume: 0.8 });
      this.particles.ring(p.x, p.y, '#ffe9a6', 30, 14, { speed: 220, ttl: 0.7 });
      this.toast('The shrine\'s warmth settles into your bones.', 'good');
      this.emitState({ kind: 'hp' });
      return;
    }
    if (Math.hypot(p.x - w.chest.x, p.y - w.chest.y) < 90 && !this.chestLooted) {
      this.chestLooted = true;
      const coins = 22 + Math.floor(Math.random() * 30) + this.area.level * 8;
      this.gainCoins(coins, w.chest.x, w.chest.y - 30);
      this.audio.play('coin', { volume: 0.9 });
      this.toast(`The cache spills AetherCoins — ${coins}!`, 'good');
      return;
    }
    const lair = { x: w.lair.x, y: w.zone.y + 380 };
    if (!this.bossCleared && !this.boss && Math.hypot(p.x - lair.x, p.y - lair.y) < 200) {
      this.startBoss(this.area.boss);
      return;
    }
  }

  openHelpCall() {
    if (this.help && this.help.status === 'open') {
      this.toast('Your call is already echoing through the Aether.', 'warn');
      return;
    }
    this.onState({ kind: 'help-modal' });
  }

  // --------------------------------------------------------------- monsters --
  updateMonsters(dt) {
    const p = this.player;
    for (const m of this.monsters) {
      m.hurt = Math.max(0, m.hurt - dt * 4);
      m.frozen = Math.max(0, m.frozen - dt);
      m.slow = Math.max(0, (m.slow || 0) - dt);
      if (m.burnT > 0) {
        m.burnT -= dt;
        m.hp -= m.burn * dt * 1.6;
        if (Math.random() < 0.12) this.particles.trail(m.x, m.y, '#ff9d5c', { size: 2.4 });
        if (m.hp <= 0) { this.killMonster(m); continue; }
      }
      if (m.knock) {
        m.x += m.knock.x * dt;
        m.y += m.knock.y * dt;
        m.knock.x *= 0.86;
        m.knock.y *= 0.86;
      }
      const speedMul = m.frozen > 0 ? 0 : m.slow > 0 ? 0.55 : 1;
      const d = Math.hypot(p.x - m.x, p.y - m.y);
      const def = m.def;
      m.angle = Math.atan2(p.y - m.y, p.x - m.x);

      if (p.down) {
        // monsters circle downed players but don't finish them
        if (d > 160) this.moveToward(m, p, dt, 0.6);
        continue;
      }

      if (def.kind === 'chaser' || def.kind === 'brute') {
        if (d > (def.kind === 'brute' ? 40 : 30)) this.moveToward(m, p, dt, speedMul);
        if (d < m.r + p.r + 4 && p.invuln <= 0) {
          this.damagePlayer(m.dmg, m.x, m.y);
          m.knock = { x: Math.cos(m.angle + Math.PI) * 220, y: Math.sin(m.angle + Math.PI) * 220 };
        }
      } else if (def.kind === 'dash') {
        m.dashCd -= dt;
        if (m.state === 'dash') {
          m.stateT -= dt;
          m.x += m.dashV.x * dt;
          m.y += m.dashV.y * dt;
          this.particles.trail(m.x, m.y, def.color, { size: 2.4 });
          if (m.stateT <= 0) m.state = 'idle';
          if (d < m.r + p.r + 6 && p.invuln <= 0) {
            this.damagePlayer(m.dmg, m.x, m.y);
            m.state = 'idle';
            m.dashCd = 1.6;
          }
        } else if (m.dashCd <= 0 && d < 420 && d > 70) {
          m.state = 'dash';
          m.stateT = 0.32;
          const sp = 360 * speedMul;
          m.dashV = { x: Math.cos(m.angle) * sp, y: Math.sin(m.angle) * sp };
          m.dashCd = 1.6 + Math.random();
          this.audio.play('dash', { volume: 0.25, rate: 1.2 });
        } else if (d > 220) {
          this.moveToward(m, p, dt, speedMul * 0.6);
        } else if (d < 160) {
          this.moveToward(m, p, dt, -speedMul * 0.3);
        }
        if (d < m.r + p.r + 4 && p.invuln <= 0 && m.state !== 'dash') this.damagePlayer(m.dmg * 0.5, m.x, m.y);
      } else if (def.kind === 'ranged') {
        m.fireCd -= dt;
        const desired = 260;
        if (d > desired + 30) this.moveToward(m, p, dt, speedMul * 0.8);
        else if (d < desired - 30) this.moveToward(m, p, dt, -speedMul * 0.7);
        else {
          m.x += Math.cos(this.clock * 1.4 + m.seed) * 24 * dt * 6;
          m.y += Math.sin(this.clock * 1.4 + m.seed) * 24 * dt * 6;
        }
        if (m.fireCd <= 0 && d < 560) {
          m.fireCd = 2.2 + Math.random() * 1.4;
          this.fireProjectile(m.x, m.y, m.angle, 210, m.dmg, def.proj || def.color, { r: 6, from: 'monster' });
          m.flash = 1;
        }
      } else if (def.kind === 'blink') {
        m.blinkCd = (m.blinkCd ?? 2) - dt;
        if (m.blinkCd <= 0 && d > 120) {
          this.particles.burst(m.x, m.y, 10, def.color, { speed: 120, ttl: 0.3 });
          const a = Math.random() * TAU;
          m.x = clamp(p.x + Math.cos(a) * 120, 60, WORLD.w - 60);
          m.y = clamp(p.y + Math.sin(a) * 120, 60, WORLD.h - 60);
          this.particles.burst(m.x, m.y, 10, def.color, { speed: 120, ttl: 0.3 });
          m.blinkCd = 2.4 + Math.random();
        }
        if (d > 26) this.moveToward(m, p, dt, speedMul);
        if (d < m.r + p.r + 4 && p.invuln <= 0) this.damagePlayer(m.dmg, m.x, m.y);
      } else if (def.kind === 'burst') {
        m.fireCd -= dt;
        if (d > 320) this.moveToward(m, p, dt, speedMul * 0.5);
        if (m.fireCd <= 0 && d < 620) {
          m.fireCd = 3 + Math.random();
          const n = 6;
          for (let i = 0; i < n; i++) {
            this.fireProjectile(m.x, m.y, m.angle + (i - (n - 1) / 2) * 0.22, 190, m.dmg * 0.7, def.color, { r: 5 });
          }
        }
      }

      // keep inside world
      m.x = clamp(m.x, 50, WORLD.w - 50);
      m.y = clamp(m.y, 50, WORLD.h - 50);
    }
  }

  moveToward(m, target, dt, mul = 1) {
    const a = Math.atan2(target.y - m.y, target.x - m.x);
    m.x += Math.cos(a) * m.speed * mul * dt;
    m.y += Math.sin(a) * m.speed * mul * dt;
  }

  updateProjectiles(dt) {
    const p = this.player;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= dt;
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      this.particles.trail(pr.x, pr.y, pr.color, { size: 2, spread: 4 });
      if (pr.life <= 0) { this.projectiles.splice(i, 1); continue; }
      if (Math.hypot(pr.x - p.x, pr.y - p.y) < pr.r + p.r && p.invuln <= 0 && !p.down) {
        this.damagePlayer(pr.dmg, pr.x, pr.y);
        this.particles.burst(pr.x, pr.y, 8, pr.color, { speed: 150, ttl: 0.3 });
        this.projectiles.splice(i, 1);
      }
    }
  }

  updateShockwaves(dt) {
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.r += s.speed * dt;
      s.life -= dt;
      if (s.life <= 0) this.shockwaves.splice(i, 1);
    }
  }

  updateGhosts(dt) {
    for (const g of this.ghosts) {
      g.wanderT = (g.wanderT || 0) + dt;
      g.renderT = (g.renderT || 0) - dt;
    }
  }

  // ------------------------------------------------------------------ draw --
  draw() {
    const ctx = this.ctx;
    const view = this.view;
    const cam = this.camera;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // When zoomed far out the view can be wider or taller than the world, and
    // at the world's edges there is no more content to scroll to. Lay the world
    // out at its natural size and centre it in the view, so the empty margin is
    // split evenly instead of tearing a hole down one side.
    const worldW = Math.min(view.w, WORLD.w);
    const worldH = Math.min(view.h, WORLD.h);
    const offX = (view.w - worldW) / 2;
    const offY = (view.h - worldH) / 2;
    this.viewOffX = offX;
    this.viewOffY = offY;

    // device pixels per world unit — culling and mouse→world both need this
    this.scaleX = this.canvas.width / view.w;
    this.scaleY = this.canvas.height / view.h;

    // paint the void outside the world so a zoomed-out edge reads as night, not as a strip of page
    ctx.fillStyle = '#070a12';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    ctx.scale(this.scaleX, this.scaleY);
    ctx.translate(offX, offY);

    ctx.save();
    const sh = cam.shake;
    if (sh > 0) {
      ctx.translate((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh);
    }
    const shakeCam = {
      x: cam.x + (sh > 0 ? (Math.random() - 0.5) * sh : 0),
      y: cam.y + (sh > 0 ? (Math.random() - 0.5) * sh : 0),
    };
    // landscape
    if (this.landscape) drawLandscape(ctx, this.landscape, shakeCam, { w: worldW, h: worldH });
    ctx.translate(-shakeCam.x, -shakeCam.y);

    // area tint & ground decor
    this.drawDecor(ctx, shakeCam);
    this.drawProps(ctx);
    this.drawBreakables(ctx);

    if (this.boss) this.boss.drawUnder(ctx);
    this.particles.draw(ctx, { x: 0, y: 0 });

    // loot / breakables visuals handled above; now actors
    this.drawShockwaves(ctx);
    for (const m of this.monsters) drawMonster(ctx, m, this.clock);
    for (const g of this.ghosts) {
      if (g.area !== this.area.id) continue;
      drawPlayer(ctx, {
        x: g.x, y: g.y, facing: g.facing || 0, moving: false, name: g.callsign,
        invuln: 0, swing: 0, bladeLen: 2, bladeColor: '#b9c9ff', aura: g.status === 'helping' ? '#8ff0b8' : '#7fa8ff',
        armor: '#2c3550', trim: '#8fa7d9', cape: '#26315a', hue: 2,
        down: g.status === 'downed',
      }, this.clock);
    }
    if (this.boss) drawBoss(ctx, this.boss, this.clock);
    const p = this.player;
    if (!(p.invuln > 0 && Math.floor(this.clock * 16) % 2 === 0 && !p.down)) {
      drawPlayer(ctx, {
        ...p,
        name: p.name, isSelf: true, armor: '#3d4a63', trim: '#c9a35a', cape: '#7f2434',
        down: p.down,
      }, this.clock);
    }
    // sword arc
    if (p.swing > 0) this.drawSwing(ctx, p);
    this.particles.drawTexts(ctx, { x: 0, y: 0 });
    this.drawProjectiles(ctx);
    this.drawAmbientMotes(ctx);

    // arena bounds
    if (this.boss) this.drawArenaBounds(ctx);
    ctx.restore();

    // atmosphere overlays
    this.drawAtmosphere(ctx);
    if (this.hurtFlash > 0) {
      ctx.save();
      ctx.fillStyle = `rgba(180,20,30,${this.hurtFlash * 0.35})`;
      ctx.fillRect(0, 0, view.w, view.h);
      ctx.restore();
    }
    if (this.entryShade) {
      ctx.save();
      ctx.fillStyle = `rgba(2,4,10,${this.entryShade})`;
      ctx.fillRect(0, 0, view.w, view.h);
      ctx.restore();
    }
    if (this.boss) drawBossHud(ctx, this.boss, view);

    this.drawPrompts(ctx);
  }

  drawDecor(ctx, cam) {
    const w = this.world;
    if (!w) return;
    for (const d of w.decor) {
      if (d.x < cam.x - 40 || d.x > cam.x + this.view.w + 40 || d.y < cam.y - 40 || d.y > cam.y + this.view.h + 40) continue;
      const pal = w.palette;
      ctx.fillStyle = hexA(pal.glow, 0.1 + (d.k % 3) * 0.05);
      if (d.k === 0) {
        ctx.beginPath(); ctx.ellipse(d.x, d.y, 5 * d.s, 9 * d.s, 0.3, 0, TAU); ctx.fill();
      } else if (d.k === 1) {
        ctx.beginPath(); ctx.arc(d.x, d.y, 2.2 * d.s, 0, TAU); ctx.fill();
      } else if (d.k === 2) {
        ctx.strokeStyle = hexA(pal.accent, 0.12);
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x + 9 * d.s, d.y - 14 * d.s); ctx.stroke();
      }
    }
  }

  drawProps(ctx) {
    const w = this.world;
    const cam = this.camera;
    if (!w) return;
    const items = w.props
      .filter((pr) => pr.x > cam.x - 120 && pr.x < cam.x + this.view.w + 120 && pr.y > cam.y - 160 && pr.y < cam.y + this.view.h + 120)
      .sort((a, b) => a.y - b.y);
    for (const pr of items) drawProp(ctx, pr);
    // chest glints when it hasn't been looted
    if (!this.chestLooted) {
      const c = w.chest;
      if (c.x > cam.x - 60 && c.x < cam.x + this.view.w + 60) {
        drawGlow(ctx, c.x, c.y - 14, 26 + Math.sin(this.clock * 3) * 6, '#ffe9a6', 0.4);
      }
    }
  }

  drawBreakables(ctx) {
    const cam = this.camera;
    for (const b of this.world.breakables) {
      if (b.x < cam.x - 30 || b.x > cam.x + this.view.w + 30 || b.y < cam.y - 30 || b.y > cam.y + this.view.h + 30) continue;
      ctx.fillStyle = hexA(this.world.palette.accent, 0.35);
      ctx.beginPath();
      ctx.ellipse(b.x, b.y, b.r * 0.6, b.r * 0.3, 0, 0, TAU);
      ctx.fill();
    }
  }

  drawSwing(ctx, p) {
    const k = 1 - p.swing / p.swingDur;
    const reach = 78 + p.bladeLen * 2.4;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.facing - 0.75 + k * 1.5);
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createLinearGradient(0, 0, reach, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, hexA(p.bladeColor || '#cfeaff', 0.55));
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.quadraticCurveTo(reach * 0.7, -56, reach, 0);
    ctx.quadraticCurveTo(reach * 0.7, 22, 0, 12);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawProjectiles(ctx) {
    for (const pr of this.projectiles) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.9;
      const s = pr.r * 4;
      ctx.drawImage(glowSprite(pr.color), pr.x - s / 2, pr.y - s / 2, s, s);
      ctx.restore();
      ctx.fillStyle = '#fffbe8';
      ctx.beginPath(); ctx.arc(pr.x, pr.y, pr.r * 0.45, 0, TAU); ctx.fill();
    }
  }

  drawShockwaves(ctx) {
    for (const s of this.shockwaves) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, s.life / s.ttl) * 0.8;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width || 5;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.stroke();
      ctx.restore();
    }
  }

  drawAmbientMotes(ctx) {
    const w = this.world;
    if (!w) return;
    const cam = this.camera;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const m of w.motes) {
      const cx = ((m.x - cam.x * 0.85) % (this.view.w + 80) + this.view.w + 80) % (this.view.w + 80) - 40;
      const cy = ((m.y - cam.y * 0.9 + Math.sin(this.clock * 0.4 + m.ph) * 20) % (this.view.h + 80) + this.view.h + 80) % (this.view.h + 80) - 40;
      const a = 0.18 + 0.12 * Math.sin(this.clock * 0.8 + m.ph);
      ctx.globalAlpha = a;
      ctx.drawImage(glowSprite(m.color), cx - m.s * 3, cy - m.s * 3, m.s * 6, m.s * 6);
    }
    ctx.restore();
  }

  drawAtmosphere(ctx) {
    const w = this.world;
    if (!w) return;
    const pal = w.palette;
    const g = ctx.createLinearGradient(0, 0, 0, this.view.h);
    g.addColorStop(0, hexA(pal.sky[0], 0.16));
    g.addColorStop(0.5, 'rgba(0,0,0,0)');
    g.addColorStop(1, hexA(pal.ridges[0], 0.32));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.view.w, this.view.h);

    const v = ctx.createRadialGradient(this.view.w / 2, this.view.h / 2, this.view.h * 0.38, this.view.w / 2, this.view.h / 2, this.view.h * 0.95);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(2,3,8,0.45)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, this.view.w, this.view.h);
  }

  drawArenaBounds(ctx) {
    const b = this.boss;
    if (!b) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,90,60,0.25)';
    ctx.lineWidth = 3;
    ctx.setLineDash([20, 16]);
    ctx.lineDashOffset = -this.clock * 30;
    ctx.beginPath();
    ctx.arc(b.arena.x, b.arena.y, b.arena.r, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  drawPrompts(ctx) {
    const p = this.promptFor();
    if (!p) return;
    const ppos = this.player;
    ctx.save();
    ctx.textAlign = 'center';
    const bob = Math.sin(this.clock * 4) * 3;
    ctx.font = '700 14px Inter, sans-serif';
    const txt = `[${p.key}] ${p.text}`;
    const w = ctx.measureText(txt).width + 26;
    const x = ppos.x - this.camera.x;
    const y = ppos.y - this.camera.y - 74 + bob;
    ctx.fillStyle = 'rgba(6,8,16,0.85)';
    roundRect(ctx, x - w / 2, y - 15, w, 26, 13);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,211,110,0.5)';
    ctx.lineWidth = 1.2;
    roundRect(ctx, x - w / 2, y - 15, w, 26, 13);
    ctx.stroke();
    ctx.fillStyle = '#ffe9a6';
    ctx.fillText(txt, x, y + 3);
    ctx.restore();
  }

  // ----------------------------------------------------------------- misc --
  shake(amount, dur) {
    this.camera.shake = Math.max(this.camera.shake, amount);
  }

  toast(html, kind = 'info') {
    this.onToast(html, kind);
    this.toasts.push({ html, kind, life: 3.4 });
  }

  emitState(extra = {}) {
    this.onState({
      kind: 'tick', player: this.player, run: this.run, wallet: this.wallet, area: this.area,
      xpNext: xpNext(this.run.level), ...extra,
    });
  }

  // Public control used by the UI shell
  setPaused(v) {
    this.paused = v;
    this.lastFrame = performance.now();
    if (v) this.audio.duck(true);
    else this.audio.duck(false);
  }

  awardHelper(coins) {
    this.gainCoins(coins, this.player.x, this.player.y - 30, 'help');
    this.toast(`Your rescue answered — +${coins}◈ for the rescue.`, 'good');
  }

  enterArea(id) {
    if (!this.isUnlocked(areaIndex(id))) {
      this.toast('That road is sealed until the previous guardian falls.', 'warn');
      return false;
    }
    this.loadArea(id);
    this.onState({ kind: 'area-enter', area: this.area });
    return true;
  }

  // Snapshot for cloud sync
  snapshot() {
    return {
      level: this.run.level, xp: this.run.xp, area: this.area.id, forge: this.run.forge,
      bossKills: this.run.bossKills, kills: this.run.kills || 0, coins: this.wallet.coins,
    };
  }

  serializeRun() {
    return {
      ...this.run,
      area: this.area.id,
      level: this.run.level,
      xp: this.player.xp,
      hp: this.player.hp,
      updatedAt: Date.now(),
    };
  }

  consumeSyncDebt() {
    const debt = { monsters: this.monstersSlainSinceSave || 0, coins: this.coinsSinceSave || 0 };
    this.monstersSlainSinceSave = 0;
    this.coinsSinceSave = 0;
    return debt;
  }
}

function wrap(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}
function mathH(l) { return l.r; }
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
