// ============================================================================
//  Audio director — streamed score with crossfades, SFX pool, procedural
//  reverb, ducking while the chat or forges are in focus.
// ============================================================================
import { settings, saveSettings } from './store.js';

const SOUNDTRACK = ['hollow', 'ember', 'frost', 'abyss', 'spire', 'boss'];

export class AudioDirector {
  constructor() {
    this.settings = settings();
    this.ctx = null;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.reverb = null;
    this.tracks = new Map();
    this.current = null;
    this.currentName = null;
    this.pending = null;
    this.sfx = new Map();
    this.sfxFailures = 0;
    this.unlocked = false;
    this.lastSfx = new Map();
    this.ducked = false;
  }

  attach(interaction) {
    if (!interaction) return;
    interaction.addEventListener('pointerdown', () => this.unlock(), { once: true });
    interaction.addEventListener('keydown', () => this.unlock(), { once: true });
  }

  unlock() {
    if (this.unlocked) return;
    this.unlocked = true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);

      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 22;
      comp.ratio.value = 3.4;
      comp.attack.value = 0.006;
      comp.release.value = 0.24;
      comp.connect(this.master);

      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = this.settings.music;
      this.musicBus.connect(comp);

      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = this.settings.sfx;
      this.sfxBus.connect(comp);

      // procedural hall: decaying stereo noise burst
      this.reverb = this.ctx.createConvolver();
      this.reverb.buffer = this.makeImpulse(2.6, 2.4);
      this.reverbGain = this.ctx.createGain();
      this.reverbGain.gain.value = 0.22;
      this.reverb.connect(this.reverbGain).connect(comp);

      // crossfade any track requested before unlock
      if (this.currentName) {
        const name = this.currentName;
        this.currentName = null;
        this.playMusic(name, { instant: true });
      }
    } catch (err) {
      console.warn('[audio] unavailable', err);
    }
  }

  makeImpulse(seconds = 2.6, decay = 2.4) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay) * 0.6;
      }
    }
    return buf;
  }

  setMusicVolume(v) {
    this.settings.music = v;
    saveSettings(this.settings);
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1);
  }

  setSfxVolume(v) {
    this.settings.sfx = v;
    saveSettings(this.settings);
    if (this.sfxBus) this.sfxBus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1);
  }

  duck(on) {
    if (!this.musicBus || this.ducked === on) return;
    this.ducked = on;
    const target = on ? this.settings.music * 0.28 : this.settings.music;
    this.musicBus.gain.setTargetAtTime(target, this.ctx.currentTime, 0.25);
  }

  // --------------------------------------------------------------- music --
  getMusic(name) {
    let el = this.tracks.get(name);
    if (!el) {
      el = new Audio(`/audio/${name}.mp3`);
      el.loop = true;
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      this.tracks.set(name, el);
    }
    return el;
  }

  playMusic(name, { instant = false, fade = 1.3 } = {}) {
    if (!name || name === this.currentName) return;
    if (!this.ctx) {
      this.currentName = name;
      return;
    }
    const next = this.getMusic(name);
    const prev = this.current;
    this.currentName = name;
    this.current = next;
    const now = this.ctx.currentTime;

    try {
      const src = this.sourceFor(next);
      src.gain.gain.cancelScheduledValues(now);
      if (instant || !src.playing) {
        next.currentTime = next.currentTime === 0 && !src.playing ? 0 : next.currentTime;
        src.gain.gain.setValueAtTime(instant ? 1 : 0, now);
        this.safePlay(next);
        src.playing = true;
        src.gain.gain.linearRampToValueAtTime(1, now + (instant ? 0.01 : fade));
      } else {
        src.gain.gain.linearRampToValueAtTime(1, now + fade);
      }
    } catch (err) {
      // autoplay or decode error — retry on next unlock
      console.warn('[music]', err);
    }

    if (prev && prev !== next) {
      const psrc = this.sourceFor(prev);
      try {
        psrc.gain.gain.cancelScheduledValues(now);
        psrc.gain.gain.setValueAtTime(psrc.gain.gain.value, now);
        psrc.gain.gain.linearRampToValueAtTime(0.0001, now + fade);
        setTimeout(() => {
          if (this.current !== prev) {
            try { prev.pause(); } catch { /* already stopped */ }
            psrc.playing = false;
          }
        }, fade * 1000 + 120);
      } catch { /* ignore */ }
    }
  }

  sourceFor(el) {
    if (!el._aethSrc) {
      const src = this.ctx.createMediaElementSource(el);
      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;
      src.connect(gain);
      gain.connect(this.musicBus);
      const send = this.ctx.createGain();
      send.gain.value = 0.16;
      gain.connect(send).connect(this.reverb);
      el._aethSrc = { src, gain, playing: false };
    }
    return el._aethSrc;
  }

  safePlay(el) {
    const p = el.play();
    if (p && p.catch) p.catch((err) => console.warn('[music] play blocked', err?.name));
  }

  bossMusic(on) {
    if (on) {
      this.previousTheme = this.currentName;
      this.playMusic('boss', { fade: 0.9 });
    } else if (this.previousTheme) {
      this.playMusic(this.previousTheme, { fade: 1.4 });
      this.previousTheme = null;
    }
  }

  warm() {
    // Hint the browser to cache the likely next theme while you fight.
    for (const name of SOUNDTRACK) {
      const el = this.tracks.get(name);
      if (!el) {
        const a = new Audio();
        a.preload = 'metadata';
        a.src = `/audio/${name}.mp3`;
        this.tracks.set(name, a);
      }
    }
  }

  // ----------------------------------------------------------------- sfx --
  getSfx(name) {
    let set = this.sfx.get(name);
    if (!set) {
      const count = name === 'swing' || name === 'hit' || name === 'coin' ? 4 : 2;
      const nodes = [];
      for (let i = 0; i < count; i++) {
        const el = new Audio(`/audio/sfx_${name}.mp3`);
        el.preload = 'auto';
        const src = this.ctx ? this.ctx.createMediaElementSource(el) : null;
        const gain = this.ctx ? this.ctx.createGain() : null;
        if (src) {
          src.connect(gain).connect(this.sfxBus);
          const send = this.ctx.createGain();
          send.gain.value = name === 'help_arrive' || name === 'call_help' ? 0.35 : 0.08;
          gain.connect(send).connect(this.reverb);
        }
        nodes.push({ el, gain, busy: false });
      }
      set = { nodes, next: 0 };
      this.sfx.set(name, set);
    }
    return set;
  }

  play(name, { volume = 1, rate = 1 } = {}) {
    if (!this.ctx || !this.unlocked || this.settings.sfx <= 0) return;
    const now = performance.now();
    const last = this.lastSfx.get(name) || 0;
    const minGap = name === 'hit' || name === 'swing' ? 40 : 70;
    if (now - last < minGap) return;
    this.lastSfx.set(name, now);
    try {
      const set = this.getSfx(name);
      const node = set.nodes[set.next % set.nodes.length];
      set.next += 1;
      node.el.currentTime = 0;
      node.el.playbackRate = rate;
      if (node.gain) {
        node.gain.gain.cancelScheduledValues(this.ctx.currentTime);
        node.gain.gain.value = volume;
      }
      const p = node.el.play();
      if (p && p.catch) p.catch(() => { this.sfxFailures += 1; });
    } catch (err) {
      this.sfxFailures += 1;
    }
  }

  stinger(name) {
    this.play(name, { volume: 1 });
  }

  suspend() {
    if (this.current) { try { this.current.pause(); } catch { /* noop */ } }
  }

  resume() {
    if (this.current && this.unlocked) this.safePlay(this.current);
  }
}
