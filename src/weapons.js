// Weapon and shop definitions (original names). Distances in metres, times in seconds.
// pattern: recoil per shot index [yaw, pitch] in degrees (pitch up positive)
const RIFLE_PAT = [[0, 0.9], [0.1, 1.0], [-0.1, 1.1], [0.2, 1.2], [0.3, 1.2], [-0.2, 1.1], [-0.5, 0.9], [-0.7, 0.7], [-0.6, 0.5], [0.4, 0.4], [0.8, 0.3], [0.9, 0.2], [0.6, 0.2], [-0.4, 0.2], [-0.9, 0.2], [-1.0, 0.1], [-0.6, 0.1], [0.5, 0.1], [0.9, 0.1], [0.7, 0.1]];
const SMG_PAT = RIFLE_PAT.map(([y, p]) => [y * 0.6, p * 0.55]);
export const WEAPONS = {
  knife: { id: 'knife', name: 'Combat Knife', slot: 3, kind: 'knife', dmg: 40, dmg2: 65, rate: 0.45, range: 1.9, reward: 1500, speed: 1.0, sound: 'knife' },
  p9: { id: 'p9', name: 'P9 Sidearm', slot: 2, kind: 'pistol', price: 200, dmg: 28, rate: 0.15, auto: false, mag: 15, reserve: 60, reload: 2.1, spread: 0.008, moveSpread: 0.035, falloff: 0.88, pen: 0.5, reward: 300, speed: 0.96, pattern: [[0, 1.6]], sound: 'pistol' },
  hawk: { id: 'hawk', name: 'Hawk .50', slot: 2, kind: 'pistol', price: 700, dmg: 54, rate: 0.26, auto: false, mag: 7, reserve: 35, reload: 2.2, spread: 0.006, moveSpread: 0.07, falloff: 0.9, pen: 0.9, reward: 300, speed: 0.92, pattern: [[0, 4]], sound: 'deagle' },
  viper: { id: 'viper', name: 'Viper SMG', slot: 1, kind: 'smg', price: 1250, dmg: 24, rate: 0.075, auto: true, mag: 30, reserve: 120, reload: 2.3, spread: 0.012, moveSpread: 0.02, falloff: 0.78, pen: 0.6, reward: 600, speed: 0.98, pattern: SMG_PAT, sound: 'smg' },
  breacher: { id: 'breacher', name: 'Breacher 12', slot: 1, kind: 'shotgun', price: 1100, dmg: 22, pellets: 8, rate: 0.85, auto: false, mag: 7, reserve: 32, reload: 2.8, spread: 0.06, moveSpread: 0.02, falloff: 0.6, pen: 0.6, reward: 900, speed: 0.9, pattern: [[0, 4]], sound: 'shotgun' },
  falcon: { id: 'falcon', name: 'Falcon AR', slot: 1, kind: 'rifle', price: 2700, dmg: 34, rate: 0.1, auto: true, mag: 30, reserve: 90, reload: 2.4, spread: 0.004, moveSpread: 0.07, falloff: 0.97, pen: 0.78, reward: 300, speed: 0.86, pattern: RIFLE_PAT, sound: 'rifle' },
  tempest: { id: 'tempest', name: 'Tempest Rifle', slot: 1, kind: 'rifle', price: 3100, dmg: 31, rate: 0.09, auto: true, mag: 25, reserve: 75, reload: 2.2, spread: 0.0035, moveSpread: 0.06, falloff: 0.98, pen: 0.75, reward: 300, speed: 0.88, pattern: RIFLE_PAT.map(([y, p]) => [y * 0.8, p * 0.85]), sound: 'rifle2' },
  longbow: { id: 'longbow', name: 'Longbow Sniper', slot: 1, kind: 'sniper', price: 4750, dmg: 115, rate: 1.4, auto: false, mag: 5, reserve: 20, reload: 3.0, spread: 0.09, scopedSpread: 0.0008, moveSpread: 0.15, falloff: 0.99, pen: 0.97, reward: 100, speed: 0.8, pattern: [[0, 5]], scope: 22, sound: 'sniper' },
};
export const NADES = {
  he: { id: 'he', name: 'HE Grenade', price: 300, max: 1, fuse: 1.6 },
  flash: { id: 'flash', name: 'Flashbang', price: 200, max: 2, fuse: 1.4 },
  smoke: { id: 'smoke', name: 'Smoke Grenade', price: 300, max: 1, fuse: 1.6 },
};
export const SHOP = [
  { cat: 'Pistols', items: ['p9', 'hawk'] },
  { cat: 'SMG & Shotgun', items: ['viper', 'breacher'] },
  { cat: 'Rifles', items: ['falcon', 'tempest', 'longbow'] },
  { cat: 'Gear', items: ['kevlar', 'helmet'] },
  { cat: 'Grenades', items: ['he', 'flash', 'smoke'] },
];
export const GEAR = { kevlar: { id: 'kevlar', name: 'Kevlar Vest', price: 650 }, helmet: { id: 'helmet', name: 'Kevlar + Helmet', price: 1000 } };
export function itemInfo(id) { return WEAPONS[id] || NADES[id] || GEAR[id]; }
export const ECON = { start: 800, max: 16000, win: 3250, loss: 1400, lossStep: 500, lossMax: 3400, tdmStart: 4000 };
export const HEAD_MUL = 4, LEG_MUL = 0.75;
