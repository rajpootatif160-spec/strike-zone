import * as THREE from 'three';
import { CELL, T } from './world.js';
import { makeTex, siteTex, softTex, holeTex, sprayTex } from './textures.js';
import { rng } from './maps.js';
import { Soldier, cloneGun, GUN_FILES } from './models.js';
import { Post, applyPBR, loadEnv, loadProp, loadSky } from './gfx.js';
let QL = 1; // material tier: 0 = Lambert (fast), >=1 = PBR standard materials
const TEAMC = { R: { body: 0xc8703a, dark: 0x4a2c1a, accent: 0xe8b04a, skin: 0xd8a27a }, G: { body: 0x2f5f9e, dark: 0x1b2638, accent: 0x7ec8ff, skin: 0xc99a76 } };

// box geometry with UVs scaled so textures tile at `tile` metres
function boxGeo(w, h, d, tile = 2.5) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) { const i = f * 4 + v; uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile); }
  return g;
}
function lam(o) { return QL < 1 ? new THREE.MeshLambertMaterial(o) : new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, envMapIntensity: 0.8, ...o }); }
function mat(tex, color = 0xffffff, extra = {}) {
  if (QL < 1) return new THREE.MeshLambertMaterial({ map: tex, color, ...extra });
  const m = new THREE.MeshStandardMaterial({ map: tex, color, roughness: 0.88, metalness: 0, envMapIntensity: 0.9, ...extra }); applyPBR(m, tex); return m;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.r.outputColorSpace = THREE.SRGBColorSpace; this.r.autoClear = false;
    this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFSoftShadowMap; this.r.shadowMap.autoUpdate = false;
    // GPU reset (driver timeout on a weak GPU) used to leave a frozen frame: keep the context restorable and drop to Low when it comes back
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; console.warn('WebGL context lost'); }, false);
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; try { localStorage.setItem('sz.qcap', '0'); localStorage.setItem('sz.ql', '0'); this.setLevel(0); this.r.shadowMap.needsUpdate = true; } catch { } }, false);
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(80, 1, 0.05, 600); this.cam.rotation.order = 'YXZ';
    this.vmScene = new THREE.Scene(); this.vmCam = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
    this.vmScene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 2.2)); const vd = new THREE.DirectionalLight(0xffffff, 1.6); vd.position.set(1, 2, 1); this.vmScene.add(vd); const rim = new THREE.DirectionalLight(0xbfd8ff, 1.2); rim.position.set(-2, 0.5, -1.5); this.vmScene.add(rim);
    this.models = new Map(); this.fx = []; this.decals = []; this.decalI = 0; this.smokeObjs = []; this.nadeObjs = new Map();
    this.settings = { shadows: true, scale: 1, fov: 80, quality: 'auto' };
    this.ql = 1; this.post = new Post(this.r, this.scene, this.cam); this.qAcc = { t: 0, n: 0, good: 0 }; this.initFx();
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex('rgba(255,240,180,1)', 'rgba(255,160,40,0)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.resize(); addEventListener('resize', () => this.resize());
  }
  apply(s) {
    Object.assign(this.settings, s);
    if (s.quality !== undefined) this.setQuality(this.settings.quality);
    this.r.setPixelRatio(Math.min(1.5, devicePixelRatio || 1) * this.settings.scale);
    if (this.sun) { this.sun.castShadow = !!this.settings.shadows; this.r.shadowMap.enabled = !!this.settings.shadows; this.r.shadowMap.needsUpdate = true; this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); }
    this.resize();
  }
  resize() { const w = innerWidth, h = innerHeight; this.r.setSize(w, h, false); this.post?.setSize(w, h); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.vmCam.aspect = w / h; this.vmCam.updateProjectionMatrix(); }
  clearWorld() {
    if (this.worldGroup) { this.scene.remove(this.worldGroup); this.worldGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
    for (const m of this.models.values()) this.scene.remove(m.g); this.models.clear();
    for (const f of this.fx) this.scene.remove(f.o); this.fx = []; for (const d of this.decals) this.scene.remove(d); this.decals = []; for (const d of this.sprays || []) this.scene.remove(d); this.sprays = [];
    for (const s of this.smokeObjs) this.scene.remove(s.g); this.smokeObjs = []; for (const n of this.nadeObjs.values()) this.scene.remove(n); this.nadeObjs.clear();
  }
  buildWorld(world) {
    QL = this.ql >= 1 ? 1 : 0; if (this.qAcc) this.qAcc.warm = 4; this.groundAt = (x, z, y) => world.ground(x, z, y + 1); this.clearObjectives();
    this.clearWorld(); this.world = world;
    const th = world.map.theme, G = new THREE.Group(); this.worldGroup = G; this.scene.add(G);
    this.scene.fog = new THREE.FogExp2(th.fog[0], th.fog[1]);
    this.scene.background = new THREE.Color(th.sky[1]); this.dayBg = null;
    // sky dome
    const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 12), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(th.sky[0]) }, bot: { value: new THREE.Color(th.sky[1]) }, sun: { value: new THREE.Vector3(...th.sunDir).normalize() }, sc: { value: new THREE.Color(th.sun[0]) } },
      vertexShader: 'varying vec3 v; void main(){ v = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 bot; uniform vec3 sun; uniform vec3 sc; varying vec3 v; void main(){ float h = clamp(v.y*1.6,0.0,1.0); vec3 c = mix(bot, top, pow(h,0.7)); float s = max(dot(v, sun),0.0); c += sc*pow(s,256.0)*1.2 + sc*pow(s,8.0)*0.18; gl_FragColor = vec4(c,1.0); }' }));
    sky.renderOrder = -1; G.add(sky); this.sky = sky;
    // lights
    G.add(new THREE.HemisphereLight(th.hemi[0], th.hemi[1], th.hemi[2] * (QL ? 0.8 : 1)));
    this.mzL = new THREE.PointLight(0xffb060, 0, 16, 2); this.mzL.position.set(0, -50, 0); G.add(this.mzL); this.mzT = 0; this.impactCol = th.wall[1] || '#999999'; this.applyEnv();
    const sun = new THREE.DirectionalLight(th.sun[0], th.sun[1]); this.sun = sun;
    const sd = new THREE.Vector3(...th.sunDir).normalize(), c = new THREE.Vector3(world.W / 2, 0, world.D / 2);
    sun.position.copy(c).addScaledVector(sd, 120); sun.target.position.copy(c); G.add(sun, sun.target);
    sun.castShadow = !!this.settings.shadows; const half = Math.max(world.W, world.D) * 0.6;
    Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 10, far: 300 }); sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0008; sun.shadow.normalBias = Math.max(0.06, (half * 2 / 2048) * 1.4); // normal bias ~1.4 shadow texels: no acne on large maps
    sun.shadow.camera.updateProjectionMatrix();
    // ground (extends past the map)
    const ft = makeTex(...th.floor).clone(); ft.needsUpdate = true; ft.repeat.set(world.W * 3 / 5, world.D * 3 / 5);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(world.W * 3, world.D * 3), mat(ft)); ground.rotation.x = -Math.PI / 2; ground.position.set(world.W / 2, 0, world.D / 2); ground.receiveShadow = true; G.add(ground);
    // instanced cells
    const groups = {};
    for (let k = 0; k < world.w * world.h; k++) { const t = world.type[k]; if (t === T.FLOOR || t === T.RAMP) continue; (groups[t] ||= []).push(k); }
    const texFor = { [T.WALL]: th.wall, [T.TALL]: th.tall, [T.CRATE]: th.crate, [T.STACK]: th.crate, [T.LOW]: th.low, [T.PLAT]: th.plat };
    const dummy = new THREE.Object3D(); const inst = {};
    for (const [ts, cells] of Object.entries(groups)) {
      const t = +ts; let geo, m;
      const top = world.top[cells[0]], ins = world.inset(cells[0]);
      if (t === T.BARREL) { geo = new THREE.CylinderGeometry(CELL / 2 - ins, CELL / 2 - ins, top, 14); m = lam({ color: th.barrel }); }
      else if (t === T.TREE) { this.buildTrees(G, world, cells, th); continue; }
      else {
        let h = top; if (t === T.TALL) h = top; geo = boxGeo(CELL - 2 * ins, h, CELL - 2 * ins, t === T.CRATE || t === T.STACK ? (CELL - 2 * ins) : t === T.TALL && th.tall[0] === 'windows' ? 4 : 2.5);
        m = mat(makeTex(...texFor[t]), t === T.TALL ? 0xdddddd : 0xffffff);
        if (th.tall[0] === 'windows' && t === T.TALL) m.emissive = new THREE.Color(0x222222), m.emissiveMap = m.map;
      }
      const im = new THREE.InstancedMesh(geo, m, cells.length);
      cells.forEach((k, i) => {
        const cc = world.center(k); let h = world.top[k];
        // tall buildings: vary height per block
        let sy = 1; if (t === T.TALL) { const rr = rng((((k % world.w) >> 2) * 131) ^ (((k / world.w | 0) >> 2) * 7919))(); sy = 0.7 + rr * 0.8; }
        dummy.position.set(cc[0], h * sy / 2, cc[2]); dummy.scale.set(1, sy, 1); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix);
      });
      im.castShadow = t !== T.TALL || true; im.receiveShadow = true; G.add(im); inst[t] = { im, cells };
      if (t === T.CRATE || t === T.STACK) { // slight random rotation looks handmade: skip for collision fidelity
      }
    }
    if (QL >= 1) { this.skinProps(world, G, inst, th); this.detailWorld(world, G, th); }
    // ramps
    const rampMat = mat(makeTex(...th.plat));
    for (let k = 0; k < world.w * world.h; k++) {
      if (world.type[k] !== T.RAMP) continue;
      const i = k % world.w, j = (k / world.w) | 0, x0 = i * CELL, z0 = j * CELL, x1 = x0 + CELL, z1 = z0 + CELL;
      const h = (x, z) => world.surf(k, Math.min(Math.max(x, x0 + 1e-3), x1 - 1e-3), Math.min(Math.max(z, z0 + 1e-3), z1 - 1e-3));
      const p = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => [x, h(x, z), z]);
      const pos = [], uvs = [];
      const quad = (a, b, cc, d) => { pos.push(...a, ...b, ...cc, ...a, ...cc, ...d); uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1); };
      const B = (q) => [q[0], 0, q[2]];
      quad(p[3], p[2], p[1], p[0]); // top (ccw from above)
      quad(B(p[0]), B(p[1]), p[1], p[0]); quad(B(p[1]), B(p[2]), p[2], p[1]); quad(B(p[2]), B(p[3]), p[3], p[2]); quad(B(p[3]), B(p[0]), p[0], p[3]);
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, rampMat); mesh.material.side = THREE.DoubleSide; mesh.castShadow = mesh.receiveShadow = true; G.add(mesh);
    }
    // bomb-site markings
    for (const [L, col] of [['A', '#ff5a3c'], ['B', '#ffcf3c']]) {
      const pts = world.sites[L]; if (!pts.length) continue; let sx = 0, sz = 0; pts.forEach((p) => { sx += p[0]; sz += p[1]; });
      const cx = sx / pts.length, cz = sz / pts.length, k = world.nearestNav(cx, cz); const cc = world.center(k);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), new THREE.MeshBasicMaterial({ map: siteTex(L, col), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.rotation.x = -Math.PI / 2; m.position.set(cc[0], cc[1] + 0.03, cc[2]); G.add(m);
    }
    // distant skyline ring
    const ringMat = mat(makeTex(...th.tall), 0xbbbbbb); const r = rng(world.w * 7 + world.h);
    const ringGeo = boxGeo(8, 1, 8, 4); const n = 70, ring = new THREE.InstancedMesh(ringGeo, ringMat, n);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, R = Math.max(world.W, world.D) * (0.85 + r() * 0.5), hh = 8 + r() * 26;
      dummy.position.set(world.W / 2 + Math.cos(a) * R, hh / 2, world.D / 2 + Math.sin(a) * R); dummy.scale.set(1 + r(), hh, 1 + r()); dummy.rotation.set(0, r() * 3, 0); dummy.updateMatrix(); ring.setMatrixAt(i, dummy.matrix);
    }
    G.add(ring);
    this.r.shadowMap.needsUpdate = true;
  }
  buildTrees(G, world, cells, th) {
    const kind = th.tree, trunk = [], top = [];
    const tm = lam({ color: { palm: 0x8a6a44, pine: 0x5a3d24, jungle: 0x5e4a30, oak: 0x6a4a2a, pillar: 0x8a8f96, column: 0xa49e92, antenna: 0x777777, bollard: 0x2a2a2a, plant: 0x6a4a3a, lamp: 0x30323a, cactus: 0x4f7a3a }[kind] || 0x777777 });
    const lm = lam({ color: { palm: 0x4f8a3a, pine: 0x2f5a3a, jungle: 0x3f7a2a, oak: 0x4a7a32, plant: 0x3f8a3a, cactus: 0x5a8a42 }[kind] || 0xdddddd, emissive: kind === 'lamp' ? 0xff3fa4 : 0x000000 });
    for (const k of cells) {
      const c = world.center(k), g = new THREE.Group(); g.position.set(c[0], 0, c[2]);
      const add = (geo, m, y, sx = 1) => { const o = new THREE.Mesh(geo, m); o.position.y = y; o.scale.setScalar(sx); o.castShadow = true; o.receiveShadow = true; g.add(o); return o; };
      if (kind === 'palm') { add(new THREE.CylinderGeometry(0.15, 0.28, 6, 7), tm, 3); for (let i = 0; i < 6; i++) { const l = add(new THREE.BoxGeometry(0.5, 0.06, 2.6), lm, 6); l.rotation.y = i; l.rotation.x = 0.35; l.position.x = Math.sin(i) * 1.1; l.position.z = Math.cos(i) * 1.1; } }
      else if (kind === 'pine') { add(new THREE.CylinderGeometry(0.15, 0.25, 2, 6), tm, 1); add(new THREE.ConeGeometry(1.5, 3, 8), lm, 3); add(new THREE.ConeGeometry(1.1, 2.4, 8), lm, 4.6); add(new THREE.ConeGeometry(0.6, 1.6, 8), lm, 6); }
      else if (kind === 'jungle' || kind === 'oak') { add(new THREE.CylinderGeometry(0.2, 0.32, 4, 7), tm, 2); add(new THREE.IcosahedronGeometry(2, 0), lm, 4.8); add(new THREE.IcosahedronGeometry(1.4, 0), lm, 6, 1).position.x = 0.8; }
      else if (kind === 'pillar' || kind === 'column') { add(new THREE.CylinderGeometry(0.32, 0.32, 7, 12), tm, 3.5); add(new THREE.BoxGeometry(0.9, 0.3, 0.9), tm, 0.15); add(new THREE.BoxGeometry(0.9, 0.3, 0.9), tm, 6.9); }
      else if (kind === 'antenna') { add(new THREE.CylinderGeometry(0.08, 0.12, 6, 6), tm, 3); const d = add(new THREE.CylinderGeometry(0.6, 0.6, 0.1, 12), lm, 4.5); d.rotation.x = 1; add(new THREE.BoxGeometry(0.7, 1.2, 0.7), tm, 0.6); }
      else if (kind === 'bollard') { add(new THREE.CylinderGeometry(0.3, 0.38, 1.0, 10), tm, 0.5); add(new THREE.SphereGeometry(0.33, 10, 6), tm, 1.0); }
      else if (kind === 'plant') { add(new THREE.CylinderGeometry(0.35, 0.25, 0.7, 10), tm, 0.35); add(new THREE.IcosahedronGeometry(0.6, 1), lm, 1.2); }
      else if (kind === 'lamp') { add(new THREE.CylinderGeometry(0.08, 0.1, 5, 6), tm, 2.5); add(new THREE.SphereGeometry(0.3, 10, 8), lm, 5.1); }
      else if (kind === 'cactus') { add(new THREE.CylinderGeometry(0.3, 0.35, 3.2, 8), lm, 1.6); const a1 = add(new THREE.CylinderGeometry(0.18, 0.18, 1.2, 8), lm, 2); a1.position.x = 0.5; }
      G.add(g);
    }
  }
  // ---------- player models ----------
  model(id, team, name, showName) {
    let m = this.models.get(id); if (m && m.team === team && m.hasTag === !!showName) return m;
    if (m) this.scene.remove(m.g);
    const g = new THREE.Group(), sol = new Soldier(team); g.add(sol.root);
    const blob = new THREE.Mesh(this.blobGeo ||= new THREE.PlaneGeometry(1.1, 1.1), this.blobMat ||= new THREE.MeshBasicMaterial({ map: softTex('rgba(0,0,0,0.55)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })); blob.rotation.x = -Math.PI / 2; blob.position.y = 0.02; blob.renderOrder = 1; g.add(blob);
    let tag = null;
    if (showName) {
      const cv = document.createElement('canvas'); cv.width = 256; cv.height = 48; const x = cv.getContext('2d'); x.font = 'bold 28px system-ui,sans-serif'; x.textAlign = 'center'; x.fillStyle = 'rgba(0,0,0,0.45)'; x.fillRect(28, 6, 200, 36); x.fillStyle = team === 'R' ? '#ffc58a' : '#9fd4ff'; x.fillText(name, 128, 34);
      tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false, transparent: true })); tag.scale.set(1.2, 0.22, 1); tag.position.y = 2.15; tag.renderOrder = 5; g.add(tag);
    }
    m = { g, sol, tag, team, hasTag: !!showName, dead: 0, lx: null, lz: null, sp: 0, lastFire: -9 };
    this.scene.add(g); this.models.set(id, m); return m;
  }
  syncPlayers(list, localId, dt, localTeam) {
    const seen = new Set();
    for (const p of list) {
      seen.add(p.id);
      const m = this.model(p.id, p.team, p.name, p.team === localTeam);
      const isLocal = p.id === localId;
      m.g.visible = !isLocal && (p.alive || m.dead < 6);
      if (!m.g.visible) continue;
      m.g.position.set(p.x, p.y, p.z); m.g.rotation.y = p.yaw;
      const raw = m.lx == null ? 0 : Math.hypot(p.x - m.lx, p.z - m.lz) / Math.max(dt, 1e-3); m.lx = p.x; m.lz = p.z;
      m.sp += (Math.min(raw, 8) - m.sp) * Math.min(1, dt * 12);
      const s = m.sol; s.setDead(!p.alive);
      const pw = p.w || 'knife'; if (pw !== s.gunId) s.setGun(pw);
      if (p.alive) { m.dead = 0; m.rag = null; if (m.tag) m.tag.visible = !this.ffaTags;  s.update(dt, m.sp, p.cr || 0, p.pitch, pw !== 'knife', !!p.rl); }
      else {
        m.dead += dt; s.update(dt, 0, 0, 0, false, false); if (m.tag) m.tag.visible = false;
        const r = m.rag; if (r && r.t < 1.6) {
          r.t += dt; r.vy -= 14 * dt; r.oy = Math.max(0, r.oy + r.vy * dt); if (r.oy === 0 && r.vy < 0) { r.vy = r.t < 0.9 ? -r.vy * 0.25 : 0; }
          const f = Math.exp(-(r.oy > 0 ? 0.6 : 4) * dt); r.vx *= f; r.vz *= f; r.px = (r.px || 0) + r.vx * dt; r.pz = (r.pz || 0) + r.vz * dt; r.yawO += r.spin * dt * Math.exp(-r.t * 2.5);
        }
        if (r) { const ground = this.groundAt ? this.groundAt(p.x + r.px, p.z + r.pz, p.y) : p.y; m.g.position.set(p.x + (r.px || 0), Math.max(p.y, ground) + r.oy, p.z + (r.pz || 0)); m.g.rotation.y = p.yaw + r.yawO; }
      }
    }
    for (const [id, m] of this.models) if (!seen.has(id)) { this.scene.remove(m.g); this.models.delete(id); }
  }
  muzzle(id) { const m = this.models.get(id); if (m) m.sol.fire(); }
  botMuzzle(id, fb) { const m = this.models.get(id), mz = m?.sol?.muzzle; if (!mz || !m.g.visible) return fb; const v = mz.getWorldPosition(new THREE.Vector3()); return Number.isFinite(v.x) ? [v.x, v.y, v.z] : fb; }
  // ---------- objectives (hardpoint / domination zones, kill-confirmed tags) ----------
  syncObjectives(O, T, mode, hi, myTeam, time) {
    const objs = (this.objs ||= { zones: [], tags: new Map(), g: new THREE.Group() }); if (!objs.g.parent) this.scene.add(objs.g);
    const COL = { R: 0xff8a3d, G: 0x3d8bff, '': 0xffffff };
    O = O || [];
    while (objs.zones.length < O.length) {
      const grp = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.08;
      const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false })); disc.rotation.x = -Math.PI / 2; disc.position.y = 0.06;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 9, 40, 1, true), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })); beam.position.y = 4.5;
      const cv = document.createElement('canvas'); cv.width = cv.height = 64; const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false, transparent: true })); spr.scale.set(1.6, 1.6, 1); spr.position.y = 5.2; spr.renderOrder = 6; spr.userData.cv = cv;
      grp.add(ring, disc, beam, spr); grp.userData = { ring, disc, beam, spr, letter: '' }; objs.g.add(grp); objs.zones.push(grp);
    }
    objs.zones.forEach((grp, i) => {
      const z = O[i]; if (!z) { grp.visible = false; return; }
      const active = mode === 'dom' || i === hi; grp.visible = active;
      if (!active) return;
      const [x, zz, y, r, owner, v, nr, ng, n] = z; grp.position.set(x, y, zz); const u = grp.userData; u.ring.scale.set(r, r, r); u.disc.scale.set(r, r, r); u.beam.scale.set(r, 1, r);
      let col = COL[owner || '']; const contested = nr > 0 && ng > 0;
      if (!owner && Math.abs(v) > 0.04) { const c = new THREE.Color(0xffffff).lerp(new THREE.Color(v > 0 ? COL.R : COL.G), Math.min(1, Math.abs(v))); col = c.getHex(); }
      if (mode === 'hp' && !owner) col = contested ? 0xffd23a : 0xffffff;
      for (const k of ['ring', 'disc', 'beam']) u[k].material.color.setHex(col);
      u.ring.material.opacity = contested ? 0.5 + 0.5 * Math.sin(time * 10) : 0.95;
      if (u.letter !== n) { u.letter = n; const x2 = u.spr.userData.cv.getContext('2d'); x2.clearRect(0, 0, 64, 64); x2.fillStyle = 'rgba(0,0,0,0.55)'; x2.beginPath(); x2.arc(32, 32, 28, 0, 7); x2.fill(); x2.fillStyle = '#fff'; x2.font = 'bold 38px system-ui'; x2.textAlign = 'center'; x2.fillText(n, 32, 45); u.spr.material.map.needsUpdate = true; }
    });
    // dog tags
    const seen = new Set();
    for (const t of T || []) {
      seen.add(t[0]); let o = objs.tags.get(t[0]);
      if (!o) {
        const friendly = t[4] === myTeam;
        const g = new THREE.Group(); const tag = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.5, 0.05), new THREE.MeshBasicMaterial({ color: friendly ? 0x35e0ff : 0xff3030 }));
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 5, 8, 1, true), new THREE.MeshBasicMaterial({ color: friendly ? 0x35e0ff : 0xff3030, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false })); beam.position.y = 2.5;
        tag.position.y = 0.75; g.add(tag, beam); g.userData.tag = tag; objs.g.add(g); objs.tags.set(t[0], o = g);
      }
      o.position.set(t[1], t[2], t[3]); o.userData.tag.rotation.y = time * 3; o.userData.tag.position.y = 0.75 + Math.sin(time * 4) * 0.08;
    }
    for (const [id, o] of objs.tags) if (!seen.has(id)) { objs.g.remove(o); objs.tags.delete(id); }
  }
  syncBomb(B, time) {
    let o = this.bombObj;
    if (!o) {
      const g = new THREE.Group(); const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.32), new THREE.MeshLambertMaterial({ color: 0x35402e })); body.position.y = 0.12;
      const led = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex('rgba(255,60,40,1)', 'rgba(255,0,0,0)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); led.scale.setScalar(0.6); led.position.set(0.12, 0.3, 0);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.03, 0.2), new THREE.MeshBasicMaterial({ color: 0x111111 })); pad.position.set(-0.05, 0.23, 0);
      g.add(body, led, pad); g.userData.led = led; this.scene.add(g); o = this.bombObj = g;
    }
    if (!B || (B[0] !== 'dropped' && B[0] !== 'planted')) { o.visible = false; return; }
    o.visible = true; o.position.set(B[1], B[2] + 0.02, B[3]);
    const rate = B[0] === 'planted' ? Math.max(2, 14 - B[5] / 3) : 1.5; o.userData.led.visible = Math.sin(time * rate * 3) > -0.2 || B[0] === 'dropped';
    o.userData.led.scale.setScalar(B[0] === 'planted' ? 0.9 : 0.4);
  }
  clearObjectives() { if (this.bombObj) { this.scene.remove(this.bombObj); this.bombObj = null; } if (this.objs) { this.scene.remove(this.objs.g); this.objs = null; } }
  // ragdoll-style death: knock the body away from the killer with simple physics
  ragdoll(id, ax, az, hs) {
    const m = this.models.get(id); if (!m) return; const dx = m.g.position.x - ax, dz = m.g.position.z - az, l = Math.hypot(dx, dz) || 1;
    m.rag = { vx: dx / l * (hs ? 3.2 : 2.2), vz: dz / l * (hs ? 3.2 : 2.2), vy: hs ? 3.4 : 2.4, oy: 0, spin: (Math.random() - 0.5) * 3, yawO: 0, t: 0 };
  }
  // ---------- effects ----------
  tracer(a, b, col = 0xffe08a) {
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a), new THREE.Vector3(...b)]);
    const o = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.scene.add(o); this.fx.push({ o, life: 0.07, max: 0.07, kind: 'line' });
  }
  puff(pos, color, size = 0.4, life = 0.4, rise = 0.5, add = false) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex(), color, transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending }));
    s.position.set(...pos); s.scale.setScalar(size); this.scene.add(s); this.fx.push({ o: s, life, max: life, kind: 'puff', size, rise });
  }
  decal(pos, n) {
    let d = this.decals[this.decalI];
    if (!d) { d = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.13), new THREE.MeshBasicMaterial({ map: holeTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 })); this.decals.push(d); this.scene.add(d); }
    this.decalI = (this.decalI + 1) % 150;
    d.position.set(pos[0] + n[0] * 0.01, pos[1] + n[1] * 0.01, pos[2] + n[2] * 0.01); d.lookAt(pos[0] + n[0], pos[1] + n[1], pos[2] + n[2]); d.rotateZ(Math.random() * 6);
  }
  spray(p, n, d) {
    this.sprays ||= []; const mats = (this.sprayMats ||= []); const mat = mats[d % 6] ||= new THREE.MeshBasicMaterial({ map: sprayTex(d % 6), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), mat); m.position.set(p[0] + n[0] * 0.015, p[1] + n[1] * 0.015, p[2] + n[2] * 0.015); m.lookAt(p[0] + n[0], p[1] + n[1], p[2] + n[2]);
    this.scene.add(m); this.sprays.push(m); if (this.sprays.length > 30) this.scene.remove(this.sprays.shift());
  }
  explosion(pos, type) {
    if (type === 'he') { this.puff(pos, 0xffa040, 5, 0.45, 1, true); this.puff(pos, 0x555555, 4, 1.4, 2); this.puff([pos[0], pos[1] + 0.5, pos[2]], 0xffe0a0, 3, 0.25, 0, true); }
    else if (type === 'flash') this.puff(pos, 0xffffff, 4, 0.3, 0, true);
  }
  syncNades(list) {
    const seen = new Set();
    for (const [id, type, x, y, z] of list) {
      seen.add(id); let o = this.nadeObjs.get(id);
      if (!o) { o = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), new THREE.MeshLambertMaterial({ color: type === 'he' ? 0x3a5a2a : type === 'flash' ? 0xaaaaaa : 0x444444 })); this.scene.add(o); this.nadeObjs.set(id, o); }
      o.position.set(x, y, z);
    }
    for (const [id, o] of this.nadeObjs) if (!seen.has(id)) { this.scene.remove(o); this.nadeObjs.delete(id); }
  }
  syncSmokes(list) {
    while (this.smokeObjs.length > list.length) this.scene.remove(this.smokeObjs.pop().g);
    list.forEach(([x, y, z, t], i) => {
      let s = this.smokeObjs[i];
      if (!s || Math.hypot(s.x - x, s.z - z) > 0.5) {
        if (s) this.scene.remove(s.g);
        const g = new THREE.Group(), r = rng((x * 100) | 0), m = new THREE.SpriteMaterial({ map: softTex('rgba(200,200,200,1)', 'rgba(200,200,200,0)'), transparent: true, depthWrite: false, opacity: 0.9, color: 0xc8c8c8 });
        for (let k = 0; k < 22; k++) { const sp = new THREE.Sprite(m); const a = r() * 6.3, rr = Math.sqrt(r()) * 3.2; sp.position.set(Math.cos(a) * rr, 0.6 + r() * 2.6, Math.sin(a) * rr); sp.scale.setScalar(3 + r() * 2.5); g.add(sp); }
        g.position.set(x, y, z); this.scene.add(g); s = { g, x, z, m }; this.smokeObjs[i] = s;
      }
      const grow = Math.min(1, (16 - t) / 1.2 + 0.2), fade = Math.min(1, t / 2);
      s.g.scale.setScalar(grow); s.m.opacity = 0.95 * fade;
    });
  }

  /** modular dressing on the cell grid: baseboards, wall caps, window frames + glass on tall facades, pipes, floor debris (all instanced, decorative only) */
  detailWorld(world, G, th) {
    const w = world.w, h = world.h, tp = world.type, R = rng(w * 31 + h * 17), free = (i, j) => i >= 0 && j >= 0 && i < w && j < h && (tp[j * w + i] === T.FLOOR || tp[j * w + i] === T.RAMP);
    const trimC = new THREE.Color(th.wall[2] || th.wall[1]).multiplyScalar(0.7), boxes = { base: [], cap: [], frame: [], glass: [], pipe: [], rock: [] };
    const D = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i, t = tp[k]; if (t !== T.WALL && t !== T.TALL && t !== T.LOW) continue; const c = world.center(k), top = world.top[k];
      let sy = 1; if (t === T.TALL) sy = 0.7 + rng((((k % w) >> 2) * 131) ^ (((k / w | 0) >> 2) * 7919))() * 0.8; const H = top * sy;
      let exposed = false;
      for (const [dx, dz] of D) {
        if (!free(i + dx, j + dz)) continue; exposed = true; const fx = c[0] + dx * CELL / 2, fz = c[2] + dz * CELL / 2, along = dx ? 'z' : 'x';
        boxes.base.push([fx + dx * 0.03, 0.09, fz + dz * 0.03, along === 'x' ? CELL : 0.07, 0.18, along === 'z' ? CELL : 0.07]);
        if (t === T.TALL && th.tall[0] !== 'windows') for (let y = 3.2; y < H - 1.2; y += 3.4) for (const off of [-0.45, 0.45]) {
          const ox = along === 'x' ? off : 0, oz = along === 'z' ? off : 0;
          boxes.frame.push([fx + ox + dx * 0.04, y, fz + oz + dz * 0.04, along === 'x' ? 0.62 : 0.08, 1.25, along === 'z' ? 0.62 : 0.08]);
          boxes.glass.push([fx + ox + dx * 0.085, y, fz + oz + dz * 0.085, along === 'x' ? 0.5 : 0.02, 1.1, along === 'z' ? 0.5 : 0.02]);
        }
        if (t === T.WALL && R() < 0.12) boxes.pipe.push([fx + dx * 0.12 + (along === 'x' ? (R() - 0.5) * 1.2 : 0), top / 2, fz + dz * 0.12 + (along === 'z' ? (R() - 0.5) * 1.2 : 0), 0.07, top, 0.07]);
        if (R() < 0.35) for (let n = 0, N = 2 + (R() * 4 | 0); n < N; n++) { const s = 0.04 + R() * 0.1; boxes.rock.push([fx + dx * (0.15 + R() * 0.5) + (along === 'x' ? (R() - 0.5) * 1.8 : 0), s * 0.35, fz + dz * (0.15 + R() * 0.5) + (along === 'z' ? (R() - 0.5) * 1.8 : 0), s, s * 0.7, s]); }
      }
      if (exposed && (t === T.WALL || t === T.LOW)) boxes.cap.push([c[0], top + 0.05, c[2], CELL + 0.1, 0.1, CELL + 0.1]);
    }
    const mk = (list, geo, mtl, shadow = true) => { if (!list.length) return; const im = new THREE.InstancedMesh(geo, mtl, list.length), d = new THREE.Object3D();
      list.forEach((b, n) => { d.position.set(b[0], b[1], b[2]); d.scale.set(b[3], b[4], b[5]); d.rotation.set(0, geo.type === 'IcosahedronGeometry' ? n * 1.7 : 0, 0); d.updateMatrix(); im.setMatrixAt(n, d.matrix); });
      im.castShadow = shadow; im.receiveShadow = true; G.add(im); };
    const box = new THREE.BoxGeometry(1, 1, 1);
    mk(boxes.base, box, lam({ color: trimC, roughness: 0.7 }));
    mk(boxes.cap, box, lam({ color: new THREE.Color(th.wall[1]).multiplyScalar(0.85), roughness: 0.8 }));
    mk(boxes.frame, box, lam({ color: 0x2a2d33, roughness: 0.5, metalness: 0.5 }));
    mk(boxes.glass, box, new THREE.MeshStandardMaterial({ color: 0x223040, roughness: 0.05, metalness: 0.9, envMapIntensity: 1.6, emissive: 0x0a1018 }), false);
    mk(boxes.pipe, new THREE.CylinderGeometry(0.5, 0.5, 1, 10), lam({ color: 0x6c7076, roughness: 0.4, metalness: 0.7 }));
    mk(boxes.rock, new THREE.IcosahedronGeometry(0.5, 0), lam({ color: new THREE.Color(th.floor[1]).lerp(new THREE.Color(0x9a9288), 0.4), roughness: 1 }), false);
  }
  /** Swap some obstacle cells for CC0 GLB props (barrels, crates, covered cars) and dress their tops; colliders stay the cell grid. */
  async skinProps(world, G, inst, th) {
    const P = {}; await Promise.all(['barrel', 'crate', 'car', 'tyre', 'tank', 'bags', 'box', 'barrier'].map(async (k) => (P[k] = await loadProp(k))));
    if (this.world !== world || !P.barrel) return;
    const hide = new THREE.Matrix4().makeScale(0, 0, 0), h01 = (k, n) => { let x = (k * 2654435761 + n * 97) >>> 0; x ^= x >>> 13; x = Math.imul(x, 1274126177) >>> 0; return (x & 0xffff) / 65535; };
    const put = (key, cx, y, cz, sx, sy, sz, ry) => { const q = P[key]; if (!q) return null; const o = q.obj.clone(true); o.scale.set(sx, sy, sz); o.position.set(cx, y, cz); o.rotation.y = ry; G.add(o); return o; };
    const hideCell = (t, k) => { const g = inst[t]; if (!g) return; const i = g.cells.indexOf(k); if (i >= 0) { g.im.setMatrixAt(i, hide); g.im.instanceMatrix.needsUpdate = true; } };
    const w = world.w; const lowSet = new Set(inst[T.LOW]?.cells || []), used = new Set();
    // barrels -> barrel GLB (fits the collider footprint)
    for (const k of inst[T.BARREL]?.cells || []) { const cc = world.center(k), top = world.top[k], b = P.barrel.size, s = Math.min(1.08 / Math.max(b.x, b.z), top * 1.1 / b.y); hideCell(T.BARREL, k); put('barrel', cc[0], 0, cc[2], s, s, s, h01(k, 1) * 6.28); }
    // crates -> military crate GLB (about half), the others get small props on top
    for (const t of [T.CRATE, T.STACK]) for (const k of inst[t]?.cells || []) {
      const cc = world.center(k), top = world.top[k], ins = world.inset(k), W = CELL - 2 * ins, r = h01(k, 2);
      if (r < 0.5 && th.crate[0] !== 'container') { hideCell(t, k); const b = P.crate.size; const sc = W / Math.max(b.x, b.z); const hh = top / b.y; put('crate', cc[0], 0, cc[2], sc * (b.x > b.z ? 1 : b.x / b.z), hh, sc * (b.x > b.z ? b.z / b.x : 1), Math.round(h01(k, 3) * 3) * Math.PI / 2); }
      else if (r < 0.72 && t === T.CRATE) { const key = ['tyre', 'tank', 'bags', 'box'][Math.floor(h01(k, 4) * 4)], b = P[key]?.size; if (b) { const s = 0.75 / Math.max(b.x, b.z, b.y * 0.8); put(key, cc[0] + (h01(k, 5) - 0.5) * 0.5, top, cc[2] + (h01(k, 6) - 0.5) * 0.5, s, s, s, h01(k, 7) * 6.28); } }
    }
    // runs of >= 2 low-wall cells -> a parked (covered) car
    for (const k of lowSet) {
      if (used.has(k)) continue; const i = k % w, j = (k / w) | 0;
      for (const [dx, dz] of [[1, 0], [0, 1]]) { const k2 = (j + dz) * w + i + dx; if (!lowSet.has(k2) || used.has(k2)) continue; const nx = (j - dz) * w + i - dx, nx2 = (j + 2 * dz) * w + i + 2 * dx;
        if (lowSet.has(nx) || lowSet.has(nx2)) continue; if (h01(k, 8) > 0.7) continue; used.add(k); used.add(k2); hideCell(T.LOW, k); hideCell(T.LOW, k2);
        const a = world.center(k), c = world.center(k2), b = P.car.size, len = CELL * 2 - 0.2, s = len / Math.max(b.x, b.z); put('car', (a[0] + c[0]) / 2, 0, (a[2] + c[2]) / 2, s, s, s, dx ? (b.x > b.z ? 0 : Math.PI / 2) : (b.x > b.z ? Math.PI / 2 : 0)); break; }
    }
  }
  // ---------- graphics quality ----------
  setQuality(q) {
    this.settings.quality = q; this.auto = q === 'auto';
    const lv = { low: 0, med: 1, high: 2 }[q]; let want = lv;
    if (this.auto) want = Math.min(+(localStorage.getItem('sz.ql') ?? (matchMedia('(pointer: coarse)').matches ? 0 : 2)), +(localStorage.getItem('sz.qcap') ?? 2));
    this.setLevel(want);
  }
  setLevel(l) {
    this.ql = l; this.r.toneMapping = l >= 1 ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping; this.r.toneMappingExposure = 1.05;
    if (this.post.level !== l) this.post.build(l); this.applyEnv(); this.qAcc = { t: 0, n: 0, good: 0, warm: 3 };
  }
  async applyEnv() {
    if (!this.scene) return; if (this.ql < 1) { this.liveShadows = false; this.scene.environment = null; this.vmScene.environment = null; if (this.sky) this.sky.visible = true; if (this.dayBg) this.scene.background = this.dayBg; this.r.shadowMap.autoUpdate = false; return; }
    this.r.shadowMap.autoUpdate = false; this.liveShadows = this.ql >= 2 && !!this.settings.shadows; // High: characters cast live shadows (refreshed every 3rd frame)
    const th = this.world?.map?.theme; const c = th ? new THREE.Color(th.sky[0]) : null, day = c && (c.r * 0.3 + c.g * 0.59 + c.b * 0.11) > 0.28;
    if (day) { const sky = await loadSky(); if (sky && this.ql >= 1 && this.world?.map?.theme === th) { this.dayBg ||= this.scene.background; this.scene.background = sky; this.scene.backgroundIntensity = 1; if (this.sky) this.sky.visible = false; } }
    if (!this.envTex) { this.envTex = await (this.envP ||= loadEnv(this.r).catch(() => null)); }
    if (this.envTex && this.ql >= 1) { this.scene.environment = this.envTex; this.scene.environmentIntensity = 0.5; this.vmScene.environment = this.envTex; this.vmScene.environmentIntensity = 0.8;
      this.vmScene.traverse((o) => { if (o.material?.isMeshStandardMaterial && !o.material.userData.vmTuned && !o.material.userData.pbr) { o.material.userData.vmTuned = 1; o.material.metalness = Math.max(o.material.metalness, 0.55); o.material.roughness = Math.min(o.material.roughness, 0.42); } }); }
  }
  /** called each frame: in auto mode steps the post/env tier up or down by measured frame rate (materials switch at the next map load) */
  autoTick(dt) {
    if (!this.auto || dt <= 0 || dt > 3) return; const a = this.qAcc; if ((a.warm ??= 3) > 0) { a.warm -= dt; return; } a.t += dt; a.n++;
    if (a.t < 2.5) return; const fps = a.n / a.t; a.t = 0; a.n = 0; a.bad = fps < 46 ? (a.bad || 0) + 1 : 0;
    if (a.bad >= 2 && this.ql > 0) { localStorage.setItem('sz.qcap', String(this.ql - 1)); localStorage.setItem('sz.ql', String(this.ql - 1)); this.setLevel(this.ql - 1); }
    else if (fps >= 58 && this.ql < Math.min(2, +(localStorage.getItem('sz.qcap') ?? 2))) { if (++a.good >= 2) { localStorage.setItem('sz.ql', String(this.ql + 1)); const g = 0; this.setLevel(this.ql + 1); } }
    else a.good = 0;
    this.fpsNow = fps;
  }
  // ---------- weapon VFX ----------
  initFx() {
    const brass = this.brass = new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.85, roughness: 0.3 }), sg = new THREE.BoxGeometry(0.018, 0.018, 0.05);
    this.shells = []; this.shellI = 0; for (let i = 0; i < 28; i++) { const m = new THREE.Mesh(sg, brass); m.visible = false; this.scene.add(m); this.shells.push({ m, v: new THREE.Vector3(), t: 0, b: 0, s: 0 }); }
    const mk = (add) => { const N = 320, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
      const pt = new THREE.Points(g, new THREE.PointsMaterial({ size: add ? 0.06 : 0.05, map: softTex(), vertexColors: true, transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, sizeAttenuation: true }));
      pt.frustumCulled = false; this.scene.add(pt); return { pt, N, i: 0, v: new Float32Array(N * 3), life: new Float32Array(N), max: new Float32Array(N), col: new Float32Array(N * 3), add }; };
    this.sparks = mk(true); this.debris = mk(false);
    for (const q of [this.sparks, this.debris]) { q.life.fill(0); for (let i = 0; i < q.N; i++) q.pt.geometry.attributes.position.setXYZ(i, 0, -999, 0); }
  }
  muzzleLight(pos, power = 1) { if (!this.mzL) return; this.mzL.position.set(pos[0], pos[1], pos[2]); this.mzL.intensity = 28 * power; this.mzT = 0.055; }
  eject(pos, vel, big = false) {
    const sh = this.shells[this.shellI = (this.shellI + 1) % this.shells.length]; sh.m.visible = true; sh.m.position.set(pos[0], pos[1], pos[2]); sh.v.set(vel[0], vel[1], vel[2]); sh.t = 1.8; sh.b = 0; sh.s = 8 + Math.random() * 14;
    sh.m.scale.setScalar(big ? 2.2 : 1); sh.m.material = big ? (this.redShell ||= new THREE.MeshStandardMaterial({ color: 0xb02a22, roughness: 0.5, metalness: 0.2 })) : this.brass;
    sh.m.rotation.set(Math.random() * 6, Math.random() * 6, 0);
  }
  burst(q, pos, n, speed, nrm, col, life, grav) {
    for (let k = 0; k < n; k++) {
      const i = q.i = (q.i + 1) % q.N, a = Math.random() * 6.283, c = Math.random() * 0.9, sp = speed * (0.4 + Math.random() * 0.8);
      const vx = nrm[0] * sp + Math.cos(a) * c * speed * 0.6, vy = nrm[1] * sp + (Math.random() * 0.6) * speed * 0.5, vz = nrm[2] * sp + Math.sin(a) * c * speed * 0.6;
      q.pt.geometry.attributes.position.setXYZ(i, pos[0] + nrm[0] * 0.02, pos[1] + nrm[1] * 0.02, pos[2] + nrm[2] * 0.02);
      q.v[i * 3] = vx; q.v[i * 3 + 1] = vy; q.v[i * 3 + 2] = vz; q.life[i] = q.max[i] = life * (0.6 + Math.random() * 0.6); q.col.set([col[0], col[1], col[2]], i * 3); q.grav = grav;
    }
  }
  impact(pos, n, kind = 'wall') {
    if (this.ql < 1 && Math.random() < 0.5) return;
    const c = new THREE.Color(this.impactCol || '#999999'); this.burst(this.sparks, pos, 5, 2.4, n, [1.0, 0.7, 0.35], 0.28, 9);
    this.burst(this.debris, pos, 6, 1.5, n, [c.r * 0.9 + 0.1, c.g * 0.9 + 0.1, c.b * 0.9 + 0.1], 0.5, 7);
  }
  stepParticles(q, dt) {
    const P = q.pt.geometry.attributes.position, C = q.pt.geometry.attributes.color; let any = false;
    for (let i = 0; i < q.N; i++) {
      if (q.life[i] <= 0) continue; any = true; q.life[i] -= dt; const k = Math.max(0, q.life[i] / q.max[i]);
      if (q.life[i] <= 0) { P.setXYZ(i, 0, -999, 0); continue; }
      q.v[i * 3 + 1] -= (q.grav || 8) * dt; P.setXYZ(i, P.getX(i) + q.v[i * 3] * dt, P.getY(i) + q.v[i * 3 + 1] * dt, P.getZ(i) + q.v[i * 3 + 2] * dt);
      const f = q.add ? k : 1; C.setXYZ(i, q.col[i * 3] * f, q.col[i * 3 + 1] * f, q.col[i * 3 + 2] * f);
    }
    if (any) { P.needsUpdate = true; C.needsUpdate = true; }
  }
  stepShells(dt) {
    for (const s of this.shells) {
      if (!s.m.visible) continue; s.t -= dt; if (s.t <= 0) { s.m.visible = false; continue; }
      s.v.y -= 9.8 * dt; const p = s.m.position; p.addScaledVector(s.v, dt); s.m.rotation.x += s.s * dt;
      const gy = this.groundAt ? this.groundAt(p.x, p.z, p.y) : 0;
      if (p.y < gy + 0.012) { p.y = gy + 0.012; if (s.b < 3) { s.v.y = Math.abs(s.v.y) * 0.35; s.v.x *= 0.5; s.v.z *= 0.5; s.b++; s.s *= 0.5; } else { s.v.set(0, 0, 0); s.s = 0; } }
    }
  }
  updateFx(dt) {
    if (this.mzT > 0) { this.mzT -= dt; if (this.mzT <= 0) this.mzL.intensity = 0; else this.mzL.intensity *= 0.82; }
    this.stepParticles(this.sparks, dt); this.stepParticles(this.debris, dt); this.stepShells(dt);
    for (const f of this.fx) {
      f.life -= dt; const k = Math.max(0, f.life / f.max);
      if (f.kind === 'line') f.o.material.opacity = k * 0.9;
      else { f.o.material.opacity = k; f.o.scale.setScalar(f.size * (1 + (1 - k) * 1.5)); f.o.position.y += f.rise * dt; }
      if (f.life <= 0) { this.scene.remove(f.o); f.o.geometry?.dispose?.(); f.o.material.dispose(); }
    }
    this.fx = this.fx.filter((f) => f.life > 0);
  }
  tuneVm() { this.vmScene.traverse((o) => { if (o.material?.isMeshStandardMaterial && !o.material.userData.vmTuned && !o.material.userData.pbr) { o.material.userData.vmTuned = 1; o.material.metalness = Math.max(o.material.metalness, 0.55); o.material.roughness = Math.min(o.material.roughness, 0.42); o.material.needsUpdate = true; } }); }
  render(dt = 0.016) { if (this.lost) return; this.autoTick(dt); if (this.liveShadows && this.ql >= 2 && ((this.shTick = (this.shTick || 0) + 1) % 3 === 0)) this.r.shadowMap.needsUpdate = true; if (this.ql >= 1 && this.vmScene.environment && (this.vmTick = (this.vmTick || 0) + 1) % 30 === 1) this.tuneVm(); this.r.clear(); if (this.post.level) this.post.render(dt); else this.r.render(this.scene, this.cam); this.r.clearDepth(); if (this.vm && this.vm.visible) this.r.render(this.vmScene, this.vmCam); }
}

// ---------- first-person viewmodel ----------
// ---- first-person arms: camo sleeves, gloved hands, two-bone IK from the shoulders to grip points on the gun ----
const camoCache = {};
function camoTex(team) {
  if (camoCache[team]) return camoCache[team];
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const x = cv.getContext('2d'), r = rng(team === 'R' ? 7 : 11);
  const pal = team === 'R' ? ['#857158', '#6f5d46', '#584a37', '#9a8768', '#463a2b'] : ['#454f5a', '#38414b', '#525e6a', '#2c333b', '#5f6b77'];
  x.fillStyle = pal[0]; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 160; i++) { x.fillStyle = pal[1 + (i % 4)]; x.globalAlpha = 0.85; x.beginPath(); const cx = r() * 256, cy = r() * 256, rad = 6 + r() * 22; for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2, rr = rad * (0.6 + r() * 0.6); x.lineTo(cx + Math.cos(a) * rr * 1.4, cy + Math.sin(a) * rr); } x.fill(); }
  x.globalAlpha = 0.12; for (let i = 0; i < 2500; i++) { x.fillStyle = r() < 0.5 ? '#000' : '#fff'; x.fillRect(r() * 256, r() * 256, 1, 1); }
  for (let yy = 0; yy < 256; yy += 2) { x.globalAlpha = 0.05; x.fillStyle = '#000'; x.fillRect(0, yy, 256, 1); }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(1, 2); t.anisotropy = 4; return (camoCache[team] = t);
}
const UPY = new THREE.Vector3(0, 1, 0);
function limb(m, a, b, r0, r1) { // place a unit cylinder mesh from a to b
  const d = new THREE.Vector3().subVectors(b, a), L = d.length(); m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(UPY, d.normalize()); m.scale.set(1, L, 1); void r0; void r1;
}
function solveElbow(S, T, L1, L2, pole) {
  const d0 = S.distanceTo(T), d = Math.min(d0, (L1 + L2) * 0.999), dir = new THREE.Vector3().subVectors(T, S).normalize();
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  const p = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
  return S.clone().addScaledVector(dir, a).addScaledVector(p, h);
}
export class ViewModel {
  constructor(R) { this.R = R; this.root = new THREE.Group(); R.vmScene.add(this.root); R.vm = this.root; this.cur = null; this.t = 0; this.kick = 0; this.sw = 0; this.slash = 0; this.bob = 0; this.flT = 0; this.ads = 0; this.rlT = 0; this.swX = 0; this.swY = 0;
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex('rgba(255,245,200,1)', 'rgba(255,150,30,0)'), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })); this.flash.scale.setScalar(0.22); this.flash.visible = false;
    const nl = new THREE.TextureLoader(), base = import.meta.env.BASE_URL; this.fabN = nl.load(base + 'tex/plaster_n.jpg'); this.fabN.wrapS = this.fabN.wrapT = THREE.RepeatWrapping; this.fabN.repeat.set(2, 3);
    this.gloveM = new THREE.MeshStandardMaterial({ color: 0x2b2c2e, roughness: 0.82, metalness: 0.05, normalMap: this.fabN, normalScale: new THREE.Vector2(0.6, 0.6) });
    this.padM = new THREE.MeshStandardMaterial({ color: 0x45474a, roughness: 0.6, metalness: 0.05 });
    this.cuffM = new THREE.MeshStandardMaterial({ color: 0x1e1f21, roughness: 0.9 });
    for (const m of [this.gloveM, this.padM, this.cuffM]) m.userData.pbr = 1;
  }
  // a gloved fist in gun-local space wrapped round a vertical pistol grip (right) or the horizontal handguard (left)
  hand(parent, left, pos, rot) {
    const h = new THREE.Group(); h.position.copy(pos); h.rotation.copy(rot); parent.add(h); const G = this.gloveM;
    const sph = (r, x, y, z, sx = 1, sy = 1, sz = 1, m = G) => { const o = new THREE.Mesh(this.sphG ||= new THREE.SphereGeometry(1, 16, 12), m); o.scale.set(r * sx, r * sy, r * sz); o.position.set(x, y, z); h.add(o); return o; };
    if (!left) {
      sph(0.03, 0.006, -0.004, 0.006, 1.05, 1.6, 1.3); // palm + back of hand round the grip
      sph(0.022, 0.02, 0.0, 0.012, 0.7, 1.4, 1.1, this.padM); // knuckle pad on the back
      for (let i = 0; i < 3; i++) sph(0.0115, -0.004, 0.012 - i * 0.021, -0.03, 1.6, 0.95, 0.95); // fingers wrapped in front of the grip
      const tf = sph(0.01, 0.0, 0.03, -0.045, 0.9, 0.9, 2.2); tf.rotation.x = 0.3; // trigger finger along the guard
      const th = sph(0.011, -0.024, 0.026, -0.008, 0.9, 0.9, 2.6); th.rotation.x = 0.35; // thumb over the left side
    } else {
      sph(0.032, -0.01, -0.012, 0, 1.2, 0.9, 1.5); // palm under the handguard
      for (let i = 0; i < 4; i++) sph(0.011, -0.03, 0.004, -0.03 + i * 0.019, 0.9, 1.4, 0.9); // fingers wrapping the left side
      const th = sph(0.011, 0.024, 0.006, 0.01, 0.9, 0.9, 2.4); th.rotation.x = -0.2;
    }
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.036, 0.035, 16), this.cuffM); h.add(cuff);
    if (!left) { cuff.position.set(0.008, -0.05, 0.03); cuff.rotation.x = 0.75; } else { cuff.position.set(-0.005, -0.03, 0.05); cuff.rotation.x = 1.3; }
    return h;
  }
  // realistic arms: the same rigged soldier as the third-person model (sleeves, armour, gloves with fingers), head and legs collapsed,
  // camera at its eyes; two-bone IK puts each hand on the gun, then the hand is turned and the fingers curled round the grip
  rig(team) {
    this.rigs ||= {}; if (this.rigs[team]) return this.rigs[team];
    const sol = new Soldier(team); sol.mount.visible = false; const B = sol.bones;
    sol.model.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.material = o.material.clone(); o.material.color.multiplyScalar(0.62); o.material.userData.pbr = 1; o.material.envMapIntensity = 0.9; } });
    sol.A.Idle.setEffectiveWeight(1); sol.A.Walk.setEffectiveWeight(0); sol.A.Run.setEffectiveWeight(0);
    sol.hide = [B.Neck, B.LeftUpLeg, B.RightUpLeg].filter(Boolean);
    return (this.rigs[team] = sol);
  }
  set(id, team) {
    const key = id + team; if (this.cur === key) return; this.cur = key; this.sw = 1;
    this.root.clear(); const g = new THREE.Group(); this.gun = g; this.root.add(g); this.id = id;
    this.sol = this.rig(team); this.root.add(this.sol.root); this.sol.root.scale.setScalar(1.12); this.sol.root.position.set(0, -1.78, 0.0);
    const gk = id && id.startsWith('nade') ? 'nade' : id, c = GUN_FILES[gk] || { len: 0.2 }, glb = gk && cloneGun(gk);
    const pistol = c.kind === 'pistol', knife = gk === 'knife', nade = gk === 'nade'; this.kind = pistol ? 'pistol' : knife ? 'knife' : nade ? 'nade' : 'long';
    const S = nade ? 1.2 : 1; this.cfg = c;
    if (glb) { glb.scale.setScalar(S); glb.rotation.set(0, Math.PI, 0); g.add(glb); glb.traverse((o) => { if (o.material) { o.material.userData.pbr = 1; } }); }
    const top = glb?.userData.top != null ? glb.userData.top * S : 0.05; this.top = top;
    // gun-local space after the PI turn: muzzle toward -Z, grip at the origin
    const mz = glb?.userData.muz; this.muz = mz ? new THREE.Vector3(-mz[0] * S, mz[1] * S, -mz[2] * S - 0.015) : new THREE.Vector3(0, top * 0.5, -(c.len || 0.3) * S);
    this.flash.position.copy(this.muz); if (!knife && !nade) g.add(this.flash);
    const fg = c.fg || 0.22;
    // hand targets (wrist position, finger direction, palm normal) in gun-local space
    this.hR = { p: new THREE.Vector3(0.028, -0.07, 0.055), f: new THREE.Vector3(-0.15, 0.55, -1), n: new THREE.Vector3(-1, 0, 0) };
    if (knife || nade) this.hR = { p: new THREE.Vector3(0.0, -0.02, 0.06), f: new THREE.Vector3(-0.2, 0.2, -1), n: new THREE.Vector3(-1, 0.2, 0) };
    this.hL = this.kind === 'long' ? { p: new THREE.Vector3(-0.035, -0.07, -fg + 0.06), f: new THREE.Vector3(0.35, 0.45, -1), n: new THREE.Vector3(0.35, 1, 0) }
      : pistol ? { p: new THREE.Vector3(-0.045, -0.085, 0.05), f: new THREE.Vector3(0.45, 0.35, -1), n: new THREE.Vector3(1, 0.3, 0) } : null;
    this.hipPos = this.kind === 'long' ? new THREE.Vector3(0.13, -0.17, -0.31) : pistol ? new THREE.Vector3(0.1, -0.14, -0.38) : new THREE.Vector3(0.16, -0.18, -0.34); this.hipYaw = this.kind === 'long' ? 0.05 : pistol ? 0.04 : 0.2;
    this.adsPos = new THREE.Vector3(0, -top - 0.004, this.kind === 'long' ? -0.3 : -0.38);
    if (this.R.ql >= 1 && this.R.vmScene.environment) this.R.tuneVm();
  }
  muzzleNDC(out) { if (!this.gun) return null; this.gun.updateMatrixWorld(true); return out.copy(this.muz).applyMatrix4(this.gun.matrixWorld).project(this.R.vmCam); }
  // point the hand's finger axis along `f` and its palm along `n` (both world), then curl the fingers
  orientHand(side, f, n) {
    const B = this.sol.bones, h = B[side + 'Hand'], mid = B[side + 'HandMiddle1'], idx = B[side + 'HandIndex1'], pk = B[side + 'HandPinky1']; if (!h || !mid) return;
    const H = h.getWorldPosition(new THREE.Vector3());
    this.sol.aimBone(h, mid.getWorldPosition(new THREE.Vector3()), H.clone().add(f));
    if (idx && pk) { // roll round the finger axis so the palm faces n
      const I = idx.getWorldPosition(new THREE.Vector3()).sub(H), P = pk.getWorldPosition(new THREE.Vector3()).sub(H), F = f.clone().normalize();
      const cur = new THREE.Vector3().crossVectors(I, P).multiplyScalar(side === 'Right' ? 1 : -1); cur.sub(F.clone().multiplyScalar(cur.dot(F))).normalize();
      const want = n.clone().sub(F.clone().multiplyScalar(n.dot(F))).normalize();
      if (Number.isFinite(cur.x) && Number.isFinite(want.x)) { const dq = new THREE.Quaternion().setFromUnitVectors(cur, want), wq = h.getWorldQuaternion(new THREE.Quaternion()).premultiply(dq), pq = h.parent.getWorldQuaternion(new THREE.Quaternion()).invert(); h.quaternion.copy(pq.multiply(wq)); h.updateMatrixWorld(true); }
    }
    for (const fn of ['Index', 'Middle', 'Ring', 'Pinky']) for (let j = 1; j <= 3; j++) { const b = B[side + 'Hand' + fn + j]; if (b) { b.rotation.x += j === 1 ? 1.0 : 1.2; } }
    for (let j = 1; j <= 3; j++) { const b = B[side + 'HandThumb' + j]; if (b) b.rotation.z += (side === 'Right' ? -1 : 1) * 0.3; }
    h.updateMatrixWorld(true);
  }
  fire(kind) { this.kick = kind === 'sniper' || kind === 'shotgun' ? 1.6 : kind === 'pistol' ? 0.9 : 0.6; this.flT = 0.045; this.flash.visible = true; this.flash.material.rotation = Math.random() * 6; }
  knife() { this.slash = 1; }
  update(dt, speed, reload, scoped, ads) {
    this.t += dt; this.kick = Math.max(0, this.kick - dt * 9); this.sw = Math.max(0, this.sw - dt * 3.5); this.slash = Math.max(0, this.slash - dt * 4);
    const g = this.gun; if (!g) return;
    const wantAds = ads && !reload && (this.kind === 'long' || this.kind === 'pistol') && this.id !== 'longbow'; this.ads += ((wantAds ? 1 : 0) - this.ads) * Math.min(1, dt * 12);
    const A = this.ads, mv = Math.min(1, speed / 3) * (1 - A * 0.8);
    this.bob += dt * Math.min(speed, 6) * 1.6;
    const bx = Math.sin(this.bob) * 0.014 * mv, by = Math.abs(Math.cos(this.bob)) * 0.011 * mv;
    // look sway: the gun lags behind camera rotation
    const cam = this.R.cam, yaw = cam.rotation.y, pit = cam.rotation.x; if (this.ly == null) { this.ly = yaw; this.lp = pit; }
    let dy = yaw - this.ly; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); const dp = pit - this.lp; this.ly = yaw; this.lp = pit;
    const sk = (1 - A * 0.7); this.swX += (THREE.MathUtils.clamp(-dy * 1.2, -0.05, 0.05) * sk - this.swX) * Math.min(1, dt * 8); this.swY += (THREE.MathUtils.clamp(-dp * 1.2, -0.04, 0.04) * sk - this.swY) * Math.min(1, dt * 8);
    const br = Math.sin(this.t * 1.6) * 0.0035 * (1 - A * 0.85), brx = Math.cos(this.t * 0.8) * 0.002 * (1 - A * 0.85);
    // reload: gun rolls, dips and the support hand drops to the magazine and back
    this.rlT = reload ? this.rlT + dt : 0; const rl = reload ? Math.min(1, this.rlT * 5) : 0; const cyc = reload ? Math.sin(Math.min(1, this.rlT / 1.1) * Math.PI) : 0;
    const P = this.hipPos.clone().lerp(this.adsPos, A);
    g.position.set(P.x + bx + brx + this.swX, P.y + by + br + this.swY - this.sw * 0.25 - rl * 0.04, P.z + this.kick * (0.045 - A * 0.02));
    g.rotation.set(this.kick * (0.09 - A * 0.05) + rl * 0.18 + this.slash * -0.8 + this.swY * 0.8 + (this.kind === 'knife' ? 0.35 : 0), this.swX * 1.5 + this.slash * 0.6 + this.hipYaw * (1 - A), rl * 0.3 + this.slash * 0.5 + this.swX * 0.6 + (this.kind === 'long' ? -0.02 : 0) * (1 - A));
    g.updateMatrixWorld(true);
    const sol = this.sol; if (sol) {
      sol.mixer.update(dt); for (const b of sol.hide) b.scale.setScalar(0.0001);
      this.root.updateMatrixWorld(true);
      const gq = g.getWorldQuaternion(new THREE.Quaternion()), W = (v) => v.clone().applyMatrix4(g.matrixWorld), D = (v) => v.clone().applyQuaternion(gq).normalize();
      // reload: support hand drops to the magazine and comes back
      let hL = this.hL; if (hL && this.kind === 'long' && cyc > 0) { const fg = this.cfg.fg || 0.22; hL = { p: hL.p.clone().lerp(new THREE.Vector3(-0.04, -0.17, -0.05), cyc), f: hL.f, n: hL.n }; void fg; }
      sol.ik('Right', W(this.hR.p), new THREE.Vector3(0.8, -1, 0.3)); this.orientHand('Right', D(this.hR.f), D(this.hR.n));
      if (hL) { sol.ik('Left', W(hL.p), new THREE.Vector3(-0.7, -1, 0.2)); this.orientHand('Left', D(hL.f), D(hL.n)); }
      else { const B = sol.bones; if (B.LeftArm) { B.LeftArm.rotation.x += 0; } }
    }
    if (this.flT > 0) { this.flT -= dt; if (this.flT <= 0) this.flash.visible = false; }
    this.root.visible = !scoped;
  }
}
