// CC0 rigged characters (Quaternius) + CC0 gun models (Kenney / Quaternius), loaded once and cloned.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const BASE = import.meta.env.BASE_URL + 'models/';
// weapon id -> model file. `real` models are realistic PBR guns in metres, origin at the grip, muzzle toward -Z in the file;
// `len` = grip-to-muzzle distance, `fwd` 0.5 so that len * (0.5 + fwd) is the muzzle; `fg` = foregrip distance for the support hand.
export const GUN_FILES = {
  p9: { f: 'real/pistol_ph.glb', real: 1, len: 0.155, fwd: 0.5, fg: 0, kind: 'pistol' },
  hawk: { f: 'real/pistol.glb', real: 1, len: 0.11, fwd: 0.5, fg: 0, kind: 'pistol', s: 1.25 },
  viper: { f: 'real/smg.glb', real: 1, len: 0.39, fwd: 0.5, fg: 0.2 },
  breacher: { f: 'real/pump_shotgun.glb', real: 1, len: 0.445, fwd: 0.5, fg: 0.25 },
  falcon: { f: 'real/rifle.glb', real: 1, len: 0.57, fwd: 0.5, fg: 0.27 },
  tempest: { f: 'real/carbine.glb', real: 1, len: 0.48, fwd: 0.5, fg: 0.24 },
  longbow: { f: 'real/sniper_rifle.glb', real: 1, len: 0.78, fwd: 0.5, fg: 0.3 },
  knife: { f: 'real/knife.glb', real: 1, len: 0.25, fwd: 0.5, fg: 0, knife: 1 },
  nade: { f: 'guns/kenney_weapon-pack_grenade.glb', len: 0.11 },
};
import { softTex } from './textures.js';
const flashMat = new THREE.SpriteMaterial({ map: softTex('rgba(255,240,180,1)', 'rgba(255,160,40,0)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
const store = { chars: {}, guns: {}, ready: false };
const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
const load = (u) => new Promise((res, rej) => loader.load(BASE + u, res, undefined, rej));

// Normalise a gun: barrel along -Z, centred on the grip, scaled to `len` metres.
function prepReal(gltf, cfg) {
  const root = gltf.scene.clone(true), wrap = new THREE.Group(), inner = new THREE.Group(); inner.add(root); wrap.add(inner);
  if (cfg.knife) inner.rotation.x = Math.PI / 2; else inner.rotation.y = cfg.flip ? 0 : Math.PI; // muzzle -> +Z
  inner.scale.setScalar(cfg.s || 1); inner.updateMatrixWorld(true); { const bx = new THREE.Box3().setFromObject(wrap); wrap.userData.top = bx.max.y; wrap.userData.bot = bx.min.y;
    // barrel tip: average of the vertices within 2 cm of the front-most point (muzzle points to +Z here)
    const v = new THREE.Vector3(); let sx = 0, sy = 0, n = 0; const zf = bx.max.z;
    wrap.traverse((o) => { if (!o.isMesh) return; const pa = o.geometry.attributes.position; for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld); if (v.z > zf - 0.02) { sx += v.x; sy += v.y; n++; } } });
    wrap.userData.muz = [n ? sx / n : 0, n ? sy / n : 0, zf]; }
  wrap.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; if (o.material) { o.material = o.material.clone(); o.material.envMapIntensity = 1.2; o.material.roughness = Math.max(0.38, o.material.roughness ?? 1); } } });
  wrap.userData.cfg = cfg; return wrap;
}
function prepGun(gltf, cfg) {
  if (cfg.real) return prepReal(gltf, cfg);
  const root = gltf.scene.clone(true); root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const wrap = new THREE.Group(), inner = new THREE.Group(); inner.add(root); wrap.add(inner);
  // longest axis -> Z
  if (size.x >= size.y && size.x >= size.z) inner.rotation.y = Math.PI / 2; else if (size.y > size.z) inner.rotation.x = Math.PI / 2;
  inner.updateMatrixWorld(true); const b2 = new THREE.Box3().setFromObject(inner), s2 = b2.getSize(new THREE.Vector3()), c2 = b2.getCenter(new THREE.Vector3());
  const k = cfg.len / s2.z; inner.scale.setScalar(k); inner.position.set(-c2.x * k, -c2.y * k, -c2.z * k + cfg.len * (cfg.fwd ?? 0.28));
  inner.updateMatrixWorld(true); const b3 = new THREE.Box3().setFromObject(wrap); wrap.userData.box = b3;
  wrap.traverse((o) => { if (o.isMesh) { o.castShadow = false; if (o.geometry && !o.geometry.userData.nfix) { o.geometry.userData.nfix = 1; } if (o.material) { o.material = o.material.clone(); o.material.metalness = 0.15; o.material.roughness = 0.65; if (cfg.tint) o.material.color.setHex(cfg.tint); } } });
  wrap.userData.cfg = cfg; return wrap;
}

export async function loadModels() {
  if (store.ready) return store;
  const sol = await load('real/Soldier.glb');
  // two team looks from the one realistic rig: shared, tinted materials per team (desert tan raiders, slate-blue guardians)
  for (const [team, col] of [['R', [1.45, 1.25, 0.98]], ['G', [0.98, 1.12, 1.4]]]) {
    const mats = new Map(); const sc = SkeletonUtils.clone(sol.scene);
    sc.traverse((o) => { if (o.isMesh) { o.material = (mats.get(o.material) || mats.set(o.material, o.material.clone()).get(o.material)); } });
    for (const m of mats.values()) { m.color.setRGB(col[0], col[1], col[2], THREE.LinearSRGBColorSpace); m.roughness = 0.8; m.metalness = 0.05; }
    store.chars[team] = { scene: sc, animations: sol.animations };
  }
  const names = Object.keys(GUN_FILES);
  const gl = await Promise.all(names.map((n) => load(GUN_FILES[n].f).catch((e) => { console.error('gun load failed', e); return null; })));
  names.forEach((n, i) => { if (gl[i]) store.guns[n] = prepGun(gl[i], GUN_FILES[n]); });
  store.ready = true; return store;
}
export const models = store;
export const gunProto = (id) => store.guns[id];
export function cloneGun(id) { const p = store.guns[id]; return p ? p.clone(true) : null; }

const clipOf = (gltf, n) => gltf.animations.find((a) => a.name === n);
const TEAM_ARM = { R: 0xd9622b, G: 0x2f7fe0 };
const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
// Realistic rigged soldier (Mixamo rig): Idle / Walk / Run clips on the legs and body, procedural two-bone IK holds the gun,
// spine pitch follows the look direction, procedural recoil, reload and a fall-over death.
export class Soldier {
  constructor(team) {
    const src = store.chars[team];
    this.team = team; this.root = new THREE.Group(); this.model = SkeletonUtils.clone(src.scene); this.model.rotation.y = 0; this.root.add(this.model);
    this.bones = {}; this.model.traverse((o) => { if (o.isMesh || o.isSkinnedMesh) { o.frustumCulled = false; o.castShadow = true; o.receiveShadow = false; } if (o.isBone) this.bones[o.name.replace('mixamorig', '')] = o; });
    this.mixer = new THREE.AnimationMixer(this.model); this.A = {};
    for (const n of ['Idle', 'Walk', 'Run']) { const c = clipOf(src, n); this.A[n] = this.mixer.clipAction(c); this.A[n].play(); this.A[n].weight = n === 'Idle' ? 1 : 0; }
    this.w = { Idle: 1, Walk: 0, Run: 0 }; this.fireT = 0; this.dead = false; this.gunId = null; this.gunObj = null; this.cr = 0; this.aimW = 1; this.deadT = 0; this.kick = 0;
    this.scale = 1.8 / 1.83; this.model.scale.setScalar(this.scale); this.shootDur = 0.12;
    // gun mount on the (unskinned) root at chest height; rotated by pitch every frame
    this.mount = new THREE.Group(); this.mount.position.set(0.06, 1.38, 0); this.root.add(this.mount); this.gunHold = new THREE.Group(); this.mount.add(this.gunHold);
    // team armband + helmet tint patch so the two sides read at a glance
    const band = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.2, 7, 10, 1, true), new THREE.MeshStandardMaterial({ color: TEAM_ARM[team], roughness: 0.6, emissive: TEAM_ARM[team], emissiveIntensity: 0.25, side: THREE.DoubleSide }));
    const ua = this.bones.LeftArm; if (ua) { band.position.set(0, 12, 0); ua.add(band); } this.band = band;
    this.t = [V(), V(), V(), V(), V(), V()]; this.q = [Q(), Q(), Q()];
  }
  holdT() { return 0; }
  setDead(d) {
    if (d === this.dead) return; this.dead = d; this.deadT = 0;
    if (!d) { this.root.rotation.x = 0; this.root.position.y = 0; for (const n of ['Idle', 'Walk', 'Run']) this.A[n].paused = false; }
    else { this.fallDir = Math.random() < 0.5 ? 1 : -1; }
  }
  fire() { this.fireT = this.shootDur; this.flT = 0.05; this.kick = 1; }
  setGun(id) {
    if (id === this.gunId) return; this.gunId = id; if (this.gunObj) { this.gunHold.remove(this.gunObj); this.gunObj = null; }
    const key = id && id.startsWith('nade') ? 'nade' : id; const g = key && cloneGun(key); if (!g) return;
    this.gunObj = g; this.gunCfg = GUN_FILES[key]; g.rotation.y = Math.PI; this.gunHold.add(g); // muzzle -> -Z (forward)
    const pistol = this.gunCfg.kind === 'pistol' || key === 'knife' || key === 'nade';
    this.gunHold.position.set(pistol ? 0.02 : 0.0, pistol ? -0.02 : 0.0, pistol ? -0.36 : -0.1);
    this.muzzle = new THREE.Sprite(flashMat); this.muzzle.visible = false; { const mz = g.userData.muz; if (mz) this.muzzle.position.set(mz[0], mz[1], mz[2] + 0.02); else this.muzzle.position.set(0, 0.02, this.gunCfg.len * (0.5 + (this.gunCfg.fwd ?? 0.28))); } g.add(this.muzzle); this.muzzle.scale.setScalar(0.35);
  }
  // rotate `bone` so the direction from it to `childPos` (world) points at `target` (world)
  aimBone(bone, childPos, target) {
    const p = bone.getWorldPosition(this.t[3]), a = this.t[4].subVectors(childPos, p).normalize(), b = this.t[5].subVectors(target, p).normalize();
    const dq = this.q[0].setFromUnitVectors(a, b), wq = bone.getWorldQuaternion(this.q[1]).premultiply(dq), pq = bone.parent.getWorldQuaternion(this.q[2]).invert();
    bone.quaternion.copy(pq.multiply(wq)); bone.updateMatrixWorld(true);
  }
  ik(side, target, poleOut) {
    const up = this.bones[side + 'Arm'], fo = this.bones[side + 'ForeArm'], ha = this.bones[side + 'Hand']; if (!up || !fo || !ha) return;
    const S = up.getWorldPosition(V()), E = fo.getWorldPosition(V()), H = ha.getWorldPosition(V());
    const L1 = S.distanceTo(E), L2 = E.distanceTo(H); let d = S.distanceTo(target); const dir = V().subVectors(target, S).normalize(); d = Math.min(d, (L1 + L2) * 0.999);
    const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    const pole = poleOut.clone(); pole.sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
    const Ep = S.clone().addScaledVector(dir, a).addScaledVector(pole, h);
    this.aimBone(up, E, Ep); const E2 = fo.getWorldPosition(V()), H2 = ha.getWorldPosition(V()); this.aimBone(fo, H2, S.clone().addScaledVector(dir, d));
    void E2;
  }
  update(dt, speed, cr, pitch, aimGun, reloading) {
    const m = this.mixer;
    if (this.dead) { // fall over, then lie still
      this.deadT += dt; const k = Math.min(1, this.deadT / 0.55), e = k * k * (3 - 2 * k);
      this.root.rotation.x = this.fallDir * e * Math.PI / 2 * 0.96; this.root.position.y = Math.sin(e * Math.PI) * 0.15 - e * 0.05;
      if (this.deadT < 0.6) m.update(dt * 0.5); return;
    }
    this.cr = cr;
    const walkW = THREE.MathUtils.clamp(speed / 2.2, 0, 1) * (speed < 3.6 ? 1 : 1 - THREE.MathUtils.clamp((speed - 3.6) / 1.2, 0, 1));
    const runW = THREE.MathUtils.clamp((speed - 3.6) / 1.2, 0, 1), idleW = Math.max(0, 1 - walkW - runW), k = Math.min(1, dt * 10);
    for (const [n, t] of [['Idle', idleW], ['Walk', walkW], ['Run', runW]]) { this.w[n] += (t - this.w[n]) * k; this.A[n].setEffectiveWeight(Math.max(0.0001, this.w[n])); }
    this.A.Walk.timeScale = THREE.MathUtils.clamp(speed / 1.6, 0.5, 1.6) * (cr > 0.5 ? 0.7 : 1); this.A.Run.timeScale = THREE.MathUtils.clamp(speed / 4.6, 0.7, 1.2);
    if (this.fireT > 0) this.fireT -= dt; this.kick = Math.max(0, this.kick - dt * 10);
    if (this.flT > 0) this.flT -= dt; if (this.muzzle) { this.muzzle.visible = this.flT > 0; this.muzzle.material.rotation = Math.random() * 6; }
    m.update(dt);
    this.root.position.y = -0.49 * cr; // crouch: lower the whole body (legs fold into the floor slightly)
    // spine pitch toward the look direction
    this.root.updateMatrixWorld(true);
    const ax = V().set(1, 0, 0).applyQuaternion(this.root.getWorldQuaternion(Q()));
    for (const [n, f] of [['Spine', 0.25], ['Spine1', 0.3], ['Spine2', 0.25]]) {
      const b = this.bones[n]; if (!b) continue; const pq = b.parent.getWorldQuaternion(Q()).invert(); const a = ax.clone().applyQuaternion(pq);
      b.quaternion.premultiply(Q().setFromAxisAngle(a, pitch * f + (n === 'Spine1' ? -cr * 0.2 : 0))); b.updateMatrixWorld(true);
    }
    // gun mount: chest height, pitched with the look, recoil and reload motion
    const rl = reloading ? 1 : 0; this.rl = (this.rl || 0) + (rl - (this.rl || 0)) * Math.min(1, dt * 8);
    this.mount.position.set(0.12, 1.36 - 0.49 * cr, 0); this.mount.rotation.set(pitch + this.kick * 0.08 - this.rl * 0.5, 0, this.rl * 0.3);
    this.gunHold.position.z = (this.gunCfg?.kind === 'pistol' || this.gunId === 'knife' ? -0.36 : -0.1) + this.kick * 0.03;
    if (!this.gunObj) return;
    // curl the fingers around the grip / foregrip (the clips leave them open)
    const ax2 = 'x', cv = 1;
    for (const side of ['Right', 'Left']) for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) for (let j = 1; j <= 3; j++) { const b = this.bones[side + 'Hand' + f + j]; if (b) b.rotation[ax2] += (side === 'Right' ? 1 : 1) * cv * (j === 1 ? 0.9 : 1.1); }
    this.mount.updateMatrixWorld(true);
    const L = this.gunCfg; const rq = this.root.getWorldQuaternion(Q()), right = V().set(1, 0, 0).applyQuaternion(rq), down = V().set(0, -1, 0);
    const grip = V().set(0, -0.025, 0).applyMatrix4(this.gunObj.matrixWorld);
    this.ik('Right', grip, down.clone().add(right.clone().multiplyScalar(0.8)));
    const fg = L.fg ? V().set(0, -0.03, L.fg).applyMatrix4(this.gunObj.matrixWorld) : V().set(-0.03, -0.05, 0.02).applyMatrix4(this.gunObj.matrixWorld);
    if (this.rl > 0.5) fg.copy(V().set(0, -0.12, 0.05).applyMatrix4(this.gunObj.matrixWorld));
    this.ik('Left', fg, down.clone().add(right.clone().multiplyScalar(-0.8)));
  }
}
export const GUN_ORI = {};
