// ============================================================================
//  AetherForge — the score
//  Five full music tracks + an SFX bank, composed here in plain data and
//  rendered to MP3 by scripts/generate-audio.mjs.
// ============================================================================
import {
  Mix, NOTE, midi, mtof, chord, strings, choir, brass, bass, pad, pluck, bell,
  timpani, taiko, kick, snare, shaker, hat, riser, waterdrop, windNoise, master,
  encodeMp3, rng,
} from './dsp.mjs';

// ------------------------------------------------------------------ harmony --
const CHORDS = {
  Dm: [50, 57, 62, 65], F: [53, 57, 60, 65], Bb: [46, 58, 62, 65], Gm: [43, 55, 58, 62],
  A: [45, 57, 61, 64], C: [48, 55, 60, 64], D: [50, 57, 62, 66], Am: [45, 57, 60, 64],
  'F/A': [45, 57, 60, 65], G: [43, 55, 59, 62], Em: [40, 52, 55, 59], B: [47, 59, 63, 66],
  'C#dim': [49, 55, 61, 64], E: [40, 52, 56, 59], 'Bb/C': [48, 53, 58, 62], 'Dm7': [50, 57, 62, 65],
};
const BASSROOT = {
  Dm: 38, F: 41, Bb: 34, Gm: 31, A: 33, C: 36, D: 38, Am: 33, 'F/A': 41, G: 31, Em: 40,
  B: 35, 'C#dim': 37, E: 40, 'Bb/C': 36, 'Dm7': 38,
};

// ------------------------------------------------------------------- themes --
export const THEMES = {
  title: {
    bpm: 92, bars: 32, beats: 4,
    chords: ['Dm', 'Dm', 'Bb', 'Bb', 'F', 'F', 'C', 'C',
             'Dm', 'Dm', 'Gm', 'Gm', 'Bb', 'Bb', 'A', 'A',
             'Bb', 'Bb', 'F', 'F', 'Gm', 'Gm', 'Dm', 'Dm',
             'Bb', 'Bb', 'C', 'C', 'Dm', 'Dm', 'E', 'A'],
    melody: [
      [[0, 76, 2], [2, 74, 1], [3, 72, 1]],
      [[0, 69, 3], [3, 72, 1]],
      [[0, 74, 2], [2, 72, 1], [3, 70, 1]],
      [[0, 65, 2], [2, 67, 1], [3, 69, 1]],
      [[0, 69, 2], [2, 72, 2]],
      [[0, 77, 2], [2, 76, 1], [3, 72, 1]],
      [[0, 67, 3], [3, 69, 1]],
      [[0, 72, 4]],
      [[0, 79, 3], [3, 77, 1]],
      [[0, 74, 2], [2, 77, 2]],
      [[0, 81, 2], [2, 79, 1], [3, 77, 1]],
      [[0, 74, 4]],
      [[0, 72, 3], [3, 74, 1]],
      [[0, 77, 3], [3, 76, 1]],
      [[0, 72, 2], [2, 69, 2]],
      [[0, 73, 4]],
      [[0, 74, 2], [2, 77, 2]],
      [[0, 81, 2], [2, 77, 2]],
      [[0, 76, 3], [3, 72, 1]],
      [[0, 69, 2], [2, 72, 2]],
      [[0, 70, 3], [3, 74, 1]],
      [[0, 77, 2], [2, 74, 2]],
      [[0, 72, 2], [2, 69, 2]],
      [[0, 74, 1], [1, 76, 1], [2, 77, 2]],
      [[0, 79, 2], [2, 77, 2]],
      [[0, 74, 2], [2, 70, 2]],
      [[0, 72, 3], [3, 67, 1]],
      [[0, 69, 4]],
      [[0, 74, 4]],
      [[0, 73, 2], [2, 68, 2]],
      [[0, 69, 4]],
      [],
    ],
    melody2: [[[0, 62, 4]], [[0, 65, 4]], [[0, 62, 4]], [[0, 60, 4]]],
    groove: 'cinematic',
  },
  hollow: {
    bpm: 100, bars: 64, beats: 4,
    chords: cycle(['Dm', 'Bb', 'F', 'C', 'Dm', 'Bb', 'Gm', 'A'], 8),
    melody: [],
    groove: 'combat',
    combat: true,
  },
  ember: {
    bpm: 116, bars: 64, beats: 4,
    chords: cycle(['Em', 'C', 'G', 'D', 'Em', 'C', 'B', 'B'], 8),
    melody: [],
    groove: 'combat',
    combat: true,
  },
  frost: {
    bpm: 88, bars: 64, beats: 4,
    chords: cycle(['B', 'G', 'D', 'A', 'B', 'G', 'E', 'F#dim-placeholder'], 8).map((c) => (c === 'F#dim-placeholder' ? 'B' : c)),
    melody: [],
    groove: 'combat',
    combat: true,
  },
  abyss: {
    bpm: 132, bars: 64, beats: 4,
    chords: cycle(['Dm', 'Dm', 'Bb', 'C', 'Dm', 'Gm', 'A', 'A'], 8),
    melody: [],
    groove: 'combat',
    combat: true,
  },
  spire: {
    bpm: 138, bars: 64, beats: 4,
    chords: cycle(['Dm', 'Bb', 'F', 'C', 'Gm', 'Dm', 'A', 'A'], 8),
    melody: [],
    groove: 'combat',
    combat: true,
  },
  boss: {
    bpm: 148, bars: 56, beats: 4,
    chords: cycle(['Dm', 'Dm', 'Bb', 'A', 'Dm', 'Gm', 'Bb', 'A'], 7),
    melody: [],
    groove: 'combat',
    combat: true,
    boss: true,
  },
};

function cycle(list, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(list[i % list.length]);
  return out;
}

// -------------------------------------------------------------- composition --
function sectionOf(bar, bars) {
  const p = bar / bars;
  if (p < 0.12) return 'intro';
  if (p < 0.3) return 'build';
  if (p < 0.78) return 'main';
  if (p < 0.9) return 'break';
  return 'finale';
}

export function composeTheme(theme, seed = 7) {
  const { bpm, beats } = theme;
  const spb = 60 / bpm;
  const barDur = beats * spb;
  const total = theme.bars * barDur;
  const mix = new Mix(total);
  const R = rng(seed);
  const chordAt = (bar) => theme.chords[bar % theme.chords.length];

  for (let bar = 0; bar < theme.bars; bar++) {
    const t = bar * barDur;
    const sec = sectionOf(bar, theme.bars);
    const name = chordAt(bar);
    const notes = CHORDS[name] || CHORDS.Dm;
    const root = BASSROOT[name] ?? 38;
    const prevName = chordAt((bar + theme.bars - 1) % theme.bars);
    const hold = name === prevName;

    // ------------------------------------------------------------ atmosphere
    if (theme.combat) {
      // driving string ostinato on the chord tones
      const pattern = [0, 1, 2, 3, 2, 1, 2, 3];
      const step = spb / 2;
      const tight = sec === 'intro' ? 0.55 : 1;
      for (let s = 0; s < 8; s++) {
        if (sec === 'intro' && s % 2 === 1) continue;
        const n = notes[pattern[s]] + (theme.bpm > 120 ? 12 : 0);
        strings(mix, t + s * step, step * 0.82, [n], 0.7, {
          attack: 0.012, release: 0.1, cutoff: 3600, voices: 2, detune: 5, gain: 0.075 * tight,
        });
      }
      // low choir pad
      pad(mix, t, barDur, [notes[0] - 12, notes[1]], 0.5, { attack: 0.3, release: 0.4, gain: 0.03 });
      // brass stabs on section accents
      if (sec === 'main' || sec === 'finale') {
        const stabOffsets = bar % 2 === 0 ? [0, 2.5] : [0];
        for (const b of stabOffsets) {
          brass(mix, t + b * spb, spb * 0.4, [notes[2], notes[3]], 0.8, { gain: 0.055, pan: 0.2 });
        }
      }
      // bass pulse
      const bassGain = sec === 'intro' ? 0.12 : 0.17;
      const kicks = sec === 'intro' ? [0] : [0, 1.5, 2, 3.5];
      for (const b of kicks) bass(mix, t + b * spb, spb * 0.55, [root], 1, { gain: bassGain, drive: 1.8 });
      if (sec === 'finale' || (theme.bpm > 120 && sec === 'main')) {
        bass(mix, t + 2 * spb, spb * 0.4, [root + 12], 0.8, { gain: bassGain * 0.6, drive: 1.6 });
      }

      // -------------------------------------------------------------- drums
      if (sec !== 'intro') {
        const dense = sec === 'main' || sec === 'finale';
        kick(mix, t, { gain: 0.5 });
        kick(mix, t + 2 * spb, { gain: 0.45 });
        if (dense) kick(mix, t + 1.75 * spb, { gain: 0.3 });
        snare(mix, t + spb, { gain: 0.2 });
        snare(mix, t + 3 * spb, { gain: 0.24 });
        if (dense) snare(mix, t + 3.5 * spb, { gain: 0.12 });
        for (let s = 0; s < 8; s++) hat(mix, t + (s * beats * spb) / 8, { gain: s % 2 ? 0.045 : 0.06, pan: 0.3 });
        shaker(mix, t + 2.5 * spb, { gain: 0.05 });
        if (bar % 4 === 0) {
          taiko(mix, t, { gain: 0.4, pitch: 65 });
          taiko(mix, t + 0.5 * spb, { gain: 0.22, pitch: 72 });
          taiko(mix, t + 2 * spb, { gain: 0.34, pitch: 60 });
        }
        if (bar % 8 === 7) {
          for (let i = 0; i < 4; i++) taiko(mix, t + (2 + i * 0.5) * spb, { gain: 0.12 + i * 0.05, pitch: 70 + i * 3 });
        }
        if (bar % 8 === 0 && bar > 0) riser(mix, t - spb, spb, { gain: 0.09 });
      }
      if (sec === 'break') {
        choir(mix, t, barDur, [notes[1] + 12, notes[2] + 12], 0.5, { attack: 0.4, release: 0.6, gain: 0.06 });
      }
      if (theme.boss) {
        choir(mix, t, barDur, [notes[0], notes[2]], 0.7, { attack: 0.15, release: 0.35, gain: 0.045, vowel: 'oh' });
        if (bar % 2 === 0) {
          taiko(mix, t + 0.75 * spb, { gain: 0.2, pitch: 84 });
          taiko(mix, t + 2.75 * spb, { gain: 0.24, pitch: 78 });
        }
        if (bar % 4 === 2) timpani(mix, t + 2 * spb, root - 12 < 28 ? root : root - 12, { gain: 0.26 });
      }
    } else {
      // -------------------------------------------------------- title / hub
      const weight = sec === 'intro' ? 0.5 : sec === 'build' ? 0.75 : 1;
      if (!hold || sec === 'finale') {
        strings(mix, t, barDur * 0.96, notes, 0.6, {
          attack: sec === 'intro' ? 0.8 : 0.3, release: 0.7, gain: 0.075 * weight, cutoff: 2200, voices: 3,
        });
        // high shimmering octave, panned wide
        strings(mix, t, barDur * 0.9, [notes[2] + 12], 0.4, {
          attack: sec === 'intro' ? 1.1 : 0.6, release: 1, gain: 0.032 * weight, cutoff: 5200,
          voices: 2, pan: 0.42, send: 0.5,
        });
        strings(mix, t, barDur * 0.9, [notes[1] + 12], 0.4, {
          attack: sec === 'intro' ? 1.1 : 0.6, release: 1, gain: 0.026 * weight, cutoff: 4600,
          voices: 2, pan: -0.42, send: 0.5,
        });
        choir(mix, t, barDur, [notes[0] + 12, notes[1] + 12], 0.5, {
          attack: 0.7, release: 1, gain: 0.05 * weight,
        });
        pad(mix, t, barDur, [notes[0] - 12], 0.5, { attack: 0.8, gain: 0.06 });
      }
      bass(mix, t, barDur * 0.9, [root], 0.8, { gain: 0.14, attack: 0.05, release: 0.3 });

      // rising horns in the middle act
      if (['main', 'fin,ale'].includes(sec) || sec === 'main') {
        brass(mix, t, barDur * 0.85, [notes[0], notes[1]], 0.6, { gain: 0.035, attack: 0.12 });
      }
      if (sec === 'finale') {
        brass(mix, t, barDur * 0.9, notes, 0.9, { gain: 0.06, bright: 2600 });
        timpani(mix, t, root - 12 < 28 ? root : root - 12, { gain: 0.32 });
        taiko(mix, t, { gain: 0.25, pitch: 58 });
      }
      if (sec === 'intro') {
        bell(mix, t + 0.5 * spb, [notes[3] + 12], { gain: 0.03, pan: -0.3 });
      }
      // gentle sparkle in the build
      if (sec === 'build') {
        pluck(mix, t + (bar % 4) * spb * 0.5, [notes[3] + 24], { gain: 0.03, pan: 0.35 });
      }
    }

    // ------------------------------------------------------------ melodies
    if (theme.melody && theme.melody[bar]) {
      for (const [beat, m, len] of theme.melody[bar]) {
        const start = t + beat * spb;
        const dur = len * spb;
        bell(mix, start, [m], { gain: 0.035, pan: -0.15, decay: 1.1 });
        strings(mix, start, dur * 0.96, [m - 12], 0.8, {
          attack: 0.05, release: 0.3, cutoff: 4200, voices: 2, gain: 0.11, send: 0.4,
        });
      }
    }
  }

  master(mix, { target: 0.94, reverbWet: theme.combat ? 0.22 : 0.3, width: theme.combat ? 1.55 : 1.32 });
  return mix;
}

// ------------------------------------------------------------------- assets --
const SFX = {
  swing: { secs: 0.35, make(mix) {
    const sr = mix.sr, bp = newBp(sr, 1800, 1.6);
    for (let i = 0; i < mix.n; i++) {
      const t = i / sr;
      const env = Math.exp(-t / 0.09) * Math.min(1, t / 0.01);
      const s = bp.process(rand()) * env * 0.5;
      mix.L[i] += s; mix.R[i] += s;
    }
  }},
  hit: {
    secs: 0.3, make(mix) {
      const sr = mix.sr, lp = newBp(sr, 1200, 0.7);
      let ph = 0;
      for (let i = 0; i < mix.n; i++) {
        const t = i / sr;
        ph += (90 + 60 * Math.exp(-t / 0.03)) / sr;
        const s = Math.sin(2 * Math.PI * ph) * Math.exp(-t / 0.09) * 0.7
          + lp.process(rand()) * Math.exp(-t / 0.05) * 0.5;
        mix.L[i] += s; mix.R[i] += s;
      }
    },
  },
  crit: {
    secs: 0.4, make(mix) {
      const sr = mix.sr, bp = newBp(sr, 3200, 2);
      let ph = 0;
      for (let i = 0; i < mix.n; i++) {
        const t = i / sr;
        ph += (150 + 100 * Math.exp(-t / 0.05)) / sr;
        const s = Math.sin(2 * Math.PI * ph) * Math.exp(-t / 0.12) * 0.55
          + bp.process(rand()) * Math.exp(-t / 0.09) * 0.55;
        mix.L[i] += s; mix.R[i] += s;
      }
    },
  },
  coin: {
    secs: 0.5, make(mix) {
      let ph = 0;
      for (let i = 0; i < mix.n; i++) {
        const t = i / mix.sr;
        const f = t < 0.09 ? 1180 : 1760;
        ph += f / mix.sr;
        const s = (Math.sin(2 * Math.PI * ph) + 0.4 * Math.sin(4 * Math.PI * ph)) * Math.exp(-t / 0.16) * 0.28;
        mix.L[i] += s; mix.R[i] += s;
      }
    },
  },
  hurt: {
    secs: 0.45, make(mix) {
      const sr = mix.sr, lp = newBp(sr, 500, 0.8);
      let ph = 0;
      for (let i = 0; i < mix.n; i++) {
        const t = i / sr;
        ph += (150 - 60 * Math.min(1, t / 0.3)) / sr;
        const s = (Math.sin(2 * Math.PI * ph) * 0.5 + lp.process(rand()) * 0.3) * Math.exp(-t / 0.18) * 0.55;
        mix.L[i] += s; mix.R[i] += s;
      }
    },
  },
  levelup: {
    secs: 1.6, make(mix) {
      const notes = [NOTE('C5'), NOTE('E5'), NOTE('G5'), NOTE('C6'), NOTE('G5'), NOTE('C6')];
      notes.forEach((f, k) => {
        const start = Math.floor(mix.sr * k * 0.13);
        let ph = 0;
        for (let i = 0; i < mix.sr * 0.9; i++) {
          const t = i / mix.sr;
          ph += f / mix.sr;
          const idx = start + i;
          if (idx >= mix.n) break;
          const s = (Math.sin(2 * Math.PI * ph) + 0.35 * Math.sin(4 * Math.PI * ph) + 0.18 * Math.sin(6 * Math.PI * ph))
            * Math.exp(-t / 0.4) * 0.2;
          mix.L[idx] += s; mix.R[idx] += s;
        }
      });
    },
  },
  boss_roar: {
    secs: 2.2, make(mix) {
      const sr = mix.sr, lp = newBp(sr, 280, 0.7);
      let ph1 = 0, ph2 = 0;
      for (let i = 0; i < mix.n; i++) {
        const t = i / sr;
        const env = Math.min(1, t / 0.15) * Math.exp(-t / 0.9);
        ph1 += (62 + 8 * Math.sin(2 * Math.PI * 3.1 * t)) / sr;
        ph2 += 93 / sr;
        const raw = Math.tanh(Math.sin(2 * Math.PI * ph1) * 2.2 + Math.sin(2 * Math.PI * ph2) * 0.8 + lp.process(rand()) * 0.8);
        const s = raw * env * 0.42;
        mix.L[i] += s; mix.R[i] += s;
      }
    },
  },
  victory: {
    secs: 3.4, make(mix) {
      const sr = mix.sr;
      const seq = [['D4', 0, 0.18], ['F4', 0.18, 0.18], ['A4', 0.36, 0.18], ['D5', 0.54, 0.5], ['A4', 1.1, 0.18], ['Bb4', 1.28, 0.18], ['C5', 1.46, 0.18], ['D5', 1.64, 1.2]];
      for (const [n, at, len] of seq) {
        const f = NOTE(n);
        const start = Math.floor(at * sr);
        let ph = 0;
        for (let i = 0; i < len * sr + sr * 0.6; i++) {
          const t = i / sr;
          ph += f / sr;
          const idx = start + i;
          if (idx >= mix.n) break;
          const env = Math.min(1, t / 0.015) * Math.exp(-t / (len + 0.25));
          const s = (Math.sin(2 * Math.PI * ph) + 0.4 * Math.sin(4 * Math.PI * ph) + 0.2 * Math.sin(6 * Math.PI * ph)) * env * 0.2;
          mix.L[idx] += s; mix.R[idx] += s;
        }
      }
      for (const n of ['D3', 'A3', 'D4']) {
        const f = NOTE(n);
        let ph = 0;
        for (let i = 0; i < sr * 2.6; i++) {
          const t = i / sr;
          ph += f * 1.003 / sr;
          const s = (2 * (ph - Math.floor(ph)) - 1) * Math.exp(-t / 1.4) * 0.05;
          mix.L[i] += s; mix.R[i] += s;
        }
      }
    },
  },
  forge: {
    secs: 1.5, make(mix) {
      const sr = mix.sr, bp = newBp(sr, 2600, 3);
      let ph = 0;
      for (let i = 0; i < sr * 0.6; i++) {
        const t = i / sr;
        const env = Math.exp(-t / 0.05) * (t < 0.02 ? t / 0.02 : 1);
        mix.L[i] += bp.process(rand()) * env * 0.8;
        mix.R[i] += bp.process(rand()) * env * 0.8;
      }
      for (let i = 0; i < mix.n; i++) {
        const t = i / sr;
        ph += (900 + 200 * Math.sin(2 * Math.PI * 6 * t)) / sr;
        const s = Math.sin(2 * Math.PI * ph) * Math.exp(-t / 0.5) * 0.16;
        mix.L[i] += s; mix.R[i] += s;
      }
    },
  },
  call_help: {
    secs: 2.4, make(mix) {
      const sr = mix.sr;
      for (const [n, at] of [['A4', 0], ['D5', 0.35], ['E5', 0.6], ['F5', 0.85], ['A5', 1.1]]) {
        const f = NOTE(n);
        const start = Math.floor(at * sr);
        let ph = 0;
        for (let i = 0; i < sr * 1.4; i++) {
          const t = i / sr;
          ph += f / sr;
          const idx = start + i;
          if (idx >= mix.n) break;
          const s = (Math.sin(2 * Math.PI * ph) + 0.3 * Math.sin(4 * Math.PI * ph)) * Math.exp(-t / 0.3) * 0.15;
          mix.L[idx] += s; mix.R[idx] += s;
        }
      }
      windNoise(mix, 0, 2.4, { gain: 0.12 });
    },
  },
  help_arrive: {
    secs: 1.6, make(mix) {
      const sr = mix.sr;
      for (const [n, at] of [['G4', 0], ['B4', 0.15], ['D5', 0.3], ['G5', 0.45]]) {
        const f = NOTE(n);
        const start = Math.floor(at * sr);
        let ph = 0;
        for (let i = 0; i < sr * 1; i++) {
          const t = i / sr;
          ph += f / sr;
          const idx = start + i;
          if (idx >= mix.n) break;
          const s = Math.sin(2 * Math.PI * ph) * Math.exp(-t / 0.35) * 0.16;
          mix.L[idx] += s; mix.R[idx] += s;
        }
      }
    },
  },
  teleport: {
    secs: 1.2, make(mix) {
      const sr = mix.sr, bp = newBp(sr, 600, 2);
      for (let i = 0; i < mix.n; i++) {
        const t = i / sr;
        const p = t / 1.2;
        bp.set(400 * Math.pow(16, p), 2.4);
        const s = bp.process(rand()) * Math.pow(Math.sin(Math.PI * p), 2) * 0.5;
        mix.L[i] += s; mix.R[i] += s * (1 - p * 0.4);
      }
    },
  },
  ui_click: {
    secs: 0.12, make(mix) {
      let ph = 0;
      for (let i = 0; i < mix.n; i++) {
        const t = i / mix.sr;
        ph += 1400 / mix.sr;
        const s = Math.sin(2 * Math.PI * ph) * Math.exp(-t / 0.03) * 0.2;
        mix.L[i] += s; mix.R[i] += s;
      }
    },
  },
  dash: {
    secs: 0.3, make(mix) {
      const sr = mix.sr, bp = newBp(sr, 2400, 1.4);
      for (let i = 0; i < mix.n; i++) {
        const t = i / sr;
        const env = Math.sin(Math.PI * (t / 0.3)) ** 2;
        const s = bp.process(rand()) * env * 0.35;
        mix.L[i] += s; mix.R[i] += s;
      }
    },
  },
};

function newBp(sr, f, q) {
  const { Biquad } = BQ();
  return new Biquad('bp', sr).set(f, q);
}
let _bq;
function BQ() {
  if (!_bq) {
    // late import to keep the table above dependency-free
    throw new Error('BQ not initialised');
  }
  return _bq;
}
import * as dsp from './dsp.mjs';
_bq = dsp;
const rand = () => Math.random() * 2 - 1;

export function buildSfx(name) {
  const def = SFX[name];
  if (!def) throw new Error('unknown sfx ' + name);
  const mix = new Mix(def.secs);
  def.make(mix);
  master(mix, { target: 0.85, reverbWet: name === 'call_help' || name === 'help_arrive' ? 0.35 : 0.08, fade: 0.002, width: 1.2 });
  return mix;
}

export const SFX_NAMES = Object.keys(SFX);
export const TRACK_NAMES = ['title', 'hollow', 'ember', 'frost', 'abyss', 'spire', 'boss'];

export function buildTrack(name) {
  const theme = THEMES[name];
  if (!theme) throw new Error('unknown track ' + name);
  const seeds = { title: 11, hollow: 23, ember: 37, frost: 41, abyss: 53, spire: 67, boss: 79 };
  return composeTheme(theme, seeds[name] || 7);
}

export { encodeMp3 };
