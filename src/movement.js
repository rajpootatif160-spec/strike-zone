// Shared player movement (host simulation + client prediction). Fixed step 1/60.
export const DT = 1 / 60;
export const RADIUS = 0.38, STAND_H = 1.8, CROUCH_H = 1.25, EYE = 1.66, CEYE = 1.12;
export const K = { W: 1, S: 2, A: 4, D: 8, JUMP: 16, CROUCH: 32, WALK: 64, SPRINT: 128, FIRE: 256, ALT: 512, RELOAD: 1024, USE: 2048 };
export const RUN = 5.0, GRAV = 15, JUMPV = 5.3;
export const eyeH = (p) => EYE - (EYE - CEYE) * p.cr;
export const bodyH = (p) => STAND_H - (STAND_H - CROUCH_H) * p.cr;
export const SLIDE_T = 0.85, SLIDE_MIN = 4.6, SLIDE_BOOST = 7.4, MAX_HOP = 9.5, AIR_CAP = 1.5;
export function move(world, p, inp, dt, speedMul = 1, frozen = false) {
  const k = inp.k | 0;
  let f = (k & K.W ? 1 : 0) - (k & K.S ? 1 : 0), s = (k & K.D ? 1 : 0) - (k & K.A ? 1 : 0);
  if (frozen) { f = 0; s = 0; }
  const cDown = !!(k & K.CROUCH), cEdge = cDown && !p.pc; p.pc = cDown;
  p.sl = p.sl || 0; p.slc = Math.max(0, (p.slc || 0) - dt);
  const hs0 = Math.hypot(p.vx, p.vz);
  // slide: crouch pressed while moving fast on the ground
  if (cEdge && !frozen && p.og && p.sl <= 0 && p.slc <= 0 && hs0 >= SLIDE_MIN) {
    p.sl = SLIDE_T; p.slc = 0.5; const b = Math.max(hs0, SLIDE_BOOST * Math.min(1.1, speedMul + 0.1)) / (hs0 || 1); p.vx *= b; p.vz *= b;
  }
  const sliding = p.sl > 0;
  const wantC = cDown || sliding;
  p.cr += ((wantC ? 1 : 0) - p.cr) * Math.min(1, dt * (sliding ? 18 : 10)); if (Math.abs(p.cr - (wantC ? 1 : 0)) < 0.01) p.cr = wantC ? 1 : 0;
  let speed = RUN * speedMul;
  if (p.cr > 0.5) speed *= 0.45; else if (k & K.WALK) speed *= 0.52; else if ((k & K.SPRINT) && f > 0) speed *= 1.3;
  const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
  let wx = -sy * f + cy * s, wz = -cy * f - sy * s; const l = Math.hypot(wx, wz);
  const dx = l > 0 ? wx / l : 0, dz = l > 0 ? wz / l : 0;
  if (l > 0) { wx = dx * speed; wz = dz * speed; }
  const jumpHeld = !!(k & K.JUMP) && !frozen;
  if (p.og) {
    if (sliding) {
      // low friction glide, slight steering
      p.sl -= dt; const fr = Math.exp(-1.5 * dt); p.vx *= fr; p.vz *= fr;
      if (l > 0) { p.vx += dx * 3 * dt; p.vz += dz * 3 * dt; }
      if (Math.hypot(p.vx, p.vz) < 2.4) p.sl = 0;
    } else if (jumpHeld && p.hop) { /* bunny-hop-lite: held jump keeps momentum through the landing frame */ }
    else { const a = Math.min(1, 11 * dt); p.vx += (wx - p.vx) * a; p.vz += (wz - p.vz) * a; }
    if (jumpHeld && p.cr < 0.5 || (jumpHeld && sliding)) {
      p.vy = JUMPV; p.og = false; p.hop = true;
      if (sliding) { const b = 1.14; p.vx *= b; p.vz *= b; p.sl = 0; p.slc = 0.25; } // slide-jump boost
      const hs = Math.hypot(p.vx, p.vz); if (hs > MAX_HOP) { p.vx *= MAX_HOP / hs; p.vz *= MAX_HOP / hs; }
    }
  } else {
    p.sl = 0;
    if (l > 0) { // air strafing: only accelerate toward the wish direction up to a small cap along it
      const cur = p.vx * dx + p.vz * dz, add = Math.min(AIR_CAP - cur, 46 * dt * speed / 5);
      if (add > 0) { p.vx += dx * add; p.vz += dz * add; const hs = Math.hypot(p.vx, p.vz); if (hs > 12) { p.vx *= 12 / hs; p.vz *= 12 / hs; } }
    }
  }
  p.vy -= GRAV * dt; if (p.vy < -30) p.vy = -30;
  const ox = p.x, oz = p.z, oy = p.y;
  let nx = p.x + p.vx * dt, nz = p.z + p.vz * dt;
  [nx, nz] = world.collide(nx, nz, p.y, RADIUS);
  if (dt > 0) { p.vx = (nx - ox) / dt * 0.98 + p.vx * 0.02; p.vz = (nz - oz) / dt * 0.98 + p.vz * 0.02; }
  p.x = nx; p.z = nz;
  p.y += p.vy * dt;
  const wasOg = p.og, vyBefore = p.vy;
  const g = world.ground(nx, nz, Math.max(p.y, oy));
  if (p.y <= g) { p.y = g; if (p.vy < 0) p.vy = 0; p.og = true; }
  else if (p.og && p.vy <= 0 && oy - g < 0.55) { p.y = g; p.vy = 0; p.og = true; }
  else p.og = false;
  if (p.og && !wasOg) { p.land = Math.min(1, -vyBefore / 9); if (!jumpHeld) p.hop = false; } else if (p.land) p.land = 0;
  if (p.og && !jumpHeld) p.hop = false;
}
export const HEAD_Y = 1.6;
export const headY = (p) => HEAD_Y * bodyH(p) / 1.8; // centre of the head hitbox above the feet (matches the soldier model's head)
export const HEAD_R = 0.24;
