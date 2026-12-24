// First-run graphics calibration: start on High and step down until the device holds 50+ fps.
// Runs on the menu first, then is confirmed during the first real race. A manual choice always wins.
const ORDER = ['high', 'med', 'low'];
const WARMUP_MS = 1500;   // shader compile + buffer allocation
const MEASURE_MS = 3000;
const TARGET_FPS = 50;
const NAMES = { high: 'High', med: 'Medium', low: 'Low' };

export class AutoQuality {
  // host: { settings(), save(patch), quality(), apply(q, stage), toast(text) }
  constructor(host) {
    this.host = host;
    this.reset();
  }

  reset() {
    this.key = null;
    this.gaveUp = false;
    this.history = [];
    this._clearWindow();
  }

  _clearWindow() {
    this.warm = 0;
    this.total = 0;
    this.samples = [];
  }

  active(stage) {
    const s = this.host.settings();
    if (!stage || this.gaveUp || s.qualityLocked || s.autoDone) return false;
    return !(stage === 'menu' && s.autoMenuDone);
  }

  frame(dtMs, stage) {
    if (!this.active(stage)) { this.key = null; return false; }
    const q = this.host.quality();
    const key = stage + q;
    if (key !== this.key) { this.key = key; this._clearWindow(); }
    if (!(dtMs > 0) || dtMs > 1500) return true; // tab switch or one-off stall
    if (this.warm < WARMUP_MS) { this.warm += dtMs; return true; }
    this.samples.push(dtMs);
    this.total += dtMs;
    if (this.total < MEASURE_MS || this.samples.length < 8) return true;

    // Ignore the worst 5% so a single garbage-collection pause does not cost a preset.
    const kept = this.samples.sort((a, b) => a - b).slice(0, Math.max(1, Math.floor(this.samples.length * 0.95)));
    const fps = 1000 / (kept.reduce((sum, v) => sum + v, 0) / kept.length);
    this._judge(stage, q, fps);
    this.key = null;
    return true;
  }

  _judge(stage, q, fps) {
    const flag = stage === 'menu' ? { autoMenuDone: true } : { autoDone: true };
    this.history.push(fps);
    if (fps >= TARGET_FPS) {
      this.host.save(flag);
      this.host.toast(`Graphics set to ${NAMES[q]} (${Math.round(fps)} fps)`);
      return;
    }
    const next = ORDER[ORDER.indexOf(q) + 1];
    if (next) {
      this.host.toast(`Optimising graphics: trying ${NAMES[next]}…`);
      this.host.apply(next, stage);
      return;
    }
    // Every preset runs at ~30: that is a battery-saver frame cap, not a slow GPU. Try again next launch.
    if (this.history.length >= 3 && this.history.every((v) => v > 27 && v < 33)) {
      this.gaveUp = true;
      this.host.apply('med', stage);
      this.host.toast('Frame rate is capped (battery saver?). Graphics set to Medium.');
      return;
    }
    this.host.save(flag);
    this.host.toast(`Graphics set to Low (${Math.round(fps)} fps)`);
  }
}
