// Exercises real player flows: pause, forge upgrade, help call, death, save/load.
import { readFileSync, readdirSync } from 'node:fs';
import { Window } from 'happy-dom';
const win = new Window({ url: 'https://x.test/' });
const proto = win.HTMLCanvasElement.prototype;
const glows = new Map();
proto.getContext = function () {
  if (!this.__ctx) {
    const self = this;
    this.__ctx = new Proxy({}, {
      get(t, p) {
        if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop() {} });
        if (p === 'measureText') return () => ({ width: 100 });
        if (p === 'canvas') return self;
        if (p === 'save' || p === 'restore') return () => {};
        return () => {};
      },
      set() { return true; },
    });
  }
  return this.__ctx;
};
// A real <canvas> starts at the HTML default 300x150 regardless of its CSS
// box. Model that faithfully: a stub that always answers 1280x720 hides
// sizing bugs (it did exactly that for the 300x150 stretch bug).
Object.defineProperty(proto, 'width', {
  get() { return this.__w === undefined ? 300 : this.__w; },
  set(v) { this.__w = Math.floor(v); },
});
Object.defineProperty(proto, 'height', {
  get() { return this.__h === undefined ? 150 : this.__h; },
  set(v) { this.__h = Math.floor(v); },
});
proto.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 800 });
// match the CSS 100%x100% box so clientWidth/Height are meaningful
Object.defineProperty(proto, 'clientWidth', { get() { return 1280; } });
Object.defineProperty(proto, 'clientHeight', { get() { return 720; } });
win.innerWidth = 1280;
win.innerHeight = 720;
win.devicePixelRatio = 2;
win.requestAnimationFrame = () => 0;
win.AudioContext = class { constructor(){ this.sampleRate=44100; this.currentTime=0; this.destination={}; } createGain(){ return { gain:{value:0,setTargetAtTime(){},setValueAtTime(){},linearRampToValueAtTime(){},cancelScheduledValues(){}}, connect(c){return c;} }; } createDynamicsCompressor(){ const p=()=>({value:0}); return {threshold:p(),knee:p(),ratio:p(),attack:p(),release:p(),connect(c){return c;}}; } createConvolver(){ return {buffer:null,connect(c){return c;}}; } createMediaElementSource(){ return {connect(c){return c;}}; } createBuffer(c,l){ return {getChannelData:()=>new Float32Array(l)}; } resume(){ return Promise.resolve(); } };
win.HTMLMediaElement.prototype.play = () => Promise.resolve();
win.HTMLMediaElement.prototype.pause = () => {};
win.document.body.innerHTML = '<div id="app"><div id="hub"></div><div id="shell"></div></div>';
const jsDir = 'dist/assets';
const jsFile = readdirSync(jsDir).find((f) => f.endsWith('.js'));
const errs = [];
const origErr = console.error;
console.error = (...a) => errs.push(a.map((x) => x?.stack || String(x)).join(' ').slice(0, 900));
const F = new win.Function('window','document','localStorage','navigator','location','self','globalThis', `"use strict"; ${readFileSync(jsDir + '/' + jsFile, 'utf8')}`);
F.call(win, win, win.document, win.localStorage, win.navigator, win.location, win, win);
await new Promise((r) => setTimeout(r, 400));
const app = win.__aetherforge;
app.enterGameOffline('Tester');
const g = app.game;
const ui = app.ui;
const $ = (s) => win.document.querySelector(s);
const results = [];
const check = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);

// 0. canvas must be sized for the display, not left at the 300x150 default
check('canvas backing store matches display', app.canvas.width === 1280 * 2 && app.canvas.height === 720 * 2,
  `${app.canvas.width}x${app.canvas.height} for 1280x720 @dpr2`);
check('canvas is not the HTML default size', app.canvas.width !== 300 && app.canvas.height !== 150,
  `${app.canvas.width}x${app.canvas.height}`);
check('view uses CSS pixels, not device pixels', g.screen.w === 1280 && g.screen.h === 720,
  `screen=${g.screen.w}x${g.screen.h} view=${Math.round(g.view.w)}x${Math.round(g.view.h)}`);

// 1. pause via HUD button
$('#btn-pause')?.click();
await new Promise((r) => setTimeout(r, 50));
check('pause panel opens from HUD', $('#panel-pause')?.classList.contains('show'), `panel=${ui.panel}`);
$('#pause-resume')?.click();
await new Promise((r) => setTimeout(r, 50));
check('pause panel closes via resume', !$('#panel-pause')?.classList.contains('show'), `panel=${ui.panel}`);

// 2. forge upgrade spends coins
g.wallet.coins = 1000;
ui.openPanel('forge');
await new Promise((r) => setTimeout(r, 30));
const before = { coins: g.wallet.coins, wpn: g.run.forge.weapon || 0 };
const buy = $('[data-forge="weapon"]');
check('forge buy button exists', !!buy);
buy?.click();
await new Promise((r) => setTimeout(r, 80));
check('forge upgrade spends coins + raises tier', g.wallet.coins < before.coins && (g.run.forge.weapon || 0) === before.wpn + 1, `coins ${before.coins}->${g.wallet.coins}, tier ${before.wpn}->${g.run.forge.weapon}`);
check('weapon damage increased', g.player.dmg > 14, `dmg=${g.player.dmg}`);
ui.closePanel();

// 3. aspects
const asp = $('[data-aspect-buy="flame"]');
check('aspect purchase control present', !!asp);

// 4. help call flow
g.wallet.coins = 500;
const coinsBeforeHelp = g.wallet.coins;
g.openHelpCall();
await new Promise((r) => setTimeout(r, 60));
check('help modal opens', !!$('#modal-help-call'), 'id=' + ($('#modal-help-call')?.id || 'none'));
check('help modal content present', (win.document.body.textContent||'').includes('Aether'));
ui.closeModals?.();
g.revive?.(true);
check('revive restores hp', g.player.hp > 0, `hp=${g.player.hp}`);

// 5. death penalty
g.wallet.coins = 1000;
app.deathPenalty('alone');
check('death penalty costs coins', g.wallet.coins < 1000, `coins=${g.wallet.coins}`);

// 6. save + restore
const snap = g.serializeRun();
check('serializeRun has area/level/forge', !!snap.area && snap.level >= 1 && !!snap.forge, JSON.stringify(snap).slice(0, 120));

// 7. travel gating
const locked = g.enterArea('astral-spire');
check('locked areas reject travel', locked === false);
check('level 1 area accessible', g.enterArea('verdant-hollow') === true);

// 8. shop affordability guard
g.wallet.coins = 0;
ui.openPanel('forge');
await new Promise((r) => setTimeout(r, 40));
const poorBuy = $('[data-forge="weapon"]');
const tierBefore = g.run.forge.weapon;
poorBuy?.click();
await new Promise((r) => setTimeout(r, 60));
check('cannot buy without coins', g.run.forge.weapon === tierBefore, `tier=${g.run.forge.weapon}`);

// 9. bounties + leaderboard panel (offline harness: net has no session)
ui.closePanel();
ui.leaderMetric = 'bosses';
ui.openPanel('bounties');
await new Promise((r) => setTimeout(r, 60));
check('bounties panel opens from HUD', $('#panel-bounties')?.classList.contains('show') === true,
  'show=' + $('#panel-bounties')?.classList.contains('show'));
const bountyBody = $('#bounties-body')?.innerHTML || '';
check('bounties panel renders board + ledger', bountyBody.includes('Bounties of the Day') && bountyBody.includes('The Ledger'),
  'len=' + bountyBody.length);
check('leaderboard metric tabs render', ($('#bounties-body')?.querySelectorAll('[data-lb]').length || 0) === 5,
  'tabs=' + ($('#bounties-body')?.querySelectorAll('[data-lb]').length || 0));
ui.closePanel();
check('bounties panel closes', ui.panel === null);

// 10. zoom — the view is expressed in world units, so zooming out must widen it
ui.closePanel();
g.setScreen(1280, 720);
g.applyZoom(1);
const viewAt1 = { w: g.view.w, h: g.view.h };
g.applyZoom(1.5);
const viewAt15 = { w: g.view.w, h: g.view.h };
check('zoom 1 view == screen', viewAt1.w === 1280 && viewAt1.h === 720, `${viewAt1.w}x${viewAt1.h}`);
check('zoom 1.5 narrows the view', viewAt15.w < viewAt1.w && viewAt15.h < viewAt1.h,
  `${Math.round(viewAt15.w)}x${Math.round(viewAt15.h)}`);
g.applyZoom(0.75);
g.applyZoom(0.75);
check('zoom 0.75 widens the view', g.view.w > viewAt1.w, Math.round(g.view.w).toString());
g.applyZoom(0.5);
check('zoom can reach 0.5', g.zoom === 0.5 && g.view.w === 2560, `view=${g.view.w}`);
g.applyZoom(99);
check('zoom clamps high', g.zoom === 2.4, String(g.zoom));
g.applyZoom(0.01);
check('zoom clamps low', g.zoom === 0.5, String(g.zoom));

// when the view exceeds the world, the offset that centres it must be positive
g.canvas.width = 3400; g.canvas.height = 2100;
g.setScreen(3400, 2100);
g.applyZoom(1);
g.draw();
check('wide view centres the world', g.viewOffX === (g.view.w - 2800) / 2 && g.viewOffY === (g.view.h - 1900) / 2,
  `off=${g.viewOffX},${g.viewOffY}`);
g.canvas.width = 1280; g.canvas.height = 720;
g.setScreen(1280, 720);
g.applyZoom(1);
check('view offset clears at normal zoom', g.viewOffX === 0 && g.viewOffY === 0, `off=${g.viewOffX},${g.viewOffY}`);

// Camera must stay on the map even when the view is larger than the world.
// Drive the real update loop: the camera tracks the player, so the player's
// position is what pushes the target past the world edge.
g.canvas.width = 3400; g.canvas.height = 2100;
g.setScreen(3400, 2100);
g.applyZoom(1);
g.camera.x = 0; g.camera.y = 0;
g.player.x = 2790; g.player.y = 1890;   // bottom-right corner of the world
for (let t = 0; t < 240; t++) g.update(0.016);
check('camera stays on the map when view exceeds world', g.camera.x >= 0 && g.camera.y >= 0,
  `cam=${g.camera.x.toFixed(1)},${g.camera.y.toFixed(1)} view=${Math.round(g.view.w)}x${Math.round(g.view.h)}`);
g.canvas.width = 1280; g.canvas.height = 720;
g.setScreen(1280, 720);
g.applyZoom(1);

// 11. combat — swing gate and auto-attack
const pc = g.player;
g.monsters.length = 0;
pc.x = 1400; pc.y = 1310; pc.facing = 0;
pc.down = false; pc.swing = 0; pc.dmgCd = 0; pc.dash = 0; pc.dashCd = 0;
const dummy = g.spawnMonsterAt('thornling', pc.x + 40, pc.y);
dummy.hp = 5000; dummy.maxHp = 5000;

// a swing must be possible with the dash off cooldown (the old gate wanted < -0.08)
g.trySwing();
check('swing starts with dash ready', pc.swing > 0, `swing=${pc.swing.toFixed(2)}`);

// and repeated swings must connect once the cooldown is allowed to decay
let landed = 0;
for (let i = 0; i < 5; i++) {
  const before = dummy.hp;
  g.trySwing();
  if (dummy.hp < before) landed++;
  for (let t = 0; t < 45; t++) g.updatePlayer(0.016);
}
check('swings connect repeatedly', landed >= 4, `${landed}/5`);

// auto-attack faces and strikes without input
g.monsters.length = 0;
pc.swing = 0; pc.dmgCd = 0; pc.facing = Math.PI;
const autoDummy = g.spawnMonsterAt('thornling', pc.x + 40, pc.y);
autoDummy.hp = 5000; autoDummy.maxHp = 5000;
const autoHp = autoDummy.hp;
g.settings.autoAttack = true;
for (let t = 0; t < 40; t++) { g.updateAutoAttack(); g.updatePlayer(0.016); }
check('auto-attack turns to the target', Math.abs(pc.facing) < 0.2, `facing=${pc.facing.toFixed(2)}`);
check('auto-attack deals damage', autoDummy.hp < autoHp, `${autoHp}->${autoDummy.hp}`);

// idle when nothing is in reach
g.monsters.length = 0;
pc.swing = 0; pc.dmgCd = 0;
g.updateAutoAttack();
check('auto-attack idles with nothing in reach', pc.swing === 0);
g.spawnMonsterAt('thornling', pc.x + 600, pc.y);
pc.swing = 0; pc.dmgCd = 0;
g.updateAutoAttack();
check('auto-attack ignores distant monsters', pc.swing === 0, `reach=${Math.round(g.reachOf())}`);
g.settings.autoAttack = false;
g.monsters.length = 0;

console.log(results.join('\n'));
console.log('\nERRORS:', errs.length ? errs.slice(0, 4) : 'none');
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
