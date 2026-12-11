// ============================================================================
//  AetherNet — the single gateway to Supabase.
//  Auth: silent device accounts (auto-confirmed email domain) so nobody has to
//  type a password. Profile: a unique callsign bound to the account.
// ============================================================================
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY, CHAT_CHANNEL } from './config.js';

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    flowType: 'pkce',
  },
  realtime: { params: { eventsPerSecond: 24 } },
});

const ACCOUNT_DOMAIN = 'aetherforge.app';
const ACCOUNT_KEY = 'aeth.account.v1';

export const account = {
  load() {
    try { return JSON.parse(localStorage.getItem(ACCOUNT_KEY) || 'null'); } catch { return null; }
  },
  save(obj) { localStorage.setItem(ACCOUNT_KEY, JSON.stringify(obj)); },
  clear() { localStorage.removeItem(ACCOUNT_KEY); },
};

function randomToken(len = 10) {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const arr = new Uint32Array(len);
  crypto.getRandomValues(arr);
  return Array.from(arr, (n) => chars[n % chars.length]).join('');
}

function randomPassword() {
  const arr = new Uint8Array(32);
  crypto.getRandomValues(arr);
  return 'Af-' + Array.from(arr, (b) => b.toString(36)).join('').slice(0, 40);
}

export class AetherNet {
  constructor() {
    this.user = null;
    this.profile = null;
    this.handlers = new Map();
    this.channel = null;
    this.roster = [];
    this.rosterTimer = null;
    this.cleanupTimer = null;
    this.offline = false;
    this.status = 'idle';
    this.chatSeen = new Set();
    this.realtimeOk = false;
    this.notice = null;
  }

  on(evt, fn) {
    if (!this.handlers.has(evt)) this.handlers.set(evt, new Set());
    this.handlers.get(evt).add(fn);
    return () => this.handlers.get(evt).delete(fn);
  }

  emit(evt, data) {
    for (const fn of this.handlers.get(evt) || []) {
      try { fn(data); } catch (err) { console.warn(`[net:${evt}]`, err); }
    }
  }

  setStatus(status, detail) {
    this.status = status;
    this.emit('status', { status, detail });
  }

  // ------------------------------------------------------------------ auth --
  async restore() {
    this.setStatus('connecting');
    // a stored session restores instantly, without a network round-trip
    try {
      const raw = Object.keys(localStorage).find((k) => k.startsWith('sb-') && k.endsWith('-auth-token'));
      if (raw) {
        const data = JSON.parse(localStorage.getItem(raw));
        if (data?.user) {
          this.user = data.user;
          sb.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token }).catch(() => {});
          return this.user;
        }
      }
    } catch { /* corrupt storage */ }
    const { data } = await sb.auth.getSession();
    if (data.session?.user) {
      this.user = data.session.user;
      return this.user;
    }
    return null;
  }

  async createAccount() {
    this.setStatus('connecting');
    const local = randomToken(12);
    const email = `forge.${local}@${ACCOUNT_DOMAIN}`;
    const password = randomPassword();
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) {
      if (/rate limit/i.test(error.message)) throw new Error('Too many new wanderers are enrolling right now — wait a moment and try again.');
      throw new Error(error.message);
    }
    if (!data.session) {
      // autoconfirm is off on this project — try a sign-in in case the user was created
      const retry = await sb.auth.signInWithPassword({ email, password });
      if (retry.error) throw new Error('Email confirmation is required in this project. Ask the keeper to enable auto-confirm.');
      this.user = retry.data.user;
    } else {
      this.user = data.user;
    }
    account.save({ email, password });
    return this.user;
  }

  async signIn(email, password) {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
    this.user = data.user;
    account.save({ email, password });
    return this.user;
  }

  async signOut() {
    this.stopWorld();
    await sb.auth.signOut();
    account.clear();
    this.user = null;
    this.profile = null;
  }

  // --------------------------------------------------------------- profile --
  async enroll(callsign, appearance) {
    this.setStatus('enrolling');
    const { data, error } = await sb.rpc('aeth_enroll', { p_callsign: callsign, p_appearance: appearance || {} });
    if (error) {
      if (/CALLSIGN_TAKEN/.test(error.message)) {
        const err = new Error('That callsign is already bound to a wanderer. Choose another.');
        err.code = 'CALLSIGN_TAKEN';
        throw err;
      }
      throw new Error(error.message);
    }
    this.profile = data;
    this.setStatus('ready');
    return data;
  }

  async refreshProfile() {
    const { data } = await sb.from('aeth_profiles').select('*').eq('user_id', this.user.id).maybeSingle();
    if (data) this.profile = data;
    return data;
  }

  // ------------------------------------------------------------- presence --
  async heartbeat(state) {
    const { error } = await sb.rpc('aeth_heartbeat', {
      p_area: state.area,
      p_x: Math.round(state.x),
      p_y: Math.round(state.y),
      p_facing: Math.round(state.facing * 100) / 100,
      p_hp: Math.round(state.hp),
      p_max_hp: Math.round(state.maxHp),
      p_level: state.level,
      p_status: state.status || 'wander',
    });
    if (error) this.emit('net-warn', error.message);
    return !error;
  }

  async leave() {
    try { await sb.rpc('aeth_leave'); } catch { /* offline */ }
  }

  async worldList() {
    const { data, error } = await sb.rpc('aeth_world_list');
    if (error) return [];
    return data || [];
  }

  // ----------------------------------------------------------------- sync --
  async sync(runId, state, monsters, coins, level) {
    const { data, error } = await sb.rpc('aeth_sync', {
      p_run_id: runId, p_state: state, p_monsters: monsters, p_coins: coins, p_level: level,
    });
    return error ? null : data;
  }

  async cloudSave() {
    const { data, error } = await sb.from('aeth_saves').select('run_id,state,updated_at').maybeSingle();
    return error ? null : data;
  }

  // ----------------------------------------------------------------- chat --
  async chat(body, channel = CHAT_CHANNEL) {
    const row = { user_id: this.user.id, callsign: this.profile.callsign, channel, body };
    const { data, error } = await sb.from('aeth_chat').insert(row).select().single();
    if (error) {
      if (/SLOW_DOWN/.test(error.message)) throw new Error('Breathe. The Aether is listening.');
      if (/ENROLL_REQUIRED/.test(error.message)) throw new Error('Enroll a callsign to speak in the Aether.');
      if (/row-level security/i.test(error.message)) throw new Error('Your session expired — reconnecting.');
      throw new Error(error.message);
    }
    return data;
  }

  async chatHistory(limit = 40) {
    const { data } = await sb.from('aeth_chat').select('*')
      .eq('channel', CHAT_CHANNEL).order('created_at', { ascending: false }).limit(limit);
    return (data || []).reverse();
  }

  // ----------------------------------------------------------------- help --
  async callForHelp({ area, kind, note, monster, reward }) {
    const { data, error } = await sb.from('aeth_help_requests').insert({
      user_id: this.user.id, callsign: this.profile.callsign, area, kind,
      note: note || null, monster: monster || null, reward,
      expires_at: new Date(Date.now() + 150000).toISOString(),
    }).select().single();
    if (error) throw new Error(error.message);
    return data;
  }

  async claimHelp(id) {
    const { data, error } = await sb.rpc('aeth_help_claim', { p_id: id });
    if (error) {
      if (/TAKEN/.test(error.message)) throw new Error('Another wanderer answered first.');
      throw new Error(error.message);
    }
    return data;
  }

  async closeHelp(id, outcome = 'resolved') {
    const { data, error } = await sb.rpc('aeth_help_close', { p_id: id, p_outcome: outcome });
    if (error) throw new Error(error.message);
    return data;
  }

  async openCalls() {
    const { data } = await sb.from('aeth_help_requests').select('*')
      .eq('status', 'open').gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false }).limit(24);
    return data || [];
  }

  async myCalls() {
    const { data } = await sb.from('aeth_help_requests').select('*')
      .or(`user_id.eq.${this.user.id},helper_id.eq.${this.user.id}`)
      .order('created_at', { ascending: false }).limit(12);
    return data || [];
  }

  // ---------------------------------------------------------------- duels --
  async challenge(opponent, stake) {
    const { data, error } = await sb.from('aeth_duels').insert({
      challenger_id: this.user.id, challenger_callsign: this.profile.callsign,
      opponent_id: opponent.user_id, opponent_callsign: opponent.callsign, stake,
    }).select().single();
    if (error) throw new Error(error.message);
    return data;
  }

  async respondDuel(id, action) {
    const { data, error } = await sb.rpc('aeth_duel_respond', { p_id: id, p_action: action });
    if (error) throw new Error(error.message);
    return data;
  }

  async cancelDuel(id) {
    const { error } = await sb.rpc('aeth_duel_cancel', { p_id: id });
    if (error) throw new Error(error.message);
  }

  async rollDuel(id, roll) {
    const { data, error } = await sb.rpc('aeth_duel_roll', { p_id: id, p_roll: roll });
    if (error) throw new Error(error.message);
    return data;
  }

  async myDuels() {
    const { data } = await sb.from('aeth_duels').select('*')
      .or(`challenger_id.eq.${this.user.id},opponent_id.eq.${this.user.id}`)
      .order('created_at', { ascending: false }).limit(12);
    return data || [];
  }

  // ----------------------------------------------------------- chronicle --
  async slayBoss(slug, title, area, reward) {
    const { data, error } = await sb.rpc('aeth_slay_boss', {
      p_slug: slug, p_title: title, p_area: area, p_reward: reward,
    });
    return error ? null : data;
  }

  async chronicleAdd(kind, detail, area) {
    try { await sb.rpc('aeth_chronicle_add', { p_kind: kind, p_detail: detail, p_area: area || null }); } catch { /* cosmetic */ }
  }

  async chronicle(limit = 20) {
    const { data } = await sb.from('aeth_chronicle').select('*').order('created_at', { ascending: false }).limit(limit);
    return data || [];
  }

  async profiles(limit = 30) {
    const { data } = await sb.from('aeth_profiles').select('*').order('coins_earned', { ascending: false }).limit(limit);
    return data || [];
  }

  // ------------------------------------------------------------- bounties --
  // Bounties are authored and rotated server-side; the client only renders them.
  async bounties() {
    const { data, error } = await sb.rpc('aeth_bounties_today');
    if (error) return null;
    return data || [];
  }

  async claimBounty(id) {
    const { data, error } = await sb.rpc('aeth_bounty_claim', { p_id: id });
    if (error) {
      if (/already_claimed/.test(error.message)) throw new Error('Already claimed.');
      if (/incomplete/.test(error.message)) throw new Error('The bounty is not yet fulfilled.');
      if (/expired/.test(error.message)) throw new Error('That bounty expired at dawn.');
      throw new Error(error.message);
    }
    return data;
  }

  // Progress that the profile trigger cannot see (areas visited, help answered).
  async bountyProgress(kind, amount = 1) {
    try { await sb.rpc('aeth_bounty_progress', { p_kind: kind, p_amount: amount }); } catch { /* cosmetic */ }
  }

  // ---------------------------------------------------------- leaderboard --
  async leaderboard(metric = 'coins', limit = 25) {
    const { data, error } = await sb.rpc('aeth_leaderboard', { p_metric: metric, p_limit: limit });
    return error ? null : (data || []);
  }

  async myRank(metric = 'coins') {
    const { data, error } = await sb.rpc('aeth_my_rank', { p_metric: metric });
    return error ? null : data;
  }

  // -------------------------------------------------------------- realtime --
  startWorld() {
    this.stopWorld();
    this.channel = sb.channel('aeth-world', { config: { broadcast: { self: false } } });
    this.channel
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'aeth_chat' }, (p) => {
        if (this.chatSeen.has(p.new.id)) return;
        this.chatSeen.add(p.new.id);
        if (this.chatSeen.size > 600) this.chatSeen = new Set([...this.chatSeen].slice(-300));
        this.emit('chat', p.new);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'aeth_help_requests' }, (p) => {
        this.emit('help', { type: p.eventType, row: p.new });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'aeth_duels' }, (p) => {
        this.emit('duel', { type: p.eventType, row: p.new });
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'aeth_chronicle' }, (p) => {
        this.emit('chronicle', p.new);
      })
      .subscribe((status) => {
        this.realtimeOk = status === 'SUBSCRIBED';
        this.emit('realtime', status);
      });

    const tick = async () => {
      try {
        this.roster = await this.worldList();
        this.emit('roster', this.roster);
        if (!this.realtimeOk) {
          // fallback polling for chat so the world still feels alive
          const rows = await this.chatHistory(14);
          for (const row of rows) {
            if (!this.chatSeen.has(row.id)) {
              this.chatSeen.add(row.id);
              this.emit('chat', row, { backfill: true });
            }
          }
        }
      } catch { /* network wobble */ }
    };
    setTimeout(tick, 400);
    this.rosterTimer = setInterval(tick, 5500);
    this.cleanupTimer = setInterval(() => sb.rpc('aeth_cleanup').catch(() => {}), 90000);
  }

  stopWorld() {
    clearInterval(this.rosterTimer);
    clearInterval(this.cleanupTimer);
    if (this.channel) sb.removeChannel(this.channel);
    this.channel = null;
    this.realtimeOk = false;
  }
}

export const net = new AetherNet();
