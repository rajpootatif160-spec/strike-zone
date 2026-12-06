import * as THREE from 'three';
import { loadModels, Soldier, cloneGun } from './models.js';
await loadModels();
const cv = document.getElementById('c'), r = new THREE.WebGLRenderer({ canvas: cv, antialias: true }); r.setSize(1400, 700);
const sc = new THREE.Scene(); sc.background = new THREE.Color(0x8fa6bd); sc.add(new THREE.HemisphereLight(0xffffff, 0x445566, 2)); const dl = new THREE.DirectionalLight(0xffffff, 2.5); dl.position.set(3, 5, 4); sc.add(dl);
const cam = new THREE.PerspectiveCamera(35, 2, 0.1, 100);
const guns = ['p9', 'hawk', 'viper', 'breacher', 'falcon', 'tempest', 'longbow', 'knife'];
const q = new URLSearchParams(location.search); const speed = +(q.get('speed') || 0), pitch = +(q.get('pitch') || 0), rl = !!q.get('rl');
const list = []; if (q.get('ax')) globalThis.__curlAx = q.get('ax'); if (q.get('cv')) globalThis.__curl = +q.get('cv');
if (q.get('guns')) { guns.forEach((g, i) => { const o = cloneGun(g); o.position.set(-0.4, 1.9 - i * 0.24, 0); o.rotation.y = Math.PI / 2; sc.add(o); }); cam.position.set(0, 1.05, 3.2); cam.lookAt(0, 1.05, 0); }
else guns.forEach((g, i) => { const s = new Soldier(i % 2 ? 'G' : 'R'); s.root.position.set((i - 3.5) * 1.6, 0, 0); s.setGun(g); s.root.rotation.y = q.get('view') === 'side' ? -Math.PI / 2 : 0.5; sc.add(s.root); list.push(s); });
if (!q.get('guns')) { cam.position.set(0, 1.4, 11); cam.lookAt(0, 1, 0); }
if (q.get('close')) { const i = guns.indexOf(q.get('close')); const x = (i - 3.5) * 1.6; list.forEach((s, k) => { if (k !== i) s.root.visible = false; else s.root.rotation.y = -1.0; }); cam.position.set(x + 0.9, 1.45, 1.9); cam.fov = +(q.get('fov') || 40); cam.lookAt(x - 0.3, 1.3, -0.3); cam.updateProjectionMatrix(); }
window.step = (n = 60) => { for (let i = 0; i < n; i++) for (const s of list) s.update(1 / 60, speed, 0, pitch, s.gunId !== 'knife', rl); r.render(sc, cam); };
window.info = () => { const s = list[0]; s.root.updateMatrixWorld(true); const h = s.bones.Head.getWorldPosition(new THREE.Vector3()); const b = new THREE.Box3().setFromObject(s.model); return { headY: h.y, box: b.min.toArray().concat(b.max.toArray()) }; };
step(30); if (!q.get('vm')) window.ready = true;
if (q.get('vm')) {
  const { ViewModel } = await import('./render.js');
  const vmScene = new THREE.Scene(); vmScene.background = new THREE.Color(0x7d746a);
  vmScene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 2.2)); const vd = new THREE.DirectionalLight(0xffffff, 1.6); vd.position.set(1, 2, 1); vmScene.add(vd);
  const vcam = new THREE.PerspectiveCamera(58, 2, 0.01, 10); const fakeCam = new THREE.PerspectiveCamera();
  const R = { vmScene, cam: fakeCam, vmCam: vcam, ql: 0, tuneVm() {} }; const vm = new ViewModel(R); vm.set(q.get('vm'), q.get('team') || 'G');
  const ads = !!q.get('ads'), rl = !!q.get('rl');
  window.step = (n = 30) => { for (let i = 0; i < n; i++) vm.update(1 / 60, 0, rl, false, ads); r.render(vmScene, vcam); };
  if (q.get('side')) { vcam.position.set(0.9, -0.05, -0.3); vcam.lookAt(0.05, -0.15, -0.3); }
  step(60); window.ready = true;
}
