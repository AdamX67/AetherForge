// Renders real game frames to PNG so we can eyeball the art.
import { createCanvas } from '@napi-rs/canvas';
import { writeFileSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Window } from 'happy-dom';

const out = join(process.cwd(), 'shots');
mkdirSync(out, { recursive: true });

const win = new Window({ url: 'https://x.test/' });
const { document } = win;

// Bind @napi-rs/canvas to every canvas the DOM creates
win.HTMLCanvasElement.prototype.getContext = function getContext(type) {
  if (!this.__real) {
    this.__real = createCanvas(this.width || 1280, this.height || 800);
    const ctx = this.__real.getContext(type);
    const self = this;
    const origDraw = ctx.drawImage.bind(ctx);
    ctx.drawImage = (img, ...args) => {
      const real = img?.__real || img;
      try { return origDraw(real, ...args); } catch (e) { return undefined; }
    };
    this.__ctx = ctx;
  }
  return this.__ctx;
};
Object.defineProperty(win.HTMLCanvasElement.prototype, 'width', {
  get() { return this.__w || 1280; },
  set(v) { this.__w = v; if (this.__real) this.__real.width = v; },
});
Object.defineProperty(win.HTMLCanvasElement.prototype, 'height', {
  get() { return this.__h || 720; },
  set(v) { this.__h = v; if (this.__real) this.__real.height = v; },
});
win.HTMLCanvasElement.prototype.toDataURL = function () {
  return 'data:image/png;base64,' + this.__real.toBuffer('image/png').toString('base64');
};
const realCanvas = () => win.document.querySelector('#game-canvas').__real;
win.HTMLCanvasElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 800 });
win.requestAnimationFrame = () => 0;
win.crypto = globalThis.crypto;

class FakeAC {
  constructor() { this.sampleRate = 44100; this.currentTime = 0; this.destination = {}; }
  createGain() { return { gain: { value: 0, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} }, connect(c) { return c; } }; }
  createDynamicsCompressor() { const p = () => ({ value: 0 }); return { threshold: p(), knee: p(), ratio: p(), attack: p(), release: p(), connect(c) { return c; } }; }
  createConvolver() { return { buffer: null, connect(c) { return c; } }; }
  createMediaElementSource() { return { connect(c) { return c; } }; }
  createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
  resume() { return Promise.resolve(); }
}
win.AudioContext = FakeAC;
win.HTMLMediaElement.prototype.play = () => Promise.resolve();
win.HTMLMediaElement.prototype.pause = () => {};

document.body.innerHTML = '<div id="app"><div id="hub"></div><div id="shell"></div></div>';
const jsDir = 'dist/assets';
const jsFile = readdirSync(jsDir).find((f) => f.endsWith('.js'));
const css = readFileSync(join(jsDir, readdirSync(jsDir).find((f) => f.endsWith('.css'))), 'utf8');
const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);

win.addEventListener('error', (e) => console.log('ERR', e.message));
const F = new win.Function('window', 'document', 'localStorage', 'navigator', 'location', 'self', 'globalThis', `"use strict"; ${readFileSync(join(jsDir, jsFile), 'utf8')}`);
F.call(win, win, document, win.localStorage, win.navigator, win.location, win, win);
await new Promise((r) => setTimeout(r, 400));

const app = win.__aetherforge;
app.enterGameOffline('Elowen');
await new Promise((r) => setTimeout(r, 200));
const game = app.game;
game.paused = false;

const shoot = (name) => {
  const c = realCanvas();
  if (!c) { console.log('no canvas for', name); return; }
  writeFileSync(join(out, name + '.png'), c.toBuffer('image/png'));
  console.log('shot', name);
};

// hub shot
// (hub was replaced by game — shoot gameplay instead)

// run the loop manually for a bit
for (let i = 0; i < 120; i++) { game.update(0.016); game.draw(); }
shoot('01-hollow');

// position near a monster and swing
game.player.x = game.monsters[0].x - 40; game.player.y = game.monsters[0].y;
game.player.facing = 0;
game.player.invuln = 5;
for (let i = 0; i < 3; i++) { game.swing(); game.particles.update(0.05); game.update(0.016); }
for (let i = 0; i < 40; i++) { game.update(0.016); }
game.draw();
shoot('02-combat');

// boss fight
game.startBoss('hollowmaw');
for (let i = 0; i < 200; i++) { game.player.invuln = 0; game.player.hp = game.player.maxHp; game.update(0.016); game.draw(); }
shoot('03-boss');

// other areas
for (const area of ['ember-wastes', 'frostveil-peaks', 'abyssal-rift', 'astral-spire']) {
  game.run.bossKills = game.run.bossKills || {};
  game.loadArea(area, { quiet: true });
  for (let i = 0; i < 90; i++) { game.update(0.016); game.draw(); }
  shoot('04-' + area);
}

// boss lair each
const bosses = ['cindermaw', 'rimewarden', 'hollowking', 'aetherwyrm'];
for (let i = 0; i < bosses.length; i++) {
  const area = ['ember-wastes', 'frostveil-peaks', 'abyssal-rift', 'astral-spire'][i];
  game.loadArea(area, { quiet: true });
  // walk to the lair like a real player would
  game.player.x = game.world.lair.x;
  game.player.y = game.world.zone.y + 380;
  game.startBoss(bosses[i]);
  for (let j = 0; j < 160; j++) { game.player.invuln = 0; game.player.hp = game.player.maxHp; game.update(0.016); game.draw(); }
  shoot('05-boss-' + bosses[i]);
}

console.log('done');
process.exit(0);
