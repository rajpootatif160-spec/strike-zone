import * as THREE from 'three';
import { CELL, T } from './world.js';
import { makeTex, siteTex, softTex, holeTex } from './textures.js';
import { rng } from './maps.js';
const TEAMC = { R: { body: 0xc8703a, dark: 0x4a2c1a, accent: 0xe8b04a, skin: 0xd8a27a }, G: { body: 0x2f5f9e, dark: 0x1b2638, accent: 0x7ec8ff, skin: 0xc99a76 } };

// box geometry with UVs scaled so textures tile at `tile` metres
function boxGeo(w, h, d, tile = 2.5) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) { const i = f * 4 + v; uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile); }
  return g;
}
function mat(tex, color = 0xffffff, extra = {}) { return new THREE.MeshLambertMaterial({ map: tex, color, ...extra }); }

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.r.outputColorSpace = THREE.SRGBColorSpace; this.r.autoClear = false;
    this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFSoftShadowMap; this.r.shadowMap.autoUpdate = false;
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(80, 1, 0.05, 600); this.cam.rotation.order = 'YXZ';
    this.vmScene = new THREE.Scene(); this.vmCam = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
    this.vmScene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 2.2)); const vd = new THREE.DirectionalLight(0xffffff, 1.6); vd.position.set(1, 2, 1); this.vmScene.add(vd);
    this.models = new Map(); this.fx = []; this.decals = []; this.decalI = 0; this.smokeObjs = []; this.nadeObjs = new Map();
    this.settings = { shadows: true, scale: 1, fov: 80 };
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex('rgba(255,240,180,1)', 'rgba(255,160,40,0)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.resize(); addEventListener('resize', () => this.resize());
  }
  apply(s) {
    Object.assign(this.settings, s);
    this.r.setPixelRatio(Math.min(1.5, devicePixelRatio || 1) * this.settings.scale);
    if (this.sun) { this.sun.castShadow = !!this.settings.shadows; this.r.shadowMap.enabled = !!this.settings.shadows; this.r.shadowMap.needsUpdate = true; this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); }
    this.resize();
  }
  resize() { const w = innerWidth, h = innerHeight; this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.vmCam.aspect = w / h; this.vmCam.updateProjectionMatrix(); }
  clearWorld() {
    if (this.worldGroup) { this.scene.remove(this.worldGroup); this.worldGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
    for (const m of this.models.values()) this.scene.remove(m.g); this.models.clear();
    for (const f of this.fx) this.scene.remove(f.o); this.fx = []; for (const d of this.decals) this.scene.remove(d); this.decals = [];
    for (const s of this.smokeObjs) this.scene.remove(s.g); this.smokeObjs = []; for (const n of this.nadeObjs.values()) this.scene.remove(n); this.nadeObjs.clear();
  }
  buildWorld(world) {
    this.clearWorld(); this.world = world;
    const th = world.map.theme, G = new THREE.Group(); this.worldGroup = G; this.scene.add(G);
    this.scene.fog = new THREE.FogExp2(th.fog[0], th.fog[1]);
    this.scene.background = new THREE.Color(th.sky[1]);
    // sky dome
    const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 12), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(th.sky[0]) }, bot: { value: new THREE.Color(th.sky[1]) }, sun: { value: new THREE.Vector3(...th.sunDir).normalize() }, sc: { value: new THREE.Color(th.sun[0]) } },
      vertexShader: 'varying vec3 v; void main(){ v = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 bot; uniform vec3 sun; uniform vec3 sc; varying vec3 v; void main(){ float h = clamp(v.y*1.6,0.0,1.0); vec3 c = mix(bot, top, pow(h,0.7)); float s = max(dot(v, sun),0.0); c += sc*pow(s,256.0)*1.2 + sc*pow(s,8.0)*0.18; gl_FragColor = vec4(c,1.0); }' }));
    sky.renderOrder = -1; G.add(sky); this.sky = sky;
    // lights
    G.add(new THREE.HemisphereLight(th.hemi[0], th.hemi[1], th.hemi[2]));
    const sun = new THREE.DirectionalLight(th.sun[0], th.sun[1]); this.sun = sun;
    const sd = new THREE.Vector3(...th.sunDir).normalize(), c = new THREE.Vector3(world.W / 2, 0, world.D / 2);
    sun.position.copy(c).addScaledVector(sd, 120); sun.target.position.copy(c); G.add(sun, sun.target);
    sun.castShadow = !!this.settings.shadows; const half = Math.max(world.W, world.D) * 0.6;
    Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 10, far: 300 }); sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
    sun.shadow.camera.updateProjectionMatrix();
    // ground (extends past the map)
    const ft = makeTex(...th.floor).clone(); ft.needsUpdate = true; ft.repeat.set(world.W * 3 / 5, world.D * 3 / 5);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(world.W * 3, world.D * 3), mat(ft)); ground.rotation.x = -Math.PI / 2; ground.position.set(world.W / 2, 0, world.D / 2); ground.receiveShadow = true; G.add(ground);
    // instanced cells
    const groups = {};
    for (let k = 0; k < world.w * world.h; k++) { const t = world.type[k]; if (t === T.FLOOR || t === T.RAMP) continue; (groups[t] ||= []).push(k); }
    const texFor = { [T.WALL]: th.wall, [T.TALL]: th.tall, [T.CRATE]: th.crate, [T.STACK]: th.crate, [T.LOW]: th.low, [T.PLAT]: th.plat };
    const dummy = new THREE.Object3D();
    for (const [ts, cells] of Object.entries(groups)) {
      const t = +ts; let geo, m;
      const top = world.top[cells[0]], ins = world.inset(cells[0]);
      if (t === T.BARREL) { geo = new THREE.CylinderGeometry(CELL / 2 - ins, CELL / 2 - ins, top, 14); m = new THREE.MeshLambertMaterial({ color: th.barrel }); }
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
      im.castShadow = t !== T.TALL || true; im.receiveShadow = true; G.add(im);
      if (t === T.CRATE || t === T.STACK) { // slight random rotation looks handmade: skip for collision fidelity
      }
    }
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
    const tm = new THREE.MeshLambertMaterial({ color: { palm: 0x8a6a44, pine: 0x5a3d24, jungle: 0x5e4a30, oak: 0x6a4a2a, pillar: 0x8a8f96, column: 0xa49e92, antenna: 0x777777, bollard: 0x2a2a2a, plant: 0x6a4a3a, lamp: 0x30323a, cactus: 0x4f7a3a }[kind] || 0x777777 });
    const lm = new THREE.MeshLambertMaterial({ color: { palm: 0x4f8a3a, pine: 0x2f5a3a, jungle: 0x3f7a2a, oak: 0x4a7a32, plant: 0x3f8a3a, cactus: 0x5a8a42 }[kind] || 0xdddddd, emissive: kind === 'lamp' ? 0xff3fa4 : 0x000000 });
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
    let m = this.models.get(id); if (m && m.team === team) return m;
    if (m) this.scene.remove(m.g);
    const C = TEAMC[team], g = new THREE.Group(), lm = (c) => new THREE.MeshLambertMaterial({ color: c });
    const body = lm(C.body), dark = lm(C.dark), skin = lm(C.skin), acc = lm(C.accent);
    const part = (w, h, d, m2, x, y, z, parent = g) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m2); o.position.set(x, y, z); o.castShadow = false; parent.add(o); return o; };
    const hipL = new THREE.Group(), hipR = new THREE.Group(); hipL.position.set(-0.13, 0.85, 0); hipR.position.set(0.13, 0.85, 0); g.add(hipL, hipR);
    part(0.2, 0.85, 0.24, dark, 0, -0.42, 0, hipL); part(0.2, 0.85, 0.24, dark, 0, -0.42, 0, hipR);
    part(0.22, 0.12, 0.3, lm(0x222222), 0, -0.8, -0.04, hipL); part(0.22, 0.12, 0.3, lm(0x222222), 0, -0.8, -0.04, hipR);
    const upper = new THREE.Group(); upper.position.y = 0.85; g.add(upper);
    part(0.5, 0.62, 0.3, body, 0, 0.31, 0, upper); part(0.52, 0.3, 0.34, acc, 0, 0.42, 0, upper); // vest
    const head = part(0.27, 0.3, 0.29, skin, 0, 0.78, 0, upper); part(0.3, 0.13, 0.32, dark, 0, 0.92, 0, upper); // helmet
    part(0.22, 0.06, 0.02, lm(0x111111), 0, 0.8, -0.15, upper); // goggles
    const arms = new THREE.Group(); arms.position.set(0, 0.52, 0); upper.add(arms);
    part(0.12, 0.12, 0.5, body, -0.2, -0.05, -0.22, arms); part(0.12, 0.12, 0.5, body, 0.2, -0.05, -0.22, arms);
    const gun = new THREE.Group(); gun.position.set(0.05, 0, -0.45); arms.add(gun);
    part(0.07, 0.12, 0.7, lm(0x222222), 0, 0, -0.1, gun); part(0.05, 0.16, 0.08, lm(0x333333), 0, -0.1, 0.05, gun);
    let tag = null;
    if (showName) {
      const cv = document.createElement('canvas'); cv.width = 256; cv.height = 48; const x = cv.getContext('2d'); x.font = 'bold 28px system-ui,sans-serif'; x.textAlign = 'center'; x.fillStyle = 'rgba(0,0,0,0.45)'; x.fillRect(28, 6, 200, 36); x.fillStyle = team === 'R' ? '#ffc58a' : '#9fd4ff'; x.fillText(name, 128, 34);
      tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false, transparent: true })); tag.scale.set(1.2, 0.22, 1); tag.position.y = 2.15; tag.renderOrder = 5; g.add(tag);
    }
    const fl = this.flash.clone(); fl.material = this.flash.material; fl.scale.setScalar(0.6); fl.position.set(0, 0, -0.55); fl.visible = false; gun.add(fl);
    m = { g, hipL, hipR, upper, arms, gun, head, tag, team, fl, flT: 0, walk: 0, dead: 0, lx: null, lz: null };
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
      const sp = m.lx == null ? 0 : Math.hypot(p.x - m.lx, p.z - m.lz) / Math.max(dt, 1e-3); m.lx = p.x; m.lz = p.z;
      m.walk += Math.min(sp, 7) * dt * 2.2; const sw = Math.sin(m.walk) * Math.min(1, sp / 3) * 0.7;
      const cr = p.cr || 0;
      m.hipL.rotation.x = sw - cr * 0.9; m.hipR.rotation.x = -sw - cr * 0.9;
      m.hipL.position.y = m.hipR.position.y = 0.85 - cr * 0.4; m.upper.position.y = 0.85 - cr * 0.55;
      m.arms.rotation.x = p.pitch;
      if (!p.alive) { m.dead += dt; m.g.rotation.x = -Math.min(1, m.dead * 3) * Math.PI / 2; m.g.position.y = p.y + 0.15; if (m.tag) m.tag.visible = false; }
      else { m.dead = 0; m.g.rotation.x = 0; if (m.tag) m.tag.visible = true; }
      if (m.flT > 0) { m.flT -= dt; m.fl.visible = m.flT > 0; m.fl.material.rotation = Math.random() * 6; }
    }
    for (const [id, m] of this.models) if (!seen.has(id)) { this.scene.remove(m.g); this.models.delete(id); }
  }
  muzzle(id) { const m = this.models.get(id); if (m) { m.flT = 0.05; m.fl.visible = true; } }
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
  updateFx(dt) {
    for (const f of this.fx) {
      f.life -= dt; const k = Math.max(0, f.life / f.max);
      if (f.kind === 'line') f.o.material.opacity = k * 0.9;
      else { f.o.material.opacity = k; f.o.scale.setScalar(f.size * (1 + (1 - k) * 1.5)); f.o.position.y += f.rise * dt; }
      if (f.life <= 0) { this.scene.remove(f.o); f.o.geometry?.dispose?.(); f.o.material.dispose(); }
    }
    this.fx = this.fx.filter((f) => f.life > 0);
  }
  render() { this.r.clear(); this.r.render(this.scene, this.cam); this.r.clearDepth(); if (this.vm && this.vm.visible) this.r.render(this.vmScene, this.vmCam); }
}

// ---------- first-person viewmodel ----------
export class ViewModel {
  constructor(R) { this.R = R; this.root = new THREE.Group(); R.vmScene.add(this.root); R.vm = this.root; this.cur = null; this.t = 0; this.kick = 0; this.sw = 0; this.slash = 0; this.bob = 0; this.flT = 0;
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex('rgba(255,245,200,1)', 'rgba(255,150,30,0)'), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })); this.flash.scale.setScalar(0.28); this.flash.visible = false; }
  set(id, team) {
    const key = id + team; if (this.cur === key) return; this.cur = key; this.sw = 1;
    this.root.clear(); const g = new THREE.Group(); this.gun = g; this.root.add(g); g.scale.setScalar(0.72);
    const lm = (c) => new THREE.MeshLambertMaterial({ color: c });
    const B = (w, h, d, c, x, y, z, rx = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lm(c)); o.position.set(x, y, z); o.rotation.x = rx; g.add(o); return o; };
    const Cy = (r, l, c, x, y, z) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 10), lm(c)); o.rotation.x = Math.PI / 2; o.position.set(x, y, z); g.add(o); return o; };
    const sleeve = team === 'R' ? 0xb8683a : 0x2f5f9e, glove = 0x2a2a2a, metal = 0x2b2d31, wood = 0x7a5232, steel = 0x9aa0a8;
    let muz = -0.6;
    // arms
    B(0.075, 0.075, 0.3, sleeve, 0.05, -0.13, 0.13, 0.45); B(0.065, 0.07, 0.09, glove, 0.02, -0.06, -0.02);
    if (id === 'knife') { B(0.03, 0.04, 0.12, 0x222222, 0, 0, -0.02); const bl = B(0.012, 0.05, 0.26, steel, 0, 0.005, -0.2); bl.scale.y = 1; muz = -0.3; }
    else if (id && id.startsWith('nade')) { const c = id === 'nade_he' ? 0x3a5a2a : id === 'nade_flash' ? 0xb0b0b0 : 0x4a4a4a; const s = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), lm(c)); s.position.set(0, 0.02, -0.04); g.add(s); B(0.03, 0.04, 0.03, 0x888888, 0, 0.08, -0.04); }
    else if (id === 'p9' || id === 'hawk') { const big = id === 'hawk'; B(0.05, 0.06, big ? 0.28 : 0.22, big ? 0x9a9ea6 : metal, 0, 0.03, -0.1); B(0.045, 0.12, 0.06, 0x1d1d1d, 0, -0.04, -0.01, 0.25); muz = big ? -0.25 : -0.22; }
    else {
      const L = id === 'longbow' ? 0.95 : id === 'breacher' ? 0.8 : id === 'viper' ? 0.5 : 0.7;
      B(0.07, 0.1, L * 0.55, id === 'tempest' ? 0x3d4a3a : id === 'falcon' ? 0x3a3330 : metal, 0, 0.02, -L * 0.3);
      Cy(0.016, L * 0.5, 0x1a1a1a, 0, 0.04, -L * 0.75);
      B(0.06, 0.08, 0.22, id === 'falcon' || id === 'breacher' ? wood : 0x222222, 0, -0.005, 0.1);
      if (id !== 'breacher') B(0.045, 0.14, 0.07, 0x202020, 0, -0.08, -L * 0.22, id === 'falcon' ? 0.35 : 0.1);
      if (id === 'breacher') B(0.06, 0.06, 0.18, wood, 0, -0.02, -L * 0.55);
      if (id === 'longbow') { Cy(0.03, 0.28, 0x111111, 0, 0.1, -0.2); }
      else B(0.02, 0.03, 0.06, 0x111111, 0, 0.085, -L * 0.2);
      B(0.065, 0.065, 0.09, glove, 0.0, -0.04, -L * 0.45); const fa = B(0.07, 0.07, 0.28, sleeve, -0.07, -0.11, -L * 0.45 + 0.13, 0.5); fa.rotation.y = 0.45;
      muz = -L - 0.02;
    }
    this.flash.position.set(0, 0.04, muz); g.add(this.flash);
  }
  fire(kind) { this.kick = kind === 'sniper' || kind === 'shotgun' ? 1.6 : kind === 'pistol' ? 0.9 : 0.6; this.flT = 0.045; this.flash.visible = true; this.flash.material.rotation = Math.random() * 6; }
  knife() { this.slash = 1; }
  update(dt, speed, reload, scoped, aimPunch) {
    this.t += dt; this.kick = Math.max(0, this.kick - dt * 9); this.sw = Math.max(0, this.sw - dt * 3.5); this.slash = Math.max(0, this.slash - dt * 4);
    this.bob += dt * Math.min(speed, 6) * 1.6;
    const bx = Math.sin(this.bob) * 0.012 * Math.min(1, speed / 3), by = Math.abs(Math.cos(this.bob)) * 0.01 * Math.min(1, speed / 3);
    const g = this.gun; if (!g) return;
    g.position.set(0.15 + bx, -0.15 + by - this.sw * 0.25 - (reload ? 0.12 : 0) + Math.sin(this.t * 1.5) * 0.003, -0.42 + this.kick * 0.05);
    g.rotation.set(this.kick * 0.09 + (reload ? -0.7 : 0) + this.slash * -0.8, this.slash * 0.6, reload ? 0.4 : this.slash * 0.5);
    if (this.flT > 0) { this.flT -= dt; if (this.flT <= 0) this.flash.visible = false; }
    this.root.visible = !scoped;
  }
}
