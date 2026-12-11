// ============================================================================
//  Hub — title screen, enrollment (callsign + look), and the way back in.
// ============================================================================
import { net } from './supabase.js';
import { loadRun, saveRun, freshRun } from './store.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class Hub {
  constructor(app) {
    this.app = app;
    this.net = app.net;
    this.mode = 'restore';
    this.callsign = '';
    this.appearance = randomLook();
  }

  mount() {
    const root = $('#hub');
    root.classList.add('show');
    root.innerHTML = this.template();
    this.bind(root);
    this.boot();
  }

  unmount() {
    const root = $('#hub');
    root.classList.remove('show');
    root.innerHTML = '';
  }

  template() {
    return `
    <div class="hub-bg">
      <div class="hub-veil"></div>
      <canvas id="hub-canvas"></canvas>
    </div>
    <div class="hub-content">
      <header class="brand">
        <div class="brand-mark">
          <span class="brand-rune">⬥</span>
          <h1>AETHER<span>FORGE</span></h1>
        </div>
        <p class="brand-tag">Forge a legend in a shared, living Aether.</p>
        <div class="brand-line"></div>
      </header>

      <section class="hub-card" id="hub-card">
        <div class="hub-loading" id="hub-loading">
          <div class="rune-spin">◈</div>
          <p>Listening for the Aether…</p>
        </div>

        <form class="hub-form" id="hub-enroll" style="display:none" autocomplete="off">
          <h2 id="hub-title">Name your wanderer</h2>
          <p class="hub-sub" id="hub-sub">Your callsign is seen by every wanderer. Choose it with care.</p>
          <label class="field">
            <span>Callsign</span>
            <input id="hub-callsign" maxlength="16" minlength="2" placeholder="e.g. Vaelrun" required spellcheck="false">
            <em class="hint">2–16 characters · letters, numbers, space, - or '</em>
          </label>
          <label class="field">
            <span>Wayfarer's look</span>
            <div class="look-picker" id="look-picker">
              ${LOOKS.map((l, i) => `<button type="button" class="look-dot ${i === 0 ? 'sel' : ''}" data-look="${i}" style="--a:${l.armor};--b:${l.cape};--c:${l.trim}"></button>`).join('')}
            </div>
          </label>
          <p class="hub-error" id="hub-error"></p>
          <button class="btn btn-gold btn-lg" type="submit" id="hub-submit">Enter the Aether</button>
          <p class="hub-note">Your account is created silently on this device. Your callsign, AetherCoins, and chronicle are kept in the cloud.</p>
        </form>

        <div class="hub-return" id="hub-return" style="display:none">
          <p class="dim">A familiar wanderer wakes nearby…</p>
          <button class="btn btn-gold" id="hub-continue">Continue the journey</button>
        </div>
      </section>

      <section class="hub-news" id="hub-news">
        <div class="news-title">The world stirs</div>
        <div class="news-live" id="news-live">Gathering news of other wanderers…</div>
      </section>

      <footer class="hub-foot">
        <span>Press <b>WASD</b> to move · <b>Click/J</b> to strike · <b>Shift</b> to dash · <b>H</b> to call for help</span>
        <span class="dim">AetherForge · a shared-world Vite RPG · music forged in code</span>
      </footer>
    </div>`;
  }

  bind(root) {
    root.querySelector('#look-picker')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-look]');
      if (!btn) return;
      root.querySelectorAll('.look-dot').forEach((d) => d.classList.remove('sel'));
      btn.classList.add('sel');
      this.appearance = LOOKS[+btn.dataset.look];
    });
    root.querySelector('#hub-enroll')?.addEventListener('submit', (e) => {
      e.preventDefault();
      this.enroll();
    });
    root.querySelector('#hub-continue')?.addEventListener('click', () => this.app.enterGame());
  }

  async boot() {
    const news = $('#news-live');
    try {
      const session = await this.net.restore();
      this.net.startWorld();
      const list = await this.net.worldList().catch(() => []);
      const chronicle = await this.net.chronicle(4).catch(() => []);
      if (news) {
        const lines = [];
        if (list.length) lines.push(`<b>${list.length}</b> wanderer${list.length > 1 ? 's' : ''} abroad right now`);
        for (const c of chronicle.slice(0, 3)) lines.push(esc(c.actor) + ' ' + esc(c.detail));
        news.innerHTML = lines.join('<br>') || 'The Aether sleeps. Be the first to break the silence.';
      }
      if (session) {
        const prof = await this.net.refreshProfile().catch(() => null);
        if (!document.body.classList.contains('in-game') && prof) {
          $('#hub-loading').style.display = 'none';
          $('#hub-return').style.display = 'block';
          $('#hub-title').textContent = `Welcome back, ${prof.callsign}`;
          $('.hub-return .dim').textContent = `Lv ${prof.level} · ${prof.coins_earned.toLocaleString()}◈ earned · ${prof.boss_kills} guardians felled`;
          $('#hub-continue').textContent = 'Continue the journey';
          this.ready = true;
          return;
        }
        // session exists but no callsign yet — let them enroll
        this.showEnroll('Name your wanderer', 'Your account is ready. Bind a callsign to walk the Aether.');
        return;
      }
      this.showEnroll('Name your wanderer', 'Your callsign is seen by every wanderer. Choose it with care.');
    } catch (err) {
      console.warn(err);
      if (news) news.innerHTML = '<span class="warn">The Aether is unreachable — adventure offline.</span>';
      this.app.offline = true;
      const local = localStorage.getItem('aeth.local.name');
      if (local && !document.body.classList.contains('in-game')) {
        $('#hub-loading').style.display = 'none';
        $('#hub-return').style.display = 'block';
        $('#hub-title').textContent = `Welcome back, ${local}`;
        $('.hub-return .dim').textContent = 'Offline — your save walks beside you.';
        this.ready = true;
      } else {
        this.showEnroll('Name your wanderer', 'The Aether is quiet — you can still forge a legend offline.');
      }
    }
  }

  showEnroll(title, sub) {
    const loading = $('#hub-loading');
    if (!loading) return; // hub already left the screen
    loading.style.display = 'none';
    const ret = $('#hub-return');
    if (ret) ret.style.display = 'none';
    const form = $('#hub-enroll');
    if (form) form.style.display = 'block';
    if (title && $('#hub-title')) $('#hub-title').textContent = title;
    if (sub && $('#hub-sub')) $('#hub-sub').textContent = sub;
  }

  async enroll() {
    const input = $('#hub-callsign');
    const errEl = $('#hub-error');
    const btn = $('#hub-submit');
    const name = input.value.trim();
    errEl.textContent = '';
    if (name.length < 2) { errEl.textContent = 'A callsign needs at least two characters.'; return; }
    if (name.length > 16) { errEl.textContent = 'Keep it to sixteen characters.'; return; }
    btn.disabled = true;
    btn.textContent = 'Binding your name…';
    try {
      if (!this.net.user) {
        await this.net.createAccount();
      }
      await this.net.enroll(name, this.appearance);
      localStorage.setItem('aeth.local.name', name);
      this.app.audio.play('levelup', { volume: 0.7 });
      await this.app.enterGame();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Enter the Aether';
      if (isOfflineError(err)) {
        // the cloud is unreachable — the world still walks
        this.app.offline = true;
        errEl.innerHTML = '';
        $('#hub-sub').textContent = 'The Aether is unreachable right now — you can still walk the wilds offline. Your progress is kept on this device.';
        btn.textContent = 'Walk the Aether offline';
        btn.disabled = false;
        btn.onclick = (e) => { e.preventDefault(); this.app.enterGameOffline(name); };
        return;
      }
      errEl.textContent = err.message;
    }
  }
}

export function isOfflineError(err) {
  const m = String(err?.message || err || '').toLowerCase();
  return /fetch|network|socket|tls|timeout|unreachable|load failed|failed to|offline|econnrefused|enotfound|cors/.test(m);
}

export const LOOKS = [
  { armor: '#3d4a63', trim: '#c9a35a', cape: '#7f2434' },
  { armor: '#2c4a3e', trim: '#8fe0b8', cape: '#1c5a4a' },
  { armor: '#4a3550', trim: '#c39bff', cape: '#3a1c58' },
  { armor: '#4a3c2c', trim: '#ffb45e', cape: '#7a3a1c' },
  { armor: '#243a5a', trim: '#9fe6ff', cape: '#163a6a' },
  { armor: '#3a3a44', trim: '#e8eef6', cape: '#2b2b34' },
  { armor: '#5a2c2c', trim: '#ffd36e', cape: '#7a1c1c' },
  { armor: '#26303e', trim: '#8ff0b8', cape: '#1c2c24' },
];

function randomLook() {
  return LOOKS[Math.floor(Math.random() * LOOKS.length)];
}

export { loadRun, saveRun, freshRun };
