// CC0 rigged characters (Quaternius) + CC0 gun models (Kenney / Quaternius), loaded once and cloned.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

const BASE = import.meta.env.BASE_URL + 'models/';
// weapon id -> model file, target length (m, along barrel), grip offset (fraction of length along the barrel from the rear)
export const GUN_FILES = {
  p9: { f: 'guns/kenney_weapon-pack_pistol.glb', len: 0.34, fwd: 0.32, tint: 0x555a63 },
  hawk: { f: 'guns/quaternius_toon-shooter-kit_Pistol.glb', len: 0.38, fwd: 0.32 },
  viper: { f: 'guns/kenney_space-kit_weapon_rifle.glb', len: 0.44, tint: 0x6a7280 },
  breacher: { f: 'guns/kenney_weapon-pack_shotgun.glb', len: 0.85 },
  falcon: { f: 'guns/quaternius_zombie-apocalypse-kit_Rifle.glb', len: 0.85 },
  tempest: { f: 'guns/quaternius_zombie-apocalypse-kit_Rifle.glb', len: 0.78 },
  longbow: { f: 'guns/kenney_weapon-pack_sniper.glb', len: 1.1 },
  knife: { f: 'guns/kenney_weapon-pack_knife_sharp.glb', len: 0.26 },
  nade: { f: 'guns/kenney_weapon-pack_grenade.glb', len: 0.11 },
};
import { softTex } from './textures.js';
const flashMat = new THREE.SpriteMaterial({ map: softTex('rgba(255,240,180,1)', 'rgba(255,160,40,0)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
const store = { chars: {}, guns: {}, ready: false };
const loader = new GLTFLoader();
const load = (u) => new Promise((res, rej) => loader.load(BASE + u, res, undefined, rej));

// Normalise a gun: barrel along -Z, centred on the grip, scaled to `len` metres.
function prepGun(gltf, cfg) {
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
  const [r, g] = await Promise.all([load('Soldier_Male.glb'), load('BlueSoldier_Male.glb')]);
  store.chars.R = r; store.chars.G = g;
  const names = Object.keys(GUN_FILES);
  const gl = await Promise.all(names.map((n) => load(GUN_FILES[n].f).catch((e) => { console.error('gun load failed', e); return null; })));
  names.forEach((n, i) => { if (gl[i]) store.guns[n] = prepGun(gl[i], GUN_FILES[n]); });
  // team materials (shared by every clone of that team)
  const tint = (gltf, team) => {
    const mats = new Map();
    gltf.scene.traverse((o) => { if (o.isMesh) { const arr = Array.isArray(o.material) ? o.material : [o.material]; o.material = arr.map((m) => { if (!mats.has(m)) { const c = m.clone(); mats.set(m, c); } return mats.get(m); }); if (o.material.length === 1) o.material = o.material[0]; } });
    if (team === 'R') for (const m of mats.values()) { const n = m.name; if (n === 'Main') m.color.setHex(0xc9a063); else if (n === 'Helmet') m.color.setHex(0xe07a2e); else if (n === 'DarkGreen') m.color.setHex(0x8a5a2a); else if (n === 'Black') m.color.setHex(0x2b2118); }
    for (const m of mats.values()) if (m.name === 'Skin') m.color.setHex(0xb9835e);
    if (team === 'G') for (const m of mats.values()) { const n = m.name; if (n === 'Main') m.color.setHex(0x1f5fb0); else if (n === 'Helmet') m.color.setHex(0x16335e); else if (n === 'Grey') m.color.setHex(0x5e7a99); }
    for (const m of mats.values()) { m.metalness = 0; m.roughness = 0.85; }
    return mats;
  };
  tint(store.chars.R, 'R'); tint(store.chars.G, 'G');
  store.ready = true; return store;
}
export const models = store;
export const gunProto = (id) => store.guns[id];
export function cloneGun(id) { const p = store.guns[id]; return p ? p.clone(true) : null; }

const UPPER = /^(Abdomen|Torso|Neck|Head|Shoulder[LR]|UpperArm[LR]|LowerArm[LR]|Fist[LR])$/;
const clipOf = (gltf, n) => gltf.animations.find((a) => a.name === n);

// A rigged soldier instance
export class Soldier {
  constructor(team) {
    const src = store.chars[team];
    this.team = team; this.root = new THREE.Group(); this.model = SkeletonUtils.clone(src.scene); this.model.rotation.y = Math.PI; this.root.add(this.model);
    this.model.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; o.receiveShadow = false; } if (o.isBone) this.bones = this.bones || {}, this.bones[o.name] = o; });
    this.mixer = new THREE.AnimationMixer(this.model); this.A = {};
    for (const n of ['Idle', 'Walk', 'Run', 'Death', 'Walk_Carry', 'Run_Carry']) { const c = clipOf(src, n); if (c) this.A[n] = this.mixer.clipAction(c); }
    const shoot = clipOf(src, 'Shoot_OneHanded');
    // upper-body-only aim layer built from the one-handed shoot clip
    const upper = new THREE.AnimationClip('AimUpper', shoot.duration, shoot.tracks.filter((t) => UPPER.test(t.name.split('.')[0])));
    this.A.Aim = this.mixer.clipAction(upper); this.A.Aim.setLoop(THREE.LoopOnce, 1); this.A.Aim.clampWhenFinished = true;
    this.shootDur = shoot.duration;
    this.A.Death.setLoop(THREE.LoopOnce, 1); this.A.Death.clampWhenFinished = true;
    for (const n of ['Idle', 'Walk', 'Run']) { this.A[n].play(); this.A[n].weight = n === 'Idle' ? 1 : 0; }
    this.A.Aim.play(); this.A.Aim.paused = true; this.A.Aim.time = this.holdT(); this.A.Aim.weight = 1;
    this.w = { Idle: 1, Walk: 0, Run: 0 }; this.fireT = 0; this.dead = false; this.gunId = null; this.gunObj = null; this.reload = 0; this.cr = 0; this.aimW = 1;
    this.pitch = 0; this.hand = this.bones.FistR; this.tmpQ = new THREE.Quaternion(); this.tmpV = new THREE.Vector3(); this.tmpQ2 = new THREE.Quaternion();
    this.scale = 0.94; this.model.scale.setScalar(this.scale);
  }
  holdT() { return this.shootDur * (window.__HOLD ?? 0.5); }
  setDead(d) {
    if (d === this.dead) return; this.dead = d;
    if (d) { for (const n of ['Idle', 'Walk', 'Run']) this.A[n].weight = 0; this.A.Aim.weight = 0; this.A.Death.reset().setEffectiveWeight(1).play(); if (this.gunObj) this.gunObj.visible = true; }
    else { this.A.Death.stop(); this.root.rotation.x = 0; }
  }
  fire() { this.fireT = this.shootDur; this.flT = 0.05; }
  setGun(id) {
    if (id === this.gunId) return; this.gunId = id; if (this.gunObj) { this.hand.remove(this.gunObj); this.gunObj = null; }
    const key = id && id.startsWith('nade') ? 'nade' : id; const g = key && cloneGun(key); if (!g) return;
    this.gunObj = g; this.hand.add(g);
    this.muzzle = new THREE.Sprite(flashMat); this.muzzle.visible = false; const L = GUN_FILES[key].len; this.muzzle.position.set(0, 0, L * (0.5 + (GUN_FILES[key].fwd ?? 0.28))); g.add(this.muzzle);
    const ori = GUN_ORI[key] || GUN_ORI.rifle; g.position.set(...ori.p); g.rotation.set(...ori.r); this.model.updateMatrixWorld(true); const ws = this.hand.getWorldScale(this.tmpV).x; g.scale.setScalar(ori.s / ws); this.muzzle.scale.setScalar(0.55 * ws / ori.s * 0.0 + 0.9);
  }
  update(dt, speed, cr, pitch, aimGun, reloading) {
    const m = this.mixer;
    if (this.dead) { m.update(dt); return; }
    this.cr = cr;
    const walkW = THREE.MathUtils.clamp(speed / 2.2, 0, 1) * (speed < 3.6 ? 1 : 1 - THREE.MathUtils.clamp((speed - 3.6) / 1.2, 0, 1));
    const runW = THREE.MathUtils.clamp((speed - 3.6) / 1.2, 0, 1), idleW = Math.max(0, 1 - walkW - runW);
    const k = Math.min(1, dt * 10);
    for (const [n, t] of [['Idle', idleW], ['Walk', walkW], ['Run', runW]]) { this.w[n] += (t - this.w[n]) * k; this.A[n].setEffectiveWeight(Math.max(0.0001, this.w[n])); }
    this.A.Walk.timeScale = THREE.MathUtils.clamp(speed / 2.6, 0.5, 1.4) * (cr > 0.5 ? 0.7 : 1); this.A.Run.timeScale = THREE.MathUtils.clamp(speed / 5.4, 0.8, 1.4);
    // aim layer: hold the aim pose, replay the recoil clip when firing
    const target = aimGun ? 1 : 0; this.aimW += (target - this.aimW) * k; this.A.Aim.setEffectiveWeight(this.aimW);
    if (this.fireT > 0) { this.fireT -= dt; this.A.Aim.paused = false; if (this.A.Aim.time >= this.shootDur - 0.02 || this.A.Aim.paused === false && this.A.Aim.time === 0) {} }
    if (this.fireT > 0 && !this._firing) { this._firing = true; this.A.Aim.paused = false; this.A.Aim.reset(); this.A.Aim.play(); this.A.Aim.time = 0; this.A.Aim.weight = this.aimW; }
    if (this._firing && this.fireT <= 0) { this._firing = false; this.A.Aim.paused = true; this.A.Aim.time = this.holdT(); }
    if (this.flT > 0) { this.flT -= dt; } if (this.muzzle) { this.muzzle.visible = this.flT > 0; this.muzzle.material.rotation = Math.random() * 6; }
    m.update(dt);
    // crouch: lowered, squatting stance; reload: tip the weapon
    this.root.scale.y = 1 - 0.3 * cr;
    // spine pitch toward look direction
    this.root.updateMatrixWorld(true);
    const ang = pitch; const parts = [['Abdomen', 0.25], ['Torso', 0.45], ['Neck', 0.3]];
    const ax = this.tmpV.set(1, 0, 0).applyQuaternion(this.root.getWorldQuaternion(this.tmpQ));
    for (const [n, f] of parts) {
      const b = this.bones[n]; if (!b) continue; b.parent.getWorldQuaternion(this.tmpQ2); const a = ax.clone().applyQuaternion(this.tmpQ2.invert());
      b.quaternion.premultiply(this.tmpQ.setFromAxisAngle(a, ang * f * PITCH_SIGN + (n === 'Torso' ? cr * 0.25 : 0)));
    }
    if (reloading && this.gunObj) this.gunObj.rotation.x += 0.7;
  }
}
const PITCH_SIGN = 1;
const R0 = [-Math.PI / 2, 0, 0];
export const GUN_ORI = {
  rifle: { p: [0, 0, 0], r: R0, s: 1 },
  p9: { p: [0, 0, 0], r: R0, s: 1 }, hawk: { p: [0, 0, 0], r: R0, s: 1 }, viper: { p: [0, 0, 0], r: R0, s: 1 }, breacher: { p: [0, 0, 0], r: R0, s: 1 },
  falcon: { p: [0, 0, 0], r: R0, s: 1 }, tempest: { p: [0, 0, 0], r: R0, s: 1 }, longbow: { p: [0, 0, 0], r: R0, s: 1 }, knife: { p: [0, 0, 0], r: R0, s: 1 }, nade: { p: [0, 0, 0], r: R0, s: 1 },
};
