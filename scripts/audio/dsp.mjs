// ============================================================================
//  AetherForge — tiny syntactic DSP toolkit
//  Oscillators, biquads, envelopes, a Freeverb-style hall and an MP3 encoder.
//  Everything runs offline in Node; the game ships the encoded audio.
// ============================================================================
import lame from '@breezystack/lamejs';

export const SR = 44100;

export function rng(seed = 1) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ notes --
const NOTE_INDEX = { C: 0, 'C#': 1, DB: 1, D: 2, 'D#': 3, EB: 3, E: 4, F: 5, 'F#': 6, GB: 6, G: 7, 'G#': 8, AB: 8, A: 9, 'A#': 10, BB: 10, B: 11 };

export function midi(name) {
  if (typeof name === 'number') return name;
  const m = /^([A-Ga-g][#b]?)(-?\d)$/.exec(name.trim());
  if (!m) throw new Error('bad note: ' + name);
  const pc = NOTE_INDEX[m[1].toUpperCase()];
  return (parseInt(m[2], 10) + 1) * 12 + pc;
}
export const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const NOTE = (name) => mtof(midi(name));
export function chord(root, intervals, octave = 0) {
  const r = typeof root === 'number' ? root : midi(root);
  return intervals.map((i) => r + i + octave * 12);
}

// ------------------------------------------------------------------- mix --
export class Mix {
  constructor(seconds, sr = SR) {
    this.sr = sr;
    this.n = Math.ceil(seconds * sr);
    this.L = new Float32Array(this.n);
    this.R = new Float32Array(this.n);
    this.rev = new Float32Array(this.n); // mono reverb send
  }
  max() {
    let p = 0;
    for (let i = 0; i < this.n; i++) {
      const a = Math.abs(this.L[i]), b = Math.abs(this.R[i]);
      if (a > p) p = a;
      if (b > p) p = b;
    }
    return p;
  }
}

// --------------------------------------------------------------- filters --
export class Biquad {
  constructor(type = 'lp', sr = SR) {
    this.type = type; this.sr = sr;
    this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0;
    this.x1 = 0; this.x2 = 0; this.y1 = 0; this.y2 = 0;
    this.set(1000, 0.7);
  }
  set(fc, q = 0.7071, gainDb = 0) {
    const sr = this.sr;
    const f = Math.min(Math.max(fc, 20), sr * 0.45);
    const w = (2 * Math.PI * f) / sr;
    const cw = Math.cos(w), sw = Math.sin(w);
    const alpha = sw / (2 * q);
    let b0, b1, b2, a0, a1, a2;
    if (this.type === 'lp') {
      b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2;
      a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
    } else if (this.type === 'hp') {
      b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2;
      a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
    } else if (this.type === 'bp') {
      b0 = alpha; b1 = 0; b2 = -alpha;
      a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
    } else {
      const A = Math.pow(10, gainDb / 40);
      b0 = 1 + alpha * A; b1 = -2 * cw; b2 = 1 - alpha * A;
      a0 = 1 + alpha / A; a1 = -2 * cw; a2 = 1 - alpha / A;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0;
    this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  }
  process(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

export const saw = (ph) => 2 * (ph - Math.floor(ph + 0.5));
export const tri = (ph) => 4 * Math.abs(ph - Math.floor(ph + 0.5)) - 1;
export const square = (ph) => (ph - Math.floor(ph) < 0.5 ? 1 : -1);
export const noise = (r) => r() * 2 - 1;

// --------------------------------------------------------------- envelopes --
export function adsr(t, dur, a = 0.01, d = 0.1, s = 0.8, r = 0.2) {
  if (t < 0 || t > dur + r) return 0;
  if (t < a) return t / a;
  if (t < a + d) return 1 - (1 - s) * ((t - a) / d);
  if (t < dur) return s;
  return s * Math.max(0, 1 - (t - dur) / r);
}
export const expdecay = (t, tau) => (t < 0 ? 0 : Math.exp(-t / tau));

// ---------------------------------------------------------------- reverb --
// Freeverb-inspired hall. Mono input → writes stereo into L/R with `wet`.
export function reverb(mix, wet = 0.32, { room = 0.86, damp = 0.32, predelay = 0.02, spread = 23 } = {}) {
  const sr = mix.sr;
  const scale = sr / 44100;
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
  const aps = [556, 441, 341, 225];
  const pd = Math.floor(predelay * sr);
  const outs = [new Float32Array(mix.n), new Float32Array(mix.n)];

  for (let ch = 0; ch < 2; ch++) {
    const bufLens = combs.map((c) => Math.floor((c + ch * spread) * scale));
    const bufs = bufLens.map((l) => new Float32Array(l));
    const idxs = new Array(bufs.length).fill(0);
    const filt = new Float32Array(bufs.length);
    const apBufs = aps.map((a) => new Float32Array(Math.floor((a + ch * spread) * scale)));
    const apIdx = new Array(apBufs.length).fill(0);
    for (let i = 0; i < mix.n; i++) {
      const inp = (i >= pd ? mix.rev[i - pd] : 0) * 0.62;
      let acc = 0;
      for (let c = 0; c < bufs.length; c++) {
        const b = bufs[c];
        const o = b[idxs[c]];
        filt[c] = o * (1 - damp) + filt[c] * damp;
        b[idxs[c]] = inp + filt[c] * room;
        idxs[c] = (idxs[c] + 1) % b.length;
        acc += o;
      }
      let v = acc * 0.11;
      for (let a = 0; a < apBufs.length; a++) {
        const b = apBufs[a];
        const bo = b[apIdx[a]];
        b[apIdx[a]] = v + bo * 0.5;
        apIdx[a] = (apIdx[a] + 1) % b.length;
        v = bo - v;
      }
      outs[ch][i] = v;
    }
  }
  for (let i = 0; i < mix.n; i++) {
    mix.L[i] += outs[0][i] * wet;
    mix.R[i] += outs[1][i] * wet;
  }
}

// ------------------------------------------------------------ instruments --
export function strings(mix, t0, dur, notes, vel = 0.5, o = {}) {
  const {
    pan = 0, attack = 0.22, release = 0.5, cutoff = 2400, voices = 3,
    detune = 7, send = 0.32, vib = 5, vibrato = 0.0045, gain = 0.16,
  } = o;
  const sr = mix.sr;
  const start = Math.floor(t0 * sr);
  const total = Math.ceil((dur + release) * sr);
  const list = Array.isArray(notes) ? notes : [notes];
  const pan0 = pan;
  for (const m of list) {
    const f = mtof(m);
    for (let v = 0; v < voices; v++) {
      const det = 1 + ((v - (voices - 1) / 2) * detune) / 1200;
      let ph = Math.random();
      const lpf = new Biquad('lp', sr);
      // spread each voice across the field (Haas-style onset offset widens it further)
      const panV = voices === 1 ? pan0 : pan0 * 0.5 + (v / (voices - 1) - 0.5) * 1.45;
      const gl = Math.cos(((panV + 1) * Math.PI) / 4), gr = Math.sin(((panV + 1) * Math.PI) / 4);
      const haas = v % 2 === 0 ? Math.floor(sr * 0.006) : 0;
      const vg = gain / Math.sqrt(voices);
      for (let i = 0; i < total; i++) {
        const t = i / sr;
        const idx = start + i;
        if (idx >= mix.n) break;
        const env = adsr(t, dur, attack, 0.15, 0.85, release);
        if (env <= 0) continue;
        const vi = Math.sin(2 * Math.PI * vib * t + v * 1.7) * vibrato;
        ph += (f * det * (1 + vi)) / sr;
        if (ph > 1e6) ph -= Math.floor(ph);
        const cut = cutoff * (0.55 + 0.45 * Math.min(1, t / (attack + 0.05)));
        lpf.set(cut, 0.6);
        const s = lpf.process(saw(ph)) * env * vg;
        mix.L[idx] += s * gl * 1.4;
        const ri = idx + haas;
        if (ri < mix.n) mix.R[ri] += s * gr * 1.4;
        mix.rev[idx] += s * send;
      }
    }
  }
}

export function choir(mix, t0, dur, notes, vel = 0.4, o = {}) {
  const { attack = 0.55, release = 1.1, send = 0.55, gain = 0.085, vowel = 'ah' } = o;
  const sr = mix.sr;
  const start = Math.floor(t0 * sr);
  const total = Math.ceil((dur + release) * sr);
  const formants = vowel === 'oh' ? [1, 0.7, 0.28, 0.16, 0.08] : [1, 0.55, 0.38, 0.22, 0.12];
  const list = Array.isArray(notes) ? notes : [notes];
  for (const m of list) {
    const f = mtof(m);
    for (let v = 0; v < 2; v++) {
      const det = 1 + (v === 0 ? -4 : 4) / 1200;
      let phases = new Float32Array(5).fill(Math.random());
      for (let i = 0; i < total; i++) {
        const t = i / sr;
        const idx = start + i;
        if (idx >= mix.n) break;
        const env = adsr(t, dur, attack, 0.3, 0.9, release);
        if (env <= 0) continue;
        const vib = Math.sin(2 * Math.PI * 4.6 * t) * 0.006;
        let s = 0;
        for (let h = 0; h < 5; h++) {
          phases[h] += (f * (h + 1) * det * (1 + vib)) / sr;
          s += Math.sin(2 * Math.PI * phases[h]) * formants[h];
        }
        s *= env * gain * 0.4;
        const pan = (v === 0 ? -0.4 : 0.4);
        const gl = Math.cos(((pan + 1) * Math.PI) / 4), gr = Math.sin(((pan + 1) * Math.PI) / 4);
        mix.L[idx] += s * gl;
        mix.R[idx] += s * gr;
        mix.rev[idx] += s * send;
      }
    }
  }
}

export function brass(mix, t0, dur, notes, vel = 0.6, o = {}) {
  const { pan = 0, gain = 0.13, send = 0.28, bright = 3200, attack = 0.035, release = 0.16, drive = 1.2 } = o;
  const sr = mix.sr;
  const start = Math.floor(t0 * sr);
  const total = Math.ceil((dur + release) * sr);
  const gl = Math.cos(((pan + 1) * Math.PI) / 4), gr = Math.sin(((pan + 1) * Math.PI) / 4);
  const list = Array.isArray(notes) ? notes : [notes];
  for (const m of list) {
    const f = mtof(m);
    let ph1 = Math.random(), ph2 = Math.random(), ph3 = Math.random();
    const lp = new Biquad('lp', sr);
    for (let i = 0; i < total; i++) {
      const t = i / sr;
      const idx = start + i;
      if (idx >= mix.n) break;
      const env = adsr(t, dur, attack, 0.12, 0.78, release);
      if (env <= 0) continue;
      const open = 0.35 + 0.65 * Math.min(1, t / 0.18);
      lp.set(600 + bright * open, 0.8);
      ph1 += f / sr; ph2 += (f * 1.004) / sr; ph3 += (f * 0.997) / sr;
      const raw = saw(ph1) * 0.6 + square(ph2) * 0.22 + saw(ph3) * 0.28;
      const s = Math.tanh(lp.process(raw) * drive) * env * gain * (0.75 + vel * 0.5);
      mix.L[idx] += s * gl;
      mix.R[idx] += s * gr;
      mix.rev[idx] += s * send;
    }
  }
}

export function bass(mix, t0, dur, notes, vel = 0.6, o = {}) {
  const { gain = 0.2, drive = 1.6, send = 0.06, cutoff = 320, attack = 0.008, release = 0.09 } = o;
  const sr = mix.sr;
  const start = Math.floor(t0 * sr);
  const total = Math.ceil((dur + release) * sr);
  const list = Array.isArray(notes) ? notes : [notes];
  for (const m of list) {
    const f = mtof(m);
    let ph = Math.random(), p2 = Math.random();
    const lp = new Biquad('lp', sr);
    lp.set(cutoff, 0.9);
    for (let i = 0; i < total; i++) {
      const t = i / sr;
      const idx = start + i;
      if (idx >= mix.n) break;
      const env = adsr(t, dur, attack, 0.05, 0.85, release);
      if (env <= 0) continue;
      ph += f / sr; p2 += (f * 2) / sr;
      const raw = Math.sin(2 * Math.PI * ph) * 0.85 + saw(p2) * 0.15;
      const s = Math.tanh(lp.process(raw) * drive) * env * gain * (0.6 + vel * 0.5);
      mix.L[idx] += s;
      mix.R[idx] += s;
      mix.rev[idx] += s * send;
    }
  }
}

export function pad(mix, t0, dur, notes, vel = 0.4, o = {}) {
  const { attack = 0.8, release = 1.4, send = 0.5, gain = 0.05, cutoff = 900 } = o;
  const sr = mix.sr;
  const start = Math.floor(t0 * sr);
  const total = Math.ceil((dur + release) * sr);
  const list = Array.isArray(notes) ? notes : [notes];
  for (const m of list) {
    const f = mtof(m);
    for (let v = 0; v < 3; v++) {
      let ph = Math.random();
      const det = 1 + (v - 1) * 0.004;
      const lp = new Biquad('lp', sr);
      lp.set(cutoff, 0.5);
      for (let i = 0; i < total; i++) {
        const t = i / sr;
        const idx = start + i;
        if (idx >= mix.n) break;
        const env = adsr(t, dur, attack, 0.4, 0.9, release);
        if (env <= 0) continue;
        const lfo = 0.85 + 0.15 * Math.sin(2 * Math.PI * 0.13 * t + v);
        ph += (f * det) / sr;
        const s = lp.process(saw(ph)) * env * gain * lfo;
        const pan = (v - 1) * 0.85;
        const gl = Math.cos(((pan + 1) * Math.PI) / 4), gr = Math.sin(((pan + 1) * Math.PI) / 4);
        mix.L[idx] += s * gl * 1.35;
        mix.R[idx] += s * gr * 1.35;
        mix.rev[idx] += s * send;
      }
    }
  }
}

export function pluck(mix, t0, notes, o = {}) {
  const { gain = 0.14, pan = 0, decay = 0.996, send = 0.4, bright = 0.7 } = o;
  const sr = mix.sr;
  const list = Array.isArray(notes) ? notes : [notes];
  for (const m of list) {
    const f = mtof(m);
    const N = Math.max(2, Math.round(sr / f));
    const buf = new Float32Array(N);
    for (let i = 0; i < N; i++) buf[i] = Math.random() * 2 - 1;
    let idx = 0, prev = 0;
    const durSamples = Math.floor(sr * 2.6);
    const start = Math.floor(t0 * sr);
    const gl = Math.cos(((pan + 1) * Math.PI) / 4), gr = Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = 0; i < durSamples; i++) {
      const outIdx = start + i;
      if (outIdx >= mix.n) break;
      const cur = buf[idx];
      const next = buf[(idx + 1) % N];
      const filtered = (cur * bright + ((cur + next) / 2) * (1 - bright)) * decay;
      buf[idx] = filtered;
      idx = (idx + 1) % N;
      const s = outIdx >= 0 ? cur * gain : 0;
      prev = cur;
      mix.L[outIdx] += s * gl;
      mix.R[outIdx] += s * gr;
      mix.rev[outIdx] += s * send;
    }
  }
}

export function bell(mix, t0, notes, o = {}) {
  const { gain = 0.1, pan = 0, send = 0.55, decay = 0.9 } = o;
  const sr = mix.sr;
  const list = Array.isArray(notes) ? notes : [notes];
  const start = Math.floor(t0 * sr);
  const total = Math.floor(sr * 3.2);
  const gl = Math.cos(((pan + 1) * Math.PI) / 4), gr = Math.sin(((pan + 1) * Math.PI) / 4);
  for (const m of list) {
    const f = mtof(m);
    const partials = [
      [1, 1, 1.0], [2.01, 0.42, 0.6], [2.76, 0.28, 0.42], [4.07, 0.16, 0.3], [5.43, 0.1, 0.2], [8.1, 0.05, 0.14],
    ];
    for (let i = 0; i < total; i++) {
      const t = i / sr;
      const idx = start + i;
      if (idx >= mix.n) break;
      let s = 0;
      for (const [mult, amp, tau] of partials) {
        s += Math.sin(2 * Math.PI * f * mult * t) * amp * Math.exp(-t / (decay * tau));
      }
      s += (Math.random() * 2 - 1) * Math.exp(-t / 0.004) * 0.2;
      s *= gain;
      mix.L[idx] += s * gl;
      mix.R[idx] += s * gr;
      mix.rev[idx] += s * send;
    }
  }
}

export function timpani(mix, t0, note, o = {}) {
  const { gain = 0.5, pan = 0, send = 0.25 } = o;
  const sr = mix.sr;
  const f = mtof(midi(note));
  const start = Math.floor(t0 * sr);
  const total = Math.floor(sr * 2.2);
  const gl = Math.cos(((pan + 1) * Math.PI) / 4), gr = Math.sin(((pan + 1) * Math.PI) / 4);
  let ph = 0;
  const lp = new Biquad('lp', sr); lp.set(1800, 0.7);
  for (let i = 0; i < total; i++) {
    const t = i / sr;
    const idx = start + i;
    if (idx >= mix.n) break;
    const pitch = 1 + Math.exp(-t / 0.08) * 0.12;
    ph += (f * pitch) / sr;
    let s = Math.sin(2 * Math.PI * ph) * Math.exp(-t / 0.75);
    s += lp.process(Math.random() * 2 - 1) * Math.exp(-t / 0.05) * 0.55;
    s *= gain * 0.5;
    mix.L[idx] += s * gl;
    mix.R[idx] += s * gr;
    mix.rev[idx] += s * send;
  }
}

export function taiko(mix, t0, o = {}) {
  const { gain = 0.42, pan = 0, pitch = 70, send = 0.18, decay = 0.32 } = o;
  const sr = mix.sr;
  const start = Math.floor(t0 * sr);
  const total = Math.floor(sr * decay * 4);
  const gl = Math.cos(((pan + 1) * Math.PI) / 4), gr = Math.sin(((pan + 1) * Math.PI) / 4);
  const lp = new Biquad('lp', sr); lp.set(340, 0.9);
  const bp = new Biquad('bp', sr); bp.set(900, 0.8);
  let ph = 0;
  for (let i = 0; i < total; i++) {
    const t = i / sr;
    const idx = start + i;
    if (idx >= mix.n) break;
    const p = 1 + Math.exp(-t / 0.05) * 0.7;
    ph += (pitch * p) / sr;
    let s = Math.sin(2 * Math.PI * ph) * Math.exp(-t / decay) * 0.9;
    s += lp.process(Math.random() * 2 - 1) * Math.exp(-t / (decay * 0.5)) * 1.6;
    s += bp.process(Math.random() * 2 - 1) * Math.exp(-t / 0.03) * 1.2;
    s *= gain;
    mix.L[idx] += s * gl;
    mix.R[idx] += s * gr;
    mix.rev[idx] += s * send;
  }
}

export function kick(mix, t0, o = {}) {
  const { gain = 0.55, send = 0.05 } = o;
  const sr = mix.sr;
  const start = Math.floor(t0 * sr);
  const total = Math.floor(sr * 0.5);
  let ph = 0;
  for (let i = 0; i < total; i++) {
    const t = i / sr;
    const idx = start + i;
    if (idx >= mix.n) break;
    const f = 130 * Math.exp(-t / 0.05) + 44;
    ph += f / sr;
    let s = Math.sin(2 * Math.PI * ph) * Math.exp(-t / 0.16) * gain;
    s += (Math.random() * 2 - 1) * Math.exp(-t / 0.004) * 0.2;
    mix.L[idx] += s; mix.R[idx] += s;
    mix.rev[idx] += s * send;
  }
}

export function snare(mix, t0, o = {}) {
  const { gain = 0.22, pan = 0, send = 0.18 } = o;
  const sr = mix.sr;
  const start = Math.floor(t0 * sr);
  const total = Math.floor(sr * 0.35);
  const gl = Math.cos(((pan + 1) * Math.PI) / 4), gr = Math.sin(((pan + 1) * Math.PI) / 4);
  const hp = new Biquad('hp', sr); hp.set(1200, 0.8);
  const bp = new Biquad('bp', sr); bp.set(2400, 1.2);
  let ph = 0;
  for (let i = 0; i < total; i++) {
    const t = i / sr;
    const idx = start + i;
    if (idx >= mix.n) break;
    ph += 190 / sr;
    let s = Math.sin(2 * Math.PI * ph) * Math.exp(-t / 0.07) * 0.5;
    s += hp.process(Math.random() * 2 - 1) * Math.exp(-t / 0.11) * 0.9;
    s += bp.process(Math.random() * 2 - 1) * Math.exp(-t / 0.06) * 0.4;
    s *= gain;
    mix.L[idx] += s * gl; mix.R[idx] += s * gr;
    mix.rev[idx] += s * send;
  }
}

export function shaker(mix, t0, o = {}) {
  const { gain = 0.09, pan = 0.25, send = 0.12, dur = 0.07 } = o;
  const sr = mix.sr;
  const start = Math.floor(t0 * sr);
  const total = Math.floor(sr * dur * 3);
  const gl = Math.cos(((pan + 1) * Math.PI) / 4), gr = Math.sin(((pan + 1) * Math.PI) / 4);
  const bp = new Biquad('bp', sr); bp.set(6200, 1.4);
  for (let i = 0; i < total; i++) {
    const t = i / sr;
    const idx = start + i;
    if (idx >= mix.n) break;
    const env = Math.min(1, t / 0.008) * Math.exp(-t / dur);
    const s = bp.process(Math.random() * 2 - 1) * env * gain;
    mix.L[idx] += s * gl; mix.R[idx] += s * gr;
    mix.rev[idx] += s * send;
  }
}

export function hat(mix, t0, o = {}) {
  const { gain = 0.06, pan = -0.2, send = 0.05, dur = 0.03 } = o;
  const sr = mix.sr;
  const start = Math.floor(t0 * sr);
  const total = Math.floor(sr * dur * 3);
  const hp = new Biquad('hp', sr); hp.set(7000, 0.7);
  const gl = Math.cos(((pan + 1) * Math.PI) / 4), gr = Math.sin(((pan + 1) * Math.PI) / 4);
  for (let i = 0; i < total; i++) {
    const t = i / sr;
    const idx = start + i;
    if (idx >= mix.n) break;
    const s = hp.process(Math.random() * 2 - 1) * Math.exp(-t / dur) * gain;
    mix.L[idx] += s * gl; mix.R[idx] += s * gr;
    mix.rev[idx] += s * send;
  }
}

export function riser(mix, t0, dur, o = {}) {
  const { gain = 0.14, send = 0.3 } = o;
  const sr = mix.sr;
  const start = Math.floor(t0 * sr);
  const total = Math.floor(dur * sr);
  const bp = new Biquad('bp', sr);
  for (let i = 0; i < total; i++) {
    const t = i / sr;
    const idx = start + i;
    if (idx >= mix.n) break;
    const p = t / dur;
    bp.set(220 * Math.pow(28, p), 2.2);
    const env = Math.pow(p, 1.6) * Math.min(1, (1 - p) * 14);
    const s = bp.process(Math.random() * 2 - 1) * env * gain;
    mix.L[idx] += s; mix.R[idx] += s;
    mix.rev[idx] += s * send;
  }
}

export function waterdrop(mix, t0, o = {}) {
  const { gain = 0.07, pan = 0, send = 0.6, pitch = 1200 } = o;
  const sr = mix.sr;
  const start = Math.floor(t0 * sr);
  const total = Math.floor(sr * 0.5);
  const gl = Math.cos(((pan + 1) * Math.PI) / 4), gr = Math.sin(((pan + 1) * Math.PI) / 4);
  let ph = 0;
  for (let i = 0; i < total; i++) {
    const t = i / sr;
    const idx = start + i;
    if (idx >= mix.n) break;
    const f = pitch * (1 + t * 9);
    ph += f / sr;
    const s = Math.sin(2 * Math.PI * ph) * Math.exp(-t / 0.05) * gain;
    mix.L[idx] += s * gl; mix.R[idx] += s * gr;
    mix.rev[idx] += s * send;
  }
}

export function windNoise(mix, t0, dur, o = {}) {
  const { gain = 0.1, send = 0.2, lfoRate = 0.07 } = o;
  const sr = mix.sr;
  const start = Math.floor(t0 * sr);
  const total = Math.floor(dur * sr);
  const lp = new Biquad('lp', sr); lp.set(500, 0.4);
  const bp = new Biquad('bp', sr); bp.set(700, 0.6);
  let a = 0, b = 0;
  for (let i = 0; i < total; i++) {
    const t = i / sr;
    const idx = start + i;
    if (idx >= mix.n) break;
    const n = Math.random() * 2 - 1;
    a = a * 0.995 + n * 0.005;
    b = b * 0.98 + n * 0.02;
    const lfo = 0.55 + 0.45 * Math.sin(2 * Math.PI * lfoRate * t);
    const env = Math.min(1, t / 2.5) * Math.min(1, (dur - t) / 2.5);
    const s = (lp.process(a * 6 + b * 2.4) * 0.9 + bp.process(b) * 0.5) * lfo * env * gain;
    mix.L[idx] += s * (0.8 + 0.2 * Math.sin(t * 0.7));
    mix.R[idx] += s * (0.8 + 0.2 * Math.cos(t * 0.6));
    mix.rev[idx] += s * send;
  }
}

// ------------------------------------------------------------- mastering --
export function master(mix, { target = 0.92, fade = 0.006, reverbWet = 0.3, width = 1.32 } = {}) {
  if (reverbWet > 0) reverb(mix, reverbWet, { spread: 31 });
  let peak = 0.0001;
  for (let i = 0; i < mix.n; i++) {
    // mid-side widening for a big orchestral stage
    const m = (mix.L[i] + mix.R[i]) * 0.5;
    const s = (mix.L[i] - mix.R[i]) * 0.5 * width;
    const l = Math.tanh((m + s) * 1.15), r = Math.tanh((m - s) * 1.15);
    mix.L[i] = l; mix.R[i] = r;
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
  }
  const g = target / peak;
  const fadeN = Math.floor(fade * mix.sr);
  for (let i = 0; i < mix.n; i++) {
    const f = i < fadeN ? i / fadeN : i > mix.n - fadeN ? (mix.n - i) / fadeN : 1;
    mix.L[i] *= g * f;
    mix.R[i] *= g * f;
  }
  return g;
}

// --------------------------------------------------------------- encoding --
export function encodeMp3(mix, { bitrate = 128, mono = false } = {}) {
  const channels = mono ? 1 : 2;
  const enc = new lame.Mp3Encoder(channels, mix.sr, bitrate);
  const block = 1152;
  const chunks = [];
  const toI16 = (arr) => {
    const o = new Int16Array(arr.length);
    for (let i = 0; i < arr.length; i++) {
      const v = Math.max(-1, Math.min(1, arr[i]));
      o[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    return o;
  };
  const L = toI16(mix.L), R = toI16(mix.R);
  const pad = Math.ceil(mix.n / block) * block - mix.n;
  const Lp = new Int16Array(L.length + pad), Rp = new Int16Array(R.length + pad);
  Lp.set(L); Rp.set(R);
  for (let i = 0; i < Lp.length; i += block) {
    const buf = mono
      ? enc.encodeBuffer(Lp.subarray(i, i + block))
      : enc.encodeBuffer(Lp.subarray(i, i + block), Rp.subarray(i, i + block));
    if (buf.length) chunks.push(Buffer.from(buf));
  }
  const end = enc.flush();
  if (end.length) chunks.push(Buffer.from(end));
  return Buffer.concat(chunks);
}

export function peakDb(mix) {
  return 20 * Math.log10(Math.max(1e-9, mix.max()));
}
