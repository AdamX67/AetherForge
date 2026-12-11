// Headless smoke test with happy-dom + a canvas stub. Exercises the real
// bundle: boot → hub → enroll(mock) → game mount → simulate → boss → panels.
import { Window } from 'happy-dom';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dist = join(process.cwd(), 'dist');
const jsDir = join(dist, 'assets');
const jsFile = readdirSync(jsDir).find((f) => f.endsWith('.js'));
const cssFile = readdirSync(jsDir).find((f) => f.endsWith('.css'));
console.log('bundle:', jsFile);

const win = new Window({ url: 'https://aetherforge.deploy.test/', width: 1280, height: 800 });
const { document } = win;

// ---------------------------------------------------------------- canvas stub
const mkCtx = () => {
  const gradient = { addColorStop() {} };
  const handler = {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => gradient;
      if (prop === 'measureText') return () => ({ width: 100 });
      if (prop === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      return () => {};
    },
    set(target, prop, value) { target[prop] = value; return true; },
  };
  return new Proxy({ canvas: null }, handler);
};
const proto = win.HTMLCanvasElement.prototype;
proto.getContext = function getContext() {
  if (!this.__ctx) { this.__ctx = mkCtx(); this.__ctx.canvas = this; }
  return this.__ctx;
};
Object.defineProperty(win.HTMLCanvasElement.prototype, 'width', { get() { return this.__w || 1280; }, set(v) { this.__w = v; } });
Object.defineProperty(win.HTMLCanvasElement.prototype, 'height', { get() { return this.__h || 720; }, set(v) { this.__h = v; } });
proto.getBoundingClientRect = function () { return { left: 0, top: 0, width: 1280, height: 800, right: 1280, bottom: 800 }; };

// ---------------------------------------------------------------- audio stub
class FakeAudio {
  constructor(src) { this.src = src; this.paused = true; this.currentTime = 0; this.loop = false; this.volume = 1; }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  addEventListener() {}
  removeEventListener() {}
}
win.Audio = FakeAudio;
win.HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
win.HTMLMediaElement.prototype.pause = function () {};

// WebAudio stub
class Param { constructor() { this.value = 0; } setTargetAtTime() {} setValueAtTime() {} linearRampToValueAtTime() {} cancelScheduledValues() {} }
class FakeAC {
  constructor() { this.sampleRate = 44100; this.currentTime = 0; this.destination = {}; }
  createGain() { return { gain: new Param(), connect(c) { return c; } }; }
  createDynamicsCompressor() { return { threshold: new Param(), knee: new Param(), ratio: new Param(), attack: new Param(), release: new Param(), connect(c) { return c; } }; }
  createConvolver() { return { buffer: null, connect(c) { return c; } }; }
  createMediaElementSource() { return { connect(c) { return c; } }; }
  createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
  resume() { return Promise.resolve(); }
}
win.AudioContext = FakeAC;

// RAF stub driven manually
let rafQueue = [];
win.requestAnimationFrame = (fn) => { rafQueue.push(fn); return rafQueue.length; };
win.cancelAnimationFrame = () => { rafQueue = []; };

// -------------------------------------------------------------------- boot --
document.body.innerHTML = '<div id="app"><div id="hub"></div><div id="shell"></div></div>';

// Minimal Supabase-free path: offline enrollment
const script = readFileSync(join(jsDir, jsFile), 'utf8');
const css = readFileSync(join(jsDir, cssFile), 'utf8');
const style = document.createElement('style');
style.textContent = css;
document.head.appendChild(style);

// fetch stub: Supabase unreachable -> app should fall back gracefully
win.fetch = async (url, opts) => {
  const u = String(url?.url || url);
  if (u.includes('supabase.co/auth')) {
    return new Response(JSON.stringify({ msg: 'unreachable' }), { status: 503, headers: { 'content-type': 'application/json' } });
  }
  if (u.includes('supabase.co')) {
    return new Response('[]', { status: 503, headers: { 'content-type': 'application/json' } });
  }
  return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
};

const errors = [];
const origErr = console.error;
const origWarn = console.warn;
const warnings = [];
console.error = (...a) => { errors.push(new Error('captured').stack + ' | ' + a.map(x=>x?.stack || String(x)).join(' ').slice(0,800)); };
console.warn = (...a) => { const s = a.map(x=>x?.stack || String(x)).join(' '); if (s.includes('running')) warnings.push(s.slice(0,1500)); };
win.addEventListener('error', (e) => errors.push(e.message));
win.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));

const mod = new win.Function('window', 'document', 'localStorage', 'navigator', 'location', 'self', 'globalThis', 'fetch', 'Response', 'crypto', 'performance', `"use strict"; ${script}`);
try {
  mod.call(win, win, document, win.localStorage, win.navigator, win.location, win, win, win.fetch, win.Response, win.crypto, win.performance);
} catch (err) {
  console.error('EVAL FAILED', err);
  process.exit(1);
}

const tick = async (ms = 50) => {
  await new Promise((r) => setTimeout(r, ms));
  const q = rafQueue; rafQueue = [];
  for (const fn of q) { try { fn(performance.now()); } catch (e) { errors.push(e.message); } }
};

(async () => {
  await tick(300);
  const app = win.__aetherforge;
  if (!app) { console.error('app not booted'); process.exit(1); }
  console.log('booted. hub visible?', !!document.querySelector('#hub.show'));
  console.log('enroll form?', !!document.querySelector('#hub-enroll'));

  // enroll offline through the form
  const input = document.querySelector('#hub-callsign');
  input.value = 'TestValen';
  const form = document.querySelector('#hub-enroll');
  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  for (let i = 0; i < 60; i++) { await new Promise((r) => setTimeout(r, 100)); await tick(10); if (document.body.classList.contains('in-game')) break; }
  console.log('error shown:', document.querySelector('#hub-error')?.textContent);
  // fall back to offline mode
  if (!document.body.classList.contains('in-game') && app.offline) {
    document.querySelector('#hub-submit').click();
    for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 100)); await tick(10); if (document.body.classList.contains('in-game')) break; }
  }
  console.log('in-game class:', document.body.className);
  console.log('canvas?', !!document.querySelector('#game-canvas'));
  const game = app.game;
  if (!game) { console.error('game missing', errors); process.exit(1); }
  console.log('area:', game.area?.id, 'monsters:', game.monsters.length, 'hp:', game.player.hp);

  // simulate 4 seconds of play: move + attack
  const input2 = app.input;
  input2.keys.add('KeyD');
  for (let i = 0; i < 200; i++) {
    await tick(20);
    if (i % 12 === 0) input2.pressed.add('KeyJ');
    if (i % 40 === 0) input2.pressed.add('ShiftLeft');
    game.player.x += 0;
    input2.consume();
  }
  input2.keys.delete('KeyD');
  console.log('after sim pos:', Math.round(game.player.x), Math.round(game.player.y),
    'monsters:', game.monsters.length, 'coins:', game.wallet.coins);

  // start a boss and run the real update loop
  game.startBoss(game.area.boss);
  await tick(50);
  console.log('boss active:', !!game.boss, game.boss?.def.name);
  for (let i = 0; i < 900; i++) {
    game.player.invuln = 1;
    game.player.hp = game.player.maxHp;
    if (game.boss) game.boss.damage(1.4);
    game.update(0.016);
    if (!game.boss) break;
  }
  console.log('boss done:', !game.boss, 'cleared:', game.bossCleared, 'kills:', JSON.stringify(game.run.bossKills), 'marks:', game.boss?.marks?.length);

  // open each panel
  for (const p of ['forge', 'roster', 'journal', 'duels', 'calls', 'pause']) {
    app.ui.openPanel(p);
    await tick(16);
    console.log('panel', p, 'shown:', document.querySelector(`#panel-${p}`)?.classList.contains('show'), 'body len:', (document.querySelector(`#${p}-body`)?.innerHTML || '').length);
    app.ui.closePanel();
  }

  // travel
  game.enterArea('ember-wastes');
  console.log('travel blocked (sealed)?', game.area.id);
  // travel to next boss by faking a kill
  game.run.bossKills = { hollowmaw: true };
  game.enterArea('ember-wastes');
  await tick(100);
  console.log('after travel:', game.area.id, 'monsters:', game.monsters.length);

  // kill a monster directly
  const m = game.monsters[0];
  if (m) { game.killMonster(m); console.log('killed one, coins:', game.wallet.coins, 'level:', game.run.level); }

  // downed flow offline
  game.player.hp = 0;
  game.knockDown();
  await new Promise((r) => setTimeout(r, 1200));
  await tick(200);
  console.log('downed state:', game.player.down, 'death modal:', !!document.querySelector('#modal-death'));

  console.log('WARN-RUNNING:', warnings);
  console.log('\nERRORS:', errors.length ? errors.slice(0, 8).map(e=>e.slice(0,400)) : 'none');
  process.exit(errors.length ? 2 : 0);
})();
