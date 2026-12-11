// ============================================================================
//  Renderer — the wanderer, wild monsters and the great bosses, drawn with
//  layered vector art, additive glows and per-area lighting.
// ============================================================================
import { glowSprite } from './particles.js';
import { hexA, drawProp } from './worldgen.js';

export function drawGlow(ctx, x, y, r, color, alpha = 0.5) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = alpha;
  ctx.drawImage(glowSprite(color), x - r, y - r, r * 2, r * 2);
  ctx.restore();
}

export function drawShadow(ctx, x, y, rx, ry) {
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

// --------------------------------------------------------------- wanderer --
export function drawPlayer(ctx, p, t) {
  const bob = Math.sin(t * 7 + p.id) * 1.6;
  const walk = p.moving ? Math.sin(t * 13) : 0;
  const { x, y } = p;
  const s = p.down ? 0.92 : 1;
  const hue = p.hue ?? 0;

  drawShadow(ctx, x, y + 20, 20 * s, 7 * s);

  // aura
  drawGlow(ctx, x, y - 6, 42, p.aura || '#ffd36e', p.invuln > 0 ? 0.55 : 0.26);

  ctx.save();
  ctx.translate(x, y + bob);
  ctx.rotate(p.facing > Math.PI / 2 || p.facing < -Math.PI / 2 ? 0 : 0);

  const plate = p.armor || '#3d4a63';
  const trim = p.trim || '#c9a35a';
  const cape = p.cape || '#7f2434';

  // cape
  ctx.fillStyle = cape;
  ctx.beginPath();
  ctx.moveTo(-13, -16);
  ctx.quadraticCurveTo(-20 - walk * 5, 4, -11, 18);
  ctx.lineTo(11, 18);
  ctx.quadraticCurveTo(20 + walk * 5, 4, 13, -16);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.moveTo(-10, -14);
  ctx.quadraticCurveTo(-15 - walk * 4, 2, -8, 17);
  ctx.lineTo(-2, 17);
  ctx.closePath();
  ctx.fill();

  // legs
  ctx.fillStyle = '#20263a';
  ctx.fillRect(-8, 8, 6, 10 + walk * 2);
  ctx.fillRect(2, 8, 6, 10 - walk * 2);

  // torso
  const grd = ctx.createLinearGradient(-12, -18, 12, 10);
  grd.addColorStop(0, plate);
  grd.addColorStop(1, shuffle(plate));
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.moveTo(-12, 10);
  ctx.lineTo(-14, -10);
  ctx.lineTo(-8, -18);
  ctx.lineTo(8, -18);
  ctx.lineTo(14, -10);
  ctx.lineTo(12, 10);
  ctx.closePath();
  ctx.fill();
  // emblem
  ctx.fillStyle = trim;
  ctx.beginPath();
  ctx.arc(0, -5, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = trim;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-14, 2);
  ctx.lineTo(14, 2);
  ctx.stroke();

  // pauldrons
  ctx.fillStyle = trim;
  ctx.beginPath(); ctx.ellipse(-14, -12, 6, 4.6, -0.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(14, -12, 6, 4.6, 0.4, 0, Math.PI * 2); ctx.fill();

  // head + helm
  ctx.fillStyle = '#e6c6a6';
  ctx.beginPath(); ctx.arc(0, -25, 7.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = shuffle(plate);
  ctx.beginPath();
  ctx.arc(0, -27, 8.2, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  // helm crest
  ctx.fillStyle = trim;
  ctx.fillRect(-1.2, -37, 2.4, 8);

  // sword — held out toward the facing direction
  const swing = p.swing > 0 ? Math.sin((1 - p.swing / p.swingDur) * Math.PI) : 0;
  ctx.save();
  ctx.rotate(p.facing);
  ctx.translate(16, 0);
  ctx.rotate(-0.5 + swing * 2.4);
  ctx.strokeStyle = '#e8eef6';
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(30 + p.bladeLen * 2, 0); ctx.stroke();
  ctx.strokeStyle = hexA(p.bladeColor || '#9fe6ff', 0.65);
  ctx.lineWidth = 6;
  ctx.globalAlpha = 0.6;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(30 + p.bladeLen * 2, 0); ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = trim;
  ctx.fillRect(-3, -4, 5, 8);
  ctx.restore();

  ctx.restore();

  // callsign + health pip
  if (p.name) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = '600 12px Inter, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(240,244,255,0.92)';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 6;
    ctx.fillText(p.name, x, y - 50);
    if (p.isSelf) {
      ctx.fillStyle = 'rgba(255,211,110,0.85)';
      ctx.font = '700 9px Inter, sans-serif';
      ctx.fillText('YOU', x, y - 63);
    }
    ctx.restore();
  }
}

function shuffle(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  const r = Math.min(255, ((n >> 16) & 255) + 24);
  const g = Math.min(255, ((n >> 8) & 255) + 24);
  const b = Math.min(255, (n & 255) + 30);
  return `rgb(${r},${g},${b})`;
}

// ---------------------------------------------------------------- monsters --
export function drawMonster(ctx, m, t) {
  const a = m.def;
  const bob = Math.sin(t * 6 + m.seed * 10) * 2;
  drawShadow(ctx, m.x, m.y + a.r * 0.8, a.r * 0.9, a.r * 0.3);
  drawGlow(ctx, m.x, m.y, a.r * 2.2, a.color, m.frozen ? 0.35 : 0.22);
  ctx.save();
  ctx.translate(m.x, m.y + bob);
  const face = Math.cos(m.angle || 0) >= 0 ? 1 : -1;
  ctx.scale(face, 1);
  ctx.fillStyle = a.color;
  const r = a.r;

  switch (a.kind) {
    case 'chaser': {
      // thornling/bramble beast
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.9, r * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(10,20,16,0.85)';
      for (let i = 0; i < 7; i++) {
        const ang = -0.9 + i * 0.3;
        const sx = Math.cos(ang) * r * 0.8, sy = Math.sin(ang) * r * 0.55;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + 10, sy - 12);
        ctx.lineTo(sx + 4, sy + 2);
        ctx.fill();
      }
      ctx.fillStyle = '#f5ffe9';
      ctx.beginPath(); ctx.arc(r * 0.34, -r * 0.14, 3.2, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(r * 0.62, -r * 0.02, 2.2, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'dash': {
      // duskwolf
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.05, r * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(r * 0.5, -r * 0.42);
      ctx.lineTo(r * 0.98, -r * 0.82);
      ctx.lineTo(r * 1.05, -r * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#f5ffe9';
      ctx.beginPath(); ctx.arc(r * 0.62, -r * 0.34, 2.4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = hexA(a.color, 0.8);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r, -r * 0.2);
      ctx.quadraticCurveTo(-r * 1.6, -r * 0.55, -r * 1.9, -r * 0.1);
      ctx.stroke();
      break;
    }
    case 'brute': {
      // hulking cinder golem: shoulders, chest plate, stubby legs
      ctx.fillStyle = '#1b0d08';
      ctx.beginPath(); ctx.ellipse(-r * 0.52, r * 0.86, r * 0.34, r * 0.2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(r * 0.52, r * 0.86, r * 0.34, r * 0.2, 0, 0, Math.PI * 2); ctx.fill();
      const bg = ctx.createLinearGradient(0, -r, 0, r);
      bg.addColorStop(0, '#8d4326');
      bg.addColorStop(0.5, a.color);
      bg.addColorStop(1, '#2a1108');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.moveTo(-r * 0.9, r * 0.62);
      ctx.quadraticCurveTo(-r * 1.05, -r * 0.5, -r * 0.6, -r * 0.82);
      ctx.quadraticCurveTo(0, -r * 1.05, r * 0.6, -r * 0.82);
      ctx.quadraticCurveTo(r * 1.05, -r * 0.5, r * 0.9, r * 0.62);
      ctx.quadraticCurveTo(0, r * 0.86, -r * 0.9, r * 0.62);
      ctx.fill();
      // shoulder pauldrons
      ctx.fillStyle = '#3a1a0d';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(side * r * 0.78, -r * 0.36, r * 0.36, r * 0.26, side * 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
      // magma seams
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255,170,90,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.36, -r * 0.62); ctx.lineTo(-r * 0.2, -r * 0.1); ctx.lineTo(-r * 0.42, r * 0.4);
      ctx.moveTo(r * 0.34, -r * 0.66); ctx.lineTo(r * 0.18, -r * 0.16); ctx.lineTo(r * 0.44, r * 0.36);
      ctx.stroke();
      ctx.restore();
      // eyes under heavy brow
      ctx.fillStyle = '#1a0a05';
      ctx.fillRect(-r * 0.52, -r * 0.56, r * 1.04, r * 0.2);
      ctx.fillStyle = '#ffcf8a';
      for (const side of [-1, 1]) {
        ctx.beginPath(); ctx.ellipse(side * r * 0.28, -r * 0.46, r * 0.16, r * 0.07, 0, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'ranged': {
      // wisp
      const pulse = 1 + Math.sin(t * 5 + m.seed) * 0.08;
      ctx.beginPath(); ctx.arc(0, 0, r * pulse, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff3d6';
      ctx.beginPath(); ctx.arc(0, 0, r * 0.4, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 4; i++) {
        const ang = t * 2 + (i / 4) * Math.PI * 2 + m.seed;
        drawGlow(ctx, Math.cos(ang) * r * 1.3, Math.sin(ang * 1.3) * r * 0.7, 7, a.color, 0.6);
      }
      break;
    }
    case 'blink': {
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.quadraticCurveTo(r * 0.9, -r * 0.2, r * 0.5, r);
      ctx.quadraticCurveTo(0, r * 0.5, -r * 0.5, r);
      ctx.quadraticCurveTo(-r * 0.9, -r * 0.2, 0, -r);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(240,255,255,0.9)';
      ctx.beginPath(); ctx.arc(-r * 0.2, -r * 0.2, 2.6, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(r * 0.2, -r * 0.16, 2.6, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'burst': {
      // gazer — a flayed orb with a great central iris
      const og = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
      og.addColorStop(0, '#fff0b8');
      og.addColorStop(0.45, a.color);
      og.addColorStop(1, '#3a2a08');
      ctx.fillStyle = og;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      // great eye
      ctx.fillStyle = '#120b02';
      ctx.beginPath(); ctx.ellipse(r * 0.12, 0, r * 0.5, r * 0.62, 0, 0, Math.PI * 2); ctx.fill();
      const ig = ctx.createRadialGradient(r * 0.12, 0, 0, r * 0.12, 0, r * 0.4);
      ig.addColorStop(0, '#fff');
      ig.addColorStop(0.3, '#ffb45e');
      ig.addColorStop(1, '#7a3a08');
      ctx.fillStyle = ig;
      ctx.beginPath(); ctx.arc(r * 0.12 + Math.cos(t * 2 + m.seed) * 3, Math.sin(t * 1.4) * 2, r * 0.34, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0a0500';
      ctx.beginPath(); ctx.arc(r * 0.12 + Math.cos(t * 2 + m.seed) * 3, Math.sin(t * 1.4) * 2, r * 0.15, 0, Math.PI * 2); ctx.fill();
      // lashes / cilia
      ctx.strokeStyle = hexA(a.color, 0.6);
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 9; i++) {
        const ang = (i / 9) * Math.PI * 2 + t * 0.6;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * r * 0.95, Math.sin(ang) * r * 0.95);
        ctx.lineTo(Math.cos(ang) * r * 1.35, Math.sin(ang) * r * 1.35);
        ctx.stroke();
      }
      break;
    }
    default: {
      // starling — a darting spark with swept wings
      const wing = 0.6 + Math.sin(t * 9 + m.seed) * 0.28;
      ctx.fillStyle = hexA(a.color, 0.55);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * r * 0.3, -r * 0.1);
        ctx.quadraticCurveTo(side * r * 1.5, -r * 0.9 * wing, side * r * 1.7, r * 0.25 * wing);
        ctx.quadraticCurveTo(side * r * 0.9, r * 0.2, side * r * 0.3, r * 0.4);
        ctx.fill();
      }
      const sg = ctx.createRadialGradient(-r * 0.2, -r * 0.3, 0, 0, 0, r);
      sg.addColorStop(0, '#fffbe8');
      sg.addColorStop(0.5, a.color);
      sg.addColorStop(1, 'rgba(90,60,10,0.9)');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.ellipse(0, 0, r * 0.62, r * 0.9, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#3a2a08';
      ctx.beginPath(); ctx.arc(-r * 0.16, -r * 0.42, r * 0.1, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(r * 0.16, -r * 0.42, r * 0.1, 0, Math.PI * 2); ctx.fill();
      // trailing sparks
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 4; i++) {
        const d = r * (0.9 + i * 0.3);
        const jitter = Math.sin(t * 6 + i + m.seed) * 4;
        ctx.fillStyle = hexA(a.color, 0.5 - i * 0.1);
        ctx.beginPath(); ctx.arc(-d + jitter, r * 0.3 + i * 3, 2.4 - i * 0.4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }

  if (m.hurt > 0) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, m.hurt * 4);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(0, 0, r * 1.05, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.restore();

  if (m.elite) {
    ctx.textAlign = 'center';
    ctx.font = '700 10px Cinzel, serif';
    ctx.fillStyle = '#ffd36e';
    ctx.fillText('ELITE', m.x, m.y - a.r - 12);
  }
}

// ------------------------------------------------------------------ bosses --
export function drawBoss(ctx, b, t) {
  const a = b.def;
  const r = a.r;
  const pulse = 1 + Math.sin(t * 2.4) * 0.03;
  drawShadow(ctx, b.x, b.y + r * 0.85, r * 1.1, r * 0.34);
  drawGlow(ctx, b.x, b.y - r * 0.2, r * 3.4, a.hue, b.enraged ? 0.42 : 0.26);
  ctx.save();
  ctx.translate(b.x, b.y + Math.sin(t * 1.6) * 3);

  // rotating rune halo
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 8; i++) {
    const ang = t * 0.6 + (i / 8) * Math.PI * 2;
    ctx.fillStyle = hexA(a.hue, 0.5);
    ctx.save();
    ctx.translate(Math.cos(ang) * r * 1.7, Math.sin(ang) * r * 1.7 * 0.5);
    ctx.rotate(ang);
    ctx.fillRect(-2, -2, 7, 4);
    ctx.restore();
  }
  ctx.restore();

  const silhouette = BOSS_ART[b.slug] || drawGenericBoss;
  silhouette(ctx, b, t, r, pulse);

  if (b.hurt > 0) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, b.hurt * 3);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(0, 0, r * 1.15, r * 1.05, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function eyes(ctx, b, r, count, spread, radius, yOff, color) {
  for (let i = 0; i < count; i++) {
    const ex = (i - (count - 1) / 2) * r * spread;
    ctx.fillStyle = '#fffbe8';
    ctx.beginPath(); ctx.arc(ex, yOff, r * radius, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(ex + Math.sin(0) * 0, yOff, r * radius * 0.5, 0, Math.PI * 2); ctx.fill();
  }
}

function drawGenericBoss(ctx, b, t, r, pulse) {
  const hue = b.def.hue;
  const grd = ctx.createRadialGradient(-r * 0.3, -r * 0.4, r * 0.2, 0, 0, r * 1.3);
  grd.addColorStop(0, hexA(hue, 0.95));
  grd.addColorStop(0.6, hexA(hue, 0.55));
  grd.addColorStop(1, 'rgba(10,8,18,0.9)');
  ctx.fillStyle = grd;
  ctx.beginPath(); ctx.ellipse(0, 0, r * pulse, r * 0.9 * pulse, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(240,235,220,0.85)';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * r * 0.5, -r * 0.55);
    ctx.quadraticCurveTo(side * r * 0.95, -r * 1.25, side * r * 0.45, -r * 1.5);
    ctx.quadraticCurveTo(side * r * 0.68, -r * 0.95, side * r * 0.22, -r * 0.6);
    ctx.fill();
  }
  eyes(ctx, b, r, b.hpFrac > 0.5 ? 2 : 4, 0.34, 0.12, -r * 0.24, b.enraged ? '#ff5a3c' : '#2a1030');
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-r * 0.4, r * 0.28);
  for (let i = 0; i <= 6; i++) ctx.lineTo(-r * 0.4 + (i / 6) * r * 0.8, r * 0.28 + (i % 2 ? 6 : -6));
  ctx.stroke();
}

// Hollowmaw — a bark-and-bone treant with a hollow maw of roots
function drawHollowmaw(ctx, b, t, r, pulse) {
  const hue = b.def.hue;
  // bark body
  const grd = ctx.createRadialGradient(-r * 0.35, -r * 0.45, r * 0.15, 0, 0, r * 1.25);
  grd.addColorStop(0, '#3f6b4e');
  grd.addColorStop(0.55, '#24422f');
  grd.addColorStop(1, '#0d1a12');
  ctx.fillStyle = grd;
  ctx.beginPath(); ctx.ellipse(0, r * 0.05, r * 0.98 * pulse, r * 0.92 * pulse, 0, 0, Math.PI * 2); ctx.fill();
  // root tendrils
  ctx.strokeStyle = '#22392a';
  ctx.lineWidth = r * 0.14;
  ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const ang = Math.PI * 0.18 + (i / 4) * Math.PI * 0.64;
    const sway = Math.sin(t * 1.5 + i) * 0.12;
    ctx.beginPath();
    ctx.moveTo(Math.cos(ang + Math.PI) * r * 0.6, r * 0.4);
    ctx.quadraticCurveTo(Math.cos(ang + Math.PI) * r * 1.3, r * 0.9, Math.cos(ang + Math.PI + sway) * r * 1.75, r * 1.15);
    ctx.stroke();
  }
  // antler branches
  ctx.strokeStyle = '#6b5a3e';
  ctx.lineWidth = r * 0.11;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * r * 0.32, -r * 0.62);
    ctx.quadraticCurveTo(side * r * 0.7, -r * 1.35, side * r * 0.55, -r * 1.75);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(side * r * 0.56, -r * 1.15);
    ctx.lineTo(side * r * 0.95, -r * 1.4);
    ctx.stroke();
  }
  // hollow maw — glowing split
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const maw = ctx.createRadialGradient(0, r * 0.34, r * 0.05, 0, r * 0.34, r * 0.5);
  maw.addColorStop(0, hexA(hue, 0.85));
  maw.addColorStop(1, hexA(hue, 0));
  ctx.fillStyle = maw;
  ctx.beginPath(); ctx.ellipse(0, r * 0.34, r * 0.4, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // teeth
  ctx.fillStyle = '#d9d3bf';
  for (let i = 0; i < 7; i++) {
    const x = -r * 0.32 + (i / 6) * r * 0.64;
    ctx.beginPath(); ctx.moveTo(x - 5, r * 0.16); ctx.lineTo(x + 5, r * 0.16); ctx.lineTo(x, r * 0.34); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x - 5, r * 0.54); ctx.lineTo(x + 5, r * 0.54); ctx.lineTo(x, r * 0.36); ctx.fill();
  }
  eyes(ctx, b, r, 2, 0.36, 0.11, -r * 0.34, b.enraged ? '#ff5a3c' : '#0b2417');
}

// Cindermaw — a hound of slag with a burning throat
function drawCindermaw(ctx, b, t, r, pulse) {
  const hue = b.def.hue;
  const grd = ctx.createLinearGradient(0, -r, 0, r);
  grd.addColorStop(0, '#5a2415');
  grd.addColorStop(0.5, '#33130c');
  grd.addColorStop(1, '#120705');
  ctx.fillStyle = grd;
  ctx.beginPath(); ctx.ellipse(0, r * 0.12, r * 0.95 * pulse, r * 0.78 * pulse, 0, 0, Math.PI * 2); ctx.fill();
  // snout
  ctx.beginPath(); ctx.ellipse(0, r * 0.5, r * 0.5, r * 0.34, 0, 0, Math.PI * 2); ctx.fill();
  // ears
  ctx.beginPath(); ctx.moveTo(-r * 0.62, -r * 0.5); ctx.lineTo(-r * 0.95, -r * 1.28); ctx.lineTo(-r * 0.28, -r * 0.72); ctx.fill();
  ctx.beginPath(); ctx.moveTo(r * 0.62, -r * 0.5); ctx.lineTo(r * 0.95, -r * 1.28); ctx.lineTo(r * 0.28, -r * 0.72); ctx.fill();
  // magma cracks
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = hexA(hue, 0.55 + Math.sin(t * 3) * 0.15);
  ctx.lineWidth = 2.2;
  for (let i = 0; i < 6; i++) {
    const sx = (i - 2.5) * r * 0.26;
    ctx.beginPath();
    ctx.moveTo(sx, -r * 0.5);
    ctx.lineTo(sx + Math.sin(t + i) * 8, -r * 0.05);
    ctx.lineTo(sx + Math.cos(t * 0.7 + i) * 10, r * 0.35);
    ctx.stroke();
  }
  // burning throat
  const th = ctx.createRadialGradient(0, r * 0.55, 0, 0, r * 0.55, r * 0.4);
  th.addColorStop(0, 'rgba(255,220,150,0.9)');
  th.addColorStop(0.4, hexA(hue, 0.6));
  th.addColorStop(1, hexA(hue, 0));
  ctx.fillStyle = th;
  ctx.beginPath(); ctx.ellipse(0, r * 0.55, r * 0.34, r * 0.2, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  eyes(ctx, b, r, 2, 0.38, 0.1, -r * 0.18, b.enraged ? '#fff2b0' : '#ff9d5c');
  // fangs
  ctx.fillStyle = '#efe6cf';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * r * 0.16, r * 0.42); ctx.lineTo(side * r * 0.3, r * 0.42); ctx.lineTo(side * r * 0.22, r * 0.66);
    ctx.fill();
  }
}

// Rimewarden — a tall crowned wraith of ice
function drawRimewarden(ctx, b, t, r, pulse) {
  const hue = b.def.hue;
  // robe
  const robe = ctx.createLinearGradient(0, -r, 0, r * 1.25);
  robe.addColorStop(0, '#4d86a8');
  robe.addColorStop(0.45, '#2c5b74');
  robe.addColorStop(1, 'rgba(14,36,50,0.95)');
  ctx.fillStyle = robe;
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.05);
  ctx.quadraticCurveTo(r * 0.95, -r * 0.4, r * 0.78, r * 1.2);
  ctx.quadraticCurveTo(0, r * 1.38, -r * 0.78, r * 1.2);
  ctx.quadraticCurveTo(-r * 0.95, -r * 0.4, 0, -r * 1.05);
  ctx.fill();
  // icy rim light along the shoulders
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = hexA(hue, 0.55);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-r * 0.86, r * 0.05);
  ctx.quadraticCurveTo(-r * 0.7, -r * 0.72, 0, -r * 1.02);
  ctx.quadraticCurveTo(r * 0.7, -r * 0.72, r * 0.86, r * 0.05);
  ctx.stroke();
  ctx.restore();
  // crown of shards
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 7; i++) {
    const ang = -Math.PI * 0.5 + (i - 3) * 0.3;
    const len = r * (0.42 + (i % 2) * 0.24);
    ctx.fillStyle = hexA(hue, 0.5 + (i % 2) * 0.25);
    ctx.beginPath();
    ctx.moveTo(Math.cos(ang) * r * 0.5, Math.sin(ang) * r * 0.5);
    ctx.lineTo(Math.cos(ang) * (r * 0.5 + len), Math.sin(ang) * (r * 0.5 + len));
    ctx.lineTo(Math.cos(ang + 0.16) * r * 0.55, Math.sin(ang + 0.16) * r * 0.55);
    ctx.fill();
  }
  ctx.restore();
  // hollow face
  ctx.fillStyle = '#06121b';
  ctx.beginPath(); ctx.ellipse(0, -r * 0.42, r * 0.36, r * 0.44, 0, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  eyes(ctx, b, r, 2, 0.16, 0.07, -r * 0.5, b.enraged ? '#ff8a8a' : '#d8f6ff');
  ctx.restore();
  // frost motes
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 9; i++) {
    const ang = t * 0.5 + i * 0.9;
    const rad = r * (1.1 + 0.3 * Math.sin(t + i));
    ctx.fillStyle = hexA(hue, 0.35);
    ctx.beginPath(); ctx.arc(Math.cos(ang) * rad, Math.sin(ang) * rad * 0.7, 2.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// Nul, the Hollow King — a floating crown above an empty void
function drawHollowKing(ctx, b, t, r, pulse) {
  const hue = b.def.hue;
  // void cloak
  const voidg = ctx.createRadialGradient(0, r * 0.1, r * 0.15, 0, r * 0.1, r * 1.2);
  voidg.addColorStop(0, '#0b0517');
  voidg.addColorStop(0.7, '#1b0f33');
  voidg.addColorStop(1, 'rgba(8,4,18,0.2)');
  ctx.fillStyle = voidg;
  ctx.beginPath(); ctx.ellipse(0, r * 0.1, r * 1.02 * pulse, r * 1.05 * pulse, 0, 0, Math.PI * 2); ctx.fill();
  // mantle shoulder plates
  ctx.fillStyle = '#2a1b4d';
  ctx.beginPath();
  ctx.moveTo(-r * 0.95, r * 0.28); ctx.quadraticCurveTo(0, -r * 0.15, r * 0.95, r * 0.28);
  ctx.quadraticCurveTo(0, r * 0.7, -r * 0.95, r * 0.28);
  ctx.fill();
  // crown
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = hexA(hue, 0.85);
  ctx.lineWidth = 3;
  ctx.beginPath();
  const cy = -r * 0.86;
  ctx.moveTo(-r * 0.5, cy + r * 0.28);
  for (let i = 0; i <= 4; i++) {
    ctx.lineTo(-r * 0.5 + (i / 4) * r, cy + (i % 2 ? r * 0.06 : -r * 0.18));
  }
  ctx.stroke();
  // floating crown gem
  const gem = ctx.createRadialGradient(0, cy - r * 0.18, 0, 0, cy - r * 0.18, r * 0.3);
  gem.addColorStop(0, 'rgba(255,255,255,0.95)');
  gem.addColorStop(0.35, hexA(hue, 0.8));
  gem.addColorStop(1, hexA(hue, 0));
  ctx.fillStyle = gem;
  ctx.beginPath(); ctx.arc(0, cy - r * 0.18, r * 0.3, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // hollow mask with three burning eyes
  ctx.fillStyle = '#12081f';
  ctx.beginPath(); ctx.ellipse(0, -r * 0.12, r * 0.42, r * 0.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const eyeCol = b.enraged ? '#ff6b8a' : hue;
  for (const [ex, ey] of [[-r * 0.16, -r * 0.22], [r * 0.16, -r * 0.22], [0, -r * 0.02]]) {
    const eg = ctx.createRadialGradient(ex, ey, 0, ex, ey, r * 0.1);
    eg.addColorStop(0, '#fff');
    eg.addColorStop(0.4, eyeCol);
    eg.addColorStop(1, hexA(eyeCol, 0));
    ctx.fillStyle = eg;
    ctx.beginPath(); ctx.arc(ex, ey, r * 0.1, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  // tendrils of the rift
  ctx.strokeStyle = hexA(hue, 0.35);
  ctx.lineWidth = 2;
  for (let i = 0; i < 5; i++) {
    const ang = Math.PI * 0.15 + (i / 4) * Math.PI * 0.7;
    ctx.beginPath();
    ctx.moveTo(Math.cos(ang) * r * 0.7, r * 0.5);
    ctx.quadraticCurveTo(
      Math.cos(ang) * r * 1.15 + Math.sin(t + i) * 14, r * 0.85,
      Math.cos(ang) * r * 1.35 + Math.sin(t * 1.4 + i) * 22, r * 1.25,
    );
    ctx.stroke();
  }
}

// Aetherwyrm Aurix — a coiled serpent of starfire
function drawAetherwyrm(ctx, b, t, r, pulse) {
  const hue = b.def.hue;
  // coiled body rings
  for (let i = 4; i >= 0; i--) {
    const rr = r * (0.55 + i * 0.14) * pulse;
    const off = i * r * 0.1;
    const grd = ctx.createRadialGradient(-rr * 0.3, -rr * 0.35, rr * 0.1, 0, off + r * 0.15, rr);
    const shade = 0.28 + i * 0.1;
    grd.addColorStop(0, `rgba(255,240,190,${shade})`);
    grd.addColorStop(0.55, hexA(hue, 0.28 + i * 0.06));
    grd.addColorStop(1, 'rgba(30,18,50,0.55)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.ellipse(0, off + r * 0.15 + Math.sin(t * 1.2 + i) * 3, rr, rr * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // dorsal spines
  ctx.fillStyle = hexA(hue, 0.75);
  for (let i = 0; i < 7; i++) {
    const x = (i - 3) * r * 0.28;
    const y = -r * (0.72 + Math.sin(i * 0.9) * 0.12);
    ctx.beginPath();
    ctx.moveTo(x - 4, y + 12); ctx.lineTo(x + 4, y + 12); ctx.lineTo(x + 2, y - r * 0.36);
    ctx.fill();
  }
  // head
  const head = ctx.createRadialGradient(-r * 0.2, -r * 0.5, r * 0.1, 0, -r * 0.35, r * 0.85);
  head.addColorStop(0, '#fff6d0');
  head.addColorStop(0.45, hexA(hue, 0.9));
  head.addColorStop(1, 'rgba(120,70,20,0.85)');
  ctx.fillStyle = head;
  ctx.beginPath(); ctx.ellipse(0, -r * 0.42, r * 0.62 * pulse, r * 0.5 * pulse, 0, 0, Math.PI * 2); ctx.fill();
  // jaw
  const jaw = 0.12 + 0.1 * Math.abs(Math.sin(t * 1.4));
  ctx.beginPath(); ctx.ellipse(0, -r * 0.08, r * 0.42, r * jaw, 0, 0, Math.PI * 2); ctx.fill();
  // horns sweeping back
  ctx.strokeStyle = '#e8d9a8';
  ctx.lineWidth = r * 0.09;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * r * 0.4, -r * 0.62);
    ctx.quadraticCurveTo(side * r * 0.95, -r * 1.1, side * r * 1.1, -r * 0.78);
    ctx.stroke();
  }
  // eyes — molten slits
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const side of [-1, 1]) {
    const eg = ctx.createRadialGradient(side * r * 0.26, -r * 0.5, 0, side * r * 0.26, -r * 0.5, r * 0.16);
    eg.addColorStop(0, '#fff');
    eg.addColorStop(0.4, b.enraged ? '#ff7a3c' : '#ffd36e');
    eg.addColorStop(1, 'rgba(255,150,40,0)');
    ctx.fillStyle = eg;
    ctx.beginPath(); ctx.ellipse(side * r * 0.26, -r * 0.5, r * 0.14, r * 0.08, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  // starfire breath glow
  if (b.breathT != null && b.breathT > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const bg = ctx.createRadialGradient(0, -r * 0.05, 0, 0, -r * 0.05, r * 0.5);
    bg.addColorStop(0, 'rgba(255,250,220,0.9)');
    bg.addColorStop(0.5, hexA(hue, 0.55));
    bg.addColorStop(1, hexA(hue, 0));
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.arc(0, -r * 0.05, r * 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

const BOSS_ART = {
  hollowmaw: drawHollowmaw,
  cindermaw: drawCindermaw,
  rimewarden: drawRimewarden,
  hollowking: drawHollowKing,
  aetherwyrm: drawAetherwyrm,
};

// --------------------------------------------------------------- the world --
export function drawWorldCanvas(ctx, canvas, camera, view) {
  const sx = Math.max(0, camera.x);
  const sy = Math.max(0, camera.y);
  const sw = Math.min(canvas.width, (camera.x + view.w) * (canvas.width / WORLDW_COEF));
  void sx; void sy; void sw;
}

// Canvas is painted at an internal scale; the engine keeps the ratio on the
// world object so camera math stays in world units.
let WORLDW_COEF = 1;
export function setWorldScale(canvas) {
  WORLDW_COEF = canvas.width / 2800;
  return WORLDW_COEF;
}

export function drawLandscape(ctx, canvas, camera, view) {
  const k = canvas.width / 2800;
  const sx = camera.x * k;
  const sy = camera.y * k;
  const sw = view.w * k;
  const sh = view.h * k;
  ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, view.w, view.h);
}

export function drawProp2(ctx, p) {
  drawProp(ctx, p);
}
