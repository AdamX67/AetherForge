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
Object.defineProperty(proto, 'width', { get() { return 1280; }, set() {} });
Object.defineProperty(proto, 'height', { get() { return 720; }, set() {} });
proto.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 800 });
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

console.log(results.join('\n'));
console.log('\nERRORS:', errs.length ? errs.slice(0, 4) : 'none');
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
