// Throwaway: renders the bounties/leaderboard panel DOM to PNG for eyeballing.
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { writeFileSync, mkdirSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { Window } from 'happy-dom';

const out = join(process.cwd(), 'shots');
mkdirSync(out, { recursive: true });

const win = new Window({ url: 'https://x.test/' });
const { document } = win;
const proto = win.HTMLCanvasElement.prototype;
proto.getContext = function () {
  if (!this.__ctx) {
    const self = this;
    this.__ctx = new Proxy({}, {
      get(t, p) {
        if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop() {} });
        if (p === 'measureText') return () => ({ width: 100 });
        if (p === 'canvas') return self;
        return () => {};
      },
      set() { return true; },
    });
  }
  return this.__ctx;
};
Object.defineProperty(proto, 'width', { get() { return 1280; }, set() {} });
Object.defineProperty(proto, 'height', { get() { return 720; }, set() {} });
proto.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 800 });
win.requestAnimationFrame = () => 0;
win.crypto = globalThis.crypto;
win.AudioContext = class {
  constructor() { this.sampleRate = 44100; this.currentTime = 0; this.destination = {}; }
  createGain() { return { gain: { value: 0, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} }, connect(c) { return c; } }; }
  createDynamicsCompressor() { const p = () => ({ value: 0 }); return { threshold: p(), knee: p(), ratio: p(), attack: p(), release: p(), connect(c) { return c; } }; }
  createConvolver() { return { buffer: null, connect(c) { return c; } }; }
  createMediaElementSource() { return { connect(c) { return c; } }; }
  createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
  resume() { return Promise.resolve(); }
};
win.HTMLMediaElement.prototype.play = () => Promise.resolve();
win.HTMLMediaElement.prototype.pause = () => {};
document.body.innerHTML = '<div id="app"><div id="hub"></div><div id="shell"></div></div>';

const jsDir = 'dist/assets';
const jsFile = readdirSync(jsDir).find((f) => f.endsWith('.js'));
const F = new win.Function('window', 'document', 'localStorage', 'navigator', 'location', 'self', 'globalThis',
  `"use strict"; ${readFileSync(jsDir + '/' + jsFile, 'utf8')}`);
F.call(win, win, win.document, win.localStorage, win.navigator, win.location, win, win);
await new Promise((r) => setTimeout(r, 400));

const app = win.__aetherforge;
app.enterGameOffline('AshenWren');
await new Promise((r) => setTimeout(r, 200));
const ui = app.ui;

// Pretend we hold a session so the panel takes its signed-in branch.
ui.net.user = { id: '11111111-1111-4111-8111-111111111111' };
ui.net.profile = { callsign: 'AshenWren' };

// Feed the panel live-shaped data.
ui.bounties = [
  { id: 'b1', kind: 'slay', target: 24, title: 'Cull the Hollow', detail: 'Slay 24 monsters.', reward: 96, progress: 18, claimed: false },
  { id: 'b2', kind: 'wander', target: 2, title: 'Walk the Aether', detail: 'Enter 2 different areas.', reward: 70, progress: 2, claimed: false },
  { id: 'b3', kind: 'boss', target: 1, title: "Guardian's Fall", detail: 'Defeat an area boss.', reward: 120, progress: 1, claimed: true },
];
ui.leader = [
  { rank: 1, callsign: 'Vesperr', title: 'Hollowbane', level: 27, value: 128450, is_me: false },
  { rank: 2, callsign: 'Ironquill', title: 'Duelist', level: 24, value: 97310, is_me: false },
  { rank: 3, callsign: 'AshenWren', title: 'Wanderer', level: 19, value: 88200, is_me: true },
  { rank: 4, callsign: 'Noct', title: null, level: 18, value: 71960, is_me: false },
  { rank: 5, callsign: 'Thistlewood', title: null, level: 16, value: 60440, is_me: false },
  { rank: 6, callsign: 'Gravemoth', title: null, level: 15, value: 52180, is_me: false },
  { rank: 7, callsign: 'Sunkindle', title: null, level: 13, value: 41020, is_me: false },
];
ui.leaderMe = { rank: 3, value: 88200, total: 41 };
ui.leaderMetric = 'coins';
ui.renderBounties();

await new Promise((r) => setTimeout(r, 100));

// --- mini layout/CSS engine: enough to draw this panel faithfully -----------
const SERIF = '"Cormorant Garamond", Georgia, serif';
const DISPLAY = '"Cinzel", Georgia, serif';
const SANS = 'Inter, system-ui, sans-serif';

function parseColor(c) {
  if (!c) return null;
  c = c.trim();
  let m = /^#([0-9a-f]{3,8})$/i.exec(c);
  if (m) {
    let h = m[1];
    if (h.length === 3) h = h.split('').map((x) => x + x).join('');
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
  }
  m = /^rgba?\(([^)]+)\)$/i.exec(c);
  if (m) {
    const p = m[1].split(',').map((x) => parseFloat(x));
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  const named = { transparent: { r: 0, g: 0, b: 0, a: 0 }, white: { r: 255, g: 255, b: 255, a: 1 }, black: { r: 0, g: 0, b: 0, a: 1 } };
  return named[c.toLowerCase()] || null;
}
const css = (c, fallback) => {
  const p = parseColor(c);
  if (!p) return fallback;
  return `rgba(${Math.round(p.r)},${Math.round(p.g)},${Math.round(p.b)},${p.a})`;
};

// Read the real computed-ish values from the stylesheet text.
const sheet = readFileSync('src/styles.css', 'utf8');
const vars = {};
for (const m of sheet.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/gi)) vars[m[1]] = m[2].trim();
const V = (name, fb) => {
  let v = vars[name];
  if (!v) return fb;
  const r = /var\((--[a-z0-9-]+)\)/.exec(v);
  if (r) return V(r[1], fb);
  return v;
};
const COL = {
  text: css(V('--text', '#e8e3d6'), '#e8e3d6'),
  dim: css(V('--dim', '#8b91a3'), '#8b91a3'),
  gold: css(V('--gold', '#c9a35a'), '#c9a35a'),
  gold2: css(V('--gold-2', '#f0d9a0'), '#f0d9a0'),
  aether: css(V('--aether', '#7fb2ff'), '#7fb2ff'),
  line: css(V('--line', 'rgba(201,163,90,0.2)'), 'rgba(201,163,90,0.2)'),
  lineStrong: css(V('--line-strong', 'rgba(201,163,90,0.45)'), 'rgba(201,163,90,0.45)'),
};

console.log('vars sample:', JSON.stringify({ text: V('--text', '?'), dim: V('--dim', '?'), gold: V('--gold', '?'), gold2: V('--gold-2', '?'), aether: V('--aether', '?'), line: V('--line', '?') }));

// Panel geometry mirrors .panel (max-width 900px, centered).
const W = 1100;
const canvas = createCanvas(W, 1220);
const ctx = canvas.getContext('2d');
ctx.fillStyle = '#070a12';
ctx.fillRect(0, 0, W, 1220);
// backdrop glow
const bgGrad = ctx.createRadialGradient(W / 2, 120, 40, W / 2, 300, 900);
bgGrad.addColorStop(0, 'rgba(40,60,110,0.35)');
bgGrad.addColorStop(1, 'rgba(7,10,18,0)');
ctx.fillStyle = bgGrad;
ctx.fillRect(0, 0, W, 1220);

const panelX = 100, panelW = 900, padX = 30, innerX = panelX + padX;
let y = 46;
const body = document.querySelector('#bounties-body');
const rows = [];

function roundRect(x, yy, w, h, r, fill, stroke) {
  ctx.beginPath();
  ctx.roundRect(x, yy, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
}

// panel card
roundRect(panelX, 24, panelW, 1170, 18, 'rgba(12,17,31,0.97)', COL.line);

// .panel-inner padding 26px 30px 30px
y = 24 + 26;

// panel-head
ctx.font = `600 24px ${DISPLAY}`;
ctx.fillStyle = COL.gold2;
ctx.textBaseline = 'alphabetic';
ctx.fillText('Bounties of the Day', innerX, y + 20);
ctx.font = `400 12.5px ${SANS}`;
ctx.fillStyle = COL.dim;
const dateStr = 'Dec 11 · resets at dawn (UTC)';
ctx.fillText(dateStr, innerX + panelW - padX * 2 - ctx.measureText(dateStr).width, y + 20);
y += 18 + 20 + 8;

// intro line
ctx.font = `400 12.5px ${SANS}`;
ctx.fillStyle = COL.dim;
ctx.fillText('Posted by the Aether itself. Rewards are paid in AetherCoins the moment you claim.', innerX, y + 10);
y += 22;

// bounty rows
const bounties = [...document.querySelectorAll('#bounties-body .bounty')];
console.log('bounty cards:', bounties.length);
for (const el of bounties) {
  const title = el.querySelector('.bt-title')?.textContent || '';
  const detail = el.querySelector('.bt-detail')?.textContent || '';
  const bar = el.querySelector('.bt-bar span')?.textContent || '';
  const pct = parseFloat(el.querySelector('.bt-bar i')?.style.width || '0') / 100;
  const reward = el.querySelector('.bt-reward')?.textContent || '';
  const btnText = el.querySelector('button')?.textContent || '';
  const disabled = el.querySelector('button')?.hasAttribute('disabled');
  const isDone = el.classList.contains('done');
  const isClaimed = el.classList.contains('claimed');
  const h = 64;
  if (isDone) {
    const grad = ctx.createLinearGradient(innerX, 0, innerX + 420, 0);
    grad.addColorStop(0, 'rgba(255,180,94,0.14)');
    grad.addColorStop(1, 'rgba(9,13,26,0.6)');
    roundRect(innerX, y, panelW - padX * 2, h, 12, grad, 'rgba(201,163,90,0.5)');
  } else {
    roundRect(innerX, y, panelW - padX * 2, h, 12, 'rgba(9,13,26,0.6)', 'rgba(201,163,90,0.14)');
  }
  ctx.globalAlpha = isClaimed ? 0.5 : 1;
  ctx.font = `500 15px ${DISPLAY}`;
  ctx.fillStyle = COL.text;
  ctx.fillText(title, innerX + 16, y + 26);
  ctx.font = `400 12.5px ${SANS}`;
  ctx.fillStyle = COL.dim;
  ctx.fillText(detail, innerX + 16, y + 45);
  // progress bar (150px col, right of main)
  // grid: 1fr | 150 (bar) | 72 (reward) | auto (button), gap 16, row padding 16
  const BW = 76;
  const barW = 150;
  const barX = innerX + (panelW - padX * 2) - 16 - BW - 16 - 72 - 16 - barW;
  roundRect(barX, y + h / 2 - 7.5, barW, 15, 8, 'rgba(255,255,255,0.07)', 'rgba(201,163,90,0.16)');
  const g2 = ctx.createLinearGradient(barX, 0, barX + barW, 0);
  g2.addColorStop(0, COL.gold); g2.addColorStop(1, COL.gold2);
  ctx.save(); ctx.beginPath(); ctx.roundRect(barX, y + h / 2 - 7.5, barW, 15, 8); ctx.clip();
  ctx.fillStyle = g2; ctx.fillRect(barX, y + h / 2 - 7.5, barW * pct, 15); ctx.restore();
  ctx.font = `700 9.5px ${SANS}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.fillText(bar, barX + barW / 2, y + h / 2 + 3.5);
  ctx.textAlign = 'left';
  // reward
  ctx.font = `600 17px ${SERIF}`;
  ctx.fillStyle = COL.gold2;
  ctx.textAlign = 'right';
  ctx.fillText(reward, innerX + (panelW - padX * 2) - 16 - BW - 16, y + h / 2 + 6);
  // button
  const bw = 76, bh = 28, bx = innerX + (panelW - padX * 2) - 16 - bw, by = y + h / 2 - bh / 2;
  if (isDone && !isClaimed) {
    const bg = ctx.createLinearGradient(0, by, 0, by + bh);
    bg.addColorStop(0, COL.gold2); bg.addColorStop(1, COL.gold);
    roundRect(bx, by, bw, bh, 8, bg, null);
    ctx.fillStyle = '#1a1206';
  } else {
    roundRect(bx, by, bw, bh, 8, 'rgba(255,255,255,0.04)', 'rgba(201,163,90,0.25)');
    ctx.fillStyle = disabled ? 'rgba(139,145,163,0.7)' : COL.text;
  }
  ctx.font = `600 12px ${SANS}`;
  ctx.textAlign = 'center';
  ctx.fillText(btnText, bx + bw / 2, by + bh / 2 + 4);
  ctx.textAlign = 'left';
  ctx.globalAlpha = 1;
  y += h + 8;
}

y += 10;
// .panel-sub 26px top margin
y += 26;
ctx.font = `600 12px ${DISPLAY}`;
ctx.fillStyle = COL.aether;
ctx.fillText('THE LEDGER — WANDERERS RANKED', innerX, y + 10);
y += 20;

// tabs
const tabs = [...document.querySelectorAll('#bounties-body .lb-tab')];
let tx = innerX;
for (const t of tabs) {
  const on = t.classList.contains('on');
  ctx.font = `600 12px ${DISPLAY}`;
  const tw = ctx.measureText(t.textContent).width + 24;
  if (on) {
    const bg = ctx.createLinearGradient(0, y, 0, y + 29);
    bg.addColorStop(0, COL.gold2); bg.addColorStop(1, COL.gold);
    roundRect(tx, y, tw, 29, 8, bg, COL.gold);
    ctx.fillStyle = '#1a1206';
  } else {
    roundRect(tx, y, tw, 29, 8, 'rgba(9,13,26,0.6)', COL.line);
    ctx.fillStyle = COL.dim;
  }
  ctx.textAlign = 'center';
  ctx.fillText(t.textContent, tx + tw / 2, y + 19);
  ctx.textAlign = 'left';
  tx += tw + 6;
}
y += 29 + 12;

// my standing line
const meLine = document.querySelector('#bounties-body .lb-me');
if (meLine) {
  const txt = meLine.textContent;
  roundRect(innerX, y, panelW - padX * 2, 33, 8, 'rgba(120,170,255,0.06)', null);
  ctx.fillStyle = COL.aether;
  ctx.fillRect(innerX, y, 2, 33);
  ctx.font = `400 12.5px ${SANS}`;
  ctx.fillStyle = COL.dim;
  ctx.fillText(txt, innerX + 12, y + 21);
  y += 33 + 10;
}

// leaderboard rows
for (const el of document.querySelectorAll('#bounties-body .lb-row')) {
  const rank = el.querySelector('.lb-rank')?.textContent;
  const name = el.querySelector('.lb-name')?.textContent || '';
  const lvl = el.querySelector('.lb-lvl')?.textContent || '';
  const val = el.querySelector('.lb-val')?.textContent || '';
  const isMe = el.classList.contains('me');
  const h = 40;
  roundRect(innerX, y, panelW - padX * 2, h, 9,
    isMe ? 'rgba(120,170,255,0.08)' : 'rgba(9,13,26,0.45)',
    isMe ? 'rgba(120,170,255,0.4)' : null);
  ctx.font = `600 13px ${DISPLAY}`;
  ctx.fillStyle = el === document.querySelector('#bounties-body .lb-row') ? COL.gold2 : COL.gold;
  ctx.textAlign = 'center';
  ctx.fillText(rank, innerX + 17, y + 24);
  ctx.textAlign = 'left';
  ctx.font = `500 15px ${SERIF}`;
  ctx.fillStyle = COL.text;
  ctx.fillText(name, innerX + 34 + 12, y + 25);
  ctx.font = `600 11.5px ${DISPLAY}`;
  ctx.fillStyle = COL.dim;
  ctx.textAlign = 'right';
  ctx.fillText(lvl, innerX + (panelW - padX * 2) - 76 - 16, y + 24);
  ctx.font = `600 15px ${SERIF}`;
  ctx.fillStyle = COL.gold2;
  ctx.fillText(val, innerX + (panelW - padX * 2) - 16, y + 25);
  console.log('row:', rank, name, lvl, val);
  ctx.textAlign = 'left';
  y += h + 4;
}

// close button
ctx.beginPath();
ctx.arc(panelX + panelW - 32, 24 + 30, 16, 0, Math.PI * 2);
ctx.fillStyle = 'rgba(7,10,20,0.8)';
ctx.fill();
ctx.strokeStyle = COL.line;
ctx.stroke();
ctx.font = `400 14px ${SANS}`;
ctx.fillStyle = COL.dim;
ctx.textAlign = 'center';
ctx.fillText('✕', panelX + panelW - 32, 24 + 35);
ctx.textAlign = 'left';

writeFileSync(join(out, 'panel-bounties.png'), canvas.toBuffer('image/png'));
console.log('wrote shots/panel-bounties.png  height used:', y);
console.log('tab count:', tabs.length, '| rows:', document.querySelectorAll('#bounties-body .lb-row').length);
process.exit(0);
