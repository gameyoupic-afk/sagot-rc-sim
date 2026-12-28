// Input: real transmitter (USB joystick) / gamepad via Gamepad API, keyboard fallback. Mode 1/2, calibration, localStorage.
const STORE = 'sagot-input-v1';

const DEFAULTS = {
  source: 'auto',          // auto | gamepad | keyboard
  mode: 2,                 // 1 or 2
  // axis map for gamepad/transmitter: channel -> {axis, invert}. Defaults = EdgeTX USB joystick (AETR order).
  axes: { ail: { axis: 0, invert: false }, ele: { axis: 1, invert: false }, thr: { axis: 2, invert: false }, rud: { axis: 3, invert: false } },
  transmitter: true,       // true: raw stick -> surface (no in-sim rates/expo). false: gamepad/keyboard rates+expo
  rates: { ail: 15, ele: 15, rud: 40 },
  expo: { ail: 0.25, ele: 0.25, rud: 0.45 },
  deadband: 0.02,
};

export class Input {
  constructor() {
    this.cfg = { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(STORE) || 'null') || {}) };
    this.keys = new Set();
    this.kb = { ail: 0, ele: 0, rud: 0, thr: 0 };
    this.raw = { ail: 0, ele: 0, rud: 0, thr: 0 };
    this.out = { ail: 0, ele: 0, rud: 0, thr: 0, brake: 0 };
    this.active = 'keyboard';
    this.padName = null;
    this.events = { reset: false, camera: false, pause: false, editor: false, settings: false };
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
      this.keys.add(e.code);
      if (e.code === 'KeyR') this.events.reset = true;
      if (e.code === 'KeyC') this.events.camera = true;
      if (e.code === 'KeyP') this.events.pause = true;
      if (e.code === 'KeyE') this.events.editor = true;
      if (e.code === 'Escape') this.events.settings = true;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('gamepadconnected', (e) => { this.padName = e.gamepad.id; });
    window.addEventListener('gamepaddisconnected', () => { this.padName = null; });
  }

  save() { localStorage.setItem(STORE, JSON.stringify(this.cfg)); }

  /** Returns the first connected gamepad or null. */
  pad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  takeEvent(name) { const v = this.events[name]; this.events[name] = false; return v; }

  update(dt) {
    const pad = this.cfg.source === 'keyboard' ? null : this.pad();
    if (pad) {
      this.active = this.cfg.transmitter ? 'transmitter' : 'gamepad';
      this.padName = pad.id;
      const ax = (ch) => { const m = this.cfg.axes[ch]; let v = pad.axes[m.axis] ?? 0; if (m.invert) v = -v; return Math.abs(v) < this.cfg.deadband ? 0 : v; };
      let ail = ax('ail'), ele = ax('ele'), rud = ax('rud'), thr = -ax('thr'); // ele: stick back (+) = nose up
      // A real transmitter already outputs AETR channels whatever its stick mode; only a game controller needs the swap.
      if (!this.cfg.transmitter && this.cfg.mode === 1) { const t = ele; ele = thr; thr = t; }
      if (!this.cfg.transmitter) thr = this.accumThrottle(thr, dt); // game controller: self-centring stick -> accumulate
      else thr = (thr + 1) / 2; // transmitter throttle axis -1..1 -> 0..1
      this.raw = { ail, ele, rud, thr };
      this.out.brake = pad.buttons[0]?.pressed ? 1 : 0;
      if (pad.buttons[1]?.pressed && !this._b1) this.events.reset = true; this._b1 = !!pad.buttons[1]?.pressed;
    } else {
      this.active = 'keyboard';
      const k = this.keys, ramp = dt * 4, decay = dt * 6;
      const tgt = (neg, pos) => (k.has(pos) ? 1 : 0) - (k.has(neg) ? 1 : 0);
      const move = (cur, t) => (t !== 0 ? Math.max(-1, Math.min(1, cur + t * ramp)) : cur - Math.sign(cur) * Math.min(Math.abs(cur), decay));
      // Mode 2 keyboard: arrows = right stick (ail/ele), A/D = rudder, W/S = throttle. Mode 1: arrows up/down = throttle, W/S = elevator.
      const m2 = this.cfg.mode === 2;
      this.kb.ail = move(this.kb.ail, tgt('ArrowLeft', 'ArrowRight'));
      this.kb.rud = move(this.kb.rud, tgt('KeyA', 'KeyD'));
      if (m2) { this.kb.ele = move(this.kb.ele, tgt('ArrowUp', 'ArrowDown')); this.kb.thr = Math.max(0, Math.min(1, this.kb.thr + tgt('KeyS', 'KeyW') * dt * 0.8)); }
      else { this.kb.ele = move(this.kb.ele, tgt('KeyW', 'KeyS')); this.kb.thr = Math.max(0, Math.min(1, this.kb.thr + tgt('ArrowDown', 'ArrowUp') * dt * 0.8)); }
      if (k.has('Digit0')) this.kb.thr = 0; if (k.has('Digit1')) this.kb.thr = 1;
      this.raw = { ...this.kb };
      this.out.brake = k.has('Space') ? 1 : 0;
    }
    const useExpo = !(this.active === 'transmitter');
    const ex = (v, e) => (useExpo ? v * (Math.abs(v) * e + (1 - e)) : v); // standard expo curve
    this.out.ail = ex(this.raw.ail, this.cfg.expo.ail);
    this.out.ele = ex(this.raw.ele, this.cfg.expo.ele);
    this.out.rud = ex(this.raw.rud, this.cfg.expo.rud);
    this.out.thr = this.raw.thr;
    return this.out;
  }

  accumThrottle(stick, dt) {
    this._thr = Math.max(0, Math.min(1, (this._thr ?? 0) + stick * dt * 0.9));
    return this._thr;
  }

  /** Surface rates to use: with a transmitter, full mechanical throws (transmitter does rates); else in-sim rates. */
  rates(fullThrows) {
    return this.active === 'transmitter' ? fullThrows : this.cfg.rates;
  }

  /** Calibration helper: returns the axis index that moved most since baseline. */
  detectAxis(baseline) {
    const pad = this.pad(); if (!pad) return null;
    let best = -1, bestD = 0.4;
    pad.axes.forEach((v, i) => { const d = Math.abs(v - (baseline[i] ?? 0)); if (d > bestD) { bestD = d; best = i; } });
    return best < 0 ? null : { axis: best, sign: Math.sign(pad.axes[best] - (baseline[best] ?? 0)) };
  }
}
