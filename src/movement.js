// Shared player movement (host simulation + client prediction). Fixed step 1/60.
export const DT = 1 / 60;
export const RADIUS = 0.38, STAND_H = 1.8, CROUCH_H = 1.25, EYE = 1.66, CEYE = 1.12;
export const K = { W: 1, S: 2, A: 4, D: 8, JUMP: 16, CROUCH: 32, WALK: 64, SPRINT: 128, FIRE: 256, ALT: 512, RELOAD: 1024 };
export const RUN = 5.0, GRAV = 15, JUMPV = 5.3;
export const eyeH = (p) => EYE - (EYE - CEYE) * p.cr;
export const bodyH = (p) => STAND_H - (STAND_H - CROUCH_H) * p.cr;
export function move(world, p, inp, dt, speedMul = 1, frozen = false) {
  const k = inp.k | 0;
  let f = (k & K.W ? 1 : 0) - (k & K.S ? 1 : 0), s = (k & K.D ? 1 : 0) - (k & K.A ? 1 : 0);
  if (frozen) { f = 0; s = 0; }
  const wantC = !!(k & K.CROUCH);
  p.cr += ((wantC ? 1 : 0) - p.cr) * Math.min(1, dt * 10); if (Math.abs(p.cr - (wantC ? 1 : 0)) < 0.01) p.cr = wantC ? 1 : 0;
  let speed = RUN * speedMul;
  if (p.cr > 0.5) speed *= 0.45; else if (k & K.WALK) speed *= 0.52; else if ((k & K.SPRINT) && f > 0) speed *= 1.3;
  const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
  let wx = -sy * f + cy * s, wz = -cy * f - sy * s; const l = Math.hypot(wx, wz);
  if (l > 0) { wx = wx / l * speed; wz = wz / l * speed; }
  const acc = p.og ? 11 : 1.6, a = Math.min(1, acc * dt);
  if (p.og || l > 0) { p.vx += (wx - p.vx) * a; p.vz += (wz - p.vz) * a; }
  if ((k & K.JUMP) && p.og && !frozen && p.cr < 0.5) { p.vy = JUMPV; p.og = false; }
  p.vy -= GRAV * dt; if (p.vy < -30) p.vy = -30;
  const ox = p.x, oz = p.z, oy = p.y;
  let nx = p.x + p.vx * dt, nz = p.z + p.vz * dt;
  [nx, nz] = world.collide(nx, nz, p.y, RADIUS);
  if (dt > 0) { p.vx = (nx - ox) / dt * 0.98 + p.vx * 0.02; p.vz = (nz - oz) / dt * 0.98 + p.vz * 0.02; }
  p.x = nx; p.z = nz;
  p.y += p.vy * dt;
  const g = world.ground(nx, nz, Math.max(p.y, oy));
  if (p.y <= g) { p.y = g; if (p.vy < 0) p.vy = 0; p.og = true; }
  else if (p.og && p.vy <= 0 && oy - g < 0.55) { p.y = g; p.vy = 0; p.og = true; }
  else p.og = false;
}
export const headY = (p) => 1.45 * bodyH(p) / 1.8; // centre of the head hitbox above the feet (matches the soldier model's head)
export const HEAD_R = 0.3;
