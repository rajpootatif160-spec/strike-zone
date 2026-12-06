// Realism pass: CC0 PBR texture sets (ambientCG), HDRI image-based lighting (Poly Haven), post-processing, quality tiers.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const BASE = import.meta.env.BASE_URL || './';
// texture kind -> PBR set. `alb` = also use the real (desaturated, theme-tinted) albedo because the procedural pattern would not line up with it.
const S = {
  concrete: { set: 'concrete', rep: 2, alb: true }, plaster: { set: 'plaster', rep: 2, alb: true }, brick: { set: 'brick', rep: 2, alb: true }, tiles: { set: 'tiles', rep: 2, alb: true },
  metal: { set: 'metal', rep: 2, metal: 0.4, alb: true }, metalN: { set: 'metal', rep: 2, metal: 0.35 }, wood: { set: 'wood', rep: 1.5 }, planks: { set: 'wood', rep: 1.5, alb: true },
  ground: { set: 'ground', rep: 3, alb: true }, snow: { set: 'snow', rep: 3, alb: true }, grass: { set: 'grass', rep: 3, alb: true }, gravel: { set: 'gravel', rep: 3, alb: true },
  asphalt: { set: 'asphalt', rep: 3, alb: true }, rock: { set: 'rock', rep: 2, alb: true }, paving: { set: 'paving', rep: 2, alb: true }, concreteN: { set: 'concrete', rep: 2 },
};
// every surface gets a real photo-scanned material; only kinds with drawn signage/details (windows, neon, vending, crates...) keep their painted albedo and get normal/roughness only
export const PBR = {
  concrete: S.concrete, drywall: S.plaster, plaster: S.plaster, windows: S.concreteN, snowwall: S.snow, roof: S.paving, cubicle: S.concreteN, vending: S.metalN, neonwall: S.metalN,
  brick: S.brick, blocks: S.brick, cobble: S.paving, temple: S.rock, stone: S.rock, rock: S.rock, tiles: S.tiles, walltiles: S.tiles,
  metal: S.metalN, container: S.metalN, vent: S.metalN, planks: S.planks, fence: S.wood, crate: S.wood, timber: S.planks, desk: S.wood, hay: S.wood,
  sand: S.ground, grass: S.grass, snow: S.snow, carpet: S.concrete, gravel: S.gravel, asphalt: S.asphalt,
};
const ALB = new Set(['brick', 'tiles', 'wood', 'concrete', 'plaster', 'metal', 'ground', 'snow', 'grass', 'gravel', 'asphalt', 'rock', 'paving']);
const loader = new THREE.TextureLoader(), sets = new Map();
function setTex(set) {
  let p = sets.get(set); if (p) return p;
  const L = (f, srgb) => loader.loadAsync(BASE + 'tex/' + set + f).then((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }).catch(() => null);
  p = Promise.all([L('_n.jpg'), L('_r.jpg'), ALB.has(set) ? L('_c.jpg', true) : null]).then(([n, r, c]) => ({ n, r, c })); sets.set(set, p); return p;
}
const rep = (t, r, base) => { if (!t) return null; const c = t.clone(); c.needsUpdate = true; c.repeat.set(base.x * r, base.y * r); return c; };
/** Attach normal + roughness (and for patterned kinds the real albedo) to a MeshStandardMaterial once the maps have loaded. */
export function applyPBR(m, tex) {
  const k = tex?.userData?.kind, d = PBR[k]; if (!d) return;
  setTex(d.set).then((P) => {
    const base = tex.repeat;
    if (P.n) m.normalMap = rep(P.n, d.rep, base), m.normalScale = new THREE.Vector2(0.8, 0.8);
    if (P.r) m.roughnessMap = rep(P.r, d.rep, base);
    m.roughness = P.r ? 1 : 0.85; if (d.metal) m.metalness = d.metal;
    if (d.alb && P.c) { m.map = rep(P.c, d.rep, base); const c = new THREE.Color(tex.userData.c1 || '#888888'); c.lerp(new THREE.Color(1, 1, 1), 0.25).multiplyScalar(1.25); m.color.copy(c); }
    m.needsUpdate = true;
  });
}
export function loadEnv(r) {
  return new HDRLoader().loadAsync(BASE + 'env/sky.hdr').then((t) => { t.mapping = THREE.EquirectangularReflectionMapping; const pm = new THREE.PMREMGenerator(r); const rt = pm.fromEquirectangular(t); t.dispose(); pm.dispose(); return rt.texture; });
}

const GRADE = { uniforms: { tDiffuse: { value: null }, sat: { value: 1.1 }, con: { value: 1.16 }, vig: { value: 0.75 }, warm: { value: 0.035 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: 'uniform sampler2D tDiffuse; uniform float sat; uniform float con; uniform float vig; uniform float warm; varying vec2 vUv; void main(){ vec4 t = texture2D(tDiffuse, vUv); vec3 c = t.rgb; float l = dot(c, vec3(0.2126,0.7152,0.0722)); c = mix(vec3(l), c, sat); c = (c-0.18)*con+0.18; c *= vec3(1.0+warm, 1.0, 1.0-warm); vec2 d = vUv-0.5; c *= 1.0 - vig*dot(d,d); gl_FragColor = vec4(max(c,vec3(0.0)), t.a); }' };
// kills NaN / Inf / negative pixels before bloom and AO: one bad specular sample in the half-float buffer otherwise
// gets blurred by the bloom mip chain into big black squares
const SANITIZE = { uniforms: { tDiffuse: { value: null } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec4 t = texture2D(tDiffuse, vUv); vec3 c = t.rgb; if (!(c.r == c.r) || !(c.g == c.g) || !(c.b == c.b) || any(isinf(c))) c = vec3(0.0); gl_FragColor = vec4(clamp(c, 0.0, 24.0), 1.0); }' };
const GRAIN = { uniforms: { tDiffuse: { value: null }, t: { value: 0 }, amt: { value: 0.028 } },
  vertexShader: GRADE.vertexShader,
  fragmentShader: 'uniform sampler2D tDiffuse; uniform float t; uniform float amt; varying vec2 vUv; float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); } void main(){ vec4 c = texture2D(tDiffuse, vUv); float n = h(vUv*vec2(1731.0,977.0)+t) - 0.5; gl_FragColor = vec4(c.rgb + n*amt, c.a); }' };

/** Post-processing chain. level 1: bloom + grade + ACES + grain; level 2: + ambient occlusion. */
export class Post {
  constructor(r, scene, cam) { this.r = r; this.scene = scene; this.cam = cam; this.level = 0; this.c = null; this.w = 2; this.h = 2; this.t = 0; }
  build(level) {
    this.dispose(); this.level = level; if (!level) return;
    const r = this.r, size = r.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: level > 1 ? 2 : 4 });
    const c = this.c = new EffectComposer(r, rt); c.setPixelRatio(1); c.setSize(size.x, size.y);
    c.addPass(new RenderPass(this.scene, this.cam)); c.addPass(new ShaderPass(SANITIZE));
    if (level > 1) { const ao = this.ao = new GTAOPass(this.scene, this.cam, size.x, size.y); ao.output = GTAOPass.OUTPUT.Default; ao.blendIntensity = 0.9; ao.updateGtaoMaterial({ radius: 1.4, distanceExponent: 1.6, thickness: 1.2, scale: 1.3, samples: 10, distanceFallOff: 1, screenSpaceRadius: false }); ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, radiusExponent: 1, rings: 2, samples: 8 }); c.addPass(ao); }
    if (level > 1) c.addPass(new ShaderPass(SANITIZE));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.38, 0.6, 0.85); c.addPass(this.bloom);
    c.addPass(new ShaderPass(GRADE)); c.addPass(new OutputPass());
    this.grain = new ShaderPass(GRAIN); c.addPass(this.grain);
  }
  setSize(w, h) { if (this.c) { const s = this.r.getDrawingBufferSize(new THREE.Vector2()); this.c.setSize(s.x, s.y); } }
  render(dt) { this.t = (this.t + dt * 7) % 100; if (this.grain) this.grain.uniforms.t.value = this.t; this.c.render(dt); }
  dispose() { if (this.c) { this.c.dispose(); this.c = null; } this.ao = this.bloom = this.grain = null; }
}

// ---------- CC0 GLB map props (Poly Haven; optimised to 512px WebP textures) ----------
export const PROP_FILES = { barrel: 'Barrel_01', barrier: 'concrete_road_barrier', tyre: 'old_tyre', car: 'covered_car', crate: 'old_military_crate', bags: 'cement_bag', tank: 'propane_tank', box: 'utility_box_01' };
const gl = new GLTFLoader(), propP = new Map();
/** Loads a prop once; resolves to { obj, size } with the model centred on x/z and sitting on y = 0. */
export function loadProp(key) {
  let p = propP.get(key); if (p) return p;
  p = gl.loadAsync(BASE + 'props/' + PROP_FILES[key] + '.glb').then((g) => {
    const o = g.scene, b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()), size = b.getSize(new THREE.Vector3());
    o.position.set(-c.x, -b.min.y, -c.z); const w = new THREE.Group(); w.add(o);
    o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; if (m.material) m.material.envMapIntensity = 1; } });
    return { obj: w, size };
  }).catch(() => null);
  propP.set(key, p); return p;
}

let skyP = null;
/** photographic sky panorama (tonemapped from the same CC0 Poly Haven HDRI) for daytime maps */
export function loadSky() { return (skyP ||= loader.loadAsync(BASE + 'env/sky.jpg').then((t) => { t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; return t; }).catch(() => null)); }
