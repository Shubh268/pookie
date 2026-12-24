// HUD & Menu Controller — manages Main Menu, Run Setup (with 3D Studio Showroom, Livery Picker,
// Rival Cards, Mutators, Starter Draft & Free Race Map Grid), 5-Page How to Play, Transitions/Loading,
// Pit Stop, Pause, Race Results, Run Summary (+ PNG Export), Minimap, Stunt Popups, and F3 Debug Overlay.
import { CARS, LIVERY_COLORS, LIVERY_STRIPES, CAR_TRAIT_ICONS, getCarById } from './cars.js';
import { MAPS } from './maps.js';
import { mapThumb } from './thumbs.js';
import { PERKS, TAG_SET_BONUSES, getTagCounts } from './perks.js';
import { RIVAL_ROSTER, createRivalLineup } from './ai.js';
import { createRng, randomSeedString } from './rng.js';
import { RACE_MODE_LABELS, RUN_MUTATORS, computeMutatorScrapMult, formatRunCode, getWeatherModifier } from './run.js';
import { computeTrackPreview } from './track.js';
import { getRunPerkMods } from './run.js';
import { IS_PHONE, IS_TOUCH } from './device.js';

const DIFFICULTY_INFO = {
  rookie: 'Relaxed AI pace (86% speed), higher rival wreck rate (1.35×), light damage, 0.9× Scrap.',
  pro:    'Balanced AI pace (96% speed), standard wreck rate (1.0×), normal damage, 1.0× Scrap.',
  legend: 'Relentless AI pace (104% speed), rare rival mistakes (0.75×), heavy damage, 1.25× Scrap.',
};

const HOWTO_PAGES = [
  {
    title: '1. Steer & Grip',
    body: 'Keep your line tight through banked turns and watch the glowing edge kerbs. Every car has its own weight, turn-in, and air-control feel—choose a chassis that matches your driving style.',
    keys: 'A / D or ◀ / ▶ to Steer • W / S or ▲ / ▼ Throttle / Brake',
  },
  {
    title: '2. Drift & Exit Boost',
    body: 'Tap or hold Drift entering a corner to kick the tail out, scrub speed smoothly, and rapidly charge your Nitro tank. Release Drift cleanly on exit for a burst of forward acceleration.',
    keys: 'Hold Shift / Z / S to Drift • Counter-steer to hold the angle',
  },
  {
    title: '3. 3-Level & Perfect Nitro',
    body: 'Tap Nitro once for Level 1, twice for Level 2, or three times for maximum burn. When the sweeping needle enters the gold Perfect Zone, tap Nitro again for a massive Perfect Nitro surge!',
    keys: 'Space or N to ignite Nitro • Tap again in the Gold Zone for Perfect Nitro',
  },
  {
    title: '4. Ramps, Barrel Rolls & Flat Spins',
    body: 'Hit curved ramps to trigger Barrel Rolls and flat ramps while drifting to trigger Flat Spins. Complete full rotations and land flat for huge Nitro refills, combo multipliers, and clean-landing bonuses.',
    keys: 'Curved Ramp = Barrel Roll • Drift + Flat Ramp = Flat Spin',
  },
  {
    title: '5. Perks, Integrity & Pit Stop',
    body: 'Your chassis Integrity carries across every race in a Gauntlet or Quick Run—hit 0% and the run ends. Between races, spend Scrap in the Pit Stop to repair, reroll, and draft synergistic Perks (or high-risk Curses).',
    keys: 'Press 1 / 2 / 3 in Pit Stop or Starter Draft to pick Perks fast',
  },
];

const LOADING_TIPS = [
  'Tap Nitro again when the needle crosses the gold zone for a Perfect Nitro burst.',
  'Drifting onto a flat ramp launches a Flat Spin for extra Nitro and combo multiplier.',
  'Slam rivals while boosting to score Takedowns and refill your Nitro bar.',
  'Watch your Integrity bar—wrecks carry over between races in Gauntlet and Quick Runs.',
  'Cursed Perks come with a trade-off, but their speed or Scrap upside can carry a Legend run.',
  IS_TOUCH ? 'Tap CAM during a race to switch between Chase, Close Chase, Bumper, and Hood cameras.' : 'Use C during a race to switch between Chase, Close Chase, Bumper, and Hood cameras.',
];

// Keyboard hints make no sense on a touch screen.
const TOUCH_HOWTO_KEYS = [
  'Tilt like a wheel to Steer (◀ ▶ if tilt is off) • Throttle is automatic • BRAKE to slow',
  'Hold DRIFT while steering • Release to boost out',
  'Tap NITRO • Tap again in the Gold Zone for Perfect Nitro',
  'Curved Ramp = Barrel Roll • DRIFT + Flat Ramp = Flat Spin',
  'Tap a card in the Pit Stop or Starter Draft to pick a Perk',
];

const endTitle = (run) => {
  if (!run.victory) return 'RUN TERMINATED';
  return run.mode === 'free' ? 'RACE COMPLETE' : run.mode === 'quick' ? 'QUICK RUN CONQUERED!' : 'GAUNTLET CONQUERED!';
};

export class UIManager {
  constructor(callbacks) {
    this.cb = callbacks;
    this.screens = {
      main: document.getElementById('screen-main'),
      setup: document.getElementById('screen-setup'),
      hud: document.getElementById('screen-hud'),
      pitstop: document.getElementById('screen-pitstop'),
      pause: document.getElementById('screen-pause'),
      results: document.getElementById('screen-results'),
      end: document.getElementById('screen-end'),
    };
    this.activeScreen = 'main';
    this.debugVisible = false;
    this.settingsOpen = false;
    this.controlsOpen = false;
    this.howtoOpen = false;
    this.starterDraftOpen = false;
    this._starterDraftPickFn = null;
    this._howtoPage = 0;
    this._shownHints = new Set();
    this._hintTimer = null;
    this._lastEndRun = null;
    this.buildStamp = 'v1.10.0 • 2026-12-24';
    this.hasSavedQuality = false;
    this._settingsDefaults = {
      hqDefault: true, touchDefaults: IS_TOUCH, quality: 'high', qualityLocked: false, autoMenuDone: false, autoDone: false, glow: 'low', postfx: 'clean', motionblur: 'off',
      grain: 0, ao: true, aa: true, volume: 0.65, sfxVol: 0.80, musicVol: 0.55, engineVol: 0.70, mute: false,
      autoaccel: IS_TOUCH, assist: IS_TOUCH, tilt: IS_TOUCH, tiltDefault: IS_TOUCH, tiltSens: 100, tiltZero: 0, shake: 100, fov: true, reduceMotion: false,
      flashIntensity: 100, colorblind: 'none', hudScale: 100, highContrast: false, autoPauseBlur: true,
    };
    this.settings = { ...this._settingsDefaults };
    this.popupContainer = document.getElementById('hud-popups');
    this.minimapCanvas = document.getElementById('hud-minimap');
    this.minimapCtx = this.minimapCanvas ? this.minimapCanvas.getContext('2d') : null;

    this.setupState = {
      mode: 'standard',
      carIndex: 0,
      rivalCount: 9,
      difficulty: 'pro',
      seed: '',
      freeMapId: MAPS[0].id,
      freeRaceMode: 'classic',
      freeLaps: 2,
      freeWeather: 'default',
      livery: { colorId: 'stock', stripe: 'twin' },
      mutators: [],
    };

    this._loadSettings();
    this._bindEvents();
    this._populateFreeMapGrid();
    this._renderLiveryPicker();
    this._renderMutators();
    this._renderSetupCar();
    this._updateDifficultyDesc();
    this._updateRivalLabel();
    this._applySettingsToUIAndEngine();
    if (IS_TOUCH) this._applyTouchCopy();
  }

  _applyTouchCopy() {
    const text = (sel, v) => { const e = document.querySelector(sel); if (e) e.textContent = v; };
    text('.setup-hint-pill', 'Drag the car to rotate it');
    text('.draft-eyebrow', 'PRE-RACE STARTER DRAFT • TAP A CARD');
    text('.flyover-skip', 'TAP TO SKIP');
    text('#hud-replay-badge', '★ HIGHLIGHT REPLAY — TAP TO SKIP');
    text('#btn-pause-photo', 'PHOTO MODE');
    text('#btn-pause-fullscreen', 'FULLSCREEN');
    text('#btn-photo-hide', 'HIDE UI');
    text('#photo-badge', 'PHOTO MODE — Drag to orbit • Pinch to zoom');
    const list = document.querySelector('#modal-controls .controls-list');
    if (list) {
      list.innerHTML = [['Steer', 'Tilt the phone (or ◀ ▶)'], ['Accelerate', 'Automatic'], ['Brake', 'BRAKE'],
        ['Drift (charge Nitro)', 'DRIFT + steer'], ['Nitro / Perfect Nitro', 'NITRO'], ['Switch Camera', 'CAM'], ['Pause', 'PAUSE']]
        .map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
    }
  }

  systemToast(text) {
    let el = document.getElementById('sys-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'sys-toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(this._sysToastTimer);
    this._sysToastTimer = setTimeout(() => el.classList.remove('show'), 3200);
  }

  // Drop toasts and popups left over from the previous race.
  clearRaceMessages() {
    for (const id of ['hud-toasts', 'hud-popups']) document.getElementById(id)?.replaceChildren();
    this.hideContextualHint();
    this.showCountdown('');
    for (const id of ['hud-wrong-way', 'hud-corner-ind', 'hud-ramp-hint', 'hud-combo-wrap', 'hud-drift-gauge', 'hud-pos-delta']) {
      document.getElementById(id)?.classList.add('hidden');
    }
  }

  _loadSettings() {
    try {
      const raw = localStorage.getItem('apexairborne_settings_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (parsed.quality) this.hasSavedQuality = true;
          this.settings = { ...this._settingsDefaults, ...parsed };
          if (!parsed.hqDefault) { this.settings.quality = 'high'; this.settings.hqDefault = true; }
          // Older saves did not record whether quality was chosen by hand. A value that differs from
          // the old default was a choice: keep it. Otherwise let auto-detection decide.
          if (parsed.qualityLocked === undefined) {
            const oldDefault = parsed.touchDefaults && IS_PHONE ? 'low' : 'high';
            this.settings.qualityLocked = !!parsed.quality && parsed.quality !== oldDefault;
            if (!this.settings.qualityLocked) this.settings.quality = 'high';
          }
          if (IS_TOUCH && !parsed.tiltDefault) Object.assign(this.settings, { tilt: true, tiltDefault: true });
          // One-time fix-up for phones that saved the old desktop defaults (no throttle, High quality).
          if (IS_TOUCH && !parsed.touchDefaults) {
            Object.assign(this.settings, { touchDefaults: true, autoaccel: true, assist: true });
            this._saveSettings();
          }
        }
      }
    } catch { /* in-memory fallback */ }
  }

  _saveSettings() {
    try { localStorage.setItem('apexairborne_settings_v1', JSON.stringify(this.settings)); } catch { /* ignore */ }
  }

  syncQualityUI(q) {
    this.settings.quality = q;
    const el = document.getElementById('opt-quality');
    if (el) el.value = q;
    this._saveSettings();
  }

  _applySettingsToUIAndEngine() {
    const s = this.settings;
    const setVal = (id, v) => { const e = document.getElementById(id); if (e) e.value = String(v); };
    const setChk = (id, v) => { const e = document.getElementById(id); if (e) e.checked = !!v; };
    const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    setVal('opt-quality', s.quality);
    setVal('opt-glow', s.glow);
    setVal('opt-postfx', s.postfx);
    setVal('opt-motionblur', s.motionblur);
    setVal('opt-grain', s.grain); setTxt('opt-grain-val', `${s.grain}%`);
    setChk('opt-ao', s.ao);
    setChk('opt-aa', s.aa);
    setVal('opt-volume', s.volume); setTxt('opt-volume-val', `${Math.round(s.volume * 100)}%`);
    setVal('opt-sfx', s.sfxVol); setTxt('opt-sfx-val', `${Math.round(s.sfxVol * 100)}%`);
    setVal('opt-music', s.musicVol); setTxt('opt-music-val', `${Math.round(s.musicVol * 100)}%`);
    setVal('opt-engine', s.engineVol); setTxt('opt-engine-val', `${Math.round(s.engineVol * 100)}%`);
    setChk('opt-mute', s.mute);
    setChk('opt-autoaccel', s.autoaccel);
    setChk('opt-assist', s.assist);
    setChk('opt-tilt', s.tilt);
    setVal('opt-shake', s.shake); setTxt('opt-shake-val', `${s.shake}%`);
    setVal('opt-flash', s.flashIntensity ?? 100); setTxt('opt-flash-val', `${s.flashIntensity ?? 100}%`);
    setVal('opt-hudscale', s.hudScale ?? 100); setTxt('opt-hudscale-val', `${s.hudScale ?? 100}%`);
    setVal('opt-colorblind', s.colorblind || 'none');
    setChk('opt-fov', s.fov);
    setChk('opt-reduce-motion', s.reduceMotion);
    setChk('opt-high-contrast', s.highContrast);
    setChk('opt-autopause', s.autoPauseBlur !== false);

    document.documentElement.style.setProperty('--hud-scale', String((s.hudScale ?? 100) / 100));
    document.body.classList.toggle('high-contrast', !!s.highContrast);
    document.body.classList.remove('cb-deuteranopia', 'cb-protanopia', 'cb-tritanopia');
    if (s.colorblind && s.colorblind !== 'none') document.body.classList.add(`cb-${s.colorblind}`);

    this.cb.onQualityChange?.(s.quality);
    this.cb.onGlowChange?.(s.glow);
    this.cb.onPostFxChange?.(s.postfx);
    this.cb.onMotionBlurChange?.(!s.reduceMotion && s.motionblur === 'subtle');
    this.cb.onFilmGrainChange?.(s.grain / 100);
    this.cb.onAOChange?.(s.ao);
    this.cb.onAAChange?.(s.aa);
    this.cb.onVolumeChange?.(s.volume);
    this.cb.onAudioMixerChange?.({ master: s.volume, sfx: s.sfxVol, music: s.musicVol, engine: s.engineVol });
    this.cb.onMuteChange?.(s.mute);
    this.cb.onAutoAccelChange?.(s.autoaccel);
    this.cb.onAssistChange?.(s.assist);
    this.cb.onTiltSensitivity?.(s.tiltSens ?? 100);
    this.cb.onTiltZero?.(s.tiltZero || 0);
    this.cb.onTiltChange?.(s.tilt);
    const sens = document.getElementById('opt-tiltsens');
    if (sens) sens.value = s.tiltSens ?? 100;
    const sensOut = document.getElementById('opt-tiltsens-val');
    if (sensOut) sensOut.textContent = `${s.tiltSens ?? 100}%`;
    this.cb.onShakeChange?.(s.reduceMotion ? 0 : s.shake / 100);
    this.cb.onFovEffectChange?.(!s.reduceMotion && s.fov);
    this.cb.onFlashIntensityChange?.(s.reduceMotion ? 0 : (s.flashIntensity ?? 100) / 100);
  }

  // 2.6 Smooth 240ms dark fade transition between screens (zero white flash)
  transitionTo(fn) {
    const fade = document.getElementById('screen-fade');
    if (!fade || this.settings.reduceMotion) {
      fn();
      return;
    }
    fade.classList.add('active');
    setTimeout(() => {
      fn();
      requestAnimationFrame(() => fade.classList.remove('active'));
    }, 180);
  }

  showLoading(map, raceMode, laps) {
    const el = document.getElementById('screen-loading');
    if (!el) return;
    const set = (id, v) => { const n = document.getElementById(id); if (n) n.textContent = v; };
    set('loading-map-name', (map?.name || 'TRACK').toUpperCase());
    set('loading-meta', `${RACE_MODE_LABELS[raceMode] || 'CLASSIC RACE'} • ${laps || map?.laps || 2} ${(laps || map?.laps || 2) === 1 ? 'LAP' : 'LAPS'}`);
    const tip = LOADING_TIPS[Math.floor(Math.random() * LOADING_TIPS.length)];
    set('loading-tip', `TIP: ${tip}`);
    el.classList.remove('hidden');
  }

  hideLoading() {
    document.getElementById('screen-loading')?.classList.add('hidden');
  }

  openSettings() {
    this.settingsOpen = true;
    document.getElementById('modal-settings')?.classList.remove('hidden');
  }

  closeSettings() {
    this.settingsOpen = false;
    document.getElementById('modal-settings')?.classList.add('hidden');
  }

  openControls() {
    this.controlsOpen = true;
    document.getElementById('modal-controls')?.classList.remove('hidden');
  }

  closeControls() {
    this.controlsOpen = false;
    document.getElementById('modal-controls')?.classList.add('hidden');
  }

  openHowTo(page = 0) {
    this.howtoOpen = true;
    this._howtoPage = Math.max(0, Math.min(HOWTO_PAGES.length - 1, page));
    this._renderHowToPage();
    document.getElementById('modal-howto')?.classList.remove('hidden');
  }

  closeHowTo() {
    this.howtoOpen = false;
    document.getElementById('modal-howto')?.classList.add('hidden');
  }

  _renderHowToPage() {
    const p = HOWTO_PAGES[this._howtoPage];
    const body = document.getElementById('howto-page-body');
    if (body && p) {
      body.innerHTML = `<h3>${p.title}</h3><p>${p.body}</p><div class="howto-keys">${IS_TOUCH ? TOUCH_HOWTO_KEYS[this._howtoPage] : p.keys}</div>`;
    }
    const counter = document.getElementById('howto-counter');
    if (counter) counter.textContent = `${this._howtoPage + 1} / ${HOWTO_PAGES.length}`;
    const dots = document.getElementById('howto-dots');
    if (dots) {
      dots.innerHTML = HOWTO_PAGES.map((_, i) => `<button class="howto-dot ${i === this._howtoPage ? 'active' : ''}" data-page="${i}"></button>`).join('');
      dots.querySelectorAll('.howto-dot').forEach((d) => {
        d.addEventListener('click', () => {
          this.cb.playClick();
          this._howtoPage = parseInt(d.dataset.page, 10);
          this._renderHowToPage();
        });
      });
    }
    const prev = document.getElementById('btn-howto-prev');
    const next = document.getElementById('btn-howto-next');
    if (prev) prev.disabled = this._howtoPage === 0;
    if (next) next.textContent = this._howtoPage === HOWTO_PAGES.length - 1 ? 'GOT IT ✓' : 'NEXT ▶';
  }

  // 2.5 Contextual one-time in-race hints (first ramp / first nitro)
  showContextualHint(key, text) {
    if (this._shownHints.has(key)) return;
    this._shownHints.add(key);
    const el = document.getElementById('hud-hint');
    const txt = document.getElementById('hud-hint-text');
    if (!el || !txt) return;
    txt.textContent = text;
    el.classList.remove('hidden');
    if (this._hintTimer) clearTimeout(this._hintTimer);
    this._hintTimer = setTimeout(() => this.hideContextualHint(), 5500);
  }

  hideContextualHint() {
    if (this._hintTimer) { clearTimeout(this._hintTimer); this._hintTimer = null; }
    document.getElementById('hud-hint')?.classList.add('hidden');
  }

  // 2.3 Starter Draft Modal (pick 1 of 3 seeded perks before Race 1)
  openStarterDraft(choices, seed, onPick) {
    this.starterDraftOpen = true;
    this._starterDraftChoices = choices;
    this._starterDraftPickFn = onPick;
    const sub = document.getElementById('draft-subtitle');
    if (sub) sub.textContent = `Seed ${seed} — Pick 1 opening perk to define your build for Race 1.`;
    const container = document.getElementById('draft-cards');
    if (container) {
      container.innerHTML = '';
      choices.forEach((perk, idx) => {
        const card = this._buildPerkCardEl(perk, idx, () => {
          this.cb.playClick();
          this.closeStarterDraft();
          onPick(perk.id);
        });
        container.appendChild(card);
      });
    }
    document.getElementById('modal-starter-draft')?.classList.remove('hidden');
  }

  closeStarterDraft() {
    this.starterDraftOpen = false;
    this._starterDraftPickFn = null;
    document.getElementById('modal-starter-draft')?.classList.add('hidden');
  }

  pickStarterDraftIndex(idx) {
    if (!this.starterDraftOpen || !this._starterDraftChoices || !this._starterDraftChoices[idx]) return false;
    const perk = this._starterDraftChoices[idx];
    const fn = this._starterDraftPickFn;
    this.cb.playClick();
    this.closeStarterDraft();
    if (fn) fn(perk.id);
    return true;
  }

  closeOverlays() {
    if (this.settingsOpen) { this.closeSettings(); return true; }
    if (this.controlsOpen) { this.closeControls(); return true; }
    if (this.howtoOpen) { this.closeHowTo(); return true; }
    if (this.starterDraftOpen) { this.closeStarterDraft(); return true; }
    return false;
  }

  showPause(isFreeRace) {
    const restartBtn = document.getElementById('btn-pause-restart');
    if (restartBtn) restartBtn.classList.toggle('hidden', !isFreeRace);
    document.getElementById('pause-abandon-confirm')?.classList.add('hidden');
    const quitBtn = document.getElementById('btn-pause-quit');
    if (quitBtn) quitBtn.textContent = isFreeRace ? 'QUIT TO MENU' : 'ABANDON RUN';
    this.showScreen('pause');
  }

  stepCar(delta) {
    this.cb.playClick();
    this.setupState.carIndex = (this.setupState.carIndex + delta + CARS.length) % CARS.length;
    this._renderSetupCar();
    this._updateRivalLabel();
  }

  updateYouMarker(x, y, visible) {
    const el = document.getElementById('hud-you-marker');
    if (!el) return;
    el.classList.toggle('hidden', !visible);
    if (visible) {
      el.style.left = `${Math.round(x)}px`;
      el.style.top = `${Math.round(y)}px`;
    }
  }

  showScreen(name) {
    this.activeScreen = name;
    for (const [k, el] of Object.entries(this.screens)) {
      if (el) el.classList.toggle('hidden', k !== name);
    }
    const dbgEl = document.getElementById('hud-debug');
    if (dbgEl) dbgEl.classList.toggle('hidden', name !== 'hud' || !this.debugVisible);
    if (name !== 'hud') {
      this.updateYouMarker(0, 0, false);
      this.hideContextualHint();
      this.hideFlyoverCard();
      this.updateNameplates([]);
      this.setReplayBadge(false);
    }
    if (name !== 'results') {
      this._stopConfetti();
    }
    this.cb.onScreenChange?.(name);
    const touchEl = document.getElementById('touch-controls');
    if (touchEl) {
      touchEl.classList.toggle('hidden', name !== 'hud' || !this.cb.isTouchMode());
    }
  }

  _bindEvents() {
    const on = (id, ev, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener(ev, fn);
    };

    // Main Menu buttons
    on('btn-start-standard', 'click', () => this.openSetup('standard'));
    on('btn-start-quick', 'click', () => this.openSetup('quick'));
    on('btn-start-free', 'click', () => this.openSetup('free'));
    on('btn-main-howto', 'click', () => { this.cb.playClick(); this.openHowTo(0); });
    on('btn-main-settings', 'click', () => { this.cb.playClick(); this.openSettings(); });

    // How to Play
    on('btn-howto-close', 'click', () => { this.cb.playClick(); this.closeHowTo(); });
    on('btn-howto-prev', 'click', () => {
      this.cb.playClick();
      if (this._howtoPage > 0) { this._howtoPage--; this._renderHowToPage(); }
    });
    on('btn-howto-next', 'click', () => {
      this.cb.playClick();
      if (this._howtoPage < HOWTO_PAGES.length - 1) { this._howtoPage++; this._renderHowToPage(); }
      else this.closeHowTo();
    });
    on('btn-hud-hint-dismiss', 'click', () => this.hideContextualHint());
    on('btn-draft-cancel', 'click', () => { this.cb.playClick(); this.closeStarterDraft(); });

    // Setup navigation
    on('btn-setup-back', 'click', () => {
      this.cb.playClick();
      this.transitionTo(() => {
        this.showScreen('main');
        this.cb.onShowroomToggle(false);
      });
    });
    on('btn-car-prev', 'click', () => this.stepCar(-1));
    on('btn-car-next', 'click', () => this.stepCar(1));

    const rivalSlider = document.getElementById('setup-rivals');
    if (rivalSlider) {
      rivalSlider.addEventListener('input', () => {
        this.setupState.rivalCount = parseInt(rivalSlider.value, 10);
        this._updateRivalLabel();
      });
    }
    const diffSelect = document.getElementById('setup-difficulty');
    if (diffSelect) {
      diffSelect.addEventListener('change', () => {
        this.setupState.difficulty = diffSelect.value;
        this._updateDifficultyDesc();
      });
    }
    const freeModeSel = document.getElementById('setup-free-mode');
    if (freeModeSel) freeModeSel.addEventListener('change', () => { this.setupState.freeRaceMode = freeModeSel.value; });
    const freeLapsSel = document.getElementById('setup-free-laps');
    if (freeLapsSel) freeLapsSel.addEventListener('change', () => { this.setupState.freeLaps = parseInt(freeLapsSel.value, 10); });
    const freeWeatherSel = document.getElementById('setup-free-weather');
    if (freeWeatherSel) freeWeatherSel.addEventListener('change', () => { this.setupState.freeWeather = freeWeatherSel.value; });

    const seedInput = document.getElementById('setup-seed');
    if (seedInput) {
      seedInput.addEventListener('input', () => {
        this.setupState.seed = seedInput.value.toUpperCase();
        this._updateRivalLabel();
      });
    }
    on('btn-seed-random', 'click', () => {
      this.cb.playClick();
      const s = randomSeedString();
      this.setupState.seed = s;
      if (seedInput) seedInput.value = s;
      this._updateRivalLabel();
    });
    on('btn-seed-daily', 'click', () => {
      this.cb.playClick();
      const d = new Date();
      const s = `D${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
      this.setupState.seed = s;
      if (seedInput) seedInput.value = s;
      this._updateRivalLabel();
    });
    on('btn-seed-copy', 'click', () => {
      this.cb.playClick();
      const val = (this.setupState.seed || seedInput?.value || '').trim();
      if (val && navigator.clipboard) navigator.clipboard.writeText(val).catch(() => {});
      const btn = document.getElementById('btn-seed-copy');
      if (btn) { btn.textContent = 'Copied!'; setTimeout(() => { btn.textContent = 'Copy'; }, 1200); }
    });

    on('btn-launch-run', 'click', () => {
      this.cb.playClick();
      this.cb.onStartRun({
        mode: this.setupState.mode,
        carId: CARS[this.setupState.carIndex].id,
        rivalCount: this.setupState.rivalCount,
        difficulty: this.setupState.difficulty,
        seed: this.setupState.seed,
        freeMapId: this.setupState.freeMapId,
        trackId: this.setupState.trackId,
        freeRaceMode: this.setupState.freeRaceMode,
        freeLaps: this.setupState.freeLaps,
        freeWeather: this.setupState.freeWeather,
        livery: { ...this.setupState.livery },
        mutators: [...this.setupState.mutators],
      });
    });

    // Unified Tabbed Settings Modal
    document.querySelectorAll('.settings-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cb.playClick();
        const tab = btn.dataset.tab;
        document.querySelectorAll('.settings-tab').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.settings-pane').forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== tab));
      });
    });
    on('btn-settings-close', 'click', () => { this.cb.playClick(); this.closeSettings(); });
    on('btn-settings-done', 'click', () => { this.cb.playClick(); this.closeSettings(); });
    on('btn-settings-reset', 'click', () => {
      this.cb.playClick();
      this.settings = { ...this._settingsDefaults };
      this._saveSettings();
      this.cb.onQualityPicked?.(); // defaults re-run auto-detection
      this._applySettingsToUIAndEngine();
    });
    on('btn-controls-close', 'click', () => { this.cb.playClick(); this.closeControls(); });

    const bindSetting = (id, ev, key, parse, apply) => {
      on(id, ev, (e) => {
        const val = parse(e.target);
        this.settings[key] = val;
        this._saveSettings();
        apply(val);
      });
    };
    bindSetting('opt-quality', 'change', 'quality', (t) => t.value, (v) => {
      this.settings.qualityLocked = true; // the player's choice: auto-detection never overrides it
      this._saveSettings();
      this.cb.onQualityPicked?.();
      this.cb.onQualityChange(v);
    });
    bindSetting('opt-tiltsens', 'input', 'tiltSens', (t) => Number(t.value), (v) => {
      const out = document.getElementById('opt-tiltsens-val');
      if (out) out.textContent = `${v}%`;
      this.cb.onTiltSensitivity?.(v);
    });
    bindSetting('opt-glow', 'change', 'glow', (t) => t.value, (v) => this.cb.onGlowChange?.(v));
    bindSetting('opt-postfx', 'change', 'postfx', (t) => t.value, (v) => this.cb.onPostFxChange?.(v));
    bindSetting('opt-motionblur', 'change', 'motionblur', (t) => t.value, (v) => this.cb.onMotionBlurChange?.(!this.settings.reduceMotion && v === 'subtle'));
    bindSetting('opt-grain', 'input', 'grain', (t) => parseFloat(t.value), (v) => {
      const lbl = document.getElementById('opt-grain-val'); if (lbl) lbl.textContent = `${v}%`;
      this.cb.onFilmGrainChange?.(v / 100);
    });
    bindSetting('opt-ao', 'change', 'ao', (t) => t.checked, (v) => this.cb.onAOChange?.(v));
    bindSetting('opt-aa', 'change', 'aa', (t) => t.checked, (v) => this.cb.onAAChange?.(v));
    bindSetting('opt-volume', 'input', 'volume', (t) => parseFloat(t.value), (v) => {
      const lbl = document.getElementById('opt-volume-val'); if (lbl) lbl.textContent = `${Math.round(v * 100)}%`;
      this.cb.onVolumeChange(v);
    });
    bindSetting('opt-sfx', 'input', 'sfxVol', (t) => parseFloat(t.value), (v) => {
      const lbl = document.getElementById('opt-sfx-val'); if (lbl) lbl.textContent = `${Math.round(v * 100)}%`;
      this.cb.onAudioMixerChange?.({ sfx: v });
    });
    bindSetting('opt-music', 'input', 'musicVol', (t) => parseFloat(t.value), (v) => {
      const lbl = document.getElementById('opt-music-val'); if (lbl) lbl.textContent = `${Math.round(v * 100)}%`;
      this.cb.onAudioMixerChange?.({ music: v });
    });
    bindSetting('opt-engine', 'input', 'engineVol', (t) => parseFloat(t.value), (v) => {
      const lbl = document.getElementById('opt-engine-val'); if (lbl) lbl.textContent = `${Math.round(v * 100)}%`;
      this.cb.onAudioMixerChange?.({ engine: v });
    });
    bindSetting('opt-mute', 'change', 'mute', (t) => t.checked, (v) => this.cb.onMuteChange(v));
    document.querySelectorAll('.btn').forEach((b) => {
      b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') this.cb.playHover?.(); });
    });
    bindSetting('opt-autoaccel', 'change', 'autoaccel', (t) => t.checked, (v) => this.cb.onAutoAccelChange(v));
    bindSetting('opt-assist', 'change', 'assist', (t) => t.checked, (v) => this.cb.onAssistChange(v));
    bindSetting('opt-tilt', 'change', 'tilt', (t) => t.checked, (v) => { if (v) this.cb.onTiltRequest?.(); this.cb.onTiltChange(v); });
    bindSetting('opt-shake', 'input', 'shake', (t) => parseFloat(t.value), (v) => {
      const lbl = document.getElementById('opt-shake-val'); if (lbl) lbl.textContent = `${v}%`;
      this.cb.onShakeChange?.(this.settings.reduceMotion ? 0 : v / 100);
    });
    bindSetting('opt-flash', 'input', 'flashIntensity', (t) => parseFloat(t.value), (v) => {
      const lbl = document.getElementById('opt-flash-val'); if (lbl) lbl.textContent = `${v}%`;
      this.cb.onFlashIntensityChange?.(this.settings.reduceMotion ? 0 : v / 100);
    });
    bindSetting('opt-hudscale', 'input', 'hudScale', (t) => parseFloat(t.value), (v) => {
      const lbl = document.getElementById('opt-hudscale-val'); if (lbl) lbl.textContent = `${v}%`;
      document.documentElement.style.setProperty('--hud-scale', String(v / 100));
    });
    bindSetting('opt-colorblind', 'change', 'colorblind', (t) => t.value, () => this._applySettingsToUIAndEngine());
    bindSetting('opt-high-contrast', 'change', 'highContrast', (t) => t.checked, () => this._applySettingsToUIAndEngine());
    bindSetting('opt-autopause', 'change', 'autoPauseBlur', (t) => t.checked, () => {});
    bindSetting('opt-fov', 'change', 'fov', (t) => t.checked, (v) => this.cb.onFovEffectChange?.(!this.settings.reduceMotion && v));
    bindSetting('opt-reduce-motion', 'change', 'reduceMotion', (t) => t.checked, () => this._applySettingsToUIAndEngine());
    on('btn-cal-tilt', 'click', () => { this.cb.playClick(); const z = this.cb.onCalibrateTilt?.(); const st = document.getElementById('remap-status'); if (st) st.textContent = `Tilt calibrated (zero = ${Math.round(z || 0)}°).`; });
    this.renderKeyRemapUI();

    // Pause screen
    on('btn-pause-resume', 'click', () => { this.cb.playClick(); this.cb.onResume(); });
    on('btn-pause-restart', 'click', () => { this.cb.playClick(); this.cb.onRestartRace(); });
    on('btn-pause-settings', 'click', () => { this.cb.playClick(); this.openSettings(); });
    on('btn-pause-controls', 'click', () => { this.cb.playClick(); this.openControls(); });
    on('btn-pause-quit', 'click', () => {
      this.cb.playClick();
      document.getElementById('pause-abandon-confirm')?.classList.remove('hidden');
    });
    on('btn-abandon-yes', 'click', () => { this.cb.playClick(); this.cb.onQuitToMenu(); });
    on('btn-abandon-no', 'click', () => {
      this.cb.playClick();
      document.getElementById('pause-abandon-confirm')?.classList.add('hidden');
    });

    // HUD quick buttons
    on('btn-hud-pause', 'click', () => this.cb.onTogglePause());
    on('btn-hud-cam', 'click', () => this.cb.onCycleCamera());

    // Results -> Continue
    on('btn-results-next', 'click', () => { this.cb.playClick(); this.cb.onResultsContinue(); });

    // Pit Stop buttons
    on('btn-pit-repair', 'click', () => { this.cb.playClick(); this.cb.onPitRepair(); });
    on('btn-pit-reroll', 'click', () => { this.cb.playClick(); this.cb.onPitReroll(); });

    // 2.8 End Screen buttons
    on('btn-copy-code', 'click', () => {
      const code = document.getElementById('end-run-code')?.textContent || '';
      if (navigator.clipboard && code) navigator.clipboard.writeText(code).catch(() => {});
      const btn = document.getElementById('btn-copy-code');
      if (btn) { btn.textContent = 'COPIED!'; setTimeout(() => { btn.textContent = 'COPY RUN CODE'; }, 1500); }
    });
    on('btn-copy-seed', 'click', () => {
      const seed = this._lastEndRun?.seed || '';
      if (navigator.clipboard && seed) navigator.clipboard.writeText(seed).catch(() => {});
      const btn = document.getElementById('btn-copy-seed');
      if (btn) { btn.textContent = 'COPIED!'; setTimeout(() => { btn.textContent = 'COPY SEED'; }, 1500); }
    });
    on('btn-end-retry', 'click', () => {
      this.cb.playClick();
      if (this._lastEndRun && this.cb.onRetrySameSeed) this.cb.onRetrySameSeed(this._lastEndRun);
    });
    on('btn-end-new', 'click', () => { this.cb.playClick(); this.cb.onQuitToMenu(); });
    on('btn-end-save-png', 'click', () => {
      this.cb.playClick();
      if (this._lastEndRun) this._exportSummaryCardPng(this._lastEndRun);
    });
  }

  _populateFreeMapGrid() {
    const grid = document.getElementById('free-map-grid');
    if (!grid) return;
    grid.innerHTML = '';
    const layoutLabels = { figure8: 'Figure-8', sprint: 'Sprint', split: 'Split', circuit: 'Circuit' };
    for (const m of MAPS) {
      const preview = computeTrackPreview(m, 0);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `map-card ${m.id === this.setupState.freeMapId ? 'active' : ''}`;
      btn.dataset.mapId = m.id;
      btn.innerHTML = `
        <img class="map-thumb" alt="" src="${mapThumb(m)}">
        <div class="map-card-info">
          <div class="map-card-name">${m.name}</div>
          <div class="map-card-meta">${layoutLabels[preview.layoutType] || 'Circuit'} • ${(preview.length / 1000).toFixed(1)} km</div>
          <div class="map-card-swatches">
            <span style="background:${m.palette.skyHorizon}"></span>
            <span style="background:${m.palette.accent}"></span>
            <span style="background:${m.palette.ground}"></span>
          </div>
        </div>
      `;
      btn.addEventListener('click', () => {
        this.cb.playClick();
        this.setupState.freeMapId = m.id;
        const lapSel = document.getElementById('setup-free-laps');
        if (lapSel) {
          const sprint = m.closed === false;
          lapSel.value = sprint ? '1' : '2';
          lapSel.disabled = sprint;
          this.setupState.freeLaps = sprint ? 1 : 2;
        }
        grid.querySelectorAll('.map-card').forEach((c) => c.classList.toggle('active', c === btn));
      });
      grid.appendChild(btn);
    }
  }

  _renderLiveryPicker() {
    const colWrap = document.getElementById('livery-colors');
    const car = CARS[this.setupState.carIndex];
    if (colWrap) {
      colWrap.innerHTML = '';
      for (const c of LIVERY_COLORS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `livery-swatch ${this.setupState.livery.colorId === c.id ? 'active' : ''}`;
        b.title = c.label;
        const p = c.primary || car.visual.primary;
        const s = c.secondary || car.visual.secondary;
        b.style.background = `linear-gradient(135deg, ${p} 55%, ${s} 55%)`;
        b.addEventListener('click', () => {
          this.cb.playClick();
          this.setupState.livery.colorId = c.id;
          this._renderLiveryPicker();
          this.cb.onShowroomCarChange(CARS[this.setupState.carIndex], this.setupState.livery);
        });
        colWrap.appendChild(b);
      }
    }
    const strWrap = document.getElementById('livery-stripes');
    if (strWrap) {
      strWrap.innerHTML = '';
      for (const st of LIVERY_STRIPES) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `livery-stripe-btn ${this.setupState.livery.stripe === st.id ? 'active' : ''}`;
        b.textContent = st.label;
        b.addEventListener('click', () => {
          this.cb.playClick();
          this.setupState.livery.stripe = st.id;
          this._renderLiveryPicker();
          this.cb.onShowroomCarChange(CARS[this.setupState.carIndex], this.setupState.livery);
        });
        strWrap.appendChild(b);
      }
    }
  }

  _renderMutators() {
    const wrap = document.getElementById('setup-mutators');
    if (!wrap) return;
    wrap.innerHTML = '';
    for (const m of RUN_MUTATORS) {
      const active = this.setupState.mutators.includes(m.id);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `mutator-btn ${active ? 'active' : ''}`;
      b.innerHTML = `
        <div class="m-top"><span>${m.name}</span><span class="m-bonus">+${Math.round(m.bonus * 100)}%</span></div>
        <div class="m-desc">${m.desc.replace(/\s*\(\+\d+% Scrap\)/, '')}</div>
      `;
      b.addEventListener('click', () => {
        this.cb.playClick();
        const idx = this.setupState.mutators.indexOf(m.id);
        if (idx >= 0) this.setupState.mutators.splice(idx, 1);
        else this.setupState.mutators.push(m.id);
        this._renderMutators();
      });
      wrap.appendChild(b);
    }
    const bonusEl = document.getElementById('setup-mutator-bonus');
    if (bonusEl) {
      const pct = Math.round((computeMutatorScrapMult(this.setupState.mutators) - 1) * 100);
      bonusEl.textContent = `+${pct}% SCRAP`;
    }
  }

  _updateDifficultyDesc() {
    const el = document.getElementById('setup-diff-desc');
    if (el) el.textContent = DIFFICULTY_INFO[this.setupState.difficulty] || DIFFICULTY_INFO.pro;
  }

  openSetup(mode) {
    this.cb.playClick();
    this.setupState.mode = mode;
    this.transitionTo(() => {
      const title = document.getElementById('setup-title');
      if (title) {
        title.textContent = mode === 'standard' ? 'GAUNTLET RUN (10 RACES)' : mode === 'quick' ? 'QUICK RUN (5 RACES)' : 'FREE RACE';
      }
      document.getElementById('setup-free-block')?.classList.toggle('hidden', mode !== 'free');
      document.getElementById('setup-track-row')?.classList.toggle('hidden', mode === 'free');
      const tg = document.getElementById('setup-track-grid');
      if (tg && !tg.children.length) {
        [null, ...MAPS].forEach((m) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = m ? 'map-card' : 'map-card active';
          b.innerHTML = `<img class="map-thumb" alt="" src="${mapThumb(m)}"><div class="map-card-name">${m ? m.name : 'Mixed (run order)'}</div>`;
          b.addEventListener('click', () => {
            this.cb.playClick();
            this.setupState.trackId = m ? m.id : '';
            tg.querySelectorAll('.map-card').forEach((c) => c.classList.toggle('active', c === b));
          });
          tg.appendChild(b);
        });
      }
      document.getElementById('setup-mutators-block')?.classList.toggle('hidden', mode === 'free');
      const launchBtn = document.getElementById('btn-launch-run');
      if (launchBtn) launchBtn.textContent = mode === 'free' ? 'START RACE' : 'IGNITE RUN ▶';

      const slider = document.getElementById('setup-rivals');
      if (slider) {
        slider.min = mode === 'free' ? '0' : '1';
        if (mode !== 'free' && this.setupState.rivalCount < 1) {
          this.setupState.rivalCount = 1;
          slider.value = '1';
        }
      }
      this._updateRivalLabel();
      this._renderSetupCar();
      this.showScreen('setup');
      this.cb.onShowroomToggle(true, CARS[this.setupState.carIndex], this.setupState.livery);
    });
  }

  _updateRivalLabel() {
    const el = document.getElementById('setup-rivals-val');
    const strip = document.getElementById('setup-rival-cards');
    const n = this.setupState.rivalCount;
    if (el) el.textContent = n === 0 ? '0 (Solo Practice)' : `${n} Rivals`;
    if (strip) {
      if (n === 0) {
        strip.innerHTML = '<span class="rival-chip-sub">Solo time trial — no AI rivals on track.</span>';
      } else {
        const previewRng = createRng(this.setupState.seed || 'PREVIEW');
        const lineup = createRivalLineup(n, previewRng, CARS[this.setupState.carIndex].id);
        strip.innerHTML = lineup.map((r) => `
          <div class="rival-chip" title="${r.name} [${r.tag}] — Agg ${Math.round(r.aggression * 100)}% • Stunt ${Math.round((r.stuntChance ?? r.stuntConfidence) * 100)}% • Wreck ${Math.round((r.wreckChance ?? r.mistakeRate) * 100)}%">
            <span class="rival-dot" style="background:${r.color}"></span>
            <b>${r.name}</b>
            <span class="rival-chip-sub">${r.tag} • ${r.car.name}</span>
          </div>
        `).join('');
      }
    }
  }

  _renderSetupCar() {
    const car = CARS[this.setupState.carIndex];
    const set = (id, text) => { const e = document.getElementById(id); if (e) e.textContent = text; };
    set('car-name', car.name);
    set('car-count-pill', `${this.setupState.carIndex + 1} / ${CARS.length}`);
    set('car-style', car.style);
    set('car-trait-icon', CAR_TRAIT_ICONS[car.id] || '★');
    set('car-trait', car.trait);

    const bars = document.getElementById('car-stats');
    if (bars) {
      const rows = [
        ['Top Speed', Math.min(100, Math.round((car.stats.topSpeed / 105) * 100)), `${Math.round(car.stats.topSpeed * 3.6)} km/h`],
        ['Accel',     Math.min(100, Math.round((car.stats.accel / 48) * 100)), `${car.stats.accel} m/s²`],
        ['Handling',  Math.min(100, Math.round((car.stats.handling / 1.08) * 100)), `${Math.round(car.stats.handling * 100)}`],
        ['Drift',     Math.min(100, Math.round((car.stats.drift / 1.2) * 100)), `${Math.round(car.stats.drift * 100)}`],
        ['Nitro',     Math.min(100, Math.round((car.stats.nitroCap / 140) * 100)), `${car.stats.nitroCap}%`],
        ['Air Ctrl',  Math.min(100, Math.round((car.stats.airControl / 1.35) * 100)), `${Math.round(car.stats.airControl * 100)}`],
      ];
      bars.innerHTML = rows.map(([lbl, pct, num]) => `
        <div class="stat-row">
          <span>${lbl}</span>
          <div class="stat-bar"><div class="stat-fill" style="width:${pct}%"></div></div>
          <span class="stat-num">${num}</span>
        </div>
      `).join('');
    }
    this._renderLiveryPicker();
    this.cb.onShowroomCarChange(car, this.setupState.livery);
  }

  showCountdown(text) {
    const el = document.getElementById('hud-countdown');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('hidden', !text);
    if (text) {
      el.classList.remove('pop');
      void el.offsetWidth;
      el.classList.add('pop');
    }
  }

  addStuntPopup(text, kind = 'generic') {
    if (!this.popupContainer) return;
    if (this._popupTimer) clearTimeout(this._popupTimer);
    this.popupContainer.innerHTML = '';
    const div = document.createElement('div');
    div.className = `stunt-popup kind-${kind}`;
    div.textContent = text;
    this.popupContainer.appendChild(div);
    this._popupTimer = setTimeout(() => {
      if (div.parentNode) div.remove();
    }, 1400);
  }

  toggleDebug() {
    this.debugVisible = !this.debugVisible;
    const el = document.getElementById('hud-debug');
    if (el) el.classList.toggle('hidden', !this.debugVisible || this.activeScreen !== 'hud');
  }

  // 3.1 Flyover Map Title Card + Layout Thumbnail
  showFlyoverCard(stage, track) {
    const card = document.getElementById('hud-flyover-card');
    if (!card || !stage) return;
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    const modeLabel = RACE_MODE_LABELS[stage.raceMode] || 'Classic Race';
    const laps = stage.lapsOverride || stage.map.laps || 2;
    const layoutLabels = { figure8: 'Figure-8', sprint: 'Sprint', split: 'Split Route', circuit: 'Circuit' };
    set('flyover-mode', `${modeLabel.toUpperCase()}${stage.isFinale ? ' ★ FINALE' : ''}`);
    set('flyover-title', stage.map.name);
    const lenKm = track ? (track.length / 1000).toFixed(1) : '2.4';
    const layoutStr = track ? (layoutLabels[track.layoutType] || 'Circuit') : 'Circuit';
    set('flyover-sub', `${layoutStr} • ${lenKm} km • ${track && !track.closed ? 'Point-to-Point' : `${laps} Laps`}`);
    const cv = document.getElementById('flyover-map-canvas');
    if (cv && track) {
      this._drawTrackShapeToCanvas(cv, {
        pts: track.minimapPts,
        bounds: track.minimapBounds,
        closed: track.closed,
      }, stage.map.palette.accent, 10, 3);
    }
    card.classList.remove('hidden');
  }

  hideFlyoverCard() {
    document.getElementById('hud-flyover-card')?.classList.add('hidden');
  }

  // 3.2 Rank +1/-1 animation
  showRankDelta(delta) {
    const el = document.getElementById('hud-pos-delta');
    if (!el || !delta) return;
    el.textContent = delta > 0 ? `+${delta}` : `${delta}`;
    el.classList.remove('hidden', 'gain', 'loss', 'pop');
    el.classList.add(delta > 0 ? 'gain' : 'loss');
    void el.offsetWidth;
    el.classList.add('pop');
    if (this._rankDeltaTimer) clearTimeout(this._rankDeltaTimer);
    this._rankDeltaTimer = setTimeout(() => el.classList.add('hidden'), 1100);
  }

  // 3.3 Race Toasts (position change & takedown)
  addToast(text, { kind = 'pos', color = '' } = {}) {
    const wrap = document.getElementById('hud-toasts');
    if (!wrap) return;
    while (wrap.children.length >= 3) wrap.firstElementChild.remove();
    const div = document.createElement('div');
    div.className = `hud-toast kind-${kind}`;
    if (color) div.style.borderLeftColor = color;
    div.textContent = text;
    wrap.appendChild(div);
    setTimeout(() => { if (div.parentNode) div.remove(); }, 2200);
  }

  // 3.2 Projected rival nameplates within 60 m (pooled DOM nodes to avoid 60 Hz innerHTML layout thrash)
  updateNameplates(list) {
    const wrap = this._npWrap || (this._npWrap = document.getElementById('hud-nameplates'));
    if (!wrap) return;
    const pool = this._npPool || (this._npPool = []);
    const count = list ? list.length : 0;
    for (let i = 0; i < count; i++) {
      const np = list[i];
      let el = pool[i];
      if (!el) {
        el = document.createElement('div');
        el.style.left = '0px';
        el.style.top = '0px';
        wrap.appendChild(el);
        pool[i] = el;
      }
      const key = `${np.name}|${np.color}|${np.tag}|${np.isNemesis ? 1 : 0}|${np.isBoss ? 1 : 0}|${np.bossShieldActive ? 1 : 0}`;
      if (el.dataset.key !== key) {
        el.dataset.key = key;
        el.className = `rival-nameplate ${np.isNemesis ? 'is-nemesis' : ''} ${np.isBoss ? 'is-boss' : ''}`;
        el.innerHTML = `<span class="np-dot" style="background:${np.isNemesis ? '#ef4444' : np.color}"></span>${np.isBoss ? '👑 ' : ''}${np.isNemesis ? '☠ ' : ''}${np.name}${np.bossShieldActive ? ' 🛡' : ''}${np.tag ? ` <span class="np-tag">${np.tag}</span>` : ''}`;
      }
      el.style.display = '';
      el.style.transform = `translate3d(${np.x.toFixed(1)}px,${np.y.toFixed(1)}px,0) translate(-50%,-100%)`;
    }
    for (let i = count; i < pool.length; i++) {
      pool[i].style.display = 'none';
    }
  }

  // 3.6 Highlight Replay badge
  setReplayBadge(visible, onSkip) {
    const el = document.getElementById('hud-replay-badge');
    if (!el) return;
    el.classList.toggle('hidden', !visible);
    el.onclick = visible && onSkip ? onSkip : null;
  }

  updateHUD({ player, racers, track, run, stage, position, modeStatus, fps, renderStats, cameraMode, raceElapsed, gapAheadSec, gapBehindSec, elimPct, wrongWay, cornerDir, nearRamp }) {
    if (!player) return;
    const kmh = Math.round(player.speed * 3.6);
    const set = (id, v) => { const e = document.getElementById(id); if (e && e.textContent !== String(v)) e.textContent = v; };
    set('hud-speed', kmh);
    const arc = document.getElementById('hud-speed-arc');
    if (arc) {
      const baseTopKmh = (player.car?.stats?.topSpeed || 96) * (player.mods?.topSpeedMult || 1) * 3.6;
      const maxNitroKmh = Math.max(480, baseTopKmh * 1.48);
      const pct = Math.min(1, kmh / maxNitroKmh);
      arc.style.strokeDashoffset = String(220 * (1 - pct));
      const inNitroZone = kmh >= baseTopKmh * 1.02 || player.nitroLevel > 0;
      arc.style.stroke = inNitroZone ? '#ff2d70' : 'var(--cyan)';
    }
    set('hud-pos', `${position}/${racers.length}`);
    const totalLaps = stage.lapsOverride || stage.map.laps;
    if (track && !track.closed) {
      const pct = Math.min(100, Math.max(0, Math.round((player.s / Math.max(1, track.length)) * 100)));
      set('hud-lap', `SPRINT ${pct}%`);
    } else {
      set('hud-lap', `LAP ${Math.min(player.lap, totalLaps)}/${totalLaps}`);
    }

    // 3.2 Race timer + Gaps ahead/behind
    const tSec = Math.max(0, raceElapsed || 0);
    const mins = Math.floor(tSec / 60);
    const secs = Math.floor(tSec % 60);
    const tenths = Math.floor((tSec % 1) * 10);
    set('hud-race-time', `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`);
    const gapParts = [];
    if (gapAheadSec !== null && gapAheadSec !== undefined) gapParts.push(`▲ -${gapAheadSec.toFixed(1)}s`);
    if (gapBehindSec !== null && gapBehindSec !== undefined) gapParts.push(`▼ +${gapBehindSec.toFixed(1)}s`);
    set('hud-gaps', gapParts.join('  '));

    const wMod = getWeatherModifier(stage.weatherModifier);
    set('hud-mode-tag', `${stage.map.name} • ${wMod.icon} ${wMod.label} • ${RACE_MODE_LABELS[stage.raceMode]}${stage.isFinale ? ' • 👑 BOSS FINALE' : ''}`);
    set('hud-mode-status', modeStatus || '');
    const elimWrap = document.getElementById('hud-elim-bar-wrap');
    const elimFill = document.getElementById('hud-elim-bar-fill');
    if (elimWrap && elimFill) {
      const showElim = stage.raceMode === 'elimination';
      elimWrap.classList.toggle('hidden', !showElim);
      if (showElim) elimFill.style.width = `${Math.max(0, Math.min(100, (elimPct || 0) * 100))}%`;
    }
    set('hud-cam-label', cameraMode);
    set('hud-scrap', `SCRAP ${run.scrap}`);

    const intPct = Math.max(0, Math.min(100, (run.integrity / run.maxIntegrity) * 100));
    const intFill = document.getElementById('hud-integrity-fill');
    if (intFill) {
      intFill.style.width = `${intPct}%`;
      intFill.style.background = intPct > 50 ? '#22c55e' : intPct > 25 ? '#facc15' : '#ef4444';
    }
    set('hud-integrity-val', `${Math.round(run.integrity)}%`);

    const nitroPct = Math.max(0, Math.min(100, (player.nitro / player.nitroCap) * 100));
    const seg1 = Math.min(100, (nitroPct / 33.33) * 100);
    const seg2 = Math.min(100, Math.max(0, (nitroPct - 33.33) / 33.33) * 100);
    const seg3 = Math.min(100, Math.max(0, (nitroPct - 66.66) / 33.34) * 100);
    const setW = (id, pct) => { const e = document.getElementById(id); if (e) e.style.width = `${pct}%`; };
    setW('nitro-seg-1', seg1);
    setW('nitro-seg-2', seg2);
    setW('nitro-seg-3', seg3);

    const barWrap = document.getElementById('hud-nitro-wrap');
    if (barWrap) {
      barWrap.dataset.level = String(player.nitroLevel);
      barWrap.classList.toggle('perfect-open', !!player.perfectWindowOpen);
    }
    const pZone = document.getElementById('perfect-zone');
    const pNeedle = document.getElementById('perfect-needle');
    if (pZone && pNeedle) {
      pZone.style.left = `${player.perfectZoneStart * 100}%`;
      pZone.style.width = `${player.perfectZoneWidth * 100}%`;
      pZone.classList.toggle('active', player.perfectWindowOpen);
      pNeedle.classList.toggle('active', player.perfectWindowOpen);
      pNeedle.style.left = `${player.perfectMarker * 100}%`;
    }

    // 3.2 Combo timer SVG ring
    const comboWrap = document.getElementById('hud-combo-wrap');
    const comboEl = document.getElementById('hud-combo');
    const comboRing = document.getElementById('hud-combo-ring');
    if (comboWrap && comboEl) {
      if (player.stunt.combo > 1) {
        comboWrap.classList.remove('hidden');
        comboEl.textContent = `COMBO x${player.stunt.combo}`;
        if (comboRing) {
          const ratio = Math.max(0, Math.min(1, (player.stunt.comboTimer || 0) / (player.stunt.comboMax || 5.2)));
          comboRing.style.strokeDashoffset = String(94.25 * (1 - ratio));
        }
      } else {
        comboWrap.classList.add('hidden');
      }
    }

    // 3.2 Wrong-way & sharp-corner indicators
    document.getElementById('hud-wrong-way')?.classList.toggle('hidden', !wrongWay);
    const cornerEl = document.getElementById('hud-corner-ind');
    if (cornerEl) {
      cornerEl.classList.toggle('hidden', !cornerDir);
      if (cornerDir) cornerEl.textContent = cornerDir === 'left' ? '↰ SHARP LEFT' : '↱ SHARP RIGHT';
    }

    // 4.1 Upcoming ramp type badge within 80m
    const rampEl = document.getElementById('hud-ramp-hint');
    if (rampEl) {
      rampEl.classList.toggle('hidden', !nearRamp);
      if (nearRamp) {
        const lbl = nearRamp.type === 'curved' ? '↻ BARREL ROLL' : nearRamp.type === 'flatspin' ? '⟳ 360° FLAT SPIN' : '▲ BIG AIR';
        const col = nearRamp.type === 'curved' ? '#00f5ff' : nearRamp.type === 'flatspin' ? '#ff2ec4' : '#facc15';
        rampEl.textContent = `${lbl} • ${Math.round(nearRamp.dist)}m`;
        rampEl.style.borderColor = col;
        rampEl.style.color = col;
      }
    }

    // 4.2 Drift angle & charge-level indicator
    const driftWrap = document.getElementById('hud-drift-gauge');
    if (driftWrap) {
      const showDrift = !!(player.drifting && !player.stunt.airborne);
      driftWrap.classList.toggle('hidden', !showDrift);
      if (showDrift) {
        const deg = Math.round(Math.abs((player.driftAngle || 0) * 180 / Math.PI));
        const degEl = document.getElementById('hud-drift-deg');
        if (degEl) degEl.textContent = `DRIFT ${deg}°`;
        const fill = document.getElementById('hud-drift-fill');
        if (fill) {
          const nFrac = player.nitro / Math.max(1, player.nitroCap);
          const dLvl = (nFrac >= 0.66 || player.driftTime >= 1.6) ? 3 : (nFrac >= 0.33 || player.driftTime >= 0.7) ? 2 : 1;
          fill.style.width = `${Math.min(100, Math.round(Math.min(1, player.driftTime / 2.0) * 100))}%`;
          fill.style.background = dLvl === 3 ? '#c026d3' : dLvl === 2 ? '#ff8c1a' : '#38bdf8';
        }
      }
    }

    const perksEl = document.getElementById('hud-perks');
    if (perksEl && perksEl.dataset.key !== run.perks.join()) {
      perksEl.dataset.key = run.perks.join();
      perksEl.innerHTML = run.perks.map((id) => {
        const p = PERKS.find((x) => x.id === id);
        return p ? `<span class="perk-chip rarity-${p.rarity}" title="${p.desc}">${p.icon || ''} ${p.name}</span>` : '';
      }).join('');
    }

    this._drawMinimap(track, racers, player);

    if (this.debugVisible) {
      const dbg = document.getElementById('hud-debug');
      if (dbg) {
        const st = player.stunt.airborne ? `AIR (${player.stunt.type})` : player.drifting ? 'DRIFT' : player.wreckTimer > 0 ? 'WRECK' : 'GRIP';
        let rs = '';
        if (renderStats) {
          rs = ` | CALLS: ${renderStats.calls} | TRIS: ${(renderStats.triangles / 1000).toFixed(1)}k | TEX: ${renderStats.textures} | SCALE: ${renderStats.scale.toFixed(2)}`;
        }
        dbg.textContent = `FPS: ${Math.round(fps)}${rs} | SPD: ${kmh} km/h | STATE: ${st} | NITRO: Lv${player.nitroLevel} (${Math.round(nitroPct)}%) | SEED: ${run.seed}`;
      }
    }
  }

  _drawMinimap(track, racers, player) {
    const ctx = this.minimapCtx;
    if (!ctx || !track) return;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const b = track.minimapBounds;
    const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ, 1);
    const pad = 14;
    const scale = (Math.min(w, h) - pad * 2) / span;
    const offX = (w - (b.maxX - b.minX) * scale) * 0.5;
    const offZ = (h - (b.maxZ - b.minZ) * scale) * 0.5;
    const mapX = (x) => offX + (x - b.minX) * scale;
    const mapZ = (z) => offZ + (z - b.minZ) * scale;

    // Cache static track path on an offscreen canvas so it is only stroked once per track
    if (this._minimapBgTrack !== track || !this._minimapBgCanvas || this._minimapBgCanvas.width !== w || this._minimapBgCanvas.height !== h) {
      const bg = this._minimapBgCanvas || document.createElement('canvas');
      bg.width = w; bg.height = h;
      const bctx = bg.getContext('2d');
      bctx.clearRect(0, 0, w, h);
      bctx.strokeStyle = 'rgba(255,255,255,0.48)';
      bctx.lineWidth = 4;
      bctx.lineJoin = 'round';
      bctx.lineCap = 'round';
      bctx.beginPath();
      track.minimapPts.forEach((pt, idx) => {
        const px = mapX(pt.x), py = mapZ(pt.z);
        if (idx === 0) bctx.moveTo(px, py);
        else bctx.lineTo(px, py);
      });
      if (track.closed) bctx.closePath();
      bctx.stroke();
      if (track.splitMinimapPts && track.splitMinimapPts.length > 1) {
        bctx.save();
        bctx.strokeStyle = '#facc15';
        bctx.lineWidth = 2.6;
        bctx.setLineDash([4, 3]);
        bctx.beginPath();
        track.splitMinimapPts.forEach((pt, idx) => {
          const px = mapX(pt.x), py = mapZ(pt.z);
          if (idx === 0) bctx.moveTo(px, py);
          else bctx.lineTo(px, py);
        });
        bctx.stroke();
        bctx.restore();
      }
      if (!track.closed && track.minimapPts.length > 1) {
        const sPt = track.minimapPts[0];
        const ePt = track.minimapPts[track.minimapPts.length - 1];
        bctx.fillStyle = '#22c55e';
        bctx.beginPath(); bctx.arc(mapX(sPt.x), mapZ(sPt.z), 4.2, 0, Math.PI * 2); bctx.fill();
        bctx.fillStyle = '#facc15';
        bctx.beginPath(); bctx.arc(mapX(ePt.x), mapZ(ePt.z), 4.8, 0, Math.PI * 2); bctx.fill();
      }
      this._minimapBgCanvas = bg;
      this._minimapBgTrack = track;
    }
    ctx.drawImage(this._minimapBgCanvas, 0, 0);

    for (const r of racers) {
      if (r.eliminated) continue;
      const rx = mapX(r.position.x);
      const ry = mapZ(r.position.z);
      if (r.isPlayer) {
        const ang = Math.atan2(r.tangent.z, r.tangent.x);
        ctx.save();
        ctx.translate(rx, ry);
        ctx.rotate(ang);
        ctx.fillStyle = '#00f5ff';
        ctx.strokeStyle = '#020617';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(8, 0);
        ctx.lineTo(-5, -5);
        ctx.lineTo(-2.5, 0);
        ctx.lineTo(-5, 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.fillStyle = r.color || '#f43f5e';
        ctx.beginPath();
        ctx.arc(rx, ry, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  showResults({ stage, position, totalRacers, scrapEarned, stunts, outcome, run }) {
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    const ordinal = position === 1 ? '1ST PLACE!' : position === 2 ? '2ND PLACE' : position === 3 ? '3RD PLACE' : `${position}TH PLACE`;
    set('res-title', outcome === 'gameover' ? 'CHASSIS DESTROYED' : ordinal);
    set('res-subtitle', `${stage.map.name} • ${RACE_MODE_LABELS[stage.raceMode]}`);

    // 3.4 Scrap breakdown & count-up animation
    const scrapEl = document.getElementById('res-scrap');
    const breakdownEl = document.getElementById('res-scrap-breakdown');
    if (breakdownEl) {
      if (run && run.mode !== 'free') {
        const base = position === 1 ? 85 : position === 2 ? 60 : position === 3 ? 42 : 22;
        const rivalFactor = (0.65 + (run.rivalCount / 9) * 0.55).toFixed(2);
        const diffMult = run.difficulty === 'legend' ? 1.25 : run.difficulty === 'rookie' ? 0.9 : 1.0;
        const mutMult = run.mutatorScrapMult || 1;
        const parts = [`Base ${base}`, `Rivals ×${rivalFactor}`, `Diff ×${diffMult.toFixed(2)}`];
        if (mutMult > 1) parts.push(`Mutators ×${mutMult.toFixed(2)}`);
        breakdownEl.textContent = parts.join(' • ');
      } else {
        breakdownEl.textContent = 'Free Race — practice run (no scrap)';
      }
    }
    if (this._scrapAnimRaf) cancelAnimationFrame(this._scrapAnimRaf);
    if (scrapEl) {
      if (scrapEarned <= 0 || this.settings.reduceMotion) {
        scrapEl.textContent = `+${scrapEarned} SCRAP`;
      } else {
        const start = performance.now();
        const dur = 700;
        const tick = (now) => {
          const t = Math.min(1, (now - start) / dur);
          const ease = 1 - Math.pow(1 - t, 3);
          scrapEl.textContent = `+${Math.round(scrapEarned * ease)} SCRAP`;
          if (t < 1) this._scrapAnimRaf = requestAnimationFrame(tick);
        };
        this._scrapAnimRaf = requestAnimationFrame(tick);
      }
    }

    const statsEl = document.getElementById('res-stats');
    if (statsEl) {
      statsEl.innerHTML = `
        <div><span>Barrel Rolls</span><b>${stunts.totalBarrelRolls}</b></div>
        <div><span>Flat Spins</span><b>${stunts.totalFlatSpins}</b></div>
        <div><span>Knockdowns</span><b>${stunts.totalKnockdowns}</b></div>
        <div><span>Near Misses</span><b>${stunts.totalNearMisses}</b></div>
        <div><span>Air Time</span><b>${stunts.totalAirTime.toFixed(1)}s</b></div>
        <div><span>Wrecks</span><b>${stunts.totalWrecks}</b></div>
      `;
    }
    const nextBtn = document.getElementById('btn-results-next');
    if (nextBtn) {
      nextBtn.textContent = outcome === 'pitstop' ? 'ENTER PIT STOP' : 'VIEW RUN SUMMARY';
    }
    this.showScreen('results');
    if (outcome !== 'gameover' && position <= 3 && !this.settings.reduceMotion) {
      this._startConfetti();
    } else {
      this._stopConfetti();
    }
  }

  _startConfetti() {
    this._stopConfetti();
    const canvas = document.getElementById('results-confetti');
    if (!canvas) return;
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const colors = ['#00f5ff', '#facc15', '#ff2d70', '#22c55e', '#a855f7', '#ffffff'];
    const parts = Array.from({ length: 72 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * canvas.height * 0.6,
      vx: (Math.random() - 0.5) * 90,
      vy: 110 + Math.random() * 160,
      w: 6 + Math.random() * 6,
      h: 4 + Math.random() * 5,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 8,
      color: colors[Math.floor(Math.random() * colors.length)],
    }));
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of parts) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vrot * dt;
        if (p.y > canvas.height + 20) {
          p.y = -14;
          p.x = Math.random() * canvas.width;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
        ctx.restore();
      }
      this._confettiRaf = requestAnimationFrame(step);
    };
    this._confettiRaf = requestAnimationFrame(step);
  }

  _stopConfetti() {
    if (this._confettiRaf) {
      cancelAnimationFrame(this._confettiRaf);
      this._confettiRaf = null;
    }
    const canvas = document.getElementById('results-confetti');
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  _buildPerkCardEl(perk, idx, onClick) {
    const card = document.createElement('button');
    card.className = `perk-card rarity-${perk.rarity}`;
    card.style.animationDelay = `${idx * 70}ms`;
    const curseBonus = perk.rarity === 'cursed' ? '<div class="perk-curse-bonus">☠ CURSE TRADE-OFF • +25% EXTRA SCRAP</div>' : '';
    card.innerHTML = `
      <div class="perk-head">
        <span class="perk-key-badge">${idx + 1}</span>
        <span class="perk-icon">${perk.icon || '★'}</span>
        <span class="perk-rarity">${perk.rarity.toUpperCase()}</span>
        <span class="perk-tag-badge">${perk.tag || 'Speed'}</span>
      </div>
      <div class="perk-name">${perk.name}</div>
      <div class="perk-desc">${perk.desc}</div>
      ${curseBonus}
    `;
    card.addEventListener('click', onClick);
    return card;
  }

  showPitStop(run) {
    const nextStage = run.schedule[run.raceIndex + 1];
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    set('pit-scrap', `SCRAP: ${run.scrap}`);
    set('pit-integrity', `INTEGRITY: ${Math.round(run.integrity)}% / ${run.maxIntegrity}%`);
    const nextCard = document.getElementById('pit-next-card');
    if (nextStage) {
      if (nextCard) nextCard.classList.remove('hidden');
      const layoutLabels = { figure8: 'FIGURE-8', sprint: 'POINT-TO-POINT SPRINT', split: 'SPLIT ROUTE', circuit: 'TECHNICAL CIRCUIT' };
      const preview = computeTrackPreview(nextStage.map, 0);
      const nw = getWeatherModifier(nextStage.weatherModifier);
      set('pit-next-title', `${nextStage.map.name}${nextStage.isFinale ? ' • 👑 BOSS FINALE' : ''}`);
      set('pit-next-meta', `${nw.icon} ${nw.label} • ${layoutLabels[preview.layoutType] || 'CIRCUIT'} • ${(preview.length / 1000).toFixed(1)} km`);
      set('pit-next-race', nextStage.isFinale ? `BOSS: ${nextStage.bossName} — Overdrive Shield` : `Race ${nextStage.raceNumber}/${run.schedule.length} — ${RACE_MODE_LABELS[nextStage.raceMode]}`);
      this._drawTrackShapeToCanvas(document.getElementById('pit-next-map'), preview, nextStage.map.palette.accent, 12, 3);
    } else if (nextCard) {
      nextCard.classList.add('hidden');
    }

    const rerollBtn = document.getElementById('btn-pit-reroll');
    if (rerollBtn) {
      rerollBtn.textContent = `REROLL PERKS (${run.rerollCost} SCRAP)`;
      rerollBtn.disabled = run.scrap < run.rerollCost;
    }
    const repBtn = document.getElementById('btn-pit-repair');
    if (repBtn) {
      const cost = Math.max(15, 35 - (getRunPerkMods(run).repairDiscount || 0));
      repBtn.textContent = `REPAIR +30% (${cost} SCRAP)`;
      repBtn.disabled = run.scrap < cost || run.integrity >= run.maxIntegrity;
    }

    // 5.1 Tag set bonus progress pills
    const tagWrap = document.getElementById('pit-tag-bonuses');
    if (tagWrap) {
      const counts = getTagCounts(run.perks || []);
      tagWrap.innerHTML = Object.entries(TAG_SET_BONUSES).map(([tag, cfg]) => {
        const n = counts[tag] || 0;
        const act = n >= cfg.threshold;
        return `<span class="tag-pill ${act ? 'active' : ''}" title="${cfg.name}: ${cfg.desc}">${tag} ${n}/${cfg.threshold}${act ? ' ★ ' + cfg.name : ''}</span>`;
      }).join('');
    }

    // 5.4 Seeded 1-in-3 between-race event banner
    const evWrap = document.getElementById('pit-event-banner');
    if (evWrap) {
      const ev = run.pitEvent;
      if (!ev) {
        evWrap.classList.add('hidden');
        evWrap.innerHTML = '';
      } else {
        evWrap.classList.remove('hidden');
        if (ev.resolved) {
          evWrap.innerHTML = `<div><b>${ev.title}</b> — ${ev.outcome}</div>`;
        } else {
          const canAfford = run.scrap >= (ev.cost || 0);
          evWrap.innerHTML = `
            <div><b>${ev.title}</b>: ${ev.desc}</div>
            <div style="display:flex;gap:6px;flex-shrink:0;">
              <button type="button" class="btn btn-sm btn-primary" id="btn-pit-ev-accept" ${canAfford ? '' : 'disabled'}>${ev.cost ? `ACCEPT (${ev.cost} SCRAP)` : 'ACCEPT'}</button>
              <button type="button" class="btn btn-sm" id="btn-pit-ev-decline">SKIP</button>
            </div>
          `;
          evWrap.querySelector('#btn-pit-ev-accept')?.addEventListener('click', () => { this.cb.playClick(); this.cb.onPitResolveEvent?.(true); });
          evWrap.querySelector('#btn-pit-ev-decline')?.addEventListener('click', () => { this.cb.playClick(); this.cb.onPitResolveEvent?.(false); });
        }
      }
    }

    // 5.2 Pit Stop one-race consumables shop (up to 2)
    const shopWrap = document.getElementById('pit-shop-row');
    if (shopWrap) {
      shopWrap.innerHTML = '';
      (run.pitConsumables || []).forEach((item) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'consumable-btn';
        b.title = item.desc;
        b.disabled = item.bought || run.scrap < item.cost;
        b.innerHTML = `<span>${item.icon}</span><b>${item.name}</b><span>${item.bought ? 'OWNED' : `${item.cost} SCRAP`}</span>`;
        b.addEventListener('click', () => {
          this.cb.playClick();
          this.cb.onPitBuyConsumable?.(item.id);
        });
        shopWrap.appendChild(b);
      });
    }

    const cards = document.getElementById('pit-cards');
    if (cards) {
      cards.innerHTML = '';
      run.perkChoices.forEach((perk, idx) => {
        const card = this._buildPerkCardEl(perk, idx, () => {
          this.cb.playClick();
          this.cb.onPitPickPerk(perk.id);
        });
        cards.appendChild(card);
      });
    }
    this.showScreen('pitstop');
  }

  _drawTrackShapeToCanvas(cv, preview, accent = '#00f5ff', pad = 12, lineW = 3) {
    if (!cv || !preview) return;
    const ctx = cv.getContext('2d');
    const w = cv.width, h = cv.height;
    ctx.clearRect(0, 0, w, h);
    const b = preview.bounds;
    const scale = Math.min((w - pad * 2) / Math.max(1, b.maxX - b.minX), (h - pad * 2) / Math.max(1, b.maxZ - b.minZ));
    const ox = (w - (b.maxX - b.minX) * scale) * 0.5;
    const oz = (h - (b.maxZ - b.minZ) * scale) * 0.5;
    const mx = (x) => ox + (x - b.minX) * scale;
    const mz = (z) => oz + (z - b.minZ) * scale;

    ctx.strokeStyle = accent;
    ctx.lineWidth = lineW;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    preview.pts.forEach((p, i) => { if (i === 0) ctx.moveTo(mx(p.x), mz(p.z)); else ctx.lineTo(mx(p.x), mz(p.z)); });
    if (preview.closed) ctx.closePath();
    ctx.stroke();

    if (preview.splitPts && preview.splitPts.length > 1) {
      ctx.save();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = Math.max(1.4, lineW * 0.65);
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      preview.splitPts.forEach((p, i) => { if (i === 0) ctx.moveTo(mx(p.x), mz(p.z)); else ctx.lineTo(mx(p.x), mz(p.z)); });
      ctx.stroke();
      ctx.restore();
    }
    if (preview.pts.length > 1) {
      const s = preview.pts[0];
      ctx.fillStyle = '#22c55e';
      ctx.beginPath(); ctx.arc(mx(s.x), mz(s.z), Math.max(2.2, lineW * 1.15), 0, Math.PI * 2); ctx.fill();
      if (!preview.closed) {
        const e = preview.pts[preview.pts.length - 1];
        ctx.fillStyle = '#facc15';
        ctx.beginPath(); ctx.arc(mx(e.x), mz(e.z), Math.max(2.4, lineW * 1.25), 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  // 2.8 Run Summary End Screen + PNG Card Exporter (works on file://)
  showEndScreen(run) {
    this._lastEndRun = run;
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    set('end-title', endTitle(run));
    const car = getCarById(run.carId);
    const mutTxt = run.mutators?.length ? ` • ${run.mutators.length} Mutators` : '';
    set('end-subtitle', `${car.name} • Seed ${run.seed} • ${run.difficulty.toUpperCase()}${mutTxt}`);
    set('end-run-code', formatRunCode(run));

    const hist = document.getElementById('end-history');
    if (hist) {
      hist.innerHTML = run.history.map((h, i) => `
        <div class="hist-row">
          <span>#${i + 1} ${h.mapName} (${RACE_MODE_LABELS[h.raceMode]})</span>
          <b>P${h.position}/${h.totalRacers} • +${h.scrapEarned} Scrap</b>
        </div>
      `).join('');
    }

    const tot = run.totals;
    const totalStunts = (tot.barrelRolls || 0) + (tot.flatSpins || 0);
    const sum = document.getElementById('end-totals');
    if (sum) {
      sum.innerHTML = `
        <div>Distance<b>${(tot.distanceKm || 0).toFixed(1)} km</b></div>
        <div>Stunts<b>${totalStunts}</b></div>
        <div>Best Combo<b>x${Math.max(1, tot.bestCombo || 1)}</b></div>
        <div>Takedowns<b>${tot.knockdowns}</b></div>
        <div>Total Scrap<b>${tot.totalScrapEarned || run.scrap}</b></div>
        <div>Air Time<b>${tot.airTime.toFixed(1)}s</b></div>
      `;
    }

    const perksStrip = document.getElementById('end-perks-strip');
    if (perksStrip) {
      perksStrip.innerHTML = run.perks.length
        ? run.perks.map((id) => {
            const p = PERKS.find((x) => x.id === id);
            return p ? `<span class="end-perk-badge rarity-${p.rarity}" title="${p.desc}">${p.icon || '★'} ${p.name}</span>` : '';
          }).join('')
        : '<span style="font-size:0.76rem; color:var(--muted);">No perks drafted</span>';
    }
    this.showScreen('end');
  }

  _exportSummaryCardPng(run) {
    const cv = document.createElement('canvas');
    cv.width = 960;
    cv.height = 540;
    const ctx = cv.getContext('2d');
    const car = getCarById(run.carId);
    const tot = run.totals;

    // Background gradient
    const bg = ctx.createLinearGradient(0, 0, 960, 540);
    bg.addColorStop(0, '#050814');
    bg.addColorStop(0.55, '#0f172a');
    bg.addColorStop(1, '#1e1b4b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 960, 540);

    // Border & accent bar
    ctx.strokeStyle = run.victory ? '#00f5ff' : '#f43f5e';
    ctx.lineWidth = 4;
    ctx.strokeRect(14, 14, 932, 512);

    ctx.fillStyle = '#00f5ff';
    ctx.font = '900 18px system-ui, sans-serif';
    ctx.fillText('APEX AIRBORNE • RUN SUMMARY CARD', 40, 54);

    ctx.fillStyle = run.victory ? '#facc15' : '#fb7185';
    ctx.font = '900 42px system-ui, sans-serif';
    ctx.fillText(endTitle(run), 40, 108);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 19px system-ui, sans-serif';
    ctx.fillText(`${car.name} (${car.style})  •  Seed: ${run.seed}  •  ${run.difficulty.toUpperCase()}  •  ${run.mode.toUpperCase()}`, 40, 142);

    // Stat boxes
    const stats = [
      ['DISTANCE', `${(tot.distanceKm || 0).toFixed(1)} km`],
      ['STUNTS', `${(tot.barrelRolls || 0) + (tot.flatSpins || 0)}`],
      ['BEST COMBO', `x${Math.max(1, tot.bestCombo || 1)}`],
      ['TAKEDOWNS', `${tot.knockdowns}`],
      ['SCRAP', `${tot.totalScrapEarned || run.scrap}`],
      ['PERKS', `${run.perks.length}`],
    ];
    stats.forEach(([k, v], i) => {
      const bx = 40 + i * 148;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.fillRect(bx, 170, 136, 82);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx, 170, 136, 82);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.fillText(k, bx + 12, 196);
      ctx.fillStyle = '#00f5ff';
      ctx.font = '900 26px system-ui, sans-serif';
      ctx.fillText(v, bx + 12, 234);
    });

    // Race history (left) & Perks (right)
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.fillText('RACE RESULTS', 40, 290);
    ctx.font = '600 14px monospace';
    run.history.slice(0, 10).forEach((h, i) => {
      ctx.fillStyle = h.position === 1 ? '#facc15' : '#cbd5e1';
      ctx.fillText(`#${String(i + 1).padStart(2, '0')} ${h.mapName.padEnd(18, ' ')} P${h.position}/${h.totalRacers}  +${h.scrapEarned}`, 40, 316 + i * 19);
    });

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.fillText('PERKS DRAFTED', 520, 290);
    ctx.font = '600 14px system-ui, sans-serif';
    run.perks.slice(0, 10).forEach((id, i) => {
      const p = PERKS.find((x) => x.id === id);
      if (p) {
        ctx.fillStyle = p.rarity === 'cursed' ? '#fb7185' : p.rarity === 'epic' ? '#facc15' : '#7dd3fc';
        ctx.fillText(`${p.icon || '★'} ${p.name} (${p.tag || 'Speed'})`, 520, 316 + i * 19);
      }
    });

    ctx.fillStyle = '#64748b';
    ctx.font = '600 13px monospace';
    ctx.fillText(formatRunCode(run), 40, 506);

    const a = document.createElement('a');
    a.download = `apex-airborne-${run.seed}.png`;
    a.href = cv.toDataURL('image/png');
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // Tier 8: Interactive Key Remapping UI + Tilt Calibration + Fullscreen button
  renderKeyRemapUI() {
    const pauseStamp = document.getElementById('pause-build-stamp');
    if (pauseStamp && this.buildStamp) pauseStamp.textContent = this.buildStamp;

    if (!this._tier8ButtonsBound) {
      this._tier8ButtonsBound = true;
      document.getElementById('btn-calibrate-tilt')?.addEventListener('click', () => {
        this.cb.playClick?.();
        this.cb.onCalibrateTilt?.();
        const btn = document.getElementById('btn-calibrate-tilt');
        if (btn) {
          btn.textContent = 'CALIBRATED ✓';
          setTimeout(() => { btn.textContent = 'CALIBRATE TILT'; }, 1200);
        }
      });
      document.getElementById('btn-remap-reset')?.addEventListener('click', () => {
        this.cb.playClick?.();
        this.cb.onResetKeyBindings?.();
        this.renderKeyRemapUI();
      });
      document.getElementById('btn-pause-fullscreen')?.addEventListener('click', () => {
        this.cb.playClick?.();
        this.cb.onToggleFullscreen?.();
      });
    }

    const list = document.getElementById('controls-remap-list');
    const bindings = this.cb.getKeyBindings?.();
    if (!list || !bindings) return;

    const labels = [
      ['accel', 'Accelerate'],
      ['brake', 'Brake / Reverse'],
      ['left', 'Steer Left'],
      ['right', 'Steer Right'],
      ['drift', 'Drift'],
      ['nitro', 'Nitro'],
      ['camera', 'Camera'],
      ['photo', 'Photo Mode'],
    ];
    const fmt = (code) => String(code || '').replace(/^Key/, '').replace(/^Digit/, '').replace(/^Arrow/, 'Arr');

    list.innerHTML = labels.map(([act, label]) => `
      <div class="remap-row">
        <span>${label}</span>
        <button type="button" class="remap-btn" data-action="${act}">${fmt(bindings[act])}</button>
      </div>
    `).join('');

    list.querySelectorAll('.remap-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.action;
        if (!act) return;
        list.querySelectorAll('.remap-btn.listening').forEach((b) => b.classList.remove('listening'));
        btn.classList.add('listening');
        btn.textContent = 'PRESS KEY...';
        const onKey = (e) => {
          e.preventDefault();
          e.stopPropagation();
          window.removeEventListener('keydown', onKey, true);
          if (e.code !== 'Escape') {
            this.cb.onSetKeyBinding?.(act, e.code);
          }
          this.renderKeyRemapUI();
        };
        window.addEventListener('keydown', onKey, true);
      });
    });
  }

  // B4: Benchmark progress banner & results modal (with file:// textarea fallback)
  setBenchProgress(text) {
    const el = document.getElementById('bench-progress');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('hidden', !text);
  }

  showBenchResults(rows) {
    this.setBenchProgress('');
    const tbody = document.getElementById('bench-tbody');
    const summary = document.getElementById('bench-summary');
    const tsvArea = document.getElementById('bench-tsv');
    const copyBtn = document.getElementById('btn-bench-copy');
    const closeBtn = document.getElementById('btn-bench-close');
    const screen = document.getElementById('screen-bench');
    if (!tbody || !screen) return;

    tbody.innerHTML = rows.map((r) => `
      <tr>
        <td>${r.map}</td><td>${r.quality}</td>
        <td>${r.avgFps.toFixed(1)}</td><td>${r.low1Fps.toFixed(1)}</td><td>${r.p95Ms.toFixed(1)}</td>
        <td>${r.calls}</td><td>${(r.tris / 1000).toFixed(1)}k</td><td>${r.tex}</td><td>${r.heapMb !== null ? r.heapMb.toFixed(1) : 'N/A'}</td>
      </tr>
    `).join('');
    if (summary) summary.textContent = `${rows.length} runs completed (fixed seed BENCH1, 15s window excl. first 3s)`;

    const header = ['Map', 'Quality', 'AvgFPS', '1%LowFPS', 'p95ms', 'Calls', 'Tris', 'Tex', 'HeapMB'].join('\t');
    const tsv = [header, ...rows.map((r) => [
      r.map, r.quality, r.avgFps.toFixed(1), r.low1Fps.toFixed(1), r.p95Ms.toFixed(1),
      r.calls, r.tris, r.tex, r.heapMb !== null ? r.heapMb.toFixed(1) : 'N/A',
    ].join('\t'))].join('\n');

    if (tsvArea) {
      tsvArea.value = tsv;
      tsvArea.classList.add('hidden');
    }
    if (copyBtn) {
      copyBtn.onclick = () => {
        const showFallback = () => {
          if (tsvArea) {
            tsvArea.classList.remove('hidden');
            tsvArea.focus();
            tsvArea.select();
          }
          copyBtn.textContent = 'SELECT & COPY BELOW';
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(tsv).then(() => {
            copyBtn.textContent = 'COPIED TSV!';
            setTimeout(() => { copyBtn.textContent = 'COPY RESULTS (TSV)'; }, 1800);
          }).catch(showFallback);
        } else {
          showFallback();
        }
      };
    }
    if (closeBtn) {
      closeBtn.onclick = () => {
        screen.classList.add('hidden');
        this.showScreen('main');
      };
    }
    screen.classList.remove('hidden');
  }
}
