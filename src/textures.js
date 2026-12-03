// Procedural canvas textures (no external image assets).
import * as THREE from 'three';
import { rng } from './maps.js';
const cache = new Map();
const hex = (c) => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
function noise(ctx, S, r, base, amt, n = 4000, size = 2) { for (let i = 0; i < n; i++) { const v = (r() - 0.5) * amt; ctx.fillStyle = css(base.map((x) => Math.max(0, Math.min(255, x + v)))); ctx.fillRect(r() * S, r() * S, size, size); } }
export function makeTex(kind, c1, c2, seed = 1, aniso = 4) {
  const key = [kind, c1, c2].join('|'); if (cache.has(key)) return cache.get(key);
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d');
  const a = hex(c1), b = hex(c2), r = rng(seed * 997 + kind.length * 31);
  x.fillStyle = css(a); x.fillRect(0, 0, S, S);
  const lines = (n, horiz, col, w = 2) => { x.fillStyle = css(col); for (let i = 0; i < n; i++) { const p = Math.floor(i * S / n); horiz ? x.fillRect(0, p, S, w) : x.fillRect(p, 0, w, S); } };
  switch (kind) {
    case 'sand': case 'snow': case 'gravel': case 'asphalt': case 'carpet':
      noise(x, S, r, a, kind === 'gravel' ? 70 : kind === 'snow' ? 18 : 40, 9000, kind === 'gravel' ? 3 : 2);
      for (let i = 0; i < 14; i++) { x.fillStyle = css(b, 0.12); x.beginPath(); x.ellipse(r() * S, r() * S, 20 + r() * 40, 8 + r() * 20, r() * 3, 0, 7); x.fill(); }
      if (kind === 'asphalt') { x.fillStyle = 'rgba(255,220,80,0.5)'; x.fillRect(S / 2 - 3, 0, 6, S * 0.4); x.fillRect(S / 2 - 3, S * 0.6, 6, S * 0.4); }
      break;
    case 'grass':
      noise(x, S, r, a, 40, 6000, 2); for (let i = 0; i < 1600; i++) { x.strokeStyle = css(mix(a, b, r()), 0.8); x.beginPath(); const px = r() * S, py = r() * S; x.moveTo(px, py); x.lineTo(px + (r() - 0.5) * 4, py - 4 - r() * 5); x.stroke(); }
      for (let i = 0; i < 8; i++) { x.fillStyle = 'rgba(120,95,60,0.18)'; x.beginPath(); x.ellipse(r() * S, r() * S, 18 + r() * 30, 10 + r() * 15, r() * 3, 0, 7); x.fill(); }
      break;
    case 'concrete': case 'drywall':
      noise(x, S, r, a, kind === 'drywall' ? 10 : 30, 7000); lines(2, true, b, 2); lines(2, false, b, 2);
      for (let i = 0; i < 6; i++) { x.strokeStyle = css(b, 0.4); x.beginPath(); let px = r() * S, py = r() * S; x.moveTo(px, py); for (let j = 0; j < 5; j++) { px += (r() - 0.5) * 30; py += r() * 20; x.lineTo(px, py); } x.stroke(); }
      if (kind === 'drywall') { x.fillStyle = css(b); x.fillRect(0, S - 18, S, 18); }
      break;
    case 'plaster': case 'timber':
      noise(x, S, r, a, 26, 8000, 3);
      for (let i = 0; i < 10; i++) { x.fillStyle = css(b, 0.15 + r() * 0.15); x.beginPath(); x.ellipse(r() * S, r() * S, 10 + r() * 40, 6 + r() * 18, 0, 0, 7); x.fill(); }
      x.fillStyle = css(b, 0.6); x.fillRect(0, S - 22, S, 22);
      if (kind === 'timber') { x.fillStyle = css(b); x.fillRect(0, 0, S, 14); x.fillRect(0, S - 14, S, 14); x.fillRect(0, 0, 14, S); x.fillRect(S - 14, 0, 14, S); x.save(); x.translate(S / 2, S / 2); x.rotate(0.8); x.fillRect(-S, -7, S * 2, 14); x.restore(); }
      break;
    case 'brick': case 'blocks': case 'temple': case 'walltiles': case 'tiles': case 'stone': case 'cobble': {
      const rows = kind === 'brick' ? 10 : kind === 'walltiles' || kind === 'tiles' ? 8 : kind === 'cobble' ? 7 : 5, cols = kind === 'brick' ? 4 : kind === 'walltiles' || kind === 'tiles' ? 8 : kind === 'cobble' ? 6 : 3;
      const h = S / rows, w = S / cols;
      x.fillStyle = css(kind === 'walltiles' || kind === 'tiles' ? mix(a, [40, 40, 40], 0.4) : b); x.fillRect(0, 0, S, S);
      for (let j = 0; j < rows; j++) for (let i = -1; i < cols + 1; i++) {
        const off = (kind === 'tiles' || kind === 'walltiles') ? 0 : (j % 2) * w / 2;
        const col = kind === 'walltiles' && j < 2 ? b : mix(a, b, r() * 0.35);
        x.fillStyle = css(col.map((v) => v + (r() - 0.5) * 20)); x.fillRect(i * w + off + 2, j * h + 2, w - 4, h - 4);
      }
      noise(x, S, r, a, 30, 2500, 2);
      if (kind === 'temple') for (let i = 0; i < 30; i++) { x.fillStyle = 'rgba(70,110,40,0.35)'; x.beginPath(); x.ellipse(r() * S, r() * S * 0.4 + (r() < 0.5 ? S * 0.6 : 0), 6 + r() * 14, 4 + r() * 8, 0, 0, 7); x.fill(); }
      break; }
    case 'metal': case 'container': case 'neonwall': {
      const n = kind === 'container' ? 16 : 8; for (let i = 0; i < n; i++) { x.fillStyle = css(i % 2 ? b : a); x.fillRect(i * S / n, 0, S / n, S); x.fillStyle = 'rgba(255,255,255,0.08)'; x.fillRect(i * S / n, 0, 2, S); }
      noise(x, S, r, a, 20, 2000, 2); for (let i = 0; i < 12; i++) { x.fillStyle = 'rgba(110,60,30,0.15)'; x.fillRect(r() * S, r() * S, 4 + r() * 20, 10 + r() * 40); }
      if (kind === 'neonwall') { x.fillStyle = css(a); x.fillRect(0, 0, S, S); noise(x, S, r, a, 16, 3000); x.fillStyle = css(b); x.shadowColor = css(b); x.shadowBlur = 12; x.fillRect(0, S * 0.3, S, 6); x.fillStyle = '#46e0ff'; x.shadowColor = '#46e0ff'; x.fillRect(0, S * 0.7, S, 4); x.shadowBlur = 0; }
      break; }
    case 'planks': case 'fence': {
      const n = 6; for (let i = 0; i < n; i++) { x.fillStyle = css(mix(a, b, r() * 0.5)); x.fillRect(0, i * S / n, S, S / n - 3); x.fillStyle = css(b); x.fillRect(0, (i + 1) * S / n - 3, S, 3); for (let k = 0; k < 30; k++) { x.fillStyle = css(b, 0.25); x.fillRect(r() * S, i * S / n + r() * (S / n - 4), 20 + r() * 50, 1); } }
      if (kind === 'fence') { x.clearRect(0, 0, S, S); x.fillStyle = css(a); for (let i = 0; i < 5; i++) x.fillRect(i * S / 5 + 8, 0, S / 5 - 16, S); x.fillStyle = css(b); x.fillRect(0, S * 0.2, S, 16); x.fillRect(0, S * 0.7, S, 16); }
      break; }
    case 'rock': case 'snowwall':
      noise(x, S, r, a, 50, 9000, 3);
      for (let i = 0; i < 40; i++) { x.strokeStyle = css(b, 0.5); x.lineWidth = 1 + r() * 2; x.beginPath(); const py = r() * S; x.moveTo(0, py); for (let px = 0; px <= S; px += 32) x.lineTo(px, py + (r() - 0.5) * 14); x.stroke(); }
      if (kind === 'snowwall') { x.fillStyle = 'rgba(255,255,255,0.75)'; x.fillRect(0, 0, S, 50); }
      break;
    case 'crate': case 'hay': case 'desk': case 'vent': case 'vending': case 'cubicle': case 'roof':
      if (kind === 'crate') { noise(x, S, r, a, 30, 4000); x.strokeStyle = css(b); x.lineWidth = 18; x.strokeRect(9, 9, S - 18, S - 18); x.lineWidth = 14; x.beginPath(); x.moveTo(16, 16); x.lineTo(S - 16, S - 16); x.moveTo(S - 16, 16); x.lineTo(16, S - 16); x.stroke(); for (let i = 1; i < 5; i++) { x.fillStyle = css(b, 0.35); x.fillRect(18, i * S / 5, S - 36, 2); } }
      else if (kind === 'hay') { for (let i = 0; i < 3000; i++) { x.strokeStyle = css(mix(a, b, r()), 0.9); x.beginPath(); const px = r() * S, py = r() * S; x.moveTo(px, py); x.lineTo(px + (r() - 0.5) * 18, py + (r() - 0.5) * 6); x.stroke(); } x.fillStyle = css(b, 0.8); x.fillRect(0, S * 0.3, S, 6); x.fillRect(0, S * 0.7, S, 6); }
      else if (kind === 'desk') { noise(x, S, r, a, 20, 3000); x.fillStyle = css(b); x.fillRect(0, 0, S, 26); x.fillRect(0, 0, 14, S); x.fillRect(S - 14, 0, 14, S); x.fillStyle = 'rgba(0,0,0,0.3)'; x.fillRect(40, 70, S - 80, 4); x.fillRect(40, 150, S - 80, 4); }
      else if (kind === 'vent') { noise(x, S, r, a, 20, 3000); x.fillStyle = css(b); for (let i = 0; i < 12; i++) x.fillRect(20, 20 + i * 18, S - 40, 8); x.strokeStyle = css(b); x.lineWidth = 8; x.strokeRect(4, 4, S - 8, S - 8); }
      else if (kind === 'vending') { x.fillStyle = css(a); x.fillRect(0, 0, S, S); x.fillStyle = '#1b1f2a'; x.fillRect(24, 24, S * 0.6, S * 0.7); for (let j = 0; j < 5; j++) for (let i = 0; i < 4; i++) { x.fillStyle = ['#ffd23f', '#3fa7ff', '#ff5a5a', '#7dff7a'][(i + j) % 4]; x.fillRect(34 + i * 34, 34 + j * 34, 24, 22); } x.fillStyle = css(b); x.fillRect(S * 0.72, 40, 40, 70); }
      else if (kind === 'cubicle') { noise(x, S, r, a, 16, 5000); x.fillStyle = css(b); x.fillRect(0, 0, S, 14); x.fillRect(0, 0, 10, S); x.fillRect(S - 10, 0, 10, S); }
      else if (kind === 'roof') { for (let j = 0; j < 12; j++) for (let i = 0; i < 9; i++) { x.fillStyle = css(mix(a, b, r() * 0.6)); x.fillRect(i * 30 + (j % 2) * 15, j * 22, 28, 20); } }
      break;
    case 'windows': {
      x.fillStyle = css(a); x.fillRect(0, 0, S, S); const n = 6, m = 10;
      for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const lit = r() < 0.45; x.fillStyle = lit ? css(mix(b, [255, 240, 200], r() * 0.4)) : css(mix(a, [0, 0, 0], 0.4)); x.fillRect(i * S / n + 6, j * S / m + 5, S / n - 12, S / m - 10); }
      break; }
    default: noise(x, S, r, a, 30, 5000);
  }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
  t.userData.kind = kind; t.userData.c1 = typeof c1 === 'string' ? c1 : '#' + (+c1).toString(16).padStart(6, '0');
  cache.set(key, t); return t;
}
export function siteTex(letter, color) {
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d');
  x.strokeStyle = color; x.lineWidth = 10; x.globalAlpha = 0.85; x.strokeRect(10, 10, S - 20, S - 20);
  x.font = 'bold 170px Impact, Arial Black, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = color; x.fillText(letter, S / 2, S / 2 + 8);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export function softTex(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const key = 'soft' + inner + outer; if (cache.has(key)) return cache.get(key);
  const S = 64, cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d');
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); g.addColorStop(0, inner); g.addColorStop(1, outer); x.fillStyle = g; x.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(cv); cache.set(key, t); return t;
}
export function holeTex() {
  if (cache.has('hole')) return cache.get('hole');
  const S = 64, cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 30); g.addColorStop(0, 'rgba(10,10,10,1)'); g.addColorStop(0.35, 'rgba(25,22,20,0.95)'); g.addColorStop(0.6, 'rgba(60,55,50,0.4)'); g.addColorStop(1, 'rgba(60,55,50,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S); const t = new THREE.CanvasTexture(cv); cache.set('hole', t); return t;
}

// built-in spray designs (drawn on canvas, 6 variants)
export function sprayTex(i) {
  const key = 'spray' + i; if (cache.has(key)) return cache.get(key);
  const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d'); x.lineCap = 'round'; x.lineJoin = 'round';
  const col = ['#ff3b3b', '#ffd23a', '#3dd6ff', '#7dff6a', '#ff7be0', '#ffffff'][i % 6]; x.strokeStyle = col; x.fillStyle = col; x.lineWidth = 9; x.shadowColor = col; x.shadowBlur = 6;
  if (i % 6 === 0) { x.beginPath(); x.arc(64, 56, 34, 0, 7); x.stroke(); x.fillRect(46, 52, 12, 14); x.fillRect(70, 52, 12, 14); x.beginPath(); x.moveTo(50, 98); x.lineTo(78, 98); x.moveTo(56, 90); x.lineTo(56, 104); x.moveTo(72, 90); x.lineTo(72, 104); x.stroke(); } // skull
  else if (i % 6 === 1) { x.beginPath(); x.arc(64, 64, 48, 0, 7); x.stroke(); x.beginPath(); x.arc(64, 70, 28, 0.15 * Math.PI, 0.85 * Math.PI); x.stroke(); x.beginPath(); x.arc(46, 50, 5, 0, 7); x.arc(82, 50, 5, 0, 7); x.fill(); } // smiley
  else if (i % 6 === 2) { x.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? 24 : 54; x.lineTo(64 + Math.cos(a) * r, 66 + Math.sin(a) * r); } x.closePath(); x.stroke(); } // star
  else if (i % 6 === 3) { x.beginPath(); x.moveTo(64, 104); x.bezierCurveTo(8, 64, 24, 14, 64, 44); x.bezierCurveTo(104, 14, 120, 64, 64, 104); x.stroke(); } // heart
  else if (i % 6 === 4) { x.font = 'bold 76px system-ui'; x.textAlign = 'center'; x.fillText('GG', 64, 88); } // GG
  else { x.beginPath(); x.arc(64, 64, 40, 0, 7); x.moveTo(64, 8); x.lineTo(64, 40); x.moveTo(64, 88); x.lineTo(64, 120); x.moveTo(8, 64); x.lineTo(40, 64); x.moveTo(88, 64); x.lineTo(120, 64); x.stroke(); } // crosshair
  const tex = new THREE.CanvasTexture(cv); cache.set(key, tex); return tex;
}
