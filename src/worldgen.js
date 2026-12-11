// ============================================================================
//  World generation — landscapes are painted once per area to a canvas whose
//  scale follows the device DPR, plus gameplay props placed by seeded RNG.
// ============================================================================
import { WORLD, PALETTES, AREAS } from './config.js';

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const WORLD_W = WORLD.w;
export const WORLD_H = WORLD.h;

const hashSeed = (id) => {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
};

export const areaSeed = (id) => hashSeed(id) ^ 0x9e3779b9;

function areaRects(areaId) {
  const idx = AREAS.findIndex((a) => a.id === areaId);
  const zones = [
    { x: 620, y: 460, w: 1560, h: 980 },
    { x: 560, y: 420, w: 1680, h: 1060 },
    { x: 500, y: 380, w: 1800, h: 1140 },
    { x: 700, y: 520, w: 1400, h: 860 },
    { x: 640, y: 440, w: 1520, h: 1020 },
  ];
  return zones[Math.max(0, idx) % zones.length];
}

export function buildArea(areaId, seed) {
  const area = AREAS.find((a) => a.id === areaId) || AREAS[0];
  const pal = PALETTES[area.palette];
  const rng = mulberry(seed);
  const zone = areaRects(areaId);
  const cx = zone.x + zone.w / 2;
  const cy = zone.y + zone.h / 2;

  // props ---------------------------------------------------------------
  const props = [];
  const pushProp = (type, x, y, s, r) => props.push({ type, x, y, s, r: r ?? s });
  const inZone = (x, y, pad = 0) => x > zone.x + pad && x < zone.x + zone.w - pad && y > zone.y + pad && y < zone.y + zone.h - pad;
  const farFrom = (x, y, list, minD) => list.every((p) => Math.hypot(p.x - x, p.y - y) > minD);

  // portal back to the previous camp sits south of centre
  const portal = { x: cx, y: zone.y + zone.h - 90 };

  for (let i = 0; i < 46; i++) {
    const x = zone.x + 40 + rng() * (zone.w - 80);
    const y = zone.y + 40 + rng() * (zone.h - 120);
    if (Math.hypot(x - cx, y - cy) < 200) continue;
    if (Math.hypot(x - portal.x, y - portal.y) < 150) continue;
    let kind = area.props[Math.floor(rng() * area.props.length)];
    if (kind === 'chest' || kind === 'shrine') kind = area.props[Math.floor(rng() * 2)];
    const size = kind === 'tree' ? 46 + rng() * 40 : kind === 'rock' ? 26 + rng() * 26 : 40 + rng() * 20;
    pushProp(kind, x, y, size, kind === 'shrine' || kind === 'chest' ? 34 : size * 0.42);
  }

  // guaranteed interactives
  const shrine = { x: cx - 480 + rng() * 60, y: cy + 240 + rng() * 60 };
  const chest = { x: cx + 430 + rng() * 80, y: cy - 260 + rng() * 40 };
  pushProp('shrine', shrine.x, shrine.y, 46, 38);
  pushProp('chest', chest.x, chest.y, 42, 32);
  pushProp('camp', portal.x, portal.y + 20, 120, 70);

  // breakables & decor
  const breakables = [];
  for (let i = 0; i < 26; i++) {
    const x = zone.x + 60 + rng() * (zone.w - 120);
    const y = zone.y + 60 + rng() * (zone.h - 160);
    if (Math.hypot(x - cx, y - cy) < 160) continue;
    breakables.push({ x, y, r: 16, hp: 1, loot: 1 + Math.floor(rng() * 3) });
  }

  const decor = [];
  for (let i = 0; i < 90; i++) {
    const x = rng() * WORLD.w;
    const y = rng() * WORLD.h;
    decor.push({ x, y, s: 0.4 + rng() * 0.9, k: Math.floor(rng() * 4) });
  }

  const motes = [];
  const moteColor = pal.glow;
  for (let i = 0; i < 90; i++) {
    motes.push({
      x: rng() * WORLD.w, y: rng() * WORLD.h, s: 1 + rng() * 2.4,
      ph: rng() * Math.PI * 2, sp: 6 + rng() * 16, color: moteColor,
    });
  }

  // boss lair sits north of centre
  const lair = { x: cx, y: zone.y + 220, r: 250 };

  return {
    area, zone, props, breakables, decor, motes, motesColor: moteColor,
    portal, shrine, chest, lair, palette: pal, rng,
    spawnedAt: Date.now(),
  };
}

// ------------------------------------------------------------------ canvas --
export function renderLandscape(world, dpr = 1, quality = 1) {
  const { palette: pal, zone } = world;
  const scale = Math.min(1.5, Math.max(0.75, dpr * quality));
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(WORLD.w * scale);
  canvas.height = Math.floor(WORLD.h * scale);
  const g = canvas.getContext('2d');
  g.scale(scale, scale);
  const rng = mulberry(areaSeed(world.area.id) + 5);

  // base wash — mid-tone so everything above it stays legible
  const base = g.createLinearGradient(0, 0, 0, WORLD.h);
  base.addColorStop(0, pal.ridges[2]);
  base.addColorStop(0.4, pal.groundHi);
  base.addColorStop(1, pal.ground);
  g.fillStyle = base;
  g.fillRect(0, 0, WORLD.w, WORLD.h);

  // broad light pools from above
  for (let i = 0; i < 7; i++) {
    const x = (i + 0.5) / 7 * WORLD.w + (rng() - 0.5) * 300;
    const y = rng() * WORLD.h;
    const r = 380 + rng() * 420;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, hexA(pal.accent, 0.10));
    grd.addColorStop(0.5, hexA(pal.accent, 0.04));
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }

  // soft terrain blotches (lighter + darker, for depth)
  for (let i = 0; i < 130; i++) {
    const x = rng() * WORLD.w, y = rng() * WORLD.h;
    const r = 70 + rng() * 280;
    const light = i % 3 !== 0;
    const col = light ? pal.groundHi : pal.ridges[0];
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, hexA(col, light ? 0.4 : 0.35));
    grd.addColorStop(1, hexA(col, 0));
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }

  // mist patches
  for (let i = 0; i < 26; i++) {
    const x = rng() * WORLD.w, y = rng() * WORLD.h;
    const r = 160 + rng() * 320;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, pal.fog);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }

  // wandering paths
  g.lineCap = 'round';
  for (let p = 0; p < 3; p++) {
    let x = zone.x + 120 + rng() * 200;
    let y = zone.y + 120 + rng() * 200;
    g.strokeStyle = hexA(pal.path, 0.55);
    g.lineWidth = 46 - p * 8;
    g.beginPath();
    g.moveTo(x, y);
    for (let i = 0; i < 14; i++) {
      const nx = x + (rng() - 0.3) * 380;
      const ny = y + (rng() - 0.3) * 320;
      g.quadraticCurveTo(x + (rng() - 0.5) * 40, y + (rng() - 0.5) * 40, nx, ny);
      x = Math.max(60, Math.min(WORLD.w - 60, nx));
      y = Math.max(60, Math.min(WORLD.h - 60, ny));
    }
    g.stroke();
  }

  // arena ring around the lair
  const { lair } = world;
  for (let i = 3; i >= 1; i--) {
    g.strokeStyle = hexA(pal.glow, 0.07 * i);
    g.lineWidth = 26 / i;
    g.beginPath(); g.arc(lair.x, lair.y, lair.r + i * 42, 0, Math.PI * 2); g.stroke();
  }
  const arenaGrad = g.createRadialGradient(lair.x, lair.y, 40, lair.x, lair.y, lair.r);
  arenaGrad.addColorStop(0, 'rgba(255,255,255,0.05)');
  arenaGrad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = arenaGrad;
  g.beginPath(); g.arc(lair.x, lair.y, lair.r, 0, Math.PI * 2); g.fill();

  // vignette edges of the map (gentle — the area tint adds the drama)
  const edge = g.createRadialGradient(WORLD.w / 2, WORLD.h / 2, Math.min(WORLD.w, WORLD.h) * 0.42, WORLD.w / 2, WORLD.h / 2, Math.max(WORLD.w, WORLD.h) * 0.8);
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(0,0,0,0.5)');
  g.fillStyle = edge;
  g.fillRect(0, 0, WORLD.w, WORLD.h);

  // tufts of growth / crystal shards so the floor has texture
  for (let i = 0; i < 1500; i++) {
    const x = rng() * WORLD.w, y = rng() * WORLD.h;
    const n = 2 + Math.floor(rng() * 3);
    g.strokeStyle = hexA(pal.accent, 0.1 + rng() * 0.14);
    g.lineWidth = 1.2;
    g.lineCap = 'round';
    for (let b = 0; b < n; b++) {
      const h = 4 + rng() * 7;
      const lean = (rng() - 0.5) * 8;
      g.beginPath();
      g.moveTo(x + (rng() - 0.5) * 5, y);
      g.quadraticCurveTo(x + lean * 0.5, y - h * 0.6, x + lean, y - h);
      g.stroke();
    }
  }

  // grain
  for (let i = 0; i < 3800; i++) {
    g.fillStyle = `rgba(255,255,255,${rng() * 0.035})`;
    g.fillRect(rng() * WORLD.w, rng() * WORLD.h, 1.4, 1.4);
  }
  return canvas;
}

// ------------------------------------------------------------------- props --
export function drawProp(ctx, p) {
  const { x, y } = p;
  switch (p.type) {
    case 'tree': {
      const s = p.s;
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(x + 6, y + 6, s * 0.7, s * 0.24, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1d2a22';
      ctx.fillRect(x - s * 0.07, y - s * 0.8, s * 0.14, s * 0.85);
      const layers = [[0.62, -0.55, '#2c5b3f'], [0.5, -0.85, '#3a7350'], [0.36, -1.1, '#568f68']];
      for (const [w, h, c] of layers) {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.moveTo(x, y + h * s - s * 0.3);
        ctx.lineTo(x - w * s, y + h * s + s * 0.28);
        ctx.lineTo(x + w * s, y + h * s + s * 0.28);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'rock':
    case 'obsidian': {
      const s = p.s;
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(x + 4, y + 5, s * 0.8, s * 0.26, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = p.type === 'obsidian' ? '#241419' : '#2c333d';
      ctx.beginPath();
      ctx.moveTo(x - s * 0.6, y + s * 0.2);
      ctx.lineTo(x - s * 0.2, y - s * 0.55);
      ctx.lineTo(x + s * 0.35, y - s * 0.3);
      ctx.lineTo(x + s * 0.6, y + s * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = p.type === 'obsidian' ? 'rgba(255,90,40,0.25)' : 'rgba(160,190,220,0.18)';
      ctx.beginPath();
      ctx.moveTo(x - s * 0.2, y - s * 0.55);
      ctx.lineTo(x + s * 0.1, y - s * 0.32);
      ctx.lineTo(x - s * 0.08, y + s * 0.1);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'ice': {
      const s = p.s;
      ctx.fillStyle = 'rgba(130,220,255,0.16)';
      ctx.beginPath(); ctx.ellipse(x, y, s * 0.7, s * 0.22, 0, 0, Math.PI * 2); ctx.fill();
      const shards = [[-0.4, 0.5, -1.1], [0.05, 0.7, -1.6], [0.42, 0.45, -0.9]];
      for (const [ox, w, h] of shards) {
        ctx.fillStyle = 'rgba(170,235,255,0.35)';
        ctx.beginPath();
        ctx.moveTo(x + ox * s, y + s * 0.18);
        ctx.lineTo(x + (ox + w * 0.22) * s, y + h * s);
        ctx.lineTo(x + (ox + w * 0.44) * s, y + s * 0.18);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(220,250,255,0.4)';
        ctx.beginPath();
        ctx.moveTo(x + (ox + w * 0.22) * s, y + h * s);
        ctx.lineTo(x + (ox + w * 0.3) * s, y + h * s * 0.5);
        ctx.lineTo(x + (ox + w * 0.36) * s, y + h * s);
        ctx.fill();
      }
      break;
    }
    case 'crystal': {
      const s = p.s;
      ctx.save();
      ctx.translate(x, y);
      const glow = ctx.createRadialGradient(0, -s * 0.3, 0, 0, -s * 0.3, s * 1.3);
      glow.addColorStop(0, 'rgba(195,155,255,0.3)');
      glow.addColorStop(1, 'rgba(195,155,255,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(-s * 1.4, -s * 1.6, s * 2.8, s * 2.4);
      const shards = [[-0.35, 0.9, -1.2], [0.02, 1.2, -1.8], [0.4, 0.8, -1]];
      for (const [ox, w, h] of shards) {
        ctx.fillStyle = 'rgba(140,90,220,0.5)';
        ctx.beginPath();
        ctx.moveTo(ox * s, s * 0.15);
        ctx.lineTo((ox + w * 0.2) * s, h * s);
        ctx.lineTo((ox + w * 0.42) * s, s * 0.15);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(220,190,255,0.45)';
        ctx.beginPath();
        ctx.moveTo((ox + w * 0.2) * s, h * s);
        ctx.lineTo((ox + w * 0.28) * s, h * s * 0.5);
        ctx.lineTo((ox + w * 0.34) * s, h * s);
        ctx.fill();
      }
      ctx.restore();
      break;
    }
    case 'astral': {
      const s = p.s;
      ctx.strokeStyle = 'rgba(255,225,140,0.35)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.ellipse(x, y - s * 0.5, s * (0.5 + i * 0.22), s * (0.16 + i * 0.07), i * 0.6, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,230,150,0.85)';
      ctx.beginPath(); ctx.arc(x, y - s * 0.5, 4 + s * 0.04, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'shrine': {
      const s = p.s;
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath(); ctx.ellipse(x, y + s * 0.24, s * 0.7, s * 0.2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#20242e';
      ctx.beginPath();
      ctx.moveTo(x - s * 0.4, y + s * 0.2);
      ctx.lineTo(x - s * 0.3, y - s * 0.7);
      ctx.lineTo(x + s * 0.3, y - s * 0.7);
      ctx.lineTo(x + s * 0.4, y + s * 0.2);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#313848';
      ctx.fillRect(x - s * 0.44, y - s * 0.78, s * 0.88, s * 0.12);
      const gl = ctx.createRadialGradient(x, y - s * 0.95, 0, x, y - s * 0.95, s * 0.6);
      gl.addColorStop(0, 'rgba(255,235,170,0.9)');
      gl.addColorStop(1, 'rgba(255,235,170,0)');
      ctx.fillStyle = gl;
      ctx.beginPath(); ctx.arc(x, y - s * 0.95, s * 0.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffe9a6';
      ctx.beginPath(); ctx.arc(x, y - s * 0.95, s * 0.1, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'chest': {
      const s = p.s;
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath(); ctx.ellipse(x, y + s * 0.22, s * 0.55, s * 0.16, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#4a3220';
      ctx.fillRect(x - s * 0.36, y - s * 0.22, s * 0.72, s * 0.42);
      ctx.fillStyle = '#6b4a2c';
      ctx.beginPath();
      ctx.moveTo(x - s * 0.38, y - s * 0.2);
      ctx.quadraticCurveTo(x, y - s * 0.62, x + s * 0.38, y - s * 0.2);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#d9b467';
      ctx.fillRect(x - s * 0.05, y - s * 0.4, s * 0.1, s * 0.3);
      ctx.fillRect(x - s * 0.38, y - s * 0.02, s * 0.76, s * 0.06);
      break;
    }
    case 'camp': {
      // stone circle + brazier
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(x, y + 10, 96, 34, 0, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.fillStyle = i % 2 ? '#2a2f38' : '#343a46';
        ctx.beginPath();
        ctx.ellipse(x + Math.cos(a) * 80, y + 8 + Math.sin(a) * 26, 14, 8, a, 0, Math.PI * 2);
        ctx.fill();
      }
      const fl = ctx.createRadialGradient(x, y, 0, x, y, 90);
      fl.addColorStop(0, 'rgba(255,190,90,0.35)');
      fl.addColorStop(1, 'rgba(255,190,90,0)');
      ctx.fillStyle = fl;
      ctx.beginPath(); ctx.arc(x, y, 90, 0, Math.PI * 2); ctx.fill();
      break;
    }
    default:
      break;
  }
  // stars/embers twinkle for the astral/ember zones
}

function hexA(hex, a) {
  if (hex.startsWith('rgba') || hex.startsWith('rgb')) return hex;
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export { hexA };
