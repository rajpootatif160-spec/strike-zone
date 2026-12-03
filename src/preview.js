import * as THREE from 'three';
import { loadModels, Soldier, GUN_ORI } from './models.js';
await loadModels();
const cv = document.getElementById('c'), r = new THREE.WebGLRenderer({ canvas: cv, antialias: true }); r.setSize(1400, 700);
const sc = new THREE.Scene(); sc.background = new THREE.Color(0x8fa6bd); sc.add(new THREE.HemisphereLight(0xffffff, 0x445566, 2), new THREE.DirectionalLight(0xffffff, 2));
const cam = new THREE.PerspectiveCamera(35, 2, 0.1, 100);
const guns = ['p9', 'hawk', 'viper', 'breacher', 'falcon', 'tempest', 'longbow', 'knife'];
const list = [];
const q = new URLSearchParams(location.search); const speed = +(q.get('speed') || 0), side = q.get('view') === 'side';
guns.forEach((g, i) => { for (const [t, row] of [['R', 0], ['G', 1]]) { const s = new Soldier(t); s.root.position.set((i - 3.5) * 1.6, 0, row * -2.2); s.setGun(g); s.root.rotation.y = side ? -Math.PI / 2 : Math.PI + 0.6; sc.add(s.root); list.push(s); } });
cam.position.set(0, 1.5, 9); cam.lookAt(0, 1, -1); if (q.get('view') === 'side') { cam.position.set(0, 1.4, 9); }
if (q.get('close')) { const i = guns.indexOf(q.get('close')); const x = (i - 3.5) * 1.6; cam.position.set(x + 3.2, 1.4, 3.2); cam.lookAt(x, 1.15, 0); cam.fov = 40; cam.updateProjectionMatrix(); list.forEach((s2, k) => { if (k >= 2 * i + 2 || k < 2 * i) s2.root.visible = false; }); }
if (q.get('row')) { list.forEach((s2) => (s2.root.visible = false)); for (let i = 0; i < 8; i++) { const s2 = new Soldier('R'); s2.setGun(q.get('row') === 'all' ? guns[i] : q.get('row')); s2.root.position.set((i - 3.5) * 1.3, 0, 0); s2.root.rotation.y = -Math.PI / 2; s2.holdFix = 0.5 * s2.shootDur; const H = Math.PI / 2, V = [[H,0,0],[-H,0,0],[0,0,H],[0,0,-H],[0,H,0],[0,-H,0],[H,0,H],[-H,0,-H]][i]; if (s2.gunObj && q.get('row') !== 'all') s2.gunObj.rotation.set(...V); sc.add(s2.root); list.push(s2); } cam.position.set(-4, 1.1, 5.2); cam.lookAt(-4, 1.0, 0); cam.fov = 40; if (q.get('cx')) { cam.position.x = +q.get('cx'); cam.lookAt(+q.get('cx'), 1.0, 0); } cam.updateProjectionMatrix(); }
window.step = (n = 60) => { for (let i = 0; i < n; i++) for (const s of list) { if (s.holdFix !== undefined) s.A.Aim.time = s.holdFix; s.update(1 / 60, speed, 0, +(q.get('pitch') || 0), g(s), false); } r.render(sc, cam); };
const g = (s) => s.gunId !== 'knife';
window.info = () => { const s = list[0]; const h = s.bones.Head.getWorldPosition(new THREE.Vector3()); const b = new THREE.Box3().setFromObject(s.model); return { headY: h.y, box: b.min.toArray().concat(b.max.toArray()) }; };
if (q.get('holds')) list.forEach((s, i) => { if (i % 2 === 0) { s.A.Aim.time = (i / 2) / 7 * s.shootDur; s.holdFix = s.A.Aim.time; } });
step(30); window.ready = true;
window.dbg = () => { const s = list[0]; const c = s.A.Aim.getClip(); const ws = s.bones.FistR.getWorldScale(new THREE.Vector3()); s.model.updateMatrixWorld(true); return { dur: c.duration, tracks: c.tracks.map((t) => t.name + ':' + t.times.length).join(' '), fistScale: ws.toArray(), aimTime: s.A.Aim.time }; };
window.dbg2 = () => list.slice(-8).map((s) => [s.gunObj.rotation.toArray().slice(0, 3).map((v) => +v.toFixed(2)), s.gunObj.parent?.name, s.gunObj.visible, s.gunObj.getWorldPosition(new THREE.Vector3()).toArray().map((v) => +v.toFixed(2))]);
window.dbg3 = () => list.slice(-8).map((s, i) => { const b = new THREE.Box3().setFromObject(s.gunObj); const mats = []; s.gunObj.traverse((o) => { if (o.isMesh) mats.push([o.material.type, o.material.color?.getHexString(), !!o.material.vertexColors, !!o.geometry.attributes.color, o.material.map ? 'map' : '']); }); return [guns[i], b.getSize(new THREE.Vector3()).toArray().map((v) => +v.toFixed(2)), JSON.stringify(mats)]; });
