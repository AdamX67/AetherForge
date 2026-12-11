// ============================================================================
//  Saves — a *run* save (progression) plus a lifetime wallet that survives
//  death, so every death sends you back to camp wiser, not broke.
// ============================================================================
const RUN_KEY = 'aeth.run.v2';
const WALLET_KEY = 'aeth.wallet.v2';
const DEVICE_KEY = 'aeth.device.v2';

const read = (k, fallback) => {
  try {
    const v = JSON.parse(localStorage.getItem(k));
    return v ?? fallback;
  } catch {
    return fallback;
  }
};
const write = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ }
};

export const freshRun = () => ({
  v: 2,
  level: 1, xp: 0,
  area: 'verdant-hollow',
  forge: { weapon: 0, crit: 0, swift: 0, vital: 0, flask: 1, aspects: [] },
  bossKills: {},           // slug -> count
  kills: 0,
  best: { boss: null },
  startedAt: Date.now(),
});

export const freshWallet = () => ({ coins: 0, lifetimeEarned: 0 });

export function loadRun() {
  const r = read(RUN_KEY, null);
  if (!r || r.v !== 2) return freshRun();
  return { ...freshRun(), ...r, forge: { ...freshRun().forge, ...(r.forge || {}) } };
}
export const saveRun = (run) => write(RUN_KEY, run);
export const clearRun = () => localStorage.removeItem(RUN_KEY);

export function loadWallet() {
  return { ...freshWallet(), ...read(WALLET_KEY, {}) };
}
export const saveWallet = (w) => write(WALLET_KEY, w);

export function deviceToken() {
  let t = read(DEVICE_KEY, null);
  if (!t) {
    t = crypto.getRandomValues(new Uint8Array(16)).reduce((s, b) => s + b.toString(16).padStart(2, '0'), '');
    write(DEVICE_KEY, t);
  }
  return t;
}

export function settings() {
  return { music: 0.55, sfx: 0.8, motion: true, ...read('aeth.settings', {}) };
}
export function saveSettings(s) {
  write('aeth.settings', s);
}
