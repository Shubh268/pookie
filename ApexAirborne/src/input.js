// Tier 8: Unified Input Controller — Keyboard (with Remapping & Conflict Detection),
// Full Gamepad API (Race + Menu Nav + Rumble), Touch buttons, Tilt Steering with Calibration,
// Dynamic Active Device Prompts, Auto-Accelerate & Steering Assist.
import { IS_TOUCH } from './device.js';

export const DEFAULT_KEY_BINDINGS = {
  accel: 'KeyW',
  brake: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  drift: 'ShiftLeft',
  nitro: 'Space',
  camera: 'KeyC',
  photo: 'KeyP',
  pause: 'Escape',
};

export class InputController {
  constructor() {
    this.keys = new Set();
    this.touch = { left: false, right: false, drift: false, nitro: false, brake: false, gas: false };
    this.tiltEnabled = false;
    this.tiltValue = 0;
    this.tiltRawGamma = 0;
    this.tiltZero = 0;
    this.tiltSens = 1;
    this.tiltLive = false;
    this.isTouchDevice = IS_TOUCH;
    this.autoAccel = this.isTouchDevice;
    this.steerAssist = this.isTouchDevice;
    this.activeDevice = this.isTouchDevice ? 'touch' : 'keyboard';
    this.onDeviceChange = null;

    this.keyBindings = { ...DEFAULT_KEY_BINDINGS };
    this._loadBindings();

    this._nitroPending = false;
    this._cameraPending = false;
    this._pausePending = false;
    this._photoPending = false;
    this._debugPending = false;
    this._alignDebugPending = false;
    this._prevGpNitro = false;
    this._prevGpCam = false;
    this._prevGpPause = false;
    this._gpNavCooldown = 0;
    this._prevGpA = false;
    this._prevGpB = false;

    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        if (e.code === 'Escape') document.activeElement.blur();
        return;
      }
      this._setActiveDevice('keyboard');
      if (!e.repeat && (e.code === 'Space' || e.code === 'Enter')) this._skipPending = true;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (!this.keys.has(e.code)) {
        const b = this.keyBindings;
        if (e.code === b.nitro || e.code === 'Space' || e.code === 'KeyN') this._nitroPending = true;
        if (e.code === b.camera) this._cameraPending = true;
        if (e.code === b.pause || e.code === 'Escape') this._pausePending = true;
        if (e.code === b.photo) this._photoPending = true;
        if (e.code === 'F3') { e.preventDefault(); this._debugPending = true; }
        if (e.code === 'F4') { e.preventDefault(); this._alignDebugPending = true; }
      }
      this.keys.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    const clearHeld = () => {
      this.keys.clear();
      this.clearTouch();
    };
    window.addEventListener('blur', clearHeld);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) clearHeld();
    });

    window.addEventListener('deviceorientation', (e) => {
      if (e.gamma == null || e.beta == null) return;
      // Work from the gravity direction: raw beta/gamma flip when a landscape phone is held upright.
      const rad = Math.PI / 180;
      const upX = -Math.cos(e.beta * rad) * Math.sin(e.gamma * rad);
      const upY = Math.sin(e.beta * rad);
      const angle = ((window.screen.orientation?.angle ?? window.orientation ?? 0) + 360) % 360;
      // How far the screen's right-hand edge has dipped below level (positive = steering right).
      const dip = angle === 90 ? upY : angle === 270 ? -upY : angle === 180 ? upX : -upX;
      const roll = Math.asin(Math.max(-1, Math.min(1, dip))) / rad;
      this.tiltRawGamma = roll;
      if (!this.tiltLive) { this.tiltLive = true; this._syncTiltClass(); }
      if (!this.tiltEnabled) return;
      const off = roll - this.tiltZero;
      const dead = 1.5;
      const full = 26 / this.tiltSens; // degrees of roll for full lock
      const target = Math.sign(off) * Math.min(1, Math.max(0, Math.abs(off) - dead) / Math.max(1, full - dead));
      this.tiltValue += (target - this.tiltValue) * 0.6; // light smoothing against sensor noise
    });
  }

  setTiltEnabled(on) {
    this.tiltEnabled = !!on;
    if (!on) this.tiltValue = 0;
    else this.requestTiltPermission();
    this._syncTiltClass();
  }

  // Arrow buttons are hidden only once the sensor is really delivering data.
  _syncTiltClass() {
    document.body.classList.toggle('tilt-active', !!this.tiltEnabled && this.tiltLive);
  }

  requestTiltPermission() {
    // iOS only delivers orientation events after an explicit permission prompt.
    try { window.DeviceOrientationEvent?.requestPermission?.()?.catch(() => {}); } catch { /* unsupported */ }
  }

  clearTouch() {
    for (const k of Object.keys(this.touch)) this.touch[k] = false;
    this._steerPointers?.clear();
    document.querySelectorAll('.touch-btn.active').forEach((b) => b.classList.remove('active'));
  }

  // Left/right pad: a thumb can slide from one arrow to the other without lifting.
  bindSteerPad(leftEl, rightEl) {
    if (!leftEl || !rightEl) return;
    const pad = leftEl.parentElement;
    const pointers = this._steerPointers = new Map();
    const sideOf = (x) => (x < (leftEl.getBoundingClientRect().right + rightEl.getBoundingClientRect().left) * 0.5 ? 'left' : 'right');
    const apply = () => {
      const sides = [...pointers.values()];
      this.touch.left = sides.includes('left');
      this.touch.right = sides.includes('right');
      leftEl.classList.toggle('active', this.touch.left);
      rightEl.classList.toggle('active', this.touch.right);
    };
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this._setActiveDevice('touch');
      pointers.set(e.pointerId, sideOf(e.clientX));
      apply();
    });
    pad.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, sideOf(e.clientX));
      apply();
    });
    const up = (e) => { if (pointers.delete(e.pointerId)) apply(); };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  _setActiveDevice(dev) {
    if (this.activeDevice === dev) return;
    this.activeDevice = dev;
    document.body.dataset.inputDevice = dev;
    this.onDeviceChange?.(dev);
  }

  _loadBindings() {
    try {
      const raw = localStorage.getItem('apexairborne_keys_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          this.keyBindings = { ...DEFAULT_KEY_BINDINGS, ...parsed };
        }
      }
    } catch { /* in-memory fallback */ }
  }

  _saveBindings() {
    try { localStorage.setItem('apexairborne_keys_v1', JSON.stringify(this.keyBindings)); } catch { /* ignore */ }
  }

  setKeyBinding(action, code) {
    if (!(action in DEFAULT_KEY_BINDINGS) || !code) return { ok: false, conflict: null };
    let conflict = null;
    for (const [act, bound] of Object.entries(this.keyBindings)) {
      if (act !== action && bound === code) {
        conflict = act;
        this.keyBindings[act] = this.keyBindings[action]; // swap cleanly to prevent duplicates
      }
    }
    this.keyBindings[action] = code;
    this._saveBindings();
    return { ok: true, conflict };
  }

  resetKeyBindings() {
    this.keyBindings = { ...DEFAULT_KEY_BINDINGS };
    this._saveBindings();
  }

  calibrateTilt() {
    this.tiltZero = this.tiltRawGamma || 0;
    return this.tiltZero;
  }

  bindTouchButton(el, action) {
    if (!el) return;
    const setVal = (val) => {
      if (val) this._setActiveDevice('touch');
      if (action === 'nitro' && val && !this.touch.nitro) this._nitroPending = true;
      if (action === 'camera' && val) this._cameraPending = true;
      if (action in this.touch) this.touch[action] = val;
      el.classList.toggle('active', val);
    };
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); setVal(true); });
    el.addEventListener('pointerup', (e) => { e.preventDefault(); setVal(false); });
    el.addEventListener('pointerleave', () => setVal(false));
    el.addEventListener('pointercancel', () => setVal(false));
  }

  // 8.1: Gamepad menu navigation (D-pad / stick focus + A confirm + B back)
  pollMenuGamepad(dt, onBack) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && pads[0];
    if (!gp) return;
    this._gpNavCooldown = Math.max(0, this._gpNavCooldown - dt);
    const up = (gp.axes[1] || 0) < -0.55 || !!gp.buttons[12]?.pressed;
    const down = (gp.axes[1] || 0) > 0.55 || !!gp.buttons[13]?.pressed;
    const left = (gp.axes[0] || 0) < -0.55 || !!gp.buttons[14]?.pressed;
    const right = (gp.axes[0] || 0) > 0.55 || !!gp.buttons[15]?.pressed;
    if ((up || down || left || right) && this._gpNavCooldown <= 0) {
      this._setActiveDevice('gamepad');
      this._gpNavCooldown = 0.20;
      const btns = Array.from(document.querySelectorAll('button:not(:disabled)'))
        .filter((b) => b.offsetParent !== null && !b.closest('.hidden'));
      if (btns.length > 0) {
        const cur = btns.indexOf(document.activeElement);
        const dir = (down || right) ? 1 : -1;
        const next = cur < 0 ? 0 : (cur + dir + btns.length) % btns.length;
        btns[next].focus();
      }
    }
    const aPressed = !!gp.buttons[0]?.pressed;
    if (aPressed && !this._prevGpA) {
      this._setActiveDevice('gamepad');
      if (document.activeElement?.tagName === 'BUTTON') document.activeElement.click();
    }
    this._prevGpA = aPressed;
    const bPressed = !!gp.buttons[1]?.pressed;
    if (bPressed && !this._prevGpB) {
      this._setActiveDevice('gamepad');
      onBack?.();
    }
    this._prevGpB = bPressed;
  }

  sample() {
    let steer = 0;
    let throttle = this.autoAccel ? 1 : 0;
    let brake = 0;
    let drift = false;
    const b = this.keyBindings;

    // Keyboard (custom bindings + Arrow fallbacks)
    if (this.keys.has(b.left) || this.keys.has('ArrowLeft')) steer -= 1;
    if (this.keys.has(b.right) || this.keys.has('ArrowRight')) steer += 1;
    if (this.keys.has(b.accel) || this.keys.has('ArrowUp')) throttle = 1;
    if (this.keys.has(b.brake) || this.keys.has('ArrowDown')) {
      brake = 1;
      drift = true;
    }
    if (this.keys.has(b.drift) || this.keys.has('ShiftRight') || this.keys.has('KeyZ')) {
      drift = true;
    }

    // Touch
    if (this.touch.left) steer -= 1;
    if (this.touch.right) steer += 1;
    if (this.touch.drift) drift = true;
    if (this.touch.gas) throttle = 1;
    if (this.touch.brake) brake = 1;
    if (this.tiltEnabled && Math.abs(this.tiltValue) > 0.01) {
      steer = this.tiltValue;
    }

    // Gamepad API
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && pads[0];
    if (gp) {
      const axisX = gp.axes[0] || 0;
      const rt = gp.buttons[7]?.value || 0;
      const lt = gp.buttons[6]?.value || 0;
      if (Math.abs(axisX) > 0.12 || rt > 0.1 || lt > 0.15 || gp.buttons.some((bt) => bt?.pressed)) {
        this._setActiveDevice('gamepad');
      }
      if (Math.abs(axisX) > 0.12) steer = axisX;
      if (rt > 0.1 || gp.buttons[0]?.pressed) throttle = Math.max(throttle, Math.max(rt, gp.buttons[0]?.pressed ? 1 : 0));
      if (lt > 0.15) brake = lt;
      if (gp.buttons[2]?.pressed || gp.buttons[4]?.pressed || lt > 0.35) drift = true;

      const gpNitro = !!(gp.buttons[1]?.pressed || gp.buttons[5]?.pressed);
      if (gpNitro && !this._prevGpNitro) this._nitroPending = true;
      this._prevGpNitro = gpNitro;

      const gpCam = !!gp.buttons[3]?.pressed;
      if (gpCam && !this._prevGpCam) this._cameraPending = true;
      this._prevGpCam = gpCam;

      const gpPause = !!gp.buttons[9]?.pressed;
      if (gpPause && !this._prevGpPause) this._pausePending = true;
      this._prevGpPause = gpPause;
    }

    const nitroTap = this._nitroPending;
    this._nitroPending = false;
    return {
      steer: Math.max(-1, Math.min(1, steer)),
      throttle,
      brake,
      drift,
      nitroTap,
      assist: this.steerAssist,
    };
  }

  consumeCameraToggle() { const v = this._cameraPending; this._cameraPending = false; return v; }
  consumePauseToggle() { const v = this._pausePending; this._pausePending = false; return v; }
  consumePhotoToggle() { const v = this._photoPending; this._photoPending = false; return v; }
  consumeDebugToggle() { const v = this._debugPending; this._debugPending = false; return v; }
  consumeAlignDebugToggle() { const v = this._alignDebugPending; this._alignDebugPending = false; return v; }

  // 4.3 + 8.1 Gamepad rumble cue (safe no-op if no controller or unsupported)
  rumble(durationMs = 110, weak = 0.35, strong = 0.55) {
    try {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const gp = pads && pads[0];
      if (gp?.vibrationActuator?.playEffect) {
        gp.vibrationActuator.playEffect('dual-rumble', {
          startDelay: 0,
          duration: durationMs,
          weakMagnitude: Math.max(0, Math.min(1, weak)),
          strongMagnitude: Math.max(0, Math.min(1, strong)),
        }).catch(() => {});
      }
    } catch (_) {}
  }
}
