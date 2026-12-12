// ============================================================================
//  AetherForge — boot the shell, wire the screens, start the music.
// ============================================================================
import '@fontsource/cinzel/600.css';
import '@fontsource/cinzel/800.css';
import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/800.css';
import './styles.css';

import { Game } from './game.js';
import { UI } from './ui.js';
import { Hub } from './hub.js';
import { Input } from './input.js';
import { TouchControls } from './touch.js';
import { AudioDirector } from './audio.js';
import { AetherNet, net as netSingleton } from './supabase.js';
import { loadRun, saveRun, loadWallet, saveWallet, settings, saveSettings, freshRun } from './store.js';
import { AREAS, BOSSES, areaIndex, PALETTES, HEARTBEAT_MS } from './config.js';

const $ = (s) => document.querySelector(s);

class App {
  constructor() {
    this.net = netSingleton;
    this.audio = new AudioDirector();
    this.input = null;
    this.game = null;
    this.ui = null;
    this.hub = null;
    this.playing = false;
    this.offline = false;
    this.run = loadRun();
    this.wallet = loadWallet();
    this.settings = {
      ...settings(),
      showTips: settings().showTips !== false,
      autoAttack: settings().autoAttack === true,
      zoom: settings().zoom || 1,
    };
    this.heartbeatTimer = null;
    this.syncTimer = null;
    this.lastSync = 0;
  }

  // ------------------------------------------------------------------ boot --
  async boot() {
    this.shell = $('#shell');
    this.hubScreen = $('#hub');
    this.audio.attach(window);
    document.addEventListener('pointerdown', () => { this.audio.unlock(); }, { once: true });
    document.addEventListener('keydown', () => { this.audio.unlock(); }, { once: true });
    this.bindGlobal();
    this.hub = new Hub(this);
    this.hub.mount();
    this.audio.playMusic('title', { fade: 2 });
    this.audio.warm();
    document.body.classList.add('ready');
  }

  bindGlobal() {
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.audio.suspend();
      else this.audio.resume();
    });
    window.addEventListener('beforeunload', () => {
      try { this.net.leave(); } catch { /* noop */ }
    });
  }

  resize() {
    // Called before the first Game exists (mountGame) and whenever the window
    // changes afterwards. Size the backing store even when there is no game
    // yet, so the canvas is never left at the 300x150 HTML default.
    const { canvas } = this;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    const bw = Math.floor(w * dpr);
    const bh = Math.floor(h * dpr);
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    if (!this.game) return;
    this.game.dpr = dpr;
    this.game.setScreen(w, h);
  }

  // ------------------------------------------------------------- lifecycle --
  async enterGame() {
    this.playing = true;
    this.hub?.unmount();
    this.shell.classList.add('playing');
    this.mountGame();
    this.audio.playMusic(this.game.area.music, { fade: 2 });
  }

  enterGameOffline(callsign) {
    this.offline = true;
    this.localName = callsign || localStorage.getItem('aeth.local.name') || 'Wanderer';
    localStorage.setItem('aeth.local.name', this.localName);
    this.startGame();
  }

  mountGame() {
    this.startGame();
  }

  bindShell() {
    $('#btn-pause')?.addEventListener('click', () => this.ui?.openPanel('pause'));
    $('#hud-help')?.addEventListener('click', () => {
      if (!window.__aetherforge?.game) return;
      window.__aetherforge.game.openHelpCall();
    });
  }

  startGame() {
    // the game shell must exist before Game/UI can bind to it
    if (!this.canvas) this.buildGameDOM();
    const pauseResume = $('#pause-resume');
    if (pauseResume) pauseResume.onclick = () => this.ui?.closePanel();
    const pauseQuit = $('#pause-quit');
    if (pauseQuit) pauseQuit.onclick = () => this.quitToHub();
    const canvas = this.canvas;
    this.playing = true;
    this.hub?.unmount();
    this.shell.classList.add('playing');
    document.body.classList.add('in-game');
    this.input = this.input || new Input(window, canvas);
    this.input.setEnabled(true);
    if (!this.touch) this.touch = new TouchControls(this.input, this.canvas);

    this.resize();
    const run = this.offline ? loadRun() : loadRun();
    this.run = run;
    this.wallet = loadWallet();
    this.game = new Game(this, {
      canvas, dpr: this.game?.dpr || Math.min(2, window.devicePixelRatio || 1),
      run: this.run, wallet: this.wallet, settings: this.settings, input: this.input,
      onToast: (html, kind) => this.ui?.toast(html, kind),
      onState: (state) => this.onGameState(state),
    });
    this.ui = new UI(this);
    this.ui.attach(this.game);
    this.bindShell();
    this.game.mount(this.run);
    this.audio.unlock();
    this.audio.playMusic(this.game.area.music, { fade: 2 });
    if (!this.offline) {
      this.net.startWorld();
      this.ui.initLive();
      this.startNetLoop();
    } else {
      this.ui.renderChatShell();
      $('#chat-log').innerHTML = '<div class="chat-hint">Offline — the Aether\'s hall is silent, but your blade is not.</div>';
      $('#chat-form input').disabled = true;
    }
    // welcome / intro
    setTimeout(() => {
      this.game.toast(`Welcome, <b>${this.offline ? this.localName : (this.net.profile?.callsign || 'wanderer')}</b>. The Verdant Hollow remembers you.`, 'area');
    }, 900);
    setTimeout(() => {
      if (this.game.help?.status === 'open') return;
    }, 4000);
  }

  buildGameDOM() {
    this.shell.innerHTML = templateShell();
    this.canvas = $('#game-canvas');
    $('#hud-help').addEventListener('click', () => this.game?.openHelpCall());
    this.applyLook();
  }

  applyLook() {
    const look = this.net.profile?.appearance || this.hub?.appearance || {};
    this.look = look;
  }

  onGameState(state) {
    switch (state.kind) {
      case 'hp': break;
      case 'level':
        this.saveRun();
        break;
      case 'boss-killed':
        this.saveRun();
        this.onBossKilled(state);
        break;
      case 'area':
        this.ui?.paintArea();
        break;
      case 'area-enter':
        this.saveRun();
        break;
      case 'help-modal':
        this.ui?.openHelpModal();
        break;
      case 'forge-modal':
        this.ui?.openPanel('forge');
        break;
      case 'downed':
        this.onDowned();
        break;
      case 'dead':
        this.onDeath(state.reason);
        break;
      case 'duel-resolved':
        break;
      default: break;
    }
    if (state.kind === 'coins' || state.kind === 'xp') this.saveRun();
  }

  onBossKilled(state) {
    const next = AREAS[state.idx + 1];
    this.audio.play('victory', { volume: 1 });
    const modal = this.ui.openModal('boss-win', 'Guardian Felled', `
      <div class="victory-ray"></div>
      <p class="boss-win-name">${state.def.name}</p>
      <p class="dim">${state.def.epithet} — the ${AREAS[state.idx].name} falls silent.</p>
      <p class="boss-win-reward">+${state.def.reward} ◈ · +${state.def.xp} XP</p>
      ${next ? `<p>The road to <b>${next.name}</b> opens.</p>` : '<p>The First Flame is yours. The Aether will remember this age.</p>'}
      <div class="modal-actions">
        ${next ? `<button class="btn btn-gold" id="boss-next">Travel to ${next.name}</button>` : ''}
        <button class="btn btn-ghost" id="boss-stay">Stay a while</button>
      </div>`, () => {
      $('#boss-stay')?.addEventListener('click', () => this.ui.closeModals('boss-win'));
      $('#boss-next')?.addEventListener('click', () => {
        this.ui.closeModals('boss-win');
        if (this.game.enterArea(next.id)) {
          this.ui.paintArea();
          this.audio.play('teleport', { volume: 0.8 });
          this.saveRun();
        }
      });
    });
    void modal;
  }

  onDowned() {
    // ask the Aether for a rescuer; app-side so the UI owns the modal
    const g = this.game;
    if (!g || !g.area) return;
    const call = {
      area: g.area.id, kind: 'downed',
      note: `${g.player.name} has fallen in ${g.area.name} — a hand in the dark, please.`,
      reward: 80,
    };
    if (this.offline || !this.net.user) {
      setTimeout(() => this.onDeath('alone'), 900);
      return;
    }
    this.net.callForHelp(call).then((row) => {
      g.help = { call: row, status: 'open' };
      this.ui.openModal('downed', 'Fallen in the Aether', `
        <div class="pulse-orb"></div>
        <p>Your strength slips away. You call into the Aether for a rescuer…</p>
        <p class="dim small">Any wanderer may answer from the <b>Calls</b> panel. You may also rise at camp now — no rescue required.</p>
        <div class="modal-actions">
          <button class="btn btn-gold" id="downed-wait">Wait for a rescuer</button>
          <button class="btn btn-ghost" id="downed-camp">Rise at camp</button>
        </div>`, () => {
        $('#downed-wait')?.addEventListener('click', () => {
          this.ui.closeModals('downed');
          this.game.setPaused(false);
        });
        $('#downed-camp')?.addEventListener('click', async () => {
          await this.net.closeHelp(row.id, 'cancelled').catch(() => {});
          this.ui.closeModals('downed');
          this.deathPenalty('camp');
        });
      });
    }).catch(() => this.onDeath('alone'));
  }

  onDeath(reason) {
    const g = this.game;
    if (!g || !g.world) return;
    const penalty = Math.round(this.wallet.coins * 0.1);
    this.wallet.coins = Math.max(0, this.wallet.coins - penalty);
    this.saveWallet();
    g.player.down = false;
    g.player.hp = g.player.maxHp;
    g.player.x = g.world.portal.x;
    g.player.y = g.world.portal.y - 40;
    g.player.invuln = 2;
    g.audio.duck(false);
    this.audio.play('teleport', { volume: 0.7 });
    this.ui.openModal('death', 'The Aether Returns You', `
      <p>${reason === 'alone' ? 'No one answered your call.' : 'You let the dark take you.'} The Aether cradles you back to camp.</p>
      <p class="dim">Lost ${penalty} ◈ in the crossing. Your forge and progress remain.</p>
      <div class="modal-actions"><button class="btn btn-gold" id="death-ok">Rise</button></div>`, () => {
      $('#death-ok')?.addEventListener('click', () => this.ui.closeModals('death'));
    });
    this.heartbeat();
  }

  deathPenalty() {
    this.onDeath('rescue-declined');
  }

  async quitToHub() {
    this.playing = false;
    this.ui?.closePanel();
    this.ui?.closeModals();
    this.ui?.teardown();
    this.game?.unmount();
    clearInterval(this.heartbeatTimer);
    clearInterval(this.syncTimer);
    this.saveRun();
    await this.net.leave().catch(() => {});
    this.net.stopWorld();
    this.shell.classList.remove('playing');
    document.body.classList.remove('in-game');
    this.shell.innerHTML = '';
    this.canvas = null;
    this.game = null;
    this.ui = null;
    this.hub = new Hub(this);
    this.hub.mount();
    this.audio.playMusic('title', { fade: 1.5 });
  }

  // ------------------------------------------------------------------- net --
  startNetLoop() {
    clearInterval(this.heartbeatTimer);
    clearInterval(this.syncTimer);
    this.heartbeat();
    this.heartbeatTimer = setInterval(() => this.heartbeat(), HEARTBEAT_MS);
    this.syncTimer = setInterval(() => this.syncNow(), 30000);
    const liveness = setInterval(() => {
      const el = $('#hud-live');
      if (!el) return;
      el.classList.toggle('live', this.net.realtimeOk && !this.offline);
      el.textContent = this.offline ? 'OFFLINE' : this.net.realtimeOk ? 'LIVE' : 'SYNCING';
    }, 3000);
    this._liveness = liveness;
  }

  heartbeat() {
    const g = this.game;
    if (!g || this.offline || !this.net.user) return;
    this.net.heartbeat({
      area: g.area.id, x: g.player.x, y: g.player.y, facing: g.player.facing,
      hp: g.player.hp, maxHp: g.player.maxHp, level: g.run.level, status: g.player.status,
    }).catch(() => {});
    this.ui?.paintArea?.();
  }

  async syncNow() {
    const g = this.game;
    if (!g || this.offline || !this.net.user) return;
    const debt = g.consumeSyncDebt();
    this.saveRun();
    const res = await this.net.sync('run-' + Date.now(), g.serializeRun(), debt.monsters, debt.coins, g.run.level).catch(() => null);
    if (res) this.runStats = res;
  }

  saveRun() {
    if (this.game) {
      this.run = this.game.serializeRun();
      this.game.run = this.run;
      saveRun(this.run);
    }
  }

  saveWallet() {
    if (!this.game) return;
    this.wallet = this.game.wallet;
    saveWallet(this.wallet);
  }

  // Single write path for the settings modal, so nothing silently fails to
  // persist (music/sfx already round-trip through AudioDirector).
  applySettings(patch) {
    Object.assign(this.settings, patch);
    if (this.game) {
      this.game.settings = { ...this.settings };
      if (patch.zoom != null) this.game.applyZoom(patch.zoom);
    }
    saveSettings({ ...this.settings, ...this.audio.settings });
  }

  async signOut() {
    await this.net.signOut().catch(() => {});
    localStorage.removeItem('aeth.local.name');
    location.reload();
  }
}

// ------------------------------------------------------------------- shell --
function templateShell() {
  return `
  <div id="game-root">
    <canvas id="game-canvas"></canvas>

    <div id="hud" class="hud">
      <div class="hud-top">
        <div class="hud-vitals">
          <div class="vital-row">
            <div class="sigil">✦</div>
            <div class="bars">
              <div class="bar hp" id="hud-hp">
                <div class="bar-fill" id="hud-hp-fill"></div>
                <div class="bar-text" id="hud-hp-text">100 / 100</div>
              </div>
              <div class="bar xp" id="hud-xp">
                <div class="bar-fill" id="hud-xp-fill"></div>
                <span class="xp-label">LV <b id="hud-level">1</b></span>
              </div>
            </div>
            <div class="flasks" id="hud-flasks"></div>
          </div>
          <div class="hud-coins" id="hud-coins"><span class="coin-ico">◈</span><b>0</b></div>
        </div>

        <div class="hud-area" id="hud-area"></div>

        <div class="hud-actions">
          <button class="hud-btn" id="hud-help" title="Call for help (H)">🆘<span class="lbl">Call</span></button>
          <button class="hud-btn" id="hud-calls" title="Calls in the Aether (Q)">📯<span class="lbl">Calls</span><span class="badge">0</span></button>
          <button class="hud-btn" id="hud-forge" title="The Forge (B)">⚒<span class="lbl">Forge</span></button>
          <button class="hud-btn" id="hud-roster" title="Wanderers (R)">👥<span class="lbl">Roster</span><span class="badge">0</span></button>
          <button class="hud-btn" id="hud-bounties" title="Bounties &amp; leaderboard (T)">🏅<span class="lbl">Bounties</span></button>
          <button class="hud-btn" id="hud-duels" title="Duels (L)">⚔<span class="lbl">Duels</span></button>
          <button class="hud-btn" id="hud-journal" title="Journal & map (M)">🗺<span class="lbl">Journal</span></button>
          <button class="hud-btn" id="btn-pause" title="Pause (Esc)">⏸<span class="lbl">Pause</span></button>
          <button class="hud-btn" id="hud-auto" title="Auto-attack (Z)">◎<span class="lbl">Auto</span></button>
          <button class="hud-btn" id="hud-settings" title="Settings">⚙</button>
        </div>
      </div>

      <div class="hud-left">
        <div class="online-row"><span class="live-dot" id="hud-live">LIVE</span><span id="hud-online">0 in the Aether</span></div>
        <div class="roster-line" id="hud-roster-line"></div>
      </div>

      <div class="chat-block" id="chat">
        <div class="chat-head">
          <span class="chat-title">AETHER · shared hall</span>
          <button class="chat-fold" id="hud-chat-toggle" title="Chat (C)">💬<span class="badge">0</span></button>
        </div>
        <div class="chat-log" id="chat-log"></div>
        <form class="chat-form" id="chat-form">
          <input id="chat-input" maxlength="240" placeholder="Speak to the Aether…" autocomplete="off">
          <button class="btn btn-sm" type="submit">Send</button>
        </form>
      </div>

      <div class="hint-bar">
        <span><b>WASD</b> move</span>
        <span><b>Click / J</b> strike</span>
        <span><b>Shift</b> dash</span>
        <span><b>E</b> flask</span>
        <span><b>G</b> interact</span>
        <span><b>H</b> help</span>
        <span><b>F</b> forge</span>
        <span><b>C</b> chat</span>
        <span><b>Z</b> auto-attack</span>
        <span><b>−/+</b> zoom</span>
      </div>
      <div id="toasts"></div>
    </div>

    ${panelTemplates()}
  </div>`;
}

function panelTemplates() {
  const panel = (id, title, body) => `
    <div class="panel-backdrop" id="panel-${id}">
      <div class="panel">
        <button class="panel-x" data-close>✕</button>
        <div class="panel-inner" id="${id}-body">${body}</div>
      </div>
    </div>`;
  return `
    ${panel('forge', 'The Forge', '<div class="panel-head"><h3>The Forge</h3></div>')}
    ${panel('roster', 'Wanderers', '')}
    ${panel('journal', 'Journal', '')}
    ${panel('bounties', 'Bounties', '')}
    ${panel('duels', 'Duels', '')}
    ${panel('calls', 'Calls', '')}
    ${panel('pause', 'Paused', `
      <div class="pause-card">
        <div class="pause-rune">◈</div>
        <h3>The Aether waits.</h3>
        <p class="dim">Your journey is saved each time you leave a panel.</p>
        <button class="btn btn-gold" id="pause-resume">Return to the fight</button>
        <button class="btn btn-ghost" id="pause-quit">Leave to title</button>
      </div>`)}`;
}

// --------------------------------------------------------------------- go --
const app = new App();
window.__aetherforge = app;
app.boot().catch((err) => {
  console.error(err);
  document.body.innerHTML = `<div class="fatal"><h1>AetherForge failed to kindle.</h1><pre>${String(err?.stack || err)}</pre></div>`;
});
