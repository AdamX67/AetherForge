// ============================================================================
//  UI — the AetherForge shell: HUD, Aether chat, forge, roster & duels,
//  journal, calls for aid, and every modal. Plain DOM, no framework.
// ============================================================================
import { FORGE, BOSSES, AREAS, areaIndex, forgeCost, xpNext } from './config.js';

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n || 0).toLocaleString('en-US');

export class UI {
  constructor(app) {
    this.app = app;
    this.game = null;
    this.net = app.net;
    this.audio = app.audio;
    this.panel = null;
    this.chatOpen = localStorage.getItem('aeth.chat') !== 'closed';
    this.unread = 0;
    this.chronicle = [];
    this.calls = [];
    this.bounties = null;
    this.leader = null;
    this.leaderMetric = 'coins';
    this.leaderMe = null;
    this.rosterList = [];
    this.hudRaf = 0;
    this.callsTimer = null;
    this.binds();
    this.bindNet();
  }

  get me() { return this.net.user?.id; }
  get prof() { return this.net.profile || {}; }

  // ------------------------------------------------------------------ binds --
  attach(game) {
    this.game = game;
    this.renderChatShell();
    this.paintArea();
    cancelAnimationFrame(this.hudRaf);
    const loop = () => {
      this.refreshHud();
      this.hudRaf = requestAnimationFrame(loop);
    };
    loop();
  }

  binds() {
    $('#hud-forge')?.addEventListener('click', () => this.openPanel('forge'));
    $('#hud-roster')?.addEventListener('click', () => this.openPanel('roster'));
    $('#hud-journal')?.addEventListener('click', () => this.openPanel('journal'));
    $('#hud-bounties')?.addEventListener('click', () => this.openPanel('bounties'));
    $('#hud-duels')?.addEventListener('click', () => this.openPanel('duels'));
    $('#hud-calls')?.addEventListener('click', () => this.openPanel('calls'));
    $('#hud-help')?.addEventListener('click', () => this.game?.openHelpCall());
    $('#hud-settings')?.addEventListener('click', () => this.openSettings());
    $('#hud-auto')?.addEventListener('click', () => this.toggleAutoAttack());
    this.paintAuto();
    $('#hud-chat-toggle')?.addEventListener('click', () => this.toggleChat());
    $('#chat-form')?.addEventListener('submit', (e) => { e.preventDefault(); this.sendChat(); });
    document.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', () => this.closePanel()));
    document.addEventListener('keydown', (e) => {
      if (e.target.matches('input, textarea')) return;
      if (e.code === 'KeyC') { e.preventDefault(); this.toggleChat(); }
      if (e.code === 'KeyR' && !e.shiftKey) this.togglePanel('roster');
      if (e.code === 'KeyM') this.togglePanel('journal');
      if (e.code === 'KeyB') this.togglePanel('forge');
      if (e.code === 'KeyL') this.togglePanel('duels');
      if (e.code === 'KeyT') this.togglePanel('bounties');
      if (e.code === 'KeyQ') this.togglePanel('calls');
      // zoom out / in, and auto-attack, without opening the settings modal
      if (e.code === 'Minus' || e.code === 'NumpadSubtract') { e.preventDefault(); this.nudgeZoom(-0.15); }
      if (e.code === 'Equal' || e.code === 'NumpadAdd') { e.preventDefault(); this.nudgeZoom(0.15); }
      if (e.code === 'KeyZ') this.toggleAutoAttack();
      if (e.code === 'Escape') { this.closePanel(); this.closeModals(); }
    });
  }

  bindNet() {
    this.net.on('chat', (row) => this.pushChat(row));
    this.net.on('roster', (list) => this.paintRoster(list));
    this.net.on('help', ({ type, row }) => this.onHelpEvent(type, row));
    this.net.on('duel', ({ type, row }) => this.onDuelEvent(type, row));
    this.net.on('chronicle', (row) => this.pushChronicle(row));
  }

  initLive() {
    this.loadChat();
    this.loadChronicle();
    this.loadCalls();
    clearInterval(this.callsTimer);
    this.callsTimer = setInterval(() => this.loadCalls(), 12000);
    this.net.refreshRoster().then((l) => this.paintRoster(l)).catch(() => {});
  }

  teardown() {
    cancelAnimationFrame(this.hudRaf);
    clearInterval(this.callsTimer);
  }

  // -------------------------------------------------------------------- hud --
  refreshHud() {
    const g = this.game;
    if (!g) return;
    const p = g.player;
    const hpFrac = Math.max(0, p.hp / p.maxHp);
    const fill = $('#hud-hp-fill');
    if (fill) {
      fill.style.width = `${hpFrac * 100}%`;
      fill.classList.toggle('low', hpFrac <= 0.3);
    }
    const text = $('#hud-hp-text');
    if (text) text.textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;
    const xp = $('#hud-xp-fill');
    if (xp) xp.style.width = `${Math.min(100, (p.xp / xpNext(g.run.level)) * 100)}%`;
    const lvl = $('#hud-level');
    if (lvl) lvl.textContent = g.run.level;
    const coins = $('#hud-coins b');
    if (coins) coins.textContent = fmt(g.wallet.coins);
    const flasks = $('#hud-flasks');
    if (flasks && flasks.dataset.n !== String(p.maxFlasks) + p.flasks) {
      flasks.dataset.n = String(p.maxFlasks) + p.flasks;
      flasks.innerHTML = Array.from({ length: p.maxFlasks }, (_, i) =>
        `<span class="flask ${i < p.flasks ? 'full' : 'empty'}">⬡</span>`).join('');
    }
    const call = $('#hud-help');
    if (call) call.classList.toggle('active', !!(g.help && g.help.status !== 'closed'));
    const badge = $('#hud-calls .badge');
    if (badge) {
      const n = this.calls.filter((c) => c.user_id !== this.me && c.status === 'open').length;
      badge.textContent = n;
      badge.classList.toggle('show', n > 0);
    }
  }

  paintArea() {
    const g = this.game;
    if (!g?.area) return;
    const el = $('#hud-area');
    if (el) el.innerHTML = `<b>${esc(g.area.name)}</b><span>${esc(g.area.subtitle)}</span>`;
    this.audio.playMusic(g.area.music, { fade: 1.6 });
  }

  paintRoster(list) {
    this.rosterList = list || [];
    const others = this.rosterList.filter((r) => r.user_id !== this.me);
    const line = $('#hud-roster-line');
    if (line) {
      line.innerHTML = others.length
        ? others.slice(0, 5).map((r) => `<span class="wanderer-pill ${esc(r.status)}">${esc(r.callsign)}</span>`).join('')
        : '<span class="dim">No other wanderers abroad.</span>';
    }
    const online = $('#hud-online');
    if (online) online.textContent = `${this.rosterList.length} in the Aether`;
    const badge = $('#hud-roster .badge');
    if (badge) { badge.textContent = others.length; badge.classList.toggle('show', others.length > 0); }
    if (this.panel === 'roster') this.renderRoster();
  }

  refreshRoster() {
    return this.net.refreshRoster().then((l) => this.paintRoster(l)).catch(() => []);
  }

  // ------------------------------------------------------------------- chat --
  async loadChat() {
    try {
      this.chatLines = await this.net.chatHistory(38);
    } catch { this.chatLines = []; }
    this.renderChat();
  }

  renderChatShell() {
    $('#chat')?.classList.toggle('collapsed', !this.chatOpen);
    this.renderChat();
  }

  renderChat() {
    const body = $('#chat-log');
    if (!body) return;
    const lines = this.chatLines || [];
    body.innerHTML = lines.length ? lines.map((c) => {
      const mine = c.user_id === this.me;
      return `<div class="chat-line${mine ? ' mine' : ''}"><b>${esc(c.callsign)}</b><span>${esc(c.body)}</span></div>`;
    }).join('') : '<div class="chat-hint">The Aether is quiet. Say the first word.</div>';
    body.scrollTop = body.scrollHeight;
  }

  pushChat(row) {
    this.chatLines = this.chatLines || [];
    if (this.chatLines.some((c) => c.id === row.id)) return;
    this.chatLines.push(row);
    if (this.chatLines.length > 70) this.chatLines.shift();
    this.renderChat();
    if (!this.chatOpen) {
      this.unread += 1;
      const b = $('#hud-chat-toggle .badge');
      if (b) { b.textContent = this.unread; b.classList.add('show'); }
    }
  }

  toggleChat() {
    this.chatOpen = !this.chatOpen;
    localStorage.setItem('aeth.chat', this.chatOpen ? 'open' : 'closed');
    $('#chat')?.classList.toggle('collapsed', !this.chatOpen);
    if (this.chatOpen) {
      this.unread = 0;
      const b = $('#hud-chat-toggle .badge');
      if (b) b.classList.remove('show');
      $('#chat-input')?.focus();
    }
  }

  async sendChat() {
    const input = $('#chat-input');
    if (!input) return;
    const body = input.value.trim();
    if (!body) return;
    input.value = '';
    try {
      await this.net.chat(body);
    } catch (err) {
      this.toast(err.message, 'warn');
    }
  }

  // ------------------------------------------------------------------ calls --
  async loadCalls() {
    try {
      this.calls = await this.net.openCalls();
    } catch { this.calls = []; }
    if (this.panel === 'calls') this.renderCalls();
  }

  onHelpEvent(type, row) {
    this.loadCalls();
    const g = this.game;
    if (!g) return;
    if (row.user_id === this.me) {
      if (row.status === 'accepted' && row.helper_callsign) {
        g.help = { call: row, status: 'accepted', helper: row.helper_callsign };
        this.audio.play('help_arrive', { volume: 1 });
        this.toast(`<b>${esc(row.helper_callsign)}</b> answers your call — a hand reaches through the Aether.`, 'good');
        if (row.kind === 'downed' || g.player.down) this.showRescue(row);
      }
      if (row.status === 'resolved') {
        g.help = null;
        this.closeModals('rescue');
        if (g.player.down) {
          g.revive(true);
          this.audio.play('help_arrive', { volume: 1 });
          this.toast(`You rise — <b>${esc(row.helper_callsign || 'a wanderer')}</b> lent you their strength.`, 'good');
        }
      }
    } else if (row.helper_id === this.me && row.status === 'resolved') {
      this.toast(`<b>${esc(row.callsign)}</b> is safe. Your rescue is written in the chronicle.`, 'good');
    } else if (type === 'INSERT' && row.status === 'open' && row.user_id !== this.me) {
      if (row.kind === 'downed') {
        this.audio.play('call_help', { volume: 0.55 });
        this.toast(`<b>${esc(row.callsign)}</b> has fallen in ${esc(AREAS.find((a) => a.id === row.area)?.name || row.area)} — press <b>Q</b> to answer.`, 'cry');
      }
    }
  }

  showRescue(row) {
    const g = this.game;
    this.openModal('rescue', 'A Hand in the Dark', `
      <p class="rescue-helper"><span class="spark">✦</span> <b>${esc(row.helper_callsign || 'A wanderer')}</b> answers your call.</p>
      <p class="dim">They crossed the Aether to stand at your side. Accept their aid to rise.</p>
      <div class="modal-actions"><button class="btn btn-gold" id="rescue-accept">Accept their aid</button></div>`, () => {
      $('#rescue-accept')?.addEventListener('click', async () => {
        try {
          await this.net.closeHelp(row.id, 'resolved');
        } catch { /* already closed */ }
        this.closeModals('rescue');
        g.help = null;
        g.revive(true);
        this.audio.play('help_arrive', { volume: 1 });
        this.toast('You rise. The Aether keeps its own.', 'good');
      });
    });
  }

  async claimCall(id) {
    try {
      const row = await this.net.claimHelp(id);
      this.closePanel();
      this.audio.play('help_arrive', { volume: 0.9 });
      this.toast(`You answer <b>${esc(row.callsign)}</b>'s call. Their reward is yours when they rise.`, 'good');
      this.net.bountyProgress('help', 1);
      this.loadCalls();
      if (row.kind === 'downed') {
        setTimeout(async () => {
          try {
            await this.net.closeHelp(row.id, 'resolved');
            if (this.game.player.down) this.game.revive(true);
            this.toast(`You pulled <b>${esc(row.callsign)}</b> back from the dark.`, 'good');
          } catch { /* resolved elsewhere */ }
        }, 5500);
      }
    } catch (err) {
      this.toast(err.message, 'warn');
    }
  }

  // ------------------------------------------------------------------ duels --
  async loadDuels() {
    try { this.duels = await this.net.myDuels(); } catch { this.duels = []; }
    if (this.panel === 'duels') this.renderDuels();
  }

  onDuelEvent(type, row) {
    this.loadDuels();
    const me = this.me;
    if (row.opponent_id === me && row.status === 'pending' && type === 'INSERT') this.showDuelInvite(row);
    if (row.status === 'accepted' && (row.challenger_id === me || row.opponent_id === me) && type === 'UPDATE') {
      this.showDuelRoll(row);
    }
    if (row.status === 'resolved' && (row.challenger_id === me || row.opponent_id === me) && type !== 'INSERT') {
      this._resolved = this._resolved || new Set();
      if (!this._resolved.has(row.id)) {
        this._resolved.add(row.id);
        this.showDuelResult(row);
      }
    }
  }

  showDuelInvite(row) {
    this.audio.play('call_help', { volume: 0.7 });
    this.openModal('duel-invite', 'A Challenge Arrives', `
      <p><b>${esc(row.challenger_callsign)}</b> challenges you to an Aether Duel.</p>
      <p class="dim">Stakes: <b>${row.stake || 0} ◈</b>. Both wanderers roll — the higher strike prevails.</p>
      <div class="modal-actions">
        <button class="btn btn-ghost" id="duel-decline">Decline</button>
        <button class="btn btn-gold" id="duel-accept">Accept the Duel</button>
      </div>`, () => {
      $('#duel-decline')?.addEventListener('click', async () => {
        await this.net.respondDuel(row.id, 'decline').catch(() => {});
        this.closeModals('duel-invite');
      });
      $('#duel-accept')?.addEventListener('click', async () => {
        try {
          await this.net.respondDuel(row.id, 'accept');
          this.closeModals('duel-invite');
        } catch (err) { this.toast(err.message, 'warn'); }
      });
    });
  }

  showDuelRoll(row) {
    const other = row.challenger_id === this.me ? row.opponent_callsign : row.challenger_callsign;
    if ($('#duel-roll') && this._duelRollOpen) return;
    this._duelRollOpen = true;
    this.openModal('duel-roll', 'Aether Duel', `
      <p>You face <b>${esc(other)}</b>. Roll higher than fate to win ${row.stake || 0}◈.</p>
      <div class="duel-roll" id="duel-result-die">?</div>
      <div class="modal-actions"><button class="btn btn-gold" id="duel-go">Roll the Aether</button></div>`, () => {
      $('#duel-go')?.addEventListener('click', (e) => {
        e.target.disabled = true;
        const die = $('#duel-result-die');
        const roll = Math.floor(Math.random() * 100) + 1;
        let n = 0;
        const iv = setInterval(() => {
          die.textContent = String(Math.floor(Math.random() * 100) + 1);
          if (++n > 10) {
            clearInterval(iv);
            die.textContent = String(roll);
            this.net.rollDuel(row.id, roll).catch((err) => this.toast(err.message, 'warn'));
            setTimeout(() => { this._duelRollOpen = false; this.closeModals('duel-roll'); }, 900);
          }
        }, 70);
      });
      setTimeout(() => { window.__activeDuel = row.id; }, 0);
    });
  }

  showDuelResult(row) {
    const won = row.winner_id === this.me;
    const other = row.challenger_id === this.me ? row.opponent_callsign : row.challenger_callsign;
    const mine = row.challenger_id === this.me ? row.challenger_roll : row.opponent_roll;
    const theirs = row.challenger_id === this.me ? row.opponent_roll : row.challenger_roll;
    const g = this.game;
    if (g && won) g.gainCoins(row.stake || 0, g.player.x, g.player.y - 36, 'duel');
    this.openModal('duel-result', won ? 'Victory in the Aether' : 'The Duel Slips Away', `
      <p class="duel-vs">${esc(this.prof.callsign || 'You')} <b>${mine ?? '—'}</b> <span class="dim">vs</span> <b>${theirs ?? '—'}</b> ${esc(other)}</p>
      <p>${won ? `<b>You win ${row.stake || 0} ◈</b> and the chronicle remembers your name.` : `<b>${esc(other)}</b> takes the win this time.`}</p>
      <div class="modal-actions"><button class="btn btn-gold" id="duel-ok">Return</button></div>`, () => {
      $('#duel-ok')?.addEventListener('click', () => this.closeModals('duel-result'));
    });
  }

  challengePlayer(user) {
    const g = this.game;
    const stake = Math.min(g.wallet.coins, 50);
    this.net.challenge(user, stake).then(() => {
      this.toast(`Challenge sent to <b>${esc(user.callsign)}</b> — ${stake}◈ at stake.`, 'good');
      this.audio.play('teleport', { volume: 0.6 });
    }).catch((err) => this.toast(err.message, 'warn'));
  }

  // ------------------------------------------------------------------ panels --
  togglePanel(name) {
    if (this.panel === name) this.closePanel();
    else this.openPanel(name);
  }

  openPanel(name) {
    this.closePanel();
    this.panel = name;
    const el = $(`#panel-${name}`);
    if (!el) return;
    el.classList.add('show');
    this.game?.setPaused(true);
    this.audio.duck(true);
    if (name === 'forge') this.renderForge();
    if (name === 'roster') this.renderRoster();
    if (name === 'journal') this.renderJournal();
    if (name === 'duels') { this.renderDuels(); this.loadDuels(); }
    if (name === 'calls') { this.renderCalls(); this.loadCalls(); }
    if (name === 'bounties') { this.renderBounties(); this.loadBounties(); }
  }

  closePanel() {
    document.querySelectorAll('.panel-backdrop.show, .panel.show').forEach((el) => el.classList.remove('show'));
    this.panel = null;
    this.game?.setPaused(false);
    this.audio.duck(false);
  }

  // ------------------------------------------------------------------- forge --
  renderForge() {
    const g = this.game;
    if (!g) return;
    const forge = g.run.forge;
    const coins = g.wallet.coins;
    const tier = (key, label, desc, cost, maxed, level, max) => `
      <div class="forge-row ${maxed ? 'maxed' : coins < cost ? 'poor' : ''}">
        <div class="fr-main">
          <div class="fr-label">${label} <span class="fr-lvl">${level}/${max}</span></div>
          <div class="fr-desc">${desc}</div>
        </div>
        <div class="fr-pips">${Array.from({ length: max }, (_, i) => `<i class="${i < level ? 'on' : ''}"></i>`).join('')}</div>
        <button class="btn btn-sm ${maxed ? '' : 'btn-gold'}" data-forge="${key}" ${maxed || coins < cost ? 'disabled' : ''}>
          ${maxed ? 'Max' : `${fmt(cost)} ◈`}
        </button>
      </div>`;
    const rows = [
      tier('weapon', 'Tempering', `+${FORGE.weapon.dmgPerLevel} blade damage per rank · now ${g.player.dmg}`,
        forgeCost(FORGE.weapon.baseCost, FORGE.weapon.growth, forge.weapon), forge.weapon >= FORGE.weapon.max, forge.weapon, FORGE.weapon.max),
      tier('crit', 'Ember Rune', `+${Math.round(FORGE.crit.per * 100)}% critical chance · now ${Math.round(g.player.crit * 100)}%`,
        forgeCost(FORGE.crit.baseCost, FORGE.crit.growth, forge.crit), forge.crit >= FORGE.crit.max, forge.crit, FORGE.crit.max),
      tier('swift', 'Gale Rune', `+${Math.round(FORGE.swift.per * 100)}% stride`,
        forgeCost(FORGE.swift.baseCost, FORGE.swift.growth, forge.swift), forge.swift >= FORGE.swift.max, forge.swift, FORGE.swift.max),
      tier('vital', 'Vital Rune', `+${FORGE.vital.per} max life per rank`,
        forgeCost(FORGE.vital.baseCost, FORGE.vital.growth, forge.vital), forge.vital >= FORGE.vital.max, forge.vital, FORGE.vital.max),
      tier('flask', 'Flask Binding', '+1 healing flask charge',
        forgeCost(FORGE.flask.baseCost, FORGE.flask.growth, forge.flask - 1), forge.flask - 1 >= FORGE.flask.max, forge.flask - 1, FORGE.flask.max),
    ].join('');
    const aspects = FORGE.aspects.map((a) => {
      const owned = (forge.aspects || []).includes(a.id);
      return `<div class="aspect ${owned ? 'owned' : ''}">
        <div class="aspect-glyph" style="--c:${a.color}">✦</div>
        <div class="aspect-body"><b>${a.name}</b><span>${a.desc}</span></div>
        <button class="btn btn-sm ${owned ? '' : 'btn-gold'}" data-aspect-buy="${a.id}" ${owned || coins < a.cost ? 'disabled' : ''}>
          ${owned ? 'Forged' : `${fmt(a.cost)} ◈`}
        </button>
      </div>`;
    }).join('');
    $('#forge-body').innerHTML = `
      <div class="forge-head">
        <div class="forge-balance"><span class="coin-ico">◈</span>${fmt(coins)} <span class="dim">AetherCoins</span></div>
        <div class="forge-note">The fire remembers every blade it has tempered.</div>
      </div>
      <div class="forge-grid">${rows}</div>
      <h4 class="panel-sub">Aspects — the last one bound sings loudest</h4>
      <div class="aspects">${aspects}</div>`;
    $('#forge-body').querySelectorAll('[data-forge]').forEach((btn) =>
      btn.addEventListener('click', () => this.buyForge(btn.dataset.forge)));
    $('#forge-body').querySelectorAll('[data-aspect-buy]').forEach((btn) =>
      btn.addEventListener('click', () => this.buyAspect(btn.dataset.aspectBuy)));
  }

  buyForge(key) {
    const g = this.game;
    const forge = g.run.forge;
    const spec = FORGE[key];
    const lvl = key === 'flask' ? forge.flask - 1 : forge[key];
    const cost = forgeCost(spec.baseCost, spec.growth, lvl);
    if (lvl >= spec.max) return;
    if (g.wallet.coins < cost) { this.toast('Not enough AetherCoins — hunt a little more.', 'warn'); return; }
    g.wallet.coins -= cost;
    forge[key] = key === 'flask' ? forge.flask + 1 : forge[key] + 1;
    g.applyBuild();
    this.app.saveWallet();
    this.app.saveRun();
    this.audio.play('forge', { volume: 1 });
    this.toast(`Forged — ${spec.label}.`, 'good');
    g.net.chronicleAdd('forge', `tempered their ${spec.label.toLowerCase()}`, g.area.id).catch(() => {});
    g.net.bountyProgress('forge', 1);
    this.renderForge();
  }

  buyAspect(id) {
    const g = this.game;
    const a = FORGE.aspects.find((x) => x.id === id);
    const owned = g.run.forge.aspects || [];
    if (!a || owned.includes(id)) return;
    if (g.wallet.coins < a.cost) { this.toast('Not enough AetherCoins.', 'warn'); return; }
    g.wallet.coins -= a.cost;
    g.run.forge.aspects = [...owned, id];
    g.applyBuild();
    this.app.saveWallet();
    this.app.saveRun();
    this.audio.play('forge', { volume: 1 });
    this.toast(`${a.name} binds itself to your blade.`, 'good');
    this.renderForge();
  }

  // ------------------------------------------------------------------ roster --
  renderRoster() {
    const others = this.rosterList.filter((r) => r.user_id !== this.me);
    const cards = others.map((r) => {
      const area = AREAS.find((a) => a.id === r.area);
      const status = r.status === 'boss' ? 'in a boss fight' : r.status === 'downed' ? 'fallen — needs aid' : r.status === 'helping' ? 'answering a call' : 'wandering';
      return `<div class="roster-card">
        <div class="rc-top"><b>${esc(r.callsign)}</b><span class="rc-lvl">Lv ${r.level}</span></div>
        <div class="rc-meta">${esc(area?.name || r.area)} · ${status}</div>
        <div class="rc-bar"><i style="width:${Math.max(0, Math.min(100, (r.hp / Math.max(1, r.max_hp)) * 100))}%"></i></div>
        <div class="rc-actions"><button class="btn btn-sm" data-duel="${esc(r.user_id)}" data-name="${esc(r.callsign)}">⚔ Duel</button></div>
      </div>`;
    }).join('') || '<div class="empty">Only you, so far. The next wanderer is one refresh away.</div>';
    $('#roster-body').innerHTML = `
      <div class="panel-head"><h3>Wanderers in the Aether</h3><span class="dim">${others.length} abroad</span></div>
      <div class="roster-list">${cards}</div>`;
    $('#roster-body').querySelectorAll('[data-duel]').forEach((btn) =>
      btn.addEventListener('click', () => this.challengePlayer({ user_id: btn.dataset.duel, callsign: btn.dataset.name })));
  }

  renderDuels() {
    const rows = this.duels || [];
    $('#duels-body').innerHTML = `
      <div class="panel-head"><h3>Aether Duels</h3></div>
      <p class="dim small">Duels settle by fate: both wanderers roll, the higher roll takes the stake.</p>
      ${rows.map((r) => {
        const other = r.challenger_id === this.me ? r.opponent_callsign : r.challenger_callsign;
        const dir = r.challenger_id === this.me ? 'You challenged' : `${esc(r.challenger_callsign)} challenged you`;
        const state = r.status === 'resolved'
          ? `<b class="${r.winner_id === this.me ? 'good' : 'bad'}">${r.winner_id === this.me ? 'Won' : 'Lost'}</b> ${r.challenger_roll}–${r.opponent_roll}`
          : `<span class="dim">${esc(r.status)}</span>`;
        return `<div class="duel-row"><span>${dir} → <b>${esc(other)}</b></span><span>${r.stake || 0}◈</span><span>${state}</span></div>`;
      }).join('') || '<div class="empty">No duels yet. Challenge a wanderer from the roster.</div>'}`;
  }

  // --------------------------------------------------------------- bounties --
  async loadBounties() {
    if (!this.me) { this.bounties = []; this.leader = null; this.renderBounties(); return; }
    try {
      const [rows, board, me] = await Promise.all([
        this.net.bounties(),
        this.net.leaderboard(this.leaderMetric, 12),
        this.net.myRank(this.leaderMetric),
      ]);
      this.bounties = rows;
      this.leader = board;
      this.leaderMe = me;
    } catch {
      this.bounties = null;
    }
    if (this.panel === 'bounties') this.renderBounties();
  }

  renderBounties() {
    const body = $('#bounties-body');
    if (!body) return;
    const METRICS = [
      ['coins', '◈ AetherCoins'], ['bosses', '☠ Bosses'], ['monsters', '⚔ Monsters'],
      ['duels', '❖ Duels'], ['level', '✦ Level'],
    ];
    const bountyCard = (b) => {
      const pct = Math.min(100, Math.round((b.progress / Math.max(1, b.target)) * 100));
      const done = b.progress >= b.target;
      return `<div class="bounty ${b.claimed ? 'claimed' : done ? 'done' : ''}">
        <div class="bt-main">
          <div class="bt-title">${esc(b.title)}</div>
          <div class="bt-detail">${esc(b.detail)}</div>
        </div>
        <div class="bt-bar"><i style="width:${pct}%"></i><span>${b.progress}/${b.target}</span></div>
        <div class="bt-reward">+${b.reward}◈</div>
        <button class="btn btn-sm ${done && !b.claimed ? 'btn-gold' : ''}" data-claim-bounty="${b.id}"
          ${!done || b.claimed ? 'disabled' : ''}>${b.claimed ? 'Claimed' : done ? 'Claim' : 'In progress'}</button>
      </div>`;
    };

    let bountyHtml;
    if (!this.me) bountyHtml = '<div class="empty">Enroll a callsign to take up the day\'s bounties.</div>';
    else if (this.bounties === null) bountyHtml = '<div class="empty">The bounty board is out of reach — the Aether will retry.</div>';
    else if (!this.bounties.length) bountyHtml = '<div class="empty">No bounties posted. Dawn brings new work.</div>';
    else bountyHtml = this.bounties.map(bountyCard).join('');

    const tabs = METRICS.map(([k, label]) =>
      `<button class="lb-tab ${this.leaderMetric === k ? 'on' : ''}" data-lb="${k}">${label}</button>`).join('');

    let boardHtml;
    if (this.leader === null) boardHtml = '<div class="empty">The leaderboard is out of reach.</div>';
    else if (!this.leader.length) boardHtml = '<div class="empty">No wanderers ranked yet. Be the first name in the ledger.</div>';
    else boardHtml = this.leader.map((r) => `
      <div class="lb-row ${r.is_me ? 'me' : ''}">
        <span class="lb-rank">${r.rank}</span>
        <span class="lb-name">${esc(r.callsign)}${r.title ? ` <em>${esc(r.title)}</em>` : ''}</span>
        <span class="lb-lvl">Lv ${r.level}</span>
        <span class="lb-val">${fmt(r.value)}</span>
      </div>`).join('');

    const meLine = this.leaderMe?.rank
      ? `<div class="lb-me">Your standing: <b>#${this.leaderMe.rank}</b> of ${this.leaderMe.total} · ${fmt(this.leaderMe.value)}</div>`
      : '';

    body.innerHTML = `
      <div class="panel-head"><h3>Bounties of the Day</h3>
        <span class="dim">${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · resets at dawn (UTC)</span></div>
      <p class="dim small">Posted by the Aether itself. Rewards are paid in AetherCoins the moment you claim.</p>
      <div class="bounties">${bountyHtml}</div>
      <h4 class="panel-sub">The Ledger — wanderers ranked</h4>
      <div class="lb-tabs">${tabs}</div>
      ${meLine}
      <div class="lb-list">${boardHtml}</div>`;

    body.querySelectorAll('[data-claim-bounty]').forEach((btn) =>
      btn.addEventListener('click', () => this.claimBounty(btn.dataset.claimBounty)));
    body.querySelectorAll('[data-lb]').forEach((btn) =>
      btn.addEventListener('click', () => { this.leaderMetric = btn.dataset.lb; this.loadBounties(); }));
  }

  async claimBounty(id) {
    const g = this.game;
    try {
      const res = await this.net.claimBounty(id);
      this.audio.play('forge', { volume: 0.9 });
      this.toast(`Bounty claimed — <b>${esc(res?.title || 'The Aether nods')}</b>. +${res?.reward ?? 0}◈`, 'good');
      if (g) {
        g.wallet.coins += res?.reward ?? 0;
        this.app.saveWallet();
      }
      await this.loadBounties();
    } catch (err) {
      this.toast(err.message, 'warn');
    }
  }

  // ----------------------------------------------------------------- journal --
  async loadChronicle() {
    try { this.chronicle = await this.net.chronicle(18); } catch { this.chronicle = []; }
    if (this.panel === 'journal') this.renderJournal();
  }

  pushChronicle(row) {
    this.chronicle = [row, ...(this.chronicle || [])].slice(0, 24);
    if (this.panel === 'journal') this.renderJournal();
  }

  renderJournal() {
    const g = this.game;
    const kills = g.run.bossKills || {};
    const areas = AREAS.map((a, i) => {
      const unlocked = g.isUnlocked(i);
      const killed = !!kills[a.boss];
      const idx = areaIndex(a.id);
      return `<div class="map-row ${unlocked ? 'open' : 'sealed'} ${g.area.id === a.id ? 'here' : ''}">
        <div class="mr-name"><span class="mr-idx">${idx + 1}</span>${esc(a.name)} <span class="mr-sub">${esc(a.subtitle)}</span></div>
        <div class="mr-state">${killed ? '<i class="st win">guardian felled</i>' : unlocked ? `<span class="dim">guardian: ${esc(BOSSES[a.boss].name)}</span>` : '<i class="st sealed">sealed</i>'}</div>
        <div class="mr-actions">${unlocked && g.area.id !== a.id ? `<button class="btn btn-sm" data-travel="${a.id}">Travel</button>` : ''}</div>
      </div>`;
    }).join('');
    const chron = (this.chronicle || []).map((c) => `<div class="chron-line">
        <i class="k-${esc(c.kind)}">${esc(c.kind)}</i>
        <b>${esc(c.actor)}</b> <span>${esc(c.detail)}</span>
        ${c.coins ? `<span class="dim">+${c.coins}◈</span>` : ''}
      </div>`).join('') || '<div class="empty">The chronicle is quiet.</div>';
    $('#journal-body').innerHTML = `
      <div class="panel-head"><h3>The Road Through the Aether</h3></div>
      <div class="map-list">${areas}</div>
      <h4 class="panel-sub">Chronicle of Wanderers</h4>
      <div class="chronicle">${chron}</div>`;
    $('#journal-body').querySelectorAll('[data-travel]').forEach((btn) =>
      btn.addEventListener('click', () => {
        if (g.enterArea(btn.dataset.travel)) {
          this.closePanel();
          this.paintArea();
          this.audio.play('teleport', { volume: 0.8 });
        }
      }));
    this.loadChronicle();
  }

  // ------------------------------------------------------------------- calls --
  renderCalls() {
    this.loadCalls();
    const others = (this.calls || []).filter((c) => c.user_id !== this.me && c.status === 'open');
    $('#calls-body').innerHTML = `
      <div class="panel-head"><h3>Calls in the Aether</h3></div>
      <p class="dim small">Answer a fallen wanderer or aid a boss attempt. Rewards are paid on completion — the chronicle remembers.</p>
      ${others.map((c) => `
        <div class="call-row">
          <div class="call-main">
            <b>${esc(c.callsign)}</b>
            <span class="dim">${esc(AREAS.find((a) => a.id === c.area)?.name || c.area)} · ${c.kind === 'downed' ? 'fallen' : 'needs aid'}</span>
            <div class="call-note">${esc(c.note || 'A wanderer calls into the dark.')}</div>
          </div>
          <div class="call-reward">+${c.reward}◈</div>
          <button class="btn btn-sm btn-gold" data-claim="${c.id}">${c.kind === 'downed' ? 'Rescue' : 'Aid'}</button>
        </div>`).join('') || '<div class="empty">No open calls. Stay sharp — the Aether changes quickly.</div>'}`;
    $('#calls-body').querySelectorAll('[data-claim]').forEach((btn) =>
      btn.addEventListener('click', () => this.claimCall(btn.dataset.claim)));
  }

  // ------------------------------------------------------------ help calls --
  openHelpModal() {
    const g = this.game;
    const area = g.area;
    this.openModal('help-call', 'Call for Aid', `
      <p>Send a cry into the Aether. Any wanderer may answer — and their rescue will be remembered.</p>
      <div class="help-opts">
        <label class="help-opt sel"><input type="radio" name="helpkind" value="assist" checked>
          <span><b>Call for assistance</b><em>Ask a wanderer to aid the guardian fight or the wilds here.</em></span></label>
        <label class="help-opt"><input type="radio" name="helpkind" value="emergency">
          <span><b>Emergency rescue</b><em>You are in danger — a rescuer may pull you back from the brink.</em></span></label>
      </div>
      <label class="help-note">A note for your rescuer (optional)
        <input id="help-note" maxlength="140" placeholder="The guardian is almost down…">
      </label>
      <div class="modal-actions">
        <button class="btn btn-ghost" id="help-cancel">Not yet</button>
        <button class="btn btn-gold" id="help-send">Send the Call</button>
      </div>`, () => {
      document.querySelectorAll('#modal-help-call .help-opt').forEach((el) => el.addEventListener('click', () => {
        document.querySelectorAll('#modal-help-call .help-opt').forEach((x) => x.classList.remove('sel'));
        el.classList.add('sel');
      }));
      $('#help-cancel')?.addEventListener('click', () => this.closeModals('help-call'));
      $('#help-send')?.addEventListener('click', async () => {
        const kind = document.querySelector('input[name=helpkind]:checked').value === 'emergency' ? 'downed' : 'assist';
        const note = $('#help-note')?.value.trim();
        this.closeModals('help-call');
        if (kind === 'downed' && !g.player.down) {
          // a rescue only means something if you are actually down
          g.player.hp = Math.max(1, Math.ceil(g.player.hp * 0.35));
        }
        this.audio.play('call_help', { volume: 0.85 });
        try {
          const row = await this.net.callForHelp({
            area: area.id, kind, note,
            monster: kind === 'assist' && !g.bossCleared ? { slug: area.boss, name: BOSSES[area.boss].name } : null,
            reward: kind === 'downed' ? 80 : 40 + area.level * 12,
          });
          g.help = { call: row, status: 'open' };
          g.toast('Your call echoes through the Aether. Hold on.', 'info');
          this.toast('Open calls appear in <b>Calls</b> for every wanderer abroad.', 'tip');
        } catch (err) {
          this.toast(err.message, 'warn');
        }
      });
    });
  }

  // ------------------------------------------------------------------ view --
  nudgeZoom(delta) {
    const z = (this.game?.zoom || 1) + delta;
    this.app.applySettings({ zoom: z });
    const live = document.getElementById('set-zoom');
    if (live) {
      live.value = this.game.zoom;
      const lbl = document.getElementById('set-zoom-val');
      if (lbl) lbl.textContent = `${Math.round(this.game.zoom * 100)}%`;
    }
    this.toast(`Zoom ${Math.round(this.game.zoom * 100)}%`, 'info');
  }

  toggleAutoAttack() {
    const on = !this.game?.settings.autoAttack;
    this.app.applySettings({ autoAttack: on });
    const box = document.getElementById('set-auto');
    if (box) box.checked = on;
    this.paintAuto();
    this.toast(on ? 'Auto-attack on — the blade swings itself.' : 'Auto-attack off.', 'info');
  }

  // The HUD button doubles as an indicator, so the mode is readable mid-fight.
  paintAuto() {
    const btn = document.getElementById('hud-auto');
    if (!btn) return;
    const on = this.game?.settings.autoAttack === true;
    btn.classList.toggle('active', on);
    btn.title = on ? 'Auto-attack ON (Z)' : 'Auto-attack OFF (Z)';
  }

  // ---------------------------------------------------------------- settings --
  openSettings() {
    const s = this.audio.settings;
    this.openModal('settings', 'Settings', `
      <label class="slider-row"><span>Music</span><input id="set-music" type="range" min="0" max="1" step="0.05" value="${s.music}"></label>
      <label class="slider-row"><span>Effects</span><input id="set-sfx" type="range" min="0" max="1" step="0.05" value="${s.sfx}"></label>
      <label class="slider-row"><span>Zoom <b id="set-zoom-val">${Math.round((this.game?.zoom || 1) * 100)}%</b></span><input id="set-zoom" type="range" min="0.5" max="2.4" step="0.05" value="${this.game?.zoom || 1}"></label>
      <label class="check-row"><input id="set-auto" type="checkbox" ${this.game?.settings.autoAttack ? 'checked' : ''}><span>Auto-attack (strike anything in reach)</span></label>
      <label class="check-row"><input id="set-tips" type="checkbox" ${this.game?.settings.showTips !== false ? 'checked' : ''}><span>Show travelling tips</span></label>
      <p class="dim small">Callsign <b>${esc(this.prof.callsign || '—')}</b> · this device keeps your key safe.</p>
      <div class="modal-actions"><button class="btn btn-ghost" id="set-logout">Sign out of this device</button></div>`, () => {
      $('#set-music')?.addEventListener('input', (e) => this.audio.setMusicVolume(+e.target.value));
      $('#set-sfx')?.addEventListener('input', (e) => this.audio.setSfxVolume(+e.target.value));
      $('#set-zoom')?.addEventListener('input', (e) => {
        this.app.applySettings({ zoom: +e.target.value });
        document.getElementById('set-zoom-val').textContent = `${Math.round(+e.target.value * 100)}%`;
      });
      $('#set-auto')?.addEventListener('change', (e) => {
        this.app.applySettings({ autoAttack: e.target.checked });
        this.toast(e.target.checked ? 'Auto-attack on — the blade swings itself.' : 'Auto-attack off.', 'info');
      });
      $('#set-tips')?.addEventListener('change', (e) => {
        this.app.applySettings({ showTips: e.target.checked });
      });
      $('#set-logout')?.addEventListener('click', () => this.app.signOut());
    });
  }

  // ------------------------------------------------------------------- modal --
  openModal(id, title, html, onMount) {
    this.closeModals(id);
    const wrap = document.createElement('div');
    wrap.id = `modal-${id}`;
    wrap.className = 'modal-backdrop show';
    wrap.innerHTML = `<div class="modal"><h3>${title}</h3>${html}</div>`;
    document.body.appendChild(wrap);
    this.game?.setPaused(true);
    onMount?.();
    return wrap;
  }

  closeModals(only) {
    if (only) {
      document.querySelectorAll(`#modal-${only}`).forEach((n) => n.remove());
    } else {
      document.querySelectorAll('.modal-backdrop').forEach((n) => n.remove());
      this._duelRollOpen = false;
    }
    if (!document.querySelector('.modal-backdrop') && !this.panel) {
      this.game?.setPaused(false);
    }
  }

  toast(html, kind = 'info') {
    const host = $('#toasts');
    if (!host) return;
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.innerHTML = html;
    host.appendChild(el);
    while (host.children.length > 5) host.firstChild.remove();
    setTimeout(() => el.classList.add('out'), 3400);
    setTimeout(() => el.remove(), 3900);
    if (kind === 'cry') this.audio.play('call_help', { volume: 0.45 });
  }
}
