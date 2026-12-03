// All sounds are synthesized with WebAudio (no audio files).
let ctx, master, vol = 0.7, noiseBuf;
function C() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); master = ctx.createGain(); master.gain.value = vol; const comp = ctx.createDynamicsCompressor(); master.connect(comp).connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } catch { return null; } }
  if (ctx.state === 'suspended') ctx.resume(); return ctx;
}
export const unlock = () => C();
export const setVolume = (v) => { vol = v; if (master) master.gain.value = v; };
function tone(f, d, type = 'sine', v = 0.2, at = 0, to, dest) {
  const c = C(); if (!c) return; const t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(dest || master); o.start(t); o.stop(t + d + 0.05);
}
function noise(d, v = 0.3, at = 0, type = 'lowpass', f = 2000, q = 0.7, f2, dest) {
  const c = C(); if (!c) return; const t = c.currentTime + at, s = c.createBufferSource(), g = c.createGain(), fl = c.createBiquadFilter();
  s.buffer = noiseBuf; s.loop = true; fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q; if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + d);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  s.connect(fl).connect(g).connect(dest || master); s.start(t, Math.random()); s.stop(t + d + 0.05);
}
const GUNS = {
  rifle: (v) => { noise(0.16, 0.9 * v, 0, 'lowpass', 3200, 0.7, 500); tone(110, 0.12, 'triangle', 0.6 * v, 0, 45); noise(0.35, 0.12 * v, 0.03, 'bandpass', 900); },
  rifle2: (v) => { noise(0.14, 0.85 * v, 0, 'lowpass', 4200, 0.7, 700); tone(130, 0.1, 'triangle', 0.5 * v, 0, 50); noise(0.3, 0.1 * v, 0.03, 'bandpass', 1300); },
  smg: (v) => { noise(0.08, 0.75 * v, 0, 'lowpass', 4500, 0.7, 900); tone(160, 0.07, 'square', 0.25 * v, 0, 70); },
  pistol: (v) => { noise(0.1, 0.8 * v, 0, 'lowpass', 5000, 0.7, 800); tone(190, 0.08, 'triangle', 0.4 * v, 0, 80); },
  deagle: (v) => { noise(0.25, 1 * v, 0, 'lowpass', 2600, 0.7, 300); tone(80, 0.22, 'triangle', 0.8 * v, 0, 35); noise(0.5, 0.15 * v, 0.05, 'bandpass', 700); },
  shotgun: (v) => { noise(0.35, 1 * v, 0, 'lowpass', 2000, 0.6, 200); tone(60, 0.3, 'sine', 0.9 * v, 0, 30); setTimeout(() => { noise(0.06, 0.25 * v, 0.25, 'bandpass', 1800); noise(0.06, 0.25 * v, 0.4, 'bandpass', 1400); }, 0); },
  sniper: (v) => { noise(0.06, 1 * v, 0, 'highpass', 2500); noise(0.5, 1 * v, 0, 'lowpass', 1800, 0.6, 150); tone(48, 0.5, 'sine', 1 * v, 0, 25); noise(1.2, 0.18 * v, 0.1, 'bandpass', 500); },
};
export function play(kind, v = 1) {
  if (!Number.isFinite(v) || v < 0.02 || !C()) return;
  if (GUNS[kind]) return GUNS[kind](v);
  switch (kind) {
    case 'knife': noise(0.18, 0.4 * v, 0, 'bandpass', 600, 2, 3500); break;
    case 'knifehit': tone(180, 0.1, 'sine', 0.5 * v, 0, 80); noise(0.08, 0.4 * v, 0, 'lowpass', 900); break;
    case 'hit': tone(1500, 0.05, 'square', 0.12 * v); noise(0.05, 0.3 * v, 0, 'bandpass', 2200, 3); tone(300, 0.06, 'triangle', 0.3 * v, 0, 120); break;
    case 'head': tone(2900, 0.2, 'sine', 0.3 * v); tone(1450, 0.25, 'sine', 0.15 * v, 0.02); tone(4300, 0.12, 'sine', 0.08 * v, 0.01); noise(0.05, 0.3 * v, 0, 'bandpass', 3000, 3); break;
    case 'kill': tone(660, 0.08, 'triangle', 0.25 * v); tone(990, 0.1, 'triangle', 0.25 * v, 0.07); tone(1480, 0.28, 'sine', 0.28 * v, 0.14); tone(120, 0.15, 'sine', 0.4 * v, 0, 60); break;
    case 'beep': tone(1500, 0.08, 'square', 0.2 * v); break;
    case 'streak': [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, 'sawtooth', 0.09 * v, i * 0.07)); tone(80, 0.5, 'sine', 0.5 * v, 0, 40); break;
    case 'tag': tone(1800, 0.06, 'square', 0.1 * v); tone(2400, 0.1, 'square', 0.1 * v, 0.05); break;
    case 'spray': noise(0.5, 0.25 * v, 0, 'highpass', 3500, 0.5, 6000); break;
    case 'slide': noise(0.6, 0.3 * v, 0, 'bandpass', 700, 1, 200); break;
    case 'point': tone(740, 0.12, 'sine', 0.15 * v); tone(1100, 0.2, 'sine', 0.12 * v, 0.08); break;
    case 'hurt': tone(90, 0.2, 'sine', 0.6 * v, 0, 50); noise(0.12, 0.25 * v, 0, 'lowpass', 600); break;
    case 'reload': noise(0.04, 0.3 * v, 0.05, 'bandpass', 2500, 3); noise(0.05, 0.35 * v, 0.6, 'bandpass', 1800, 3); noise(0.05, 0.4 * v, 1.2, 'bandpass', 3000, 3); break;
    case 'dry': noise(0.03, 0.3 * v, 0, 'bandpass', 3500, 4); break;
    case 'switch': noise(0.04, 0.25 * v, 0, 'bandpass', 2200, 3); noise(0.04, 0.2 * v, 0.12, 'bandpass', 1600, 3); break;
    case 'step': noise(0.07, 0.22 * v, 0, 'lowpass', 500 + Math.random() * 300); break;
    case 'land': noise(0.12, 0.35 * v, 0, 'lowpass', 400); break;
    case 'he': noise(1.4, 1.2 * v, 0, 'lowpass', 900, 0.6, 80); tone(42, 0.9, 'sine', 1 * v, 0, 25); break;
    case 'flash': noise(0.12, 0.8 * v, 0, 'highpass', 2000); tone(55, 0.2, 'sine', 0.5 * v, 0, 30); break;
    case 'smoke': noise(1.8, 0.35 * v, 0, 'highpass', 1500, 0.5, 4000); break;
    case 'ring': tone(3200, 2.5, 'sine', 0.12 * v); break;
    case 'bounce': tone(1200 + Math.random() * 600, 0.05, 'triangle', 0.15 * v); break;
    case 'throw': noise(0.15, 0.25 * v, 0, 'bandpass', 900, 1.5, 2400); break;
    case 'buy': tone(1046, 0.07, 'square', 0.08 * v); tone(1568, 0.1, 'square', 0.08 * v, 0.06); break;
    case 'deny': tone(200, 0.15, 'sawtooth', 0.1 * v); break;
    case 'round': [523, 659, 784].forEach((f, i) => tone(f, 0.18, 'triangle', 0.18 * v, i * 0.09)); break;
    case 'go': tone(880, 0.25, 'square', 0.12 * v); tone(1320, 0.3, 'square', 0.1 * v, 0.1); break;
    case 'win': [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.35, 'triangle', 0.2 * v, i * 0.1)); break;
    case 'lose': [392, 330, 262, 196].forEach((f, i) => tone(f, 0.35, 'sine', 0.2 * v, i * 0.13)); break;
    case 'chat': tone(660, 0.08, 'sine', 0.1 * v); tone(990, 0.1, 'sine', 0.08 * v, 0.06); break;
    case 'click': tone(1200, 0.03, 'square', 0.06 * v); break;
  }
}
