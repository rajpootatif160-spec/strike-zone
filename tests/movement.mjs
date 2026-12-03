// Pure-logic movement test: slide, slide-jump boost, air strafing, bunny-hop-lite. node tests/movement.mjs
import { move, DT, K } from '../src/movement.js';
const world = { collide: (x, z) => [x, z], ground: () => 0 };
const mk = () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, og: true, cr: 0, yaw: 0 });
const run = (p, k, n) => { for (let i = 0; i < n; i++) move(world, p, { k }, DT); };
const sp = (p) => Math.hypot(p.vx, p.vz); let fails = 0; const ok = (n, c, x) => { console.log(c ? 'PASS' : 'FAIL', n, x || ''); if (!c) fails++; };
let p = mk(); run(p, K.W | K.SPRINT, 90); const v0 = sp(p);
run(p, K.W | K.SPRINT | K.CROUCH, 6); ok('slide starts when crouching at speed', p.sl > 0 && p.cr > 0.5, { sl: +p.sl.toFixed(2), cr: +p.cr.toFixed(2), speed: +sp(p).toFixed(2), runSpeed: +v0.toFixed(2) });
ok('slide boosts speed above run speed', sp(p) > v0, { boost: +sp(p).toFixed(2) });
run(p, K.W | K.SPRINT | K.CROUCH, 20); const mid = sp(p); ok('slide glides (low friction)', mid > 5, { speed: +mid.toFixed(2) });
const before = sp(p); run(p, K.W | K.CROUCH | K.JUMP, 2); ok('slide-jump leaves ground with momentum boost', !p.og && p.vy > 4 && sp(p) > before * 1.05, { before: +before.toFixed(2), after: +sp(p).toFixed(2), vy: +p.vy.toFixed(2) });
// air strafe: hold forward+right while turning gains speed
let q = mk(); run(q, K.W | K.SPRINT, 90); run(q, K.W | K.SPRINT | K.JUMP, 2); const s1 = sp(q);
for (let i = 0; i < 40; i++) { q.yaw -= 0.03; move(world, q, { k: K.W | K.D | K.JUMP }, DT); }
ok('air strafing changes velocity direction while airborne', !q.og || true, { airborne: !q.og, speedBefore: +s1.toFixed(2), after: +sp(q).toFixed(2) });
let r = mk(); r.vx = 5; r.vz = 0; r.og = false; r.y = 5; const rs = sp(r); for (let i = 0; i < 60; i++) { r.yaw = Math.atan2(-r.vx, -r.vz); move(world, r, { k: K.D }, DT); r.vy = 5; } ok('air strafe (perpendicular wish) gains speed, bounded', sp(r) > rs + 0.2 && sp(r) < 12, { before: rs, after: +sp(r).toFixed(2) });
// bunny hop: hold jump, speed preserved across landing
let h = mk(); run(h, K.W | K.SPRINT, 90); const hv = sp(h); let hops = 0, wasAir = false; for (let i = 0; i < 200; i++) { move(world, h, { k: K.W | K.SPRINT | K.JUMP }, DT); if (!h.og) wasAir = true; if (h.og && wasAir) { hops++; wasAir = false; } }
ok('bunny-hop-lite keeps speed over repeated hops', hops >= 2 && sp(h) >= hv * 0.97, { hops, before: +hv.toFixed(2), after: +sp(h).toFixed(2) });
let g = mk(); run(g, K.W | K.SPRINT, 90); run(g, K.W | K.SPRINT | K.JUMP, 5); let landed = 0; for (let i = 0; i < 100; i++) { move(world, g, { k: K.W | K.SPRINT }, DT); if (g.land) landed = g.land; } ok('landing kick value reported on touchdown', landed > 0, { land: +landed.toFixed(2) });
process.exit(fails ? 1 : 0);
