// Keyboard / mouse / touch input -> intent state.
import { K } from './movement.js';
export class Input {
  constructor(canvas, settings) {
    this.cv = canvas; this.s = settings; this.keys = new Set(); this.yaw = 0; this.pitch = 0; this.mouse = 0; this.locked = false; this.enabled = false; this.blocked = false;
    this.slotReq = 0; this.nadeReq = null; this.cb = {}; this.wheel = 0; this.touch = { mx: 0, my: 0, fire: false, jump: false, crouch: false };
    this.onKey = (e) => {
      if (!this.enabled) return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      const down = e.type === 'keydown', c = e.code;
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'KeyB', 'Enter', 'Quote'].includes(c) || (e.ctrlKey && c === 'KeyW')) e.preventDefault();
      if (down && !e.repeat) {
        if (c === 'Tab') this.cb.scoreboard?.(true);
        if (c === 'KeyB') return this.cb.buy?.();
        if (c === 'Enter') return this.cb.chat?.();
        if (c === 'KeyT' && !this.blocked) return this.cb.spray?.();
        if (c === 'KeyZ' && !this.blocked) { this.qc = { x: 0, y: 0 }; this.cb.qc?.('open'); return; }
        if (this.qc && c >= 'Digit1' && c <= 'Digit4') { this.cb.qc?.('pick', +c.slice(5) - 1); this.qc = null; return; }
        if (c === 'Escape') return this.cb.esc?.();
        if (c === 'F2' || c === 'Backquote') this.cb.fps?.();
        if (this.blocked) return;
        if (c >= 'Digit1' && c <= 'Digit4') this.slotReq = +c.slice(5);
        if (c === 'KeyQ') this.cb.lastWeapon?.();
        if (c === 'KeyG') this.cb.nade?.();
      }
      if (!down && c === 'Tab') this.cb.scoreboard?.(false);
      if (!down && c === 'KeyZ' && this.qc) { this.cb.qc?.('release', this.qcSel()); this.qc = null; return; }
      if (down) this.keys.add(c); else this.keys.delete(c);
    };
    addEventListener('keydown', this.onKey); addEventListener('keyup', this.onKey);
    addEventListener('blur', () => { this.keys.clear(); this.mouse = 0; });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled || this.blocked) return;
      if (!this.locked) { this.lock(); return; }
      this.mouse |= e.button === 0 ? 1 : e.button === 2 ? 2 : 0;
    });
    addEventListener('mouseup', (e) => { this.mouse &= ~(e.button === 0 ? 1 : e.button === 2 ? 2 : 0); });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => {
      if (!this.locked || this.blocked) return;
      if (this.qc) { this.qc.x += e.movementX; this.qc.y += e.movementY; this.cb.qc?.('move', this.qcSel()); return; }
      const k = 0.0011 * this.s.sens * (this.zoom || 1);
      this.yaw -= e.movementX * k; this.pitch -= e.movementY * k; this.clamp();
    });
    canvas.addEventListener('wheel', (e) => { if (this.locked) this.cb.wheel?.(Math.sign(e.deltaY)); }, { passive: true });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; if (!this.locked) { this.mouse = 0; this.cb.unlock?.(); } });
  }
  lock() { const q = (o) => { try { const r = o ? this.cv.requestPointerLock(o) : this.cv.requestPointerLock(); return r && r.catch ? r : Promise.resolve(); } catch (e) { return Promise.reject(e); } }; q({ unadjustedMovement: true }).catch(() => q().catch(() => {})); }
  unlockPointer() { if (document.pointerLockElement) document.exitPointerLock(); }
  qcSel() { const q = this.qc; if (!q || Math.hypot(q.x, q.y) < 25) return -1; const a = Math.atan2(q.y, q.x); return a > -Math.PI * 3 / 4 && a <= -Math.PI / 4 ? 0 : a > -Math.PI / 4 && a <= Math.PI / 4 ? 1 : a > Math.PI / 4 && a <= Math.PI * 3 / 4 ? 2 : 3; } // 0 up, 1 right, 2 down, 3 left
  clamp() { this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch)); }
  bits() {
    if (this.blocked) return this.forceFire ? K.FIRE : 0;
    const k = this.keys; let b = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) b |= K.W; if (k.has('KeyS') || k.has('ArrowDown')) b |= K.S;
    if (k.has('KeyA') || k.has('ArrowLeft')) b |= K.A; if (k.has('KeyD') || k.has('ArrowRight')) b |= K.D;
    if (k.has('Space')) b |= K.JUMP; if (k.has('KeyC') || k.has('ControlLeft')) b |= K.CROUCH;
    if (k.has('KeyX') || k.has('AltLeft')) b |= K.WALK; if (k.has('ShiftLeft') || k.has('ShiftRight')) b |= K.SPRINT;
    if (k.has('KeyR')) b |= K.RELOAD; if (k.has('KeyE')) b |= K.USE;
    if (this.mouse & 1 || this.forceFire || this.touch.fire) b |= K.FIRE; if (this.mouse & 2 || this.forceAlt) b |= K.ALT;
    const t = this.touch; if (t.my < -0.35) b |= K.W; if (t.my > 0.35) b |= K.S; if (t.mx < -0.35) b |= K.A; if (t.mx > 0.35) b |= K.D; if (t.jump) b |= K.JUMP; if (t.crouch) b |= K.CROUCH;
    return b;
  }
  // basic touch controls: left joystick, drag right half to look, buttons
  enableTouch(root) {
    const joy = root.querySelector('#tjoy'), knob = root.querySelector('#tknob'); let jid = null, lid = null, lx = 0, ly = 0, jc = null;
    root.addEventListener('touchstart', (e) => {
      for (const t of e.changedTouches) {
        const b = t.target.closest('[data-t]'); if (b) { const a = b.dataset.t; if (a === 'fire') this.touch.fire = true; else if (a === 'jump') this.touch.jump = true; else if (a === 'crouch') this.touch.crouch = !this.touch.crouch; else if (a === 'reload') { this.keys.add('KeyR'); setTimeout(() => this.keys.delete('KeyR'), 150); } else if (a === 'buy') this.cb.buy?.(); else if (a === 'swap') this.cb.wheel?.(1); else if (a === 'score') this.cb.scoreboard?.('toggle'); b.dataset.id = t.identifier; continue; }
        if (t.clientX < innerWidth * 0.4 && jid === null) { jid = t.identifier; jc = [t.clientX, t.clientY]; joy.style.left = jc[0] - 60 + 'px'; joy.style.top = jc[1] - 60 + 'px'; joy.style.display = 'block'; }
        else if (lid === null) { lid = t.identifier; lx = t.clientX; ly = t.clientY; }
      }
      e.preventDefault();
    }, { passive: false });
    root.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === jid) { const dx = (t.clientX - jc[0]) / 50, dy = (t.clientY - jc[1]) / 50, l = Math.hypot(dx, dy), s = l > 1 ? 1 / l : 1; this.touch.mx = dx * s; this.touch.my = dy * s; knob.style.transform = `translate(${dx * s * 40}px,${dy * s * 40}px)`; }
        if (t.identifier === lid) { const k = 0.005 * this.s.sens * (this.zoom || 1); this.yaw -= (t.clientX - lx) * k; this.pitch -= (t.clientY - ly) * k; this.clamp(); lx = t.clientX; ly = t.clientY; }
      }
      e.preventDefault();
    }, { passive: false });
    const end = (e) => { for (const t of e.changedTouches) {
      if (t.identifier === jid) { jid = null; this.touch.mx = this.touch.my = 0; joy.style.display = 'none'; knob.style.transform = ''; }
      if (t.identifier === lid) lid = null;
      const b = root.querySelector(`[data-id="${t.identifier}"]`); if (b) { if (b.dataset.t === 'fire') this.touch.fire = false; if (b.dataset.t === 'jump') this.touch.jump = false; delete b.dataset.id; }
    } };
    root.addEventListener('touchend', end); root.addEventListener('touchcancel', end);
  }
}
