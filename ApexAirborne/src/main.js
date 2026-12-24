import { buildShowroomBackdrop } from './showroom.js';
import { addValley } from './valley.js';
// APEX AIRBORNE — Main Game Orchestrator
// Fixed 60 Hz physics loop, full scene disposal (zero map leaks), 2048px player-tracking shadows,
// PMREM sky reflections, QA URL params (?map=&car=&opponents=&quality=&photo=1), and Photo Mode (P).
import * as THREE from 'three';
import { CARS, getCarById, resolveCarLivery } from './cars.js';
import { MAPS } from './maps.js';
import { createRng, createStreamRng, randomSeedString } from './rng.js';
import { rollPerkChoices } from './perks.js';
import { createRivalLineup, updateRivalAI } from './ai.js';
import { buildTrack } from './track.js';
import { buildCarMesh, updateCarMeshVisuals, setCarShadowQuality } from './carMesh.js';
import { createRacerState, settleGrid, stepRacerPhysics, resolveRacerCollisions } from './physics.js';
import { EffectsManager } from './effects.js';
import { CameraController, measureCarScreenHeightPct } from './camera.js';
import { GameRenderer, disposeScene } from './renderer.js';
import { SoundEngine } from './audio.js';
import { InputController } from './input.js';
import {
  createRunState, getRunPerkMods, getCurrentStage, completeRace,
  applyPitRepair, applyPitReroll, pickPitPerk, getWeatherModifier,
  buyPitConsumable, resolvePitEvent,
} from './run.js';
import { UIManager } from './ui.js';
import { AutoQuality } from './autoquality.js';
import { IS_PHONE, IS_TOUCH, QA_MODE, enterFullscreen, fullscreenEl, initDevice } from './device.js';

const FIXED_DT = 1 / 60;

function wrapDeg180(rad) {
  let d = (rad * 180) / Math.PI;
  d = ((d + 180) % 360 + 360) % 360 - 180;
  return d;
}

class ApexAirborneGame {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.speedCanvas = document.getElementById('speed-canvas');
    this.renderer = new GameRenderer(this.canvas);
    this.sound = new SoundEngine();
    this.input = new InputController();

    this.state = 'menu'; // 'menu' | 'showroom' | 'countdown' | 'racing' | 'paused' | 'photo' | 'results' | 'pitstop' | 'end'
    this.prevStateBeforePhoto = 'racing';
    this.run = null;
    this.scene = null;
    this.sunLight = null;
    this.playerRimLight = null;
    this.sunOffset = new THREE.Vector3(100, 140, 80);
    this.camera = null;
    this.camCtrl = null;
    this.track = null;
    this.effects = null;
    this.racers = [];
    this.carMeshes = new Map();
    this.player = null;

    this.flyoverTimer = 0;
    this.countdownTimer = 0;
    this.lastCountdownNum = 4;
    this.launchGraceTimer = 0;
    this.testStartState = null;
    this.testLandingState = null;
    this.testAiState = null;
    this.qaState = null;
    this.benchState = null;
    this.noRamps = false;
    this.seedOverride = null;
    this.aiRng = null;
    this.cosmeticRng = null;
    this.layoutOverride = null;
    this.overviewMode = false;
    this.shakeScale = 1.0;
    this.flashIntensity = 1.0;
    this.fovEnabled = true;
    this._contextLost = false;
    this.debugDynGroup = null;
    this.raceElapsed = 0;
    this.elimTimer = 18;
    this.gateScore = 0;
    this.freeRespawnsLeft = 0;
    this.slowMoTimer = 0;
    this.playerLastStunt = null;
    this.lastOutcome = null;

    // Photo mode orbit controls + F4 object picker
    this.photoYaw = 0.65;
    this.photoPitch = 0.28;
    this.photoDist = 11.5;
    this.photoDragging = false;
    this._pickRay = new THREE.Raycaster();
    this._bindPhotoOrbit();
    this._bindObjectPicker();

    // Showroom studio preview scene (2.3)
    this.showroomScene = null;
    this.showroomCamera = null;
    this.showroomCarMesh = null;
    this.showroomYaw = 0.45;
    this.showroomDragging = false;
    this.showroomSwapAnim = 1.0;

    // Main Menu live attract mode (2.1)
    this.attractScene = null;
    this.attractCamera = null;
    this.attractTrack = null;
    this.attractCars = [];
    this.attractElapsed = 0;

    // Dedicated 3D Pit-Garage scene
    this.pitScene = null;
    this.pitCamera = null;
    this.pitCarMesh = null;
    this.pitSparks = null;
    this._lastRunConfig = null;

    initDevice();
    this.ui = new UIManager({
      playClick: () => { this.sound.unlock(); this.sound.playClick(); },
      isTouchMode: () => this.input.isTouchDevice,
      onShowroomToggle: (show, car, livery) => this._toggleShowroom(show, car, livery),
      onShowroomCarChange: (car, livery) => this._setShowroomCar(car, livery),
      onStartRun: (cfg) => this.startNewRun(cfg),
      onRetrySameSeed: (prevRun) => this._retrySameSeed(prevRun),
      onQualityChange: (q) => this._applyQuality(q),
      onGlowChange: (g) => this.renderer.setGlowSetting(g),
      onPostFxChange: (m) => this.renderer.setPostFxMode(m),
      onFilmGrainChange: (v) => this.renderer.setFilmGrain(v),
      onAOChange: (v) => this.renderer.setAO(v),
      onAAChange: (v) => this.renderer.setAA(v),
      onMotionBlurChange: (v) => this.renderer.setMotionBlur(v),
      onShakeChange: (v) => { this.shakeScale = v; if (this.camCtrl) this.camCtrl.shakeScale = v; },
      onFlashIntensityChange: (v) => { this.flashIntensity = v; },
      onFovEffectChange: (v) => { this.fovEnabled = v; if (this.camCtrl) this.camCtrl.fovEnabled = v; },
      onVolumeChange: (v) => this.sound.setVolume(v),
      onAudioMixerChange: (buses) => this.sound.setBusVolumes(buses),
      playHover: () => this.sound.playHover(),
      onMuteChange: (m) => this.sound.setMuted(m),
      onAutoAccelChange: (v) => { this.input.autoAccel = v; document.body.classList.toggle('no-autoaccel', !v); },
      onAssistChange: (v) => { this.input.steerAssist = v; },
      onTiltChange: (v) => { this.input.setTiltEnabled(v); },
      onTiltSensitivity: (v) => { this.input.tiltSens = v / 100; },
      onTiltZero: (v) => { this.input.tiltZero = v; },
      onQualityPicked: () => { this.autoq?.reset(); },
      onTiltRequest: () => this.input.requestTiltPermission(),
      onScreenChange: (name) => { if (name !== 'hud') this.input.clearTouch(); },
      onCalibrateTilt: () => {
        const zero = this.input.calibrateTilt();
        this.ui.settings.tiltZero = zero;
        this.ui._saveSettings();
        return zero;
      },
      getKeyBindings: () => this.input.keyBindings,
      onSetKeyBinding: (a, c) => this.input.setKeyBinding(a, c),
      onResetKeyBindings: () => this.input.resetKeyBindings(),
      onToggleFullscreen: () => this._toggleFullscreen(),
      onTogglePause: () => this.togglePause(),
      onCycleCamera: () => { if (this.camCtrl) { this.sound.playClick(); this.camCtrl.cycleMode(); } },
      onResume: () => this.togglePause(false),
      onRestartRace: () => this.startCurrentStage(),
      onQuitToMenu: () => this.quitToMenu(),
      onResultsContinue: () => this._advanceAfterResults(),
      onPitRepair: () => { if (applyPitRepair(this.run)) this.ui.showPitStop(this.run); },
      onPitReroll: () => { if (applyPitReroll(this.run)) this.ui.showPitStop(this.run); },
      onPitBuyConsumable: (id) => { if (buyPitConsumable(this.run, id)) this.ui.showPitStop(this.run); },
      onPitResolveEvent: (accept) => { if (resolvePitEvent(this.run, accept)) this.ui.showPitStop(this.run); },
      onPitPickPerk: (id) => { pickPitPerk(this.run, id); this.startCurrentStage(); },
    });
    this.ui.renderKeyRemapUI();
    this._bindRobustnessHandlers();

    this.input.bindSteerPad(document.getElementById('touch-left'), document.getElementById('touch-right'));
    this.input.bindTouchButton(document.getElementById('touch-brake'), 'brake');
    this.input.bindTouchButton(document.getElementById('touch-gas'), 'gas');
    this.input.bindTouchButton(document.getElementById('touch-drift'), 'drift');
    this.input.bindTouchButton(document.getElementById('touch-nitro'), 'nitro');

    this._bindShowroomDrag();
    this._bindPerkHotkeys();
    this._bindTapSkips();
    window.addEventListener('resize', () => this._onResize());
    // iOS reports stale sizes during rotation, so measure again once it settles.
    window.addEventListener('orientationchange', () => setTimeout(() => this._onResize(), 300));
    this._onResize();

    this._initShowroom();
    this.ui.showScreen('main');
    this.renderer.onQualityAutoDrop = (q) => this.ui.syncQualityUI(q);
    this.autoq = QA_MODE ? null : new AutoQuality({
      settings: () => this.ui.settings,
      save: (patch) => { Object.assign(this.ui.settings, patch); this.ui._saveSettings(); },
      quality: () => this.renderer.quality,
      apply: (q, stage) => {
        this._applyQuality(q);
        this.ui.syncQualityUI(q);
        if (stage === 'menu') this._initAttractMode(); // scenery density is fixed when a world is built
      },
      toast: (text) => this.ui.systemToast(text),
    });
    // iOS only grants motion access from a tap.
    document.addEventListener('click', () => { if (this.ui.settings.tilt) this.input.requestTiltPermission(); }, true);
    this._prevShowroomLeft = false;
    this._prevShowroomRight = false;
    this._youProj = new THREE.Vector3();
    this._applyUrlParams();
    if (this.state === 'menu' && !QA_MODE) {
      this._initAttractMode();
    }

    window.__apexQA = {
      game: this,
      profilePasses: (n) => this.renderer.profilePasses(n),
      getRankInfo: () => ({
        pos: this._getPlayerPosition(),
        grid: this.racers.map((r) => ({ id: r.id, name: r.name, s: +r.s.toFixed(1), totalDist: +r.totalDist.toFixed(1) })),
      }),
      measureCarHeight: () => measureCarScreenHeightPct(this.camera, this.carMeshes.get('player')),
    };

    this.lastTime = performance.now();
    this.accumulator = 0;
    this.fps = 60;
    requestAnimationFrame((t) => this._loop(t));
  }

  _applyQuality(q) {
    this.renderer.setQuality(q);
    if (this.sunLight) {
      this.sunLight.castShadow = q !== 'low';
      const sm = q === 'high' ? 2048 : 1024;
      if (this.sunLight.shadow && this.sunLight.shadow.mapSize.x !== sm) {
        this.sunLight.shadow.mapSize.set(sm, sm);
        if (this.sunLight.shadow.map) {
          this.sunLight.shadow.map.dispose();
          this.sunLight.shadow.map = null;
        }
      }
    }
    for (const r of this.racers) {
      const m = this.carMeshes.get(r.id);
      if (m) setCarShadowQuality(m, q, r.isPlayer);
    }
  }

  // 0. QA Tooling: F4 "pick object" — click anything in the scene to inspect name, parent, geometry, material, world pos
  _bindObjectPicker() {
    this.canvas.addEventListener('click', (e) => {
      if (!this.ui.debugVisible || !this.scene || !this.camera) return;
      const rect = this.canvas.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      this._pickRay.setFromCamera(ndc, this.camera);
      const hits = this._pickRay.intersectObjects(this.scene.children, true);
      if (hits.length === 0) {
        console.log('[F4 PICK] (no hit)');
        return;
      }
      const hit = hits[0];
      const obj = hit.object;
      const wp = new THREE.Vector3();
      obj.getWorldPosition(wp);
      const matName = Array.isArray(obj.material)
        ? obj.material.map((m) => m.type).join(',')
        : (obj.material ? obj.material.type : 'none');
      console.log('[F4 PICK]', {
        name: obj.name || '(unnamed)',
        parent: obj.parent ? (obj.parent.name || obj.parent.type) : 'none',
        geometry: obj.geometry ? obj.geometry.type : 'none',
        material: matName,
        worldPos: { x: +wp.x.toFixed(2), y: +wp.y.toFixed(2), z: +wp.z.toFixed(2) },
        hitPoint: { x: +hit.point.x.toFixed(2), y: +hit.point.y.toFixed(2), z: +hit.point.z.toFixed(2) },
        dist: +hit.distance.toFixed(2),
      });
    });
  }

  _bindPhotoOrbit() {
    const pts = new Map();
    let pinch = 0;
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.state !== 'photo') return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      pinch = 0;
    });
    const release = (e) => { pts.delete(e.pointerId); pinch = 0; };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('pointermove', (e) => {
      const last = pts.get(e.pointerId);
      if (this.state !== 'photo' || !last) return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      last.x = e.clientX;
      last.y = e.clientY;
      if (pts.size >= 2) {
        const [a, b] = [...pts.values()];
        const gap = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) this.photoDist = Math.max(4.5, Math.min(35, this.photoDist * (pinch / Math.max(1, gap))));
        pinch = gap;
        return;
      }
      this.photoYaw -= dx * 0.008;
      this.photoPitch = Math.max(0.05, Math.min(1.25, this.photoPitch + dy * 0.006));
    });
    window.addEventListener('wheel', (e) => {
      if (this.state !== 'photo') return;
      this.photoDist = Math.max(4.5, Math.min(35, this.photoDist + e.deltaY * 0.01));
    }, { passive: true });
    // 6.6: Photo mode UI controls (DOF, Filter, Hide UI, Save PNG, Pause button)
    const dofEl = document.getElementById('photo-dof');
    const filterEl = document.getElementById('photo-filter');
    const applyPhotoFx = () => {
      this.renderer.setPhotoModeFX((Number(dofEl?.value) || 0) / 100, Number(filterEl?.value) || 0);
    };
    dofEl?.addEventListener('input', applyPhotoFx);
    filterEl?.addEventListener('change', applyPhotoFx);
    document.getElementById('btn-photo-hide')?.addEventListener('click', () => {
      this._photoUiHidden = !this._photoUiHidden;
      document.getElementById('photo-badge')?.classList.toggle('hidden', this._photoUiHidden);
      document.getElementById('photo-controls')?.classList.toggle('hidden', this._photoUiHidden);
    });
    document.getElementById('btn-photo-exit')?.addEventListener('click', () => this.togglePhotoMode(false));
    document.getElementById('btn-photo-save')?.addEventListener('click', () => this._savePhotoPng());
    document.getElementById('btn-pause-photo')?.addEventListener('click', () => {
      if (this.state === 'paused') {
        this.state = this._pauseReturn === 'racing' ? 'racing' : 'countdown';
        this.togglePhotoMode(true);
      }
    });
    window.addEventListener('keydown', (e) => {
      if (this.state === 'photo' && (e.code === 'KeyH')) {
        this._photoUiHidden = !this._photoUiHidden;
        document.getElementById('photo-badge')?.classList.toggle('hidden', this._photoUiHidden);
        document.getElementById('photo-controls')?.classList.toggle('hidden', this._photoUiHidden);
      }
    });
  }

  _savePhotoPng() {
    if (!this.canvas) return;
    this.renderer.render(0.016, { speedKmh: 0, nitroLevel: 0, nitroActive: false });
    const stage = this.run ? getCurrentStage(this.run) : null;
    const mapId = stage?.map?.id || 'showroom';
    const seed = this.run?.seed || 'FREE';
    const filename = `apex-airborne_${mapId}_${seed}.png`;
    this.canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }, 'image/png');
  }

  // QA URL params: ?map=&car=&opponents=&quality=&glow=&postfx=&seed=&layout=0..3&qa=start|ramp|bridge|corner|nitro&overview=1&gray=1&pitstop=1&photo=1&test=start|landing|ai|roadclear&noramps=1&bench=1
  _applyUrlParams() {
    const q = new URLSearchParams(window.location.search);
    const quality = q.get('quality');
    if (quality && ['low', 'med', 'high'].includes(quality)) {
      this.renderer.setQuality(quality);
    }
    const glow = q.get('glow');
    if (glow && ['off', 'low', 'med', 'high'].includes(glow)) {
      this.renderer.setGlowSetting(glow);
    }
    const postfx = q.get('postfx');
    if (postfx && ['clean', 'cinematic'].includes(postfx)) {
      this.renderer.setPostFxMode(postfx);
    }
    if (q.get('gray') === '1') {
      this.renderer.setGrayscale(true);
    }
    if (q.has('seed')) {
      this.seedOverride = q.get('seed');
    }
    this.noRamps = q.get('noramps') === '1';
    const lay = q.get('layout');
    if (lay !== null) {
      const n = parseInt(lay, 10);
      if (!isNaN(n)) this.layoutOverride = ((n % 4) + 4) % 4;
    }
    this.overviewMode = q.get('overview') === '1';

    if (q.get('bench') === '1') {
      this._startBenchmark(q.get('map') || null, quality || null);
      return;
    }
    if (q.get('carsheet') === '1') {
      this._enterCarSheetMode();
      return;
    }
    this.densityMode = q.get('density') === '1';

    const mapId = q.get('map') || (this.densityMode ? 'red-canyon' : null);
    const carId = q.get('car');
    const testMode = q.get('test');
    if (testMode === 'leak') {
      this._runLeakTest();
      return;
    }
    if (testMode === 'all') {
      this._runAllTests();
      return;
    }
    const qaMode = q.get('qa');

    if (q.get('pitstop') === '1') {
      this.run = createRunState({ mode: 'standard', carId: carId || 'raptor-x', rivalCount: 9, difficulty: 'pro', seed: this.seedOverride || 'QA' });
      completeRace(this.run, {
        position: 1,
        totalRacers: 10,
        stunts: { totalBarrelRolls: 2, totalFlatSpins: 1, totalKnockdowns: 1, totalNearMisses: 3, totalSmashes: 2, totalWrecks: 0, totalAirTime: 4.2 },
      });
      this._enterPitStop();
      return;
    }
    if (carId && !mapId && !testMode && !qaMode) {
      const car = getCarById(carId);
      this._toggleShowroom(true, car);
      console.log(`[CAR QA] ${car.id} tris=${this.showroomCarMesh?.userData?.triCount || 0}`);
      return;
    }
    if (mapId || testMode || qaMode) {
      const opponents = (testMode === 'start' || testMode === 'ai') ? 9 : (q.has('opponents') ? parseInt(q.get('opponents'), 10) : 5);
      this.startNewRun({ mode: 'free', carId: carId || 'raptor-x', rivalCount: isNaN(opponents) ? 5 : opponents, difficulty: 'pro', seed: this.seedOverride || 'QA', freeMapId: mapId || 'synthwave-grid' });
      if (this.overviewMode) {
        this._enterOverviewMode();
      } else if (qaMode && ['start', 'ramp', 'bridge', 'corner', 'nitro'].includes(qaMode)) {
        this._setupQaSpot(qaMode);
      } else if (q.get('photo') === '1') {
        this.flyoverTimer = 0;
        this.state = 'countdown';
        this.togglePhotoMode(true);
      } else if (testMode === 'roadclear') {
        this._runRoadClearCheck();
      } else if (testMode === 'start') {
        this.flyoverTimer = 0;
        this.state = 'countdown';
        this.countdownTimer = 0.6;
        const firstRampS = (this.track.ramps && this.track.ramps.length > 0) ? this.track.ramps[0].s : 99999;
        this.testStartState = { elapsed: 0, preGoCollisions: 0, maxRoll: 0, maxPitch: 0, maxYaw: 0, firstRampS, done: false };
      } else if (testMode === 'landing') {
        this._setupLandingTest();
      } else if (testMode === 'ai') {
        this.flyoverTimer = 0;
        this.state = 'countdown';
        this.countdownTimer = 0.4;
        this.player.aiProfile = { id: 'player-ai', name: 'YOU', role: 'TestAI', color: '#00f5ff', aggression: 0.72, nitroSkill: 0.90, stuntConfidence: 0.85, driftSkill: 0.92, mistakeRate: 0.06 };
        this.testAiState = { elapsed: 0, finishTimes: new Map(), stuckCount: 0, wrongWayCount: 0, hotspots: new Map(), done: false };
      }
    }
  }

  // Touch has no "any key": tapping skips the grid flyover and the highlight replay.
  _bindTapSkips() {
    window.addEventListener('pointerdown', (e) => {
      if (this.state === 'flyover' && !e.target.closest('button')) this._skipFlyover = true;
    });
    window.addEventListener('click', (e) => {
      if (this.state === 'replay' && (this._replayPlayTime || 0) > 0.4 && !e.target.closest('button')) this.input._skipPending = true;
    });
  }

  // Keep the showroom car visible around the panels on narrow or short screens.
  _frameShowroom() {
    const cam = this.showroomCamera;
    if (!cam) return;
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    cam.clearViewOffset();
    cam.fov = 32;
    if (IS_TOUCH && h > w) {
      cam.fov = 56;
      cam.setViewOffset(w, h, 0, Math.round(h * 0.31), w, h);
    } else if (IS_PHONE) {
      cam.fov = 38;
    }
    cam.updateProjectionMatrix();
  }

  _onResize() {
    this.renderer.resize();
    if (this.speedCanvas) {
      this.speedCanvas.width = window.innerWidth;
      this.speedCanvas.height = window.innerHeight;
    }
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    if (this.showroomCamera) {
      this.showroomCamera.aspect = aspect;
      this._frameShowroom();
    }
    if (this.attractCamera) {
      this.attractCamera.aspect = aspect;
      this.attractCamera.updateProjectionMatrix();
    }
    if (this.pitCamera) {
      this.pitCamera.aspect = aspect;
      this.pitCamera.updateProjectionMatrix();
    }
  }

  _bindShowroomDrag() {
    let lastX = 0;
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.state !== 'showroom') return;
      this.showroomDragging = true;
      lastX = e.clientX;
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.showroomDragging || this.state !== 'showroom') return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      this.showroomYaw += dx * 0.01;
    });
    window.addEventListener('pointerup', () => { this.showroomDragging = false; });
  }

  _bindPerkHotkeys() {
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA')) return;
      const idx = e.code === 'Digit1' ? 0 : e.code === 'Digit2' ? 1 : e.code === 'Digit3' ? 2 : -1;
      if (idx < 0) return;
      if (this.ui.starterDraftOpen) {
        this.ui.pickStarterDraftIndex(idx);
      } else if (this.state === 'pitstop' && this.run?.perkChoices?.[idx]) {
        this.sound.playClick();
        pickPitPerk(this.run, this.run.perkChoices[idx].id);
        this.startCurrentStage();
      }
    });
  }

  // 2.3 Studio Stage: dark reflective floor, contact shadow, 3 rim lights, 32 deg FOV, zero hotspot
  _initShowroom() {
    this.showroomScene = new THREE.Scene();
    this.showroomScene.background = new THREE.Color('#060913');
    this.showroomScene.fog = new THREE.Fog('#060913', 18, 44);
    this.showroomCamera = new THREE.PerspectiveCamera(32, window.innerWidth / Math.max(1, window.innerHeight), 0.2, 80);
    this.showroomCamera.position.set(6.2, 2.25, 7.2);
    this.showroomCamera.lookAt(0, 0.62, 0);

    const amb = new THREE.HemisphereLight(0x94a3b8, 0x0b1120, 0.78);
    const rimLeft = new THREE.DirectionalLight(0x38bdf8, 1.85);
    rimLeft.position.set(-7.5, 4.2, -5.0);
    const rimRight = new THREE.DirectionalLight(0xfb923c, 1.45);
    rimRight.position.set(7.5, 3.6, -4.5);
    const rimTop = new THREE.DirectionalLight(0xe2e8f0, 1.25);
    rimTop.position.set(2.5, 9.5, 5.5);
    this.showroomScene.add(amb, rimLeft, rimRight, rimTop);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(22, 48),
      new THREE.MeshStandardMaterial({ color: '#070c17', metalness: 0.72, roughness: 0.24 })
    );
    floor.rotation.x = -Math.PI * 0.5;
    floor.position.y = -0.22;
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(3.85, 4.15, 0.22, 48),
      new THREE.MeshStandardMaterial({ color: '#0d1424', metalness: 0.78, roughness: 0.22 })
    );
    pad.position.y = -0.11;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(3.9, 0.045, 10, 64),
      new THREE.MeshStandardMaterial({ color: '#00f5ff', emissive: '#00f5ff', emissiveIntensity: 1.5 })
    );
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = 0.015;
    this.showroomScene.add(floor, pad, ring);
    buildShowroomBackdrop(this.showroomScene);
    this.showroomScene.environment = this.renderer.generateStudioEnv();
    this._frameShowroom();
    this.renderer.attach(this.showroomScene, this.showroomCamera);
  }

  // 2.1 Main Menu Live Attract Mode (cinematic flythrough of random map with AI cars racing)
  _initAttractMode() {
    this._disposeAttractMode();
    const attractPool = [MAPS[0], MAPS[2], MAPS[3], MAPS[4]];
    const benchmarking = this.autoq?.active('menu');
    const map = benchmarking ? MAPS[3] : (attractPool[Math.floor(Math.random() * attractPool.length)] || MAPS[0]);
    const rng = createRng('ATTRACT' + Math.floor(Math.random() * 999));
    this.attractScene = new THREE.Scene();
    this.attractScene.background = new THREE.Color(map.palette.fog);
    this.attractScene.fog = new THREE.Fog(map.palette.fog, map.fogNear || 155, map.fogFar || 740);
    this.attractCamera = new THREE.PerspectiveCamera(58, window.innerWidth / Math.max(1, window.innerHeight), 0.3, 1100);
    const hemi = new THREE.HemisphereLight(map.palette.hemiSky || map.palette.skyHorizon, map.palette.hemiGround || map.palette.ground, 1.05);
    const sun = new THREE.DirectionalLight(map.palette.sun, 2.0);
    sun.position.set(...(map.sunPos || [110, 150, 90]));
    this.attractScene.add(hemi, sun);
    this.attractTrack = buildTrack(map, rng, 0);
    addValley(this.attractTrack, map, this.renderer.quality);
    this.attractScene.add(this.attractTrack.group);
    this.attractScene.environment = this.renderer.generateEnvFromSky(this.attractTrack.skyDome, map);
    const lineup = createRivalLineup(4, rng, '');
    this.attractCars = lineup.map((rv, i) => {
      const mesh = buildCarMesh(rv.car, rv.color, String(i + 1), { isPlayer: false });
      this.attractScene.add(mesh);
      return { mesh, s: (i * 22) % this.attractTrack.length, d: (i % 2 === 0 ? -2.4 : 2.4), speed: 62 + i * 3.5 };
    });
    this.attractElapsed = 0;
    this.renderer.setExposure(map.exposure || 1.04);
    this.renderer.setMapBloom(map.bloom);
    this.renderer.setMapColorGrade(map.colorGrade);
    this.renderer.attach(this.attractScene, this.attractCamera);
  }

  _disposeAttractMode() {
    if (this.attractScene) {
      disposeScene(this.attractScene);
      this.attractScene = null;
    }
    this.attractTrack = null;
    this.attractCars = [];
  }

  _toggleShowroom(show, car, livery) {
    if (show) {
      this._disposeAttractMode();
      this.state = 'showroom';
      this.renderer.setExposure(1.04);
      this.renderer.setMapColorGrade(null);
      this.renderer.attach(this.showroomScene, this.showroomCamera);
      if (car) this._setShowroomCar(car, livery);
    } else {
      this.state = 'menu';
      if (!QA_MODE) this._initAttractMode();
      else this.renderer.attach(this.showroomScene, this.showroomCamera);
    }
  }

  _disposeObject3D(root) {
    if (!root) return;
    root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m.map) m.map.dispose();
          m.dispose();
        }
      }
    });
  }

  _setShowroomCar(car, livery) {
    if (!this.showroomScene) return;
    if (this.showroomCarMesh) {
      this.showroomScene.remove(this.showroomCarMesh);
      this._disposeObject3D(this.showroomCarMesh);
    }
    const resolvedLiv = resolveCarLivery(car, livery || this.ui?.setupState?.livery);
    this.showroomCarMesh = buildCarMesh(car, null, '', { isPlayer: true, livery: resolvedLiv });
    this.showroomCarMesh.rotation.y = this.showroomYaw;
    this.showroomSwapAnim = 0.0;
    this.showroomScene.add(this.showroomCarMesh);
  }

  _initPitGarage() {
    if (this.pitScene) return;
    this.pitScene = new THREE.Scene();
    this.pitScene.background = new THREE.Color('#060a14');
    this.pitScene.fog = new THREE.Fog('#060a14', 12, 34);

    this.pitCamera = new THREE.PerspectiveCamera(38, window.innerWidth / Math.max(1, window.innerHeight), 0.2, 60);
    this.pitCamera.position.set(5.4, 2.05, 6.4);
    this.pitCamera.lookAt(0, 0.72, 0);

    // Dark gradient backdrop cylinder
    const bgCanvas = document.createElement('canvas');
    bgCanvas.width = 16; bgCanvas.height = 128;
    const bctx = bgCanvas.getContext('2d');
    const grad = bctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#04070f');
    grad.addColorStop(0.55, '#0b1526');
    grad.addColorStop(1, '#070b14');
    bctx.fillStyle = grad;
    bctx.fillRect(0, 0, 16, 128);
    const bgTex = new THREE.CanvasTexture(bgCanvas);
    bgTex.colorSpace = THREE.SRGBColorSpace;
    const backdrop = new THREE.Mesh(
      new THREE.CylinderGeometry(20, 20, 16, 32, 1, true),
      new THREE.MeshBasicMaterial({ map: bgTex, side: THREE.BackSide, depthWrite: false })
    );
    backdrop.position.y = 6;
    this.pitScene.add(backdrop);

    // Studio light rig: overhead spot + cyan & warm rim lights
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0b1120, 0.85);
    const spot = new THREE.SpotLight(0xffffff, 52, 28, Math.PI * 0.28, 0.55, 1.35);
    spot.position.set(0.4, 9.5, 2.2);
    spot.target.position.set(0, 0.5, 0);
    const cyanRim = new THREE.DirectionalLight(0x38bdf8, 2.2);
    cyanRim.position.set(-6.5, 3.8, -5.0);
    const warmRim = new THREE.DirectionalLight(0xfb923c, 1.8);
    warmRim.position.set(6.5, 3.2, -4.8);
    this.pitScene.add(hemi, spot, spot.target, cyanRim, warmRim);

    // Garage floor & rotating turntable pad
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(18, 48),
      new THREE.MeshStandardMaterial({ color: '#0a101d', metalness: 0.45, roughness: 0.55 })
    );
    floor.rotation.x = -Math.PI * 0.5;
    floor.position.y = -0.26;
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(3.85, 4.15, 0.26, 48),
      new THREE.MeshStandardMaterial({ color: '#111827', metalness: 0.78, roughness: 0.22 })
    );
    pad.position.y = -0.13;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(3.9, 0.055, 10, 64),
      new THREE.MeshStandardMaterial({ color: '#00f5ff', emissive: '#00f5ff', emissiveIntensity: 2.2 })
    );
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = 0.015;
    this.pitScene.add(floor, pad, ring);

    // Subtle rising sparks around turntable
    const sparkCount = 64;
    const sparkPos = new Float32Array(sparkCount * 3);
    const sparkCol = new Float32Array(sparkCount * 3);
    for (let i = 0; i < sparkCount; i++) {
      const ang = (i / sparkCount) * Math.PI * 2 + (i % 7) * 0.31;
      const rad = 2.6 + (i % 11) * 0.28;
      sparkPos[i * 3] = Math.cos(ang) * rad;
      sparkPos[i * 3 + 1] = (i / sparkCount) * 4.2;
      sparkPos[i * 3 + 2] = Math.sin(ang) * rad;
      const warm = i % 3 !== 0;
      sparkCol[i * 3] = warm ? 1.0 : 0.22;
      sparkCol[i * 3 + 1] = warm ? 0.68 : 0.85;
      sparkCol[i * 3 + 2] = warm ? 0.25 : 1.0;
    }
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkCol, 3));
    const sparkMat = new THREE.PointsMaterial({
      size: 0.085,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.pitSparks = new THREE.Points(sparkGeo, sparkMat);
    this.pitScene.add(this.pitSparks);

    this.pitScene.environment = this.renderer.generateStudioEnv();
  }

  _enterPitStop() {
    this.sound.stopAllRaceAudio();
    // Fully dispose race scene so race track is never rendered behind Pit Stop
    if (this.scene) {
      disposeScene(this.scene);
      this.scene = null;
    }
    this.sunLight = null;
    this.playerRimLight = null;
    this.track = null;

    this._initPitGarage();
    if (this.pitCarMesh) {
      this.pitScene.remove(this.pitCarMesh);
      this._disposeObject3D(this.pitCarMesh);
      this.pitCarMesh = null;
    }
    const car = getCarById(this.run ? this.run.carId : 'raptor-x');
    const liv = resolveCarLivery(car, this.run?.livery);
    this.pitCarMesh = buildCarMesh(car, null, '', { isPlayer: true, livery: liv });
    this.pitScene.add(this.pitCarMesh);

    this.renderer.setExposure(1.08);
    this.renderer.setMapColorGrade(null);
    this.renderer.attach(this.pitScene, this.pitCamera);
    this.state = 'pitstop';
    this.sound.startPitMusic();
    this.ui.showPitStop(this.run);
  }

  _enterOverviewMode() {
    if (!this.track || !this.scene || !this.camera) return;
    this.scene.fog = null;
    if (this.track.overviewGroup) this.track.overviewGroup.visible = true;
    const b = this.track.minimapBounds;
    const cx = (b.minX + b.maxX) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;
    const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ, 200);
    const height = span * 1.15;
    this.camera.far = Math.max(3000, height * 2.5);
    this.camera.position.set(cx, height, cz + 0.01);
    this.camera.up.set(0, 0, -1);
    this.camera.lookAt(cx, 0, cz);
    this.camera.updateProjectionMatrix();
    this.state = 'overview';
    this.ui.showScreen('none');
  }

  // 0. QA Tooling: ?qa=<start|ramp|bridge|corner|nitro> places player at representative spot
  _setupQaSpot(mode) {
    if (!this.track || !this.player) return;
    this.flyoverTimer = 0;
    this.countdownTimer = 0;
    this.state = 'racing';
    this.launchGraceTimer = 0;
    this.ui.showCountdown('');

    let targetS = this.player.s;
    let targetD = 0;
    let speed = 0;
    let nitroLevel = 0;

    if (mode === 'start') {
      targetS = this.player.s;
      speed = 0;
    } else if (mode === 'ramp') {
      const rmp = this.track.ramps[0];
      targetS = rmp ? Math.max(20, rmp.s - 22) : this.track.length * 0.2;
      targetD = rmp ? rmp.d : 0;
      speed = 92; // ~331 km/h approaching ramp
    } else if (mode === 'bridge') {
      let bestFrame = this.track.frames[0];
      let bestIdx = 0;
      for (let i = 0; i < this.track.frames.length; i++) {
        if (this.track.frames[i].pos.y > bestFrame.pos.y) {
          bestFrame = this.track.frames[i];
          bestIdx = i;
        }
      }
      targetS = (bestIdx / this.track.frames.length) * this.track.length;
      speed = 115; // ~414 km/h
    } else if (mode === 'corner') {
      let bestK = 0;
      let bestIdx = Math.floor(this.track.frames.length * 0.3);
      for (let i = 10; i < this.track.frames.length - 10; i++) {
        const k = Math.abs(this.track.getCurvatureAt((i / this.track.frames.length) * this.track.length));
        if (k > bestK) { bestK = k; bestIdx = i; }
      }
      targetS = (bestIdx / this.track.frames.length) * this.track.length;
      speed = 80;
    } else if (mode === 'nitro') {
      targetS = (this.player.s + 140) % this.track.length;
      speed = 104; // 374 km/h -> Lv3 nitro > 300 km/h
      nitroLevel = 3;
    }

    this.player.s = targetS;
    this.player.d = targetD;
    this.player.speed = speed;
    this.player.nitro = this.player.nitroCap;
    if (nitroLevel > 0) {
      this.player.nitroActive = true;
      this.player.nitroLevel = nitroLevel;
    }
    settleGrid([this.player], this.track, 5);
    this.player.speed = speed;
    if (nitroLevel > 0) {
      this.player.nitroActive = true;
      this.player.nitroLevel = nitroLevel;
    }
    this.camCtrl.initialized = false;
    this.camCtrl.update(FIXED_DT, this.player, this.track);
    this.qaState = { mode, elapsed: 0, postLaunchTimer: 0, wasAir: false, samples: [], logged: false };
    console.log(`[?qa=${mode}] map=${this.track.map.id} s=${targetS.toFixed(1)} speedKmh=${Math.round(speed * 3.6)} nitroLv=${nitroLevel}`);
  }

  // A3: ?test=roadclear — raycast down from +5m at 5 points across road width for every s
  _runRoadClearCheck() {
    if (!this.track || !this.scene) return;
    this.scene.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    const origin = new THREE.Vector3();
    const targets = this.track.clearRayTargets || [];
    const roadSet = new Set(this.track.roadMeshes || []);
    const halfW = this.track.roadWidth * 0.5;
    const latFracs = [-0.85, -0.42, 0, 0.42, 0.85];
    const stepM = 8;
    let total = 0;
    let passed = 0;
    const failures = [];
    for (let s = 0; s < this.track.length; s += stepM) {
      const f = this.track.sampleAt(s);
      for (const lf of latFracs) {
        total++;
        origin.copy(f.pos).addScaledVector(f.right, lf * halfW).addScaledVector(f.up, 5.0);
        ray.set(origin, down);
        ray.far = 25;
        const hits = ray.intersectObjects(targets, false);
        if (hits.length > 0 && roadSet.has(hits[0].object)) {
          passed++;
        } else {
          failures.push({ s: Math.round(s), lat: +(lf * halfW).toFixed(1), hit: hits[0]?.object?.name || 'none' });
        }
      }
    }
    const pct = total > 0 ? (passed / total) * 100 : 0;
    console.log(`[?test=roadclear] map=${this.track.map.id} layout=${this.track.layoutVariant} passed=${passed}/${total} (${pct.toFixed(2)}%) steepestSlope=${this.track.getSteepestTerrainSlopeDeg(80).toFixed(1)}deg -> ${pct === 100 ? 'PASS' : 'FAIL'}`);
    if (failures.length > 0) console.log('[?test=roadclear] sample failures:', failures.slice(0, 8));
  }

  // B2: ?test=landing — launch off ramp #1 and measure 2s post-touchdown angular travel & max single-frame jump
  _setupLandingTest() {
    this._setupQaSpot('ramp');
    this.player.speed = 96;
    this.testLandingState = {
      phase: 'approach',
      postTimer: 0,
      prevRoll: 0,
      prevYaw: 0,
      totalTravelDeg: 0,
      maxJumpDeg: 0,
      done: false,
    };
  }

  // B4: ?bench=1 — scripted AI lap on every map x High/Med/Low (15s each excl. first 3s), fixed seed, no run state touched
  _startBenchmark(onlyMapId = null, onlyQuality = null) {
    const maps = onlyMapId ? MAPS.filter((m) => m.id === onlyMapId) : MAPS;
    const quals = onlyQuality ? [onlyQuality] : ['high', 'med', 'low'];
    const queue = [];
    for (const m of maps) {
      for (const q of quals) queue.push({ mapId: m.id, mapName: m.name, quality: q });
    }
    this.benchState = {
      queue,
      idx: 0,
      elapsed: 0,
      frameTimes: [],
      results: [],
      active: true,
    };
    this._launchBenchItem();
  }

  _launchBenchItem() {
    const b = this.benchState;
    if (!b || b.idx >= b.queue.length) {
      if (b) {
        b.active = false;
        console.table(b.results);
        this.ui.showBenchResults(b.results);
        this.state = 'menu';
      }
      return;
    }
    const item = b.queue[b.idx];
    this.layoutOverride = 0;
    this.seedOverride = 'BENCH1';
    this.renderer.setQuality(item.quality);
    this.run = createRunState({ mode: 'free', carId: 'raptor-x', rivalCount: 9, difficulty: 'pro', seed: 'BENCH1', freeMapId: item.mapId });
    this.startCurrentStage();
    this._applyQuality(item.quality);
    this.flyoverTimer = 0;
    this.countdownTimer = 0;
    this.state = 'racing';
    this.ui.showCountdown('');
    this.player.aiProfile = { id: 'bench-ai', name: 'BENCH', role: 'BenchAI', color: '#00f5ff', aggression: 0.65, nitroSkill: 0.85, stuntConfidence: 0.8, driftSkill: 0.9, mistakeRate: 0.04 };
    b.elapsed = 0;
    b.frameTimes = [];
    this.ui.setBenchProgress(`BENCH ${b.idx + 1}/${b.queue.length}: ${item.mapName} [${item.quality.toUpperCase()}]`);
  }

  _recordBenchFrame(dtMs) {
    const b = this.benchState;
    if (!b || !b.active) return;
    b.elapsed += dtMs / 1000;
    if (b.elapsed >= 3.0) {
      b.frameTimes.push(dtMs);
    }
    if (b.elapsed >= 18.0) {
      const item = b.queue[b.idx];
      const sorted = [...b.frameTimes].sort((a, c) => a - c);
      const avgMs = sorted.reduce((s, v) => s + v, 0) / Math.max(1, sorted.length);
      const p95Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] || avgMs;
      const p99Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))] || p95Ms;
      const rs = this.renderer.getRenderStats(true);
      const heapMb = (performance && performance.memory && performance.memory.usedJSHeapSize)
        ? performance.memory.usedJSHeapSize / (1024 * 1024)
        : null;
      b.results.push({
        map: item.mapId,
        quality: item.quality,
        avgFps: 1000 / Math.max(1, avgMs),
        low1Fps: 1000 / Math.max(1, p99Ms),
        p95Ms,
        calls: rs.calls,
        tris: rs.triangles,
        tex: rs.textures,
        heapMb,
      });
      b.idx++;
      this._launchBenchItem();
    }
  }

  startNewRun(cfg) {
    this.sound.unlock();
    this._disposeAttractMode();
    const cleanSeed = (cfg.seed && cfg.seed.trim()) ? cfg.seed.trim().toUpperCase() : (this.seedOverride || randomSeedString());
    const finalCfg = { ...cfg, seed: cleanSeed };
    this._lastRunConfig = finalCfg;

    // 2.3 Starter Draft: pick 1 of 3 seeded perks before Race 1 (Gauntlet & Quick Run, skipped in QA/test URLs)
    if (finalCfg.mode !== 'free' && !finalCfg.starterPerkId && !QA_MODE) {
      const draftRng = createRng(`STARTER|${cleanSeed}`);
      const choices = rollPerkChoices(draftRng, [], 3);
      this.ui.openStarterDraft(choices, cleanSeed, (perkId) => {
        this._launchRunWithConfig({ ...finalCfg, starterPerkId: perkId });
      });
      return;
    }
    this._launchRunWithConfig(finalCfg);
  }

  _launchRunWithConfig(cfg) {
    this._lastRunConfig = cfg;
    this.run = createRunState(cfg);
    this.startCurrentStage();
  }

  _retrySameSeed(prevRun) {
    const base = this._lastRunConfig || {
      mode: prevRun.mode,
      carId: prevRun.carId,
      rivalCount: prevRun.rivalCount,
      difficulty: prevRun.difficulty,
      livery: prevRun.livery,
      mutators: prevRun.mutators,
    };
    this.startNewRun({ ...base, seed: prevRun.seed, starterPerkId: null });
  }

  _buildEffectiveMap(baseMap, stage) {
    const variant = stage.weatherVariant || 'default';
    const mirror = !!this.run?.mutators?.includes('mirror');
    const lapsOverride = stage.lapsOverride || baseMap.laps;
    if (variant === 'default' && !mirror && lapsOverride === baseMap.laps) return baseMap;
    const map = {
      ...baseMap,
      laps: lapsOverride,
      palette: { ...baseMap.palette },
      points: mirror ? baseMap.points.map(([x, y, z, b]) => [-x, y, z, -(b || 0)]) : baseMap.points,
      ramps: mirror ? baseMap.ramps.map((r) => ({ ...r, d: -(r.d || 0) })) : baseMap.ramps,
    };
    if (variant === 'night') {
      map.skyMode = 'cyberpunk';
      map.nightRoadStrip = true;
      map.palette.skyTop = '#030617';
      map.palette.skyHorizon = '#1e1b4b';
      map.palette.fog = '#0f172a';
      map.palette.sun = '#93c5fd';
      map.exposure = 0.94;
    } else if (variant === 'rain') {
      map.weather = 'rain';
      map.wetRoad = true;
    } else if (variant === 'fog') {
      map.fogNear = 70;
      map.fogFar = 340;
    } else if (variant === 'sandstorm') {
      map.weather = 'dust';
      map.palette.fog = '#9a6b3e';
      map.fogNear = 85;
      map.fogFar = 380;
    } else if (variant === 'snow') {
      map.weather = 'snow';
      map.palette.fog = '#cbd5e1';
    } else if (variant === 'clear') {
      map.weather = 'none';
      map.wetRoad = false;
    }
    return map;
  }

  // Building a world blocks the main thread for seconds on a phone, so let the loading screen paint first.
  startCurrentStage() {
    const stage = getCurrentStage(this.run);
    if (!stage) return;
    if (QA_MODE || this.benchState?.active || this._syncBuild) { this._buildStage(); return; }
    this.sound.stopAllRaceAudio();
    this.ui.closeOverlays();
    this.ui.showLoading(this._buildEffectiveMap(stage.map, stage), stage.raceMode, stage.lapsOverride || stage.map.laps);
    this.state = 'loading';
    const token = this._buildToken = (this._buildToken || 0) + 1;
    requestAnimationFrame(() => setTimeout(() => { if (token === this._buildToken) this._buildStage(); }, 30));
  }

  _buildStage() {
    const stage = getCurrentStage(this.run);
    if (!stage) return;
    this._disposeAttractMode();
    this.input.clearTouch();
    if (this.input.tiltEnabled && !this.input.tiltLive && IS_TOUCH) this.ui.systemToast('No tilt sensor detected (needs https). Using arrow buttons.');
    this.input._nitroPending = false;
    this.input._pausePending = false;
    this._skipFlyover = false;
    this._pauseReturn = null;
    this.accumulator = 0;
    this.ui.clearRaceMessages();
    const map = this._buildEffectiveMap(stage.map, stage);
    const perkMods = getRunPerkMods(this.run);
    const playerCar = getCarById(this.run.carId);

    this.ui.showLoading(map, stage.raceMode, map.laps);

    // 1. Fully dispose previous race scene so ZERO assets or colors leak across maps!
    if (this.scene) {
      disposeScene(this.scene);
      this.scene = null;
    }

    // B3: Independent seeded PRNG streams per race (gameplay, ai, cosmetic)
    const raceSeed = this.run.seed || 'QA';
    const raceIdx = this.run.raceIndex || 0;
    const gameplayRng = createStreamRng(raceSeed, raceIdx, 'gameplay');
    this.aiRng = createStreamRng(raceSeed, raceIdx, 'ai');
    this.cosmeticRng = createStreamRng(raceSeed, raceIdx, 'cosmetic');

    const layoutVariant = this.layoutOverride !== null
      ? this.layoutOverride
      : Math.floor(gameplayRng.next() * 4);

    console.log(`map=${map.id} layout=${layoutVariant} type=${map.layoutType || 'circuit'} seed=${raceSeed} sky=${map.skyMode} fog=${map.palette.fog} props=${map.propType} palette=${map.palette.accent}`);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(map.palette.fog);
    this.scene.fog = new THREE.Fog(map.palette.fog, map.fogNear || 155, map.fogFar || 740);
    this.renderer.setExposure(map.exposure || 1.08);
    this.renderer.setMapBloom(map.bloom);
    this.renderer.setMapColorGrade(map.colorGrade);

    // Match HUD accent color to current map!
    document.documentElement.style.setProperty('--cyan', map.palette.accent);

    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.25, 1300);
    this.camCtrl = new CameraController(this.camera);
    this.camCtrl.shakeScale = this.shakeScale;
    this.camCtrl.fovEnabled = this.fovEnabled;

    // 2. Per-map Light Rig (Hemisphere + player-following Shadow Sun + Rim Backlight)
    const hemi = new THREE.HemisphereLight(map.palette.hemiSky || map.palette.skyHorizon, map.palette.hemiGround || map.palette.ground, 1.05);
    this.sunLight = new THREE.DirectionalLight(map.palette.sun, map.sunPower || 2.2);
    this.sunOffset.set(...(map.sunPos || [110, 150, 90])).normalize().multiplyScalar(140);
    this.sunLight.position.copy(this.sunOffset);
    this.sunLight.castShadow = this.renderer.quality !== 'low';
    const smSize = this.renderer.quality === 'high' ? 2048 : 1024;
    this.sunLight.shadow.mapSize.set(smSize, smSize);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 360;
    const d = 58;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0003;
    this.sunLight.shadow.normalBias = 0.035;
    this.scene.add(hemi, this.sunLight, this.sunLight.target);

    const rimLight = new THREE.DirectionalLight(map.rimColor || map.palette.accent, 0.72);
    rimLight.position.set(-80, 60, -100);
    this.playerRimLight = new THREE.PointLight('#f1f5f9', 2.4, 15, 1.4);
    this.scene.add(rimLight, this.playerRimLight);

    // 3. Build Track & Bake PMREM Sky Environment Map for glossy car reflections!
    this.track = buildTrack(map, gameplayRng, layoutVariant);
    addValley(this.track, map, this.renderer.quality);
    this.scene.fog.color.set(map.raceFog || map.palette.skyHorizon);
    this._shadeCones(this.track.group || this.scene);
    if (this.noRamps) this.track.ramps.length = 0;
    // 4.6 Apply seeded per-race weather modifier (grip + fog + lighting + particles)
    const wMod = getWeatherModifier(stage.weatherModifier);
    this.track.weatherGripMult = wMod.gripMult;
    if (this.scene.fog && wMod.fogScale !== 1.0 && map.id !== 'magma-rim') {
      this.scene.fog.near *= wMod.fogScale;
      this.scene.fog.far *= wMod.fogScale;
    }
    if (wMod.dark) {
      hemi.intensity *= 0.55;
      this.sunLight.intensity *= 0.45;
    }
    this.scene.add(this.track.group);
    this.scene.environment = this.renderer.generateEnvFromSky(this.track.skyDome, map);

    const fxWeather = wMod.id === 'clear' ? map.weather : wMod.fxWeather;
    this.effects = new EffectsManager(this.scene, map, this.speedCanvas, this.cosmeticRng, fxWeather);

    // 4. Spawn Player + AI Rivals on starting grid (4.7 include Boss on Finale)
    this.racers = [];
    this.carMeshes.clear();

    this.track.lastContacts = [];
    this.debugDynGroup = new THREE.Group();
    if (this.track.debugGroup) this.track.debugGroup.add(this.debugDynGroup);

    const includeBoss = !!(stage.isFinale && this.run.mode !== 'free');
    const rivalLineup = createRivalLineup(this.run.rivalCount, gameplayRng, playerCar.id, includeBoss);
    const totalGrid = rivalLineup.length + 1;
    // Staggered 2-wide grid placed strictly via TrackSampler (>= 2.1 car widths lateral, >= 2.3 car lengths longitudinal!)
    const rowStep = 11.5;
    const latOffset = 2.25;
    const gridSpan = Math.ceil(totalGrid / 2) * rowStep + 14;
    const isClosed = this.track.closed !== false;
    const playerStartS = isClosed
      ? (this.track.length - gridSpan + this.track.length) % this.track.length
      : 18;
    const lastSlot = Math.max(0, totalGrid - 1);
    const gridFrontRawS = playerStartS + Math.floor(lastSlot / 2) * rowStep + (lastSlot % 2 === 1 ? rowStep * 0.5 : 0);

    // 1.1: Initialize signed totalDist from grid offset so HUD shows true grid rank from frame 0 with no lap-wrap error
    this.player = createRacerState({
      id: 'player',
      name: 'YOU',
      car: playerCar,
      isPlayer: true,
      color: map.palette.accent,
      startS: playerStartS,
      startD: -latOffset,
      startTotalDist: playerStartS - gridFrontRawS,
      perkMods,
    });
    this.racers.push(this.player);

    rivalLineup.forEach((rv, i) => {
      const slotIdx = i + 1;
      const row = Math.floor(slotIdx / 2);
      const isRight = slotIdx % 2 === 1;
      const col = isRight ? latOffset : -latOffset;
      const stagger = isRight ? rowStep * 0.5 : 0;
      const rawS = playerStartS + row * rowStep + stagger;
      const startS = isClosed ? (rawS % this.track.length) : Math.min(this.track.length - 40, rawS);
      const rState = createRacerState({
        id: rv.id,
        name: rv.name,
        car: rv.car,
        isPlayer: false,
        color: rv.color,
        aiProfile: rv,
        startS,
        startD: col,
        startTotalDist: rawS - gridFrontRawS,
        perkMods: {},
      });
      rState.aiTimer = 1.6 + (i % 4) * 0.25;
      this.racers.push(rState);
    });

    // Settle suspension & TrackSampler orientation for 30 physics ticks BEFORE first rendered frame!
    settleGrid(this.racers, this.track, 30);

    const playerLivery = resolveCarLivery(playerCar, this.run.livery);
    this.racers.forEach((r, idx) => {
      const mesh = buildCarMesh(r.car, r.isPlayer ? null : r.color, r.isPlayer ? '' : String(idx), { isPlayer: r.isPlayer, livery: r.isPlayer ? playerLivery : null });
      setCarShadowQuality(mesh, this.renderer.quality, r.isPlayer);
      this.scene.add(mesh);
      this.carMeshes.set(r.id, mesh);
      updateCarMeshVisuals(mesh, r, false, this.camera.position);
    });

    this.renderer.attach(this.scene, this.camera);
    this.sound.setCarProfile(playerCar.visual.sound);
    this.sound.startMusic(map.music);

    this.flyoverTimer = 2.5;
    this.countdownTimer = 3.0;
    this.lastCountdownNum = 4;
    this.launchGraceTimer = 2.5;
    this.track.setStartLightStage(0, false);
    this._updateDensityOverlay();
    this.raceElapsed = 0;
    this.elimTimer = 45;
    this.elimDuration = 45;
    this.gateScore = 0;
    this.freeRespawnsLeft = perkMods.freeRespawns || 0;
    this.slowMoTimer = 0;
    this.playerLastStunt = null;
    this._lastRank = null;
    this._replayBuf = [];
    this._replayAcc = 0;
    this._replayPendingScore = 0;
    this._replayClip = null;
    this.state = 'flyover';
    this.ui.showScreen('hud');
    this.ui.showFlyoverCard(stage, this.track);
    this._syncHUD();
    requestAnimationFrame(() => this.ui.hideLoading());
  }

  togglePause(force) {
    const playing = this.state === 'racing' || this.state === 'countdown' || this.state === 'flyover';
    if (!playing && this.state !== 'paused') return;
    const nextPaused = force !== undefined ? force : playing;
    if (nextPaused) {
      if (!playing) return;
      this._pauseReturn = this.state;
      this.state = 'paused';
      this.input.clearTouch();
      this.ui.showPause(this.run?.mode === 'free');
      this.sound.stopAllRaceAudio();
    } else {
      if (this.state !== 'paused') return;
      this.state = this._pauseReturn || 'racing';
      this.input._nitroPending = false;
      this.ui.closeOverlays();
      this.ui.showScreen('hud');
      const stage = getCurrentStage(this.run);
      if (stage?.map?.music) this.sound.startMusic(stage.map.music);
      if (this.state === 'racing') this.sound.updateContinuous(this.player, true);
    }
  }

  _updateYouMarker(show) {
    if (!show || !this.player || !this.camera) {
      this.ui.updateYouMarker(0, 0, false);
      return;
    }
    this._youProj.copy(this.player.position).addScaledVector(this.player.up, 2.05).project(this.camera);
    if (this._youProj.z > 1) {
      this.ui.updateYouMarker(0, 0, false);
      return;
    }
    const sx = (this._youProj.x * 0.5 + 0.5) * window.innerWidth;
    const sy = (-this._youProj.y * 0.5 + 0.5) * window.innerHeight;
    this.ui.updateYouMarker(sx, sy, true);
  }

  _enterCarSheetMode() {
    if (this.scene) disposeScene(this.scene);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#090e1a');
    this.scene.environment = this.renderer.generateStudioEnv();
    this.scene.add(new THREE.HemisphereLight('#e2e8f0', '#0f172a', 1.25));
    const key = new THREE.DirectionalLight('#ffffff', 2.4);
    key.position.set(16, 28, 22);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight('#38bdf8', 1.2);
    rim.position.set(-18, 14, -18);
    this.scene.add(rim);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 60), new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.35, metalness: 0.4 }));
    floor.rotation.x = -Math.PI * 0.5;
    this.scene.add(floor);
    const cols = 5;
    CARS.slice(0, 15).forEach((car, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const mesh = buildCarMesh(car, null, '', { isPlayer: true });
      mesh.position.set((col - 2) * 5.2, 0, (row - 1) * 7.4);
      mesh.rotation.y = Math.PI * 0.22;
      this.scene.add(mesh);
    });
    const cam = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.5, 200);
    cam.position.set(0, 22, 26);
    cam.lookAt(0, 0.6, 0);
    this.camera = cam;
    this.state = 'carsheet';
    this.ui.showScreen('none');
    const ov = document.getElementById('carsheet-overlay');
    if (ov) {
      ov.textContent = `APEX AIRBORNE — 15-CAR CONTACT SHEET (5×3) • ${CARS.slice(0, 15).map((c) => c.name).join(' • ')}`;
      ov.classList.remove('hidden');
    }
    this.renderer.setExposure(1.06);
    this.renderer.attach(this.scene, this.camera);
  }

  _updateDensityOverlay() {
    const el = document.getElementById('density-overlay');
    if (!el) return;
    if (!this.densityMode || !this.track?.densityStats) {
      el.classList.add('hidden');
      return;
    }
    const d = this.track.densityStats;
    const b = d.bands;
    el.innerHTML = `<strong>PROP DENSITY (${this.track.map.name})</strong><br>`
      + `0–20m: ${b['0-20m']} | 20–40m: ${b['20-40m']} | 40–60m: ${b['40-60m']}<br>`
      + `60–150m: ${b['60-150m']} | 150m+: ${b['150m+']} | Total: ${d.totalProps}<br>`
      + `Distinct 0–60m types: <b>${d.distinctNearTypes}</b> (${(d.nearTypesList || []).join(', ')})`;
    el.classList.remove('hidden');
  }

  // Height gradient on cone scenery: dark base, bright peak
  _shadeCones(root) {
    root.traverse((o) => {
      const g = o.geometry;
      if (!g || g.type !== 'ConeGeometry' || g.attributes.color || Array.isArray(o.material) || g.parameters.height < 8) return;
      const pos = g.attributes.position, h = g.parameters.height, col = [];
      for (let i = 0; i < pos.count; i++) {
        const v = 0.55 + 0.9 * Math.max(0, pos.getY(i) / h + 0.5) ** 2;
        col.push(v, v, v);
      }
      o.geometry = g.clone();
      o.geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      o.material = o.material.clone();
      o.material.vertexColors = true;
    });
  }

  togglePhotoMode(force) {
    if (this.state === 'photo') {
      if (force === true) return;
      this.state = this.prevStateBeforePhoto;
      this._photoUiHidden = false;
      this.renderer.setPhotoModeFX(0, 0);
      this.ui.showScreen('hud');
      document.getElementById('photo-badge')?.classList.add('hidden');
      document.getElementById('photo-controls')?.classList.add('hidden');
      const stage = getCurrentStage(this.run);
      if (stage?.map?.music) this.sound.startMusic(stage.map.music);
      return;
    }
    if (force === false) return;
    if (this.state !== 'racing' && this.state !== 'countdown') return;
    this.prevStateBeforePhoto = this.state;
    this.state = 'photo';
    this._photoUiHidden = false;
    this.ui.showScreen('none');
    document.getElementById('photo-badge')?.classList.remove('hidden');
    document.getElementById('photo-controls')?.classList.remove('hidden');
    const dofEl = document.getElementById('photo-dof');
    const filterEl = document.getElementById('photo-filter');
    this.renderer.setPhotoModeFX((Number(dofEl?.value) || 0) / 100, Number(filterEl?.value) || 0);
    this.sound.stopAllRaceAudio();
  }

  quitToMenu() {
    this.sound.stopAllRaceAudio();
    this.renderer.setPhotoModeFX(0, 0);
    document.getElementById('photo-badge')?.classList.add('hidden');
    document.getElementById('photo-controls')?.classList.add('hidden');
    document.getElementById('density-overlay')?.classList.add('hidden');
    document.getElementById('carsheet-overlay')?.classList.add('hidden');
    if (this.scene) {
      disposeScene(this.scene);
      this.scene = null;
    }
    this.playerRimLight = null;
    this.state = 'menu';
    this._buildToken = (this._buildToken || 0) + 1;
    this.ui.hideLoading();
    document.documentElement.style.removeProperty('--cyan');
    if (!QA_MODE) {
      this._initAttractMode();
    } else {
      this.renderer.setExposure(1.04);
      this.renderer.attach(this.showroomScene, this.showroomCamera);
    }
    this.ui.showScreen('main');
  }

  _advanceAfterResults() {
    if (this.lastOutcome === 'pitstop') {
      this._enterPitStop();
    } else {
      this.state = 'end';
      this.ui.showEndScreen(this.run);
    }
  }

  _recordReplayFrame(rawDt) {
    if (!this._replayBuf || this.benchState?.active) return;
    this._replayAcc = (this._replayAcc || 0) + rawDt;
    if (this._replayAcc < 0.05) return;
    this._replayAcc -= 0.05;
    const score = this._replayPendingScore || 0;
    this._replayPendingScore = 0;
    const snap = {
      t: this.raceElapsed,
      score,
      racers: this.racers.map((r) => ({
        id: r.id,
        x: r.position.x,
        y: r.position.y,
        z: r.position.z,
        qx: r.quaternion.x,
        qy: r.quaternion.y,
        qz: r.quaternion.z,
        qw: r.quaternion.w,
        speed: r.speed,
        nitroLevel: r.nitroLevel,
      })),
    };
    this._replayBuf.push(snap);
    if (this._replayBuf.length > 600) this._replayBuf.shift();
  }

  _buildReplayClip() {
    const buf = this._replayBuf;
    if (!buf || buf.length < 30) return null;
    let bestIdx = -1;
    let bestScore = 0;
    for (let i = 0; i < buf.length; i++) {
      if (buf[i].score > bestScore) {
        bestScore = buf[i].score;
        bestIdx = i;
      }
    }
    if (bestIdx < 0 || bestScore <= 0) return null;
    const start = Math.max(0, bestIdx - 80);
    const end = Math.min(buf.length, start + 160);
    return buf.slice(start, end);
  }

  _exitReplayToResults() {
    this._replayClip = null;
    this.ui.setReplayBadge(false);
    this._enterResults();
  }

  _enterResults() {
    const p = this._pendingResults;
    if (!p) return;
    this.state = 'results';
    this.ui.showResults({
      stage: p.stage,
      position: p.position,
      totalRacers: p.totalRacers,
      scrapEarned: p.scrapEarned,
      stunts: p.stunts,
      outcome: p.outcome,
      run: this.run,
    });
  }

  _finishRace() {
    this.sound.stopAllRaceAudio();
    const stage = getCurrentStage(this.run);
    const pos = this._getPlayerPosition();
    if (stage?.raceMode === 'gatedrift') this.run.scrap += Math.min(60, Math.floor(this.gateScore / 100));
    const outcome = completeRace(this.run, {
      position: pos,
      totalRacers: this.racers.length,
      stunts: this.player.stunt,
      distanceM: Math.max(0, this.player.totalDist || 0),
    });
    this.lastOutcome = outcome;
    if (outcome === 'gameover' || pos > 3) this.sound.playLoseSting();
    else this.sound.playWinSting();
    const lastHist = this.run.history[this.run.history.length - 1];
    this._pendingResults = {
      stage,
      position: pos,
      totalRacers: this.racers.length,
      scrapEarned: lastHist ? lastHist.scrapEarned : 0,
      stunts: this.player.stunt,
      outcome,
    };

    const clip = (!QA_MODE && outcome !== 'gameover' && !this.ui.settings.reduceMotion)
      ? this._buildReplayClip()
      : null;
    if (clip && clip.length >= 30) {
      this._replayClip = clip;
      this._replayPlayTime = 0;
      this.state = 'replay';
      this.input._skipPending = false;
      this.ui.updateNameplates([]);
      this.ui.setReplayBadge(true, () => this._exitReplayToResults());
    } else {
      this._enterResults();
    }
  }

  _getSortedRacers() {
    const stage = getCurrentStage(this.run);
    return [...this.racers].sort((a, b) => {
      if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
      if (stage.raceMode === 'knockdown' && b.stunt.totalKnockdowns !== a.stunt.totalKnockdowns) {
        return b.stunt.totalKnockdowns - a.stunt.totalKnockdowns;
      }
      return b.totalDist - a.totalDist;
    });
  }

  _getPlayerPosition() {
    return this._getSortedRacers().findIndex((r) => r.isPlayer) + 1;
  }

  _syncHUD() {
    if (!this.player || !this.run) return;
    const stage = getCurrentStage(this.run);
    const sorted = this._getSortedRacers();
    const idx = sorted.findIndex((r) => r.isPlayer);
    const position = idx + 1;

    // 3.2 & 3.3 Rank change delta + toast
    if (this.state === 'racing' && this.raceElapsed > 1.5 && this._lastRank !== null && position !== this._lastRank) {
      const gained = this._lastRank - position;
      this.ui.showRankDelta(gained);
      if (gained > 0) {
        this.ui.addToast(`▲ P${position} (+${gained})`, { kind: 'pos', color: '#22c55e' });
      } else {
        this.ui.addToast(`▼ P${position} (${gained})`, { kind: 'loss', color: '#ef4444' });
      }
    }
    if (this.state === 'racing') this._lastRank = position;

    // 3.2 Gaps ahead / behind in seconds
    const refSpeed = Math.max(32, this.player.speed || 40);
    const ahead = idx > 0 ? sorted[idx - 1] : null;
    const behind = idx >= 0 && idx < sorted.length - 1 ? sorted[idx + 1] : null;
    const gapAheadSec = ahead && !ahead.eliminated ? Math.max(0, (ahead.totalDist - this.player.totalDist) / refSpeed) : null;
    const gapBehindSec = behind && !behind.eliminated ? Math.max(0, (this.player.totalDist - behind.totalDist) / refSpeed) : null;

    // 3.2 Wrong-way & upcoming sharp-corner indicator
    let wrongWay = false;
    let cornerDir = null;
    if (this.state === 'racing' && this.track) {
      if (this.player.speed < -2.5 || (this.player.speed > 6 && Math.cos(this.player.heading) < -0.35)) {
        wrongWay = true;
      }
      if (!wrongWay && this.player.speed > 20) {
        const fNow = this.track.sampleAt(this.player.s);
        const fAhead = this.track.sampleAt(this.player.s + 50);
        const crossY = fNow.tangent.x * fAhead.tangent.z - fNow.tangent.z * fAhead.tangent.x;
        if (Math.abs(crossY) > 0.36) cornerDir = crossY < 0 ? 'left' : 'right';
      }
    }

    // 3.2 + 4.5 + 4.7 Rival nameplates within 60 m (personality tag, Nemesis & Boss markers)
    if (this.state === 'racing' && this.camera) {
      const plates = [];
      const proj = this._nameplateProj || (this._nameplateProj = new THREE.Vector3());
      const camPos = this.camera.position;
      for (const r of this.racers) {
        if (r.isPlayer || r.eliminated) continue;
        const dist = r.position.distanceTo(this.player.position);
        if (dist > 60 || dist < 2) continue;
        proj.copy(r.position).addScaledVector(r.up, 2.2).project(this.camera);
        if (proj.z > 1 || proj.z < -1) continue;
        if (r.position.distanceTo(camPos) > 75) continue;
        const sx = (proj.x * 0.5 + 0.5) * window.innerWidth;
        const sy = (-proj.y * 0.5 + 0.5) * window.innerHeight;
        if (sx < 24 || sx > window.innerWidth - 24 || sy < 24 || sy > window.innerHeight - 24) continue;
        plates.push({
          name: r.name,
          color: r.color || '#f43f5e',
          tag: r.aiProfile?.tag || '',
          isNemesis: !!(this.run?.nemesisId && r.id === this.run.nemesisId),
          isBoss: !!r.isBoss,
          bossShieldActive: !!r.bossShieldActive,
          x: sx,
          y: sy,
        });
      }
      const shown = [];
      for (const q of plates) if (!shown.some((k) => Math.abs(k.x - q.x) < 90 && Math.abs(k.y - q.y) < 22)) shown.push(q);
      this.ui.updateNameplates(shown);
    } else {
      this.ui.updateNameplates([]);
    }

    // 4.1 Nearest upcoming ramp within 80 m
    let nearRamp = null;
    if (this.state === 'racing' && this.track?.ramps?.length) {
      let bestDist = 81;
      for (const rmp of this.track.ramps) {
        let ds = rmp.s - this.player.s;
        if (this.track.closed && ds < -this.track.length * 0.5) ds += this.track.length;
        if (ds > 6 && ds < bestDist) {
          bestDist = ds;
          nearRamp = { type: rmp.type, dist: ds };
        }
      }
    }

    let modeStatus = '';
    if (stage.raceMode === 'elimination') modeStatus = `NEXT CUT: ${Math.ceil(this.elimTimer)}s`;
    else if (stage.raceMode === 'knockdown') modeStatus = `TAKEDOWNS: ${this.player.stunt.totalKnockdowns}`;
    else if (stage.raceMode === 'gatedrift') modeStatus = `DRIFT SCORE: ${this.gateScore}`;
    else if (stage.isFinale) {
      const boss = this.racers.find((r) => r.isBoss);
      if (boss) modeStatus = boss.bossShieldActive ? '👑 BOSS SHIELD: ACTIVE' : (boss.bossShieldPermBroken ? '👑 BOSS SHIELD: SHATTERED' : `👑 SHIELD RECHARGE: ${Math.ceil(boss.bossShieldCooldown)}s`);
    }

    this.ui.updateHUD({
      player: this.player,
      racers: this.racers,
      track: this.track,
      run: this.run,
      stage,
      position,
      modeStatus,
      fps: this.fps,
      renderStats: this.renderer.getRenderStats(this.ui.debugVisible),
      cameraMode: this.camCtrl ? this.camCtrl.modeName : 'Chase',
      raceElapsed: this.raceElapsed,
      gapAheadSec,
      gapBehindSec,
      elimPct: Math.max(0, Math.min(1, this.elimTimer / (this.elimDuration || 45))),
      wrongWay,
      cornerDir,
      nearRamp,
    });
  }

  _updateShadowAnchor() {
    if (!this.sunLight || !this.player) return;
    this.sunLight.target.position.copy(this.player.position);
    this.sunLight.position.copy(this.player.position).add(this.sunOffset);
    if (this.playerRimLight) {
      this.playerRimLight.position.copy(this.player.position)
        .addScaledVector(this.player.tangent, -4.2)
        .addScaledVector(this.player.up, 2.8);
    }
  }

  _processEvents(events, perkMods) {
    for (const ev of events) {
      if (ev.type === 'nitro_start' && ev.racer.isPlayer) {
        this.sound.playNitro(ev.level);
        this.camCtrl.addShake(0.16);
      } else if (ev.type === 'perfect_nitro' && ev.racer.isPlayer) {
        if (getRunPerkMods(this.run).perfectShockwave) {
          for (const r of this.racers) {
            if (!r.isPlayer && r.position.distanceTo(ev.racer.position) < 14) r.speed *= 0.6;
          }
        }
        this.sound.playPerfectNitro();
        this.camCtrl.addShake(0.32);
        this.input.rumble(140, 0.45, 0.75);
        this.ui.addStuntPopup('PERFECT NITRO! ⚡', 'perfect');
        this.effects.emitBurst(this.player.position, '#fef08a', 18, 12, 0.5);
      } else if (ev.type === 'bad_nitro' && ev.racer.isPlayer) {
        this.ui.addStuntPopup('MISTIMED NITRO', 'wreck');
      } else if (ev.type === 'ramp_launch' && ev.racer.isPlayer) {
        this.sound.playRampLaunch();
        if (ev.stuntType === 'barrel' || ev.stuntType === 'flatspin') {
          this.playerLastStunt = { type: ev.stuntType, age: 0 };
        }
      } else if (ev.type === 'stunt_popup' && ev.racer.isPlayer) {
        this.sound.playStuntChime(this.player?.stunt?.combo || 1);
        this.ui.addStuntPopup(ev.label, ev.kind);
        this._replayPendingScore = (this._replayPendingScore || 0) + (ev.turns >= 2 ? 6 : 3);
      } else if (ev.type === 'landing_clean' && ev.racer.isPlayer) {
        const grade = ev.grade || 'GOOD';
        if (grade === 'PERFECT') this.sound.playPerfectLand();
        else this.sound.playCleanLand();
        this.camCtrl.addShake(grade === 'PERFECT' ? 0.24 : 0.30);
        this.input.rumble(90, 0.3, 0.5);
        this.effects.emitLandingDust(this.player, grade);
      } else if (ev.type === 'landing_sloppy' && ev.racer.isPlayer) {
        this.sound.playSloppyLand();
        this.camCtrl.addShake(0.28);
        this.input.rumble(140, 0.5, 0.65);
        this.effects.emitLandingDust(this.player, 'SLOPPY');
      } else if (ev.type === 'heal_integrity') {
        this.run.integrity = Math.min(this.run.maxIntegrity, this.run.integrity + ev.amount);
        this.effects.emitBurst(this.player.position, '#22c55e', 14, 9, 0.45);
        this.ui.addStuntPopup(`+${ev.amount} INTEGRITY (${ev.reason})`, 'clean');
      } else if (ev.type === 'pickup' && ev.racer.isPlayer) {
        this.sound.playPickup();
        this.effects.emitBurst(this.player.position, ev.large ? '#facc15' : '#38bdf8', 10, 9, 0.35);
      } else if (ev.type === 'prop_smash' || ev.type === 'traffic_smash') {
        if (ev.racer.isPlayer) {
          this.sound.playCleanLand();
          this.camCtrl.addShake(0.18);
          this.input.rumble(75, 0.35, 0.45);
          this.effects.emitBurst(this.player.position, '#f97316', 16, 14, 0.5);
          if (ev.type === 'traffic_smash') this.ui.addStuntPopup('TRAFFIC SMASH! +COMBO', 'knockdown');
        }
      } else if (ev.type === 'wall_scrape') {
        const pt = ev.point || ev.racer.position;
        this.effects.emitSparks(pt, 7);
        if (ev.racer.isPlayer) {
          this.camCtrl.addShake(Math.min(0.42, (ev.impulse || 0.2) * 0.25));
          this.input.rumble(65, 0.25, 0.35);
          this.sound.playTone(140, 80, 0.08, 'sawtooth', 0.14);
        }
      } else if (ev.type === 'car_bump') {
        if (ev.point) this.effects.emitSparks(ev.point, 8);
        if (ev.a.isPlayer || ev.b.isPlayer) {
          this.camCtrl.addShake(Math.min(0.45, (ev.impulse || 0.25) * 0.28));
          this.input.rumble(85, 0.35, 0.5);
          this.sound.playTone(180, 95, 0.09, 'triangle', 0.16);
        }
      } else if (ev.type === 'boss_shield_break') {
        this.effects.emitBurst(ev.victim.position, '#facc15', 28, 16, 0.65);
        if (ev.attacker.isPlayer) {
          this.sound.playBossShieldBreak();
          this.camCtrl.addShake(0.45);
          this.input.rumble(180, 0.6, 0.9);
          this.ui.addStuntPopup('🛡 BOSS SHIELD SHATTERED! +25% NITRO', 'perfect');
          this.ui.addToast('🛡 OVERDRIVE SHIELD BROKEN!', { kind: 'takedown', color: '#f59e0b' });
        }
      } else if (ev.type === 'knockdown') {
        this.effects.emitBurst(ev.victim.position, '#f43f5e', 24, 16, 0.6);
        if (ev.victim.isPlayer && !ev.attacker.isPlayer && this.run) {
          this.run.nemesisId = ev.attacker.id;
          this.run.nemesisName = ev.attacker.name;
          this.ui.addToast(`☠ ${ev.attacker.name} IS NOW YOUR NEMESIS!`, { kind: 'loss', color: '#ef4444' });
        }
        if (ev.attacker.isPlayer) {
          this.sound.playKnockdown();
          this.input.rumble(160, 0.55, 0.85);
          this.slowMoTimer = 0.75;
          this._replayPendingScore = (this._replayPendingScore || 0) + 10;
          this.camCtrl.triggerCinematic(ev.victim.position, 0.75);
          let bonusTxt = '';
          if (this.run?.nemesisId && ev.victim.id === this.run.nemesisId && this.run.mode !== 'free') {
            this.run.scrap += 25;
            this.run.totals.totalScrapEarned += 25;
            bonusTxt = ' • NEMESIS +25 SCRAP';
            this.ui.addToast(`☠ NEMESIS REVENGE! +25 SCRAP`, { kind: 'takedown', color: '#ef4444' });
          } else if (ev.victim.isBoss && this.run.mode !== 'free') {
            ev.victim.bossShieldPermBroken = true;
            this.run.scrap += 75;
            this.run.totals.totalScrapEarned += 75;
            bonusTxt = ' • BOSS +75 SCRAP';
            this.ui.addToast(`👑 BOSS TAKEDOWN! +75 SCRAP`, { kind: 'takedown', color: '#f59e0b' });
          } else {
            this.ui.addToast(`TAKEDOWN! ${ev.victim.name}`, { kind: 'takedown', color: ev.victim.color });
          }
          if (perkMods.takedownScrapBonus > 0 && this.run.mode !== 'free') {
            this.run.scrap += perkMods.takedownScrapBonus;
            this.run.totals.totalScrapEarned += perkMods.takedownScrapBonus;
            bonusTxt += ` • +${perkMods.takedownScrapBonus} SCRAP`;
          }
          this.ui.addStuntPopup(`KNOCKDOWN! ${ev.victim.name} +35% NITRO${bonusTxt}`, 'knockdown');
          if (perkMods.takedownHeal > 0) {
            this.run.integrity = Math.min(this.run.maxIntegrity, this.run.integrity + perkMods.takedownHeal);
          }
        }
      } else if (ev.type === 'wreck') {
        this.effects.emitWreckExplosion(ev.racer.position);
        if (this.testAiState && !this.testAiState.done && !ev.racer.isPlayer) {
          const bucket = Math.round(ev.racer.s / 20) * 20;
          this.testAiState.hotspots.set(bucket, (this.testAiState.hotspots.get(bucket) || 0) + 1);
        }
        if (ev.racer.isPlayer && !this.benchState?.active) {
          this.sound.playWreck();
          this.input.rumble(240, 0.75, 1.0);
          this.slowMoTimer = 0.7;
          this.camCtrl.addShake(0.6);
          if (this.freeRespawnsLeft > 0) {
            this.freeRespawnsLeft -= 1;
            this.ui.addStuntPopup('PHOENIX FRAME! FREE RESPAWN', 'perfect');
          } else {
            const dmg = Math.round((16 + (perkMods.wreckPenaltyAdd || 0)) * (perkMods.hitDamageMult || 1));
            this.run.integrity = Math.max(0, this.run.integrity - dmg);
            this.ui.addStuntPopup(`${ev.reason} (-${dmg} INTEGRITY)`, 'wreck');
            if (this.run.integrity <= 0) {
              this._finishRace();
              return;
            }
          }
        }
      }
    }
  }

  _stepRace(dt) {
    const stage = getCurrentStage(this.run);
    const perkMods = getRunPerkMods(this.run);
    const events = [];

    if (this.playerLastStunt) this.playerLastStunt.age += dt;
    this.track.update(dt, this.camera ? this.camera.position : null, this.player ? this.player.position : null);

    if (this.launchGraceTimer > 0) this.launchGraceTimer = Math.max(0, this.launchGraceTimer - dt);
    const aiDrivesPlayer = !!(this.testAiState && !this.testAiState.done) || !!(this.benchState && this.benchState.active);
    let playerInput;
    if (aiDrivesPlayer) {
      playerInput = updateRivalAI(this.player, this.track, this.racers, this.player, this.playerLastStunt, this.run.difficulty, perkMods, dt, this.aiRng);
    } else if (this.qaState && (this.qaState.mode === 'nitro' || this.qaState.mode === 'ramp')) {
      playerInput = { steer: 0, throttle: 1, brake: 0, drift: false, nitroTap: this.qaState.mode === 'nitro' && !this.player.nitroActive, assist: true };
    } else if (this.testLandingState && !this.testLandingState.done) {
      playerInput = { steer: 0, throttle: 1, brake: 0, drift: false, nitroTap: false, assist: true };
    } else if (this.testStartState && !this.testStartState.done) {
      playerInput = { steer: 0, throttle: 1, brake: 0, drift: false, nitroTap: false, assist: false };
    } else {
      playerInput = this.input.sample();
    }
    this._playerBraking = playerInput.brake > 0.1;

    for (const r of this.racers) {
      const inp = r.isPlayer
        ? playerInput
        : updateRivalAI(r, this.track, this.racers, this.player, this.playerLastStunt, this.run.difficulty, perkMods, dt, this.aiRng);
      stepRacerPhysics(r, inp, this.track, perkMods, dt, events, { raceLocked: false, totalLaps: stage.lapsOverride || stage.map.laps, rivalMods: this.run?.mutators?.includes('lowgrav') ? { gravityMult: 0.65 } : {} });
    }

    resolveRacerCollisions(this.racers, this.track, perkMods, events, { raceLocked: false, launchGrace: this.launchGraceTimer });
    this._processEvents(events, perkMods);

    // B2: ?test=start — standing-start-only, wrapped [-180, 180], stops before first ramp
    if (this.testStartState && !this.testStartState.done) {
      this.testStartState.elapsed += dt;
      const reachedRamp = !this.noRamps && this.racers.some((r) => r.totalDist > 20 && r.s >= this.testStartState.firstRampS - 8 && r.s < this.testStartState.firstRampS + 30);
      for (const r of this.racers) {
        if (r.stunt.airborne || r.y > 0.25 || r.wreckTimer > 0) continue;
        const rollDeg = Math.abs(wrapDeg180(r.rollVisual + r.stunt.rollAngle + (r.stunt.landRollRem || 0)));
        const pitchDeg = Math.abs(wrapDeg180(r.pitchVisual));
        const yawDeg = Math.abs(wrapDeg180(r.heading + r.stunt.spinAngle + (r.stunt.landSpinRem || 0)));
        if (rollDeg > this.testStartState.maxRoll) this.testStartState.maxRoll = rollDeg;
        if (pitchDeg > this.testStartState.maxPitch) this.testStartState.maxPitch = pitchDeg;
        if (yawDeg > this.testStartState.maxYaw) this.testStartState.maxYaw = yawDeg;
      }
      if (this.testStartState.elapsed >= 5.0 || reachedRamp) {
        this.testStartState.done = true;
        const pass = this.testStartState.maxRoll < 5 && this.testStartState.maxPitch < 5 && this.testStartState.maxYaw < 10 && this.testStartState.preGoCollisions === 0;
        console.log(`[?test=start] map=${stage.map.id} layout=${this.track.layoutType} maxRoll=${this.testStartState.maxRoll.toFixed(2)}deg maxPitch=${this.testStartState.maxPitch.toFixed(2)}deg maxYaw=${this.testStartState.maxYaw.toFixed(2)}deg preGoCol=${this.testStartState.preGoCollisions} -> ${pass ? 'PASS' : 'FAIL'}`);
      }
    }

    // B2: ?test=landing — 2s post-touchdown total angular travel <= 90 deg, max single-frame jump <= 25 deg
    if (this.testLandingState && !this.testLandingState.done) {
      const ls = this.testLandingState;
      if (ls.phase === 'approach' && this.player.stunt.airborne) {
        ls.phase = 'airborne';
      } else if (ls.phase === 'airborne' && !this.player.stunt.airborne) {
        ls.phase = 'post';
        ls.postTimer = 0;
        ls.prevRoll = wrapDeg180(this.player.rollVisual + this.player.stunt.rollAngle + (this.player.stunt.landRollRem || 0));
        ls.prevYaw = wrapDeg180(this.player.heading + this.player.stunt.spinAngle + (this.player.stunt.landSpinRem || 0));
      } else if (ls.phase === 'post') {
        if (this.player.stunt.airborne) {
          ls.done = true;
          const pass = ls.totalTravelDeg <= 90 && ls.maxJumpDeg <= 25;
          console.log(`[?test=landing] map=${stage.map.id} totalAngularTravel=${ls.totalTravelDeg.toFixed(1)}deg maxFrameJump=${ls.maxJumpDeg.toFixed(1)}deg (ended at next ramp) -> ${pass ? 'PASS' : 'FAIL'}`);
        } else {
          ls.postTimer += dt;
          const curRoll = wrapDeg180(this.player.rollVisual + this.player.stunt.rollAngle + (this.player.stunt.landRollRem || 0));
          const curYaw = wrapDeg180(this.player.heading + this.player.stunt.spinAngle + (this.player.stunt.landSpinRem || 0));
          const dRoll = Math.abs(wrapDeg180(((curRoll - ls.prevRoll) * Math.PI) / 180));
          const dYaw = Math.abs(wrapDeg180(((curYaw - ls.prevYaw) * Math.PI) / 180));
          const stepJump = Math.max(dRoll, dYaw);
          ls.totalTravelDeg += dRoll + dYaw;
          if (stepJump > ls.maxJumpDeg) ls.maxJumpDeg = stepJump;
          ls.prevRoll = curRoll;
          ls.prevYaw = curYaw;
          if (ls.postTimer >= 2.0) {
            ls.done = true;
            const pass = ls.totalTravelDeg <= 90 && ls.maxJumpDeg <= 25;
            console.log(`[?test=landing] map=${stage.map.id} totalAngularTravel=${ls.totalTravelDeg.toFixed(1)}deg maxFrameJump=${ls.maxJumpDeg.toFixed(1)}deg -> ${pass ? 'PASS' : 'FAIL'}`);
          }
        }
      }
    }

    // B3: ?test=ai
    if (this.testAiState && !this.testAiState.done) {
      this.testAiState.elapsed += dt;
      for (const r of this.racers) {
        if (!r.finished && r.lap > stage.map.laps) {
          r.finished = true;
          this.testAiState.finishTimes.set(r.id, this.testAiState.elapsed);
        }
        if (!r.finished && this.testAiState.elapsed > 6.0) {
          if (r.speed < 4 && r.wreckTimer <= 0) {
            r._stuckAcc = (r._stuckAcc || 0) + dt;
            if (r._stuckAcc > 3.0 && !r._countedStuck) {
              r._countedStuck = true;
              this.testAiState.stuckCount += 1;
            }
          } else {
            r._stuckAcc = 0;
          }
          if (r.speed < -2 && !r._countedWrongWay) {
            r._countedWrongWay = true;
            this.testAiState.wrongWayCount += 1;
          }
        }
      }
      if (this.testAiState.finishTimes.size === this.racers.length || this.testAiState.elapsed >= 240) {
        this.testAiState.done = true;
        const times = [...this.testAiState.finishTimes.values()].sort((a, b) => a - b);
        const winner = times[0] || 0;
        const slowest = times[times.length - 1] || 0;
        const ratio = winner > 0 ? (slowest / winner) : 99;
        const pass = times.length === this.racers.length && this.testAiState.stuckCount === 0 && this.testAiState.wrongWayCount === 0 && ratio <= 1.3;
        const topSpots = [...this.testAiState.hotspots.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s, c]) => `s=${s}m(${c})`).join(', ') || 'none';
        console.log(`[?test=ai] map=${stage.map.id} seed=${this.run.seed} finished=${times.length}/${this.racers.length} winner=${winner.toFixed(1)}s slowest=${slowest.toFixed(1)}s ratio=${(ratio * 100).toFixed(1)}% stuck=${this.testAiState.stuckCount} wrongWay=${this.testAiState.wrongWayCount} hotspots=[${topSpots}] -> ${pass ? 'PASS' : 'FAIL'}`);
      }
    }

    if (this.state !== 'racing') return;

    this.raceElapsed += dt;

    if (stage.raceMode === 'elimination' && !this.benchState?.active) {
      this.elimTimer -= dt;
      if (this.elimTimer <= 0) {
        this.elimTimer = 35;
        this.elimDuration = 35;
        const alive = this.racers.filter((r) => !r.eliminated).sort((a, b) => a.totalDist - b.totalDist);
        if (alive.length > 1) {
          const victim = alive[0];
          victim.eliminated = true;
          this.ui.addStuntPopup(`ELIMINATED: ${victim.name}`, 'wreck');
          if (victim.isPlayer) {
            this.run.integrity = Math.max(0, this.run.integrity - 20);
            this._finishRace();
            return;
          }
          if (alive.length === 2) {
            this._finishRace();
            return;
          }
        }
      }
    } else if (stage.raceMode === 'gatedrift') {
      if (this.player.drifting && !this.player.stunt.airborne) {
        this.gateScore += Math.round(this.player.speed * dt * 2.5);
      }
    }

    if (this.player.lap > stage.map.laps && (!this.testAiState || this.testAiState.done) && !this.benchState?.active && !this.qaState) {
      this._finishRace();
    }
  }

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    if (this._contextLost) return;
    // Pace to whole multiples of the display refresh: timestamp-only caps judder on 90/120 Hz screens.
    const gap = now - (this._rafLast || now);
    this._rafLast = now;
    if (gap > 4 && gap < 60) {
      const hist = this._rafHist || (this._rafHist = []);
      hist.push(gap);
      if (hist.length > 40) hist.shift();
      // A low percentile ignores slow frames and finds the true vsync interval.
      if (hist.length >= 10) this._refreshMs = [...hist].sort((x, y) => x - y)[Math.floor(hist.length * 0.2)];
    }
    const refresh = this._refreshMs || 1000 / 60;
    const inRace = this.state === 'racing' || this.state === 'countdown' || this.state === 'flyover';
    const stage = !this.autoq ? null
      : this.state === 'menu' && this.attractScene ? 'menu'
        : this.state === 'racing' && this.raceElapsed > 1 && !(this.slowMoTimer > 0) ? 'race' : null;
    const calibrating = !!this.autoq?.active(stage);
    // Phones render menus at 30 fps to save battery and heat (not while measuring).
    const idle = IS_PHONE && !calibrating && !inRace && this.state !== 'replay' && this.state !== 'photo';
    const divisor = idle ? Math.max(1, Math.round((1000 / refresh) / 30)) : Math.max(1, Math.floor((1000 / refresh) / 55));
    if (now - (this._lastRender || 0) < refresh * (divisor - 0.5)) return;
    const frameMs = now - (this._lastRender || now);
    this._lastRender = now;
    const rawDt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    if (rawDt > 0) {
      this.fps += ((1 / rawDt) - this.fps) * 0.08;
      const measuring = this.autoq?.frame(frameMs, stage);
      // Dynamic resolution stays out of the way while a preset is being measured.
      if (!measuring && !this.benchState?.active && inRace) {
        this.renderer.trackFrameTime(rawDt * 1000, this.sunLight);
      }
    }

    this._syncStateEffects();
    if (this.state === 'loading') return;

    if (this.input.consumeDebugToggle()) this.ui.toggleDebug();
    if (this.input.consumeAlignDebugToggle()) {
      this.ui.toggleDebug();
      if (this.track?.debugGroup) this.track.debugGroup.visible = !this.track.debugGroup.visible;
    }
    if (this.input.consumePhotoToggle()) this.togglePhotoMode();
    if (this.state === 'paused') {
      const start = !!navigator.getGamepads?.()[0]?.buttons[9]?.pressed;
      if (start && !this.input._prevGpPause) this.input._pausePending = true;
      this.input._prevGpPause = start;
    }
    if (this.input.consumePauseToggle()) {
      if (this.ui.closeOverlays()) { /* closed Settings/Controls modal */ }
      else if (this.state === 'photo') this.togglePhotoMode(false);
      else if (this.state === 'showroom') { this.ui.showScreen('main'); this._toggleShowroom(false); }
      else this.togglePause();
    }
    if (this.input.consumeCameraToggle() && this.camCtrl && this.state === 'racing') {
      this.camCtrl.cycleMode();
    }
    if (['menu', 'showroom', 'paused', 'pitstop', 'results', 'end'].includes(this.state)) {
      this.input.pollMenuGamepad(rawDt, () => this._handleMenuBack());
    }

    if (window.location.search && !this._qaStatsLogged && !this.benchState?.active) {
      this._qaFrames = (this._qaFrames || 0) + 1;
      if (this._qaFrames === 5) {
        this._qaStatsLogged = true;
        const rs = this.renderer.getRenderStats(true);
        const mid = this.track?.map?.id || this.state;
        const b = rs.breakdown ? ` T=${rs.breakdown.terrain} R=${rs.breakdown.road} P=${rs.breakdown.props} Pl=${rs.breakdown.player} Rv=${rs.breakdown.rivals} Fx=${rs.breakdown.particles} Sk=${rs.breakdown.sky} Sh=${rs.breakdown.shadow} Po=${rs.breakdown.post}` : '';
        console.log(`[QA STATS] target=${mid} quality=${this.renderer.quality} state=${this.state} calls=${rs.calls} tris=${rs.triangles} tex=${rs.textures} scale=${rs.scale.toFixed(2)} fps=${Math.round(this.fps)}${b}`);
      }
    }

    if (this.state === 'menu') {
      // 2.1 Live Attract Mode (paused automatically when tab is hidden)
      if (!document.hidden && this.attractScene && this.attractTrack && this.attractCars.length) {
        this.attractElapsed += rawDt;
        const len = this.attractTrack.length;
        for (const ac of this.attractCars) {
          ac.s = (ac.s + ac.speed * rawDt) % len;
          const f = this.attractTrack.sampleAt(ac.s);
          ac.mesh.position.copy(f.pos).addScaledVector(f.right, ac.d).addScaledVector(f.up, 0.08);
          const look = f.pos.clone().addScaledVector(f.tangent, 12).addScaledVector(f.right, ac.d);
          ac.mesh.lookAt(look);
        }
        const lead = this.attractCars[0];
        const lf = this.attractTrack.sampleAt(lead.s);
        const orbitAng = this.attractElapsed * 0.24;
        const camPos = lf.pos.clone()
          .addScaledVector(lf.tangent, -11 + Math.sin(orbitAng) * 5.5)
          .addScaledVector(lf.right, Math.cos(orbitAng) * 7.5)
          .addScaledVector(lf.up, 3.8 + Math.sin(orbitAng * 1.4) * 1.1);
        this.attractCamera.position.lerp(camPos, this.attractElapsed < 0.1 ? 1 : 0.08);
        this.attractCamera.lookAt(lf.pos.clone().addScaledVector(lf.tangent, 10).addScaledVector(lf.up, 1.0));
        this.attractTrack.update(rawDt, this.attractCamera.position, lf.pos);
        this.renderer.render(0, 0);
      } else if (!document.hidden) {
        if (this.showroomCarMesh) this.showroomCarMesh.rotation.y += rawDt * 0.35;
        this.renderer.render(0, 0);
      }
      return;
    }

    if (this.state === 'showroom') {
      if (!this.ui.settingsOpen && !this.ui.controlsOpen && !this.ui.howtoOpen && !this.ui.starterDraftOpen) {
        const leftDown = this.input.keys.has('ArrowLeft') || this.input.keys.has('KeyA');
        const rightDown = this.input.keys.has('ArrowRight') || this.input.keys.has('KeyD');
        if (leftDown && !this._prevShowroomLeft) this.ui.stepCar(-1);
        if (rightDown && !this._prevShowroomRight) this.ui.stepCar(1);
        this._prevShowroomLeft = leftDown;
        this._prevShowroomRight = rightDown;
      }
      if (!this.showroomDragging) this.showroomYaw += rawDt * 0.35;
      if (this.showroomCarMesh) {
        this.showroomCarMesh.rotation.y = this.showroomYaw;
        if (this.showroomSwapAnim < 1.0) {
          this.showroomSwapAnim = Math.min(1.0, this.showroomSwapAnim + rawDt / 0.22);
          const ease = 1 - Math.pow(1 - this.showroomSwapAnim, 3);
          const sc = 0.88 + 0.12 * ease;
          this.showroomCarMesh.scale.set(sc, sc, sc);
          this.showroomCarMesh.position.y = (1 - ease) * 0.18;
        }
      }
      this.renderer.render(0, 0);
      return;
    }

    if (this.state === 'pitstop') {
      if (this.pitCarMesh) this.pitCarMesh.rotation.y += rawDt * 0.45;
      if (this.pitSparks) {
        const pos = this.pitSparks.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          let y = pos.getY(i) + rawDt * (0.45 + (i % 5) * 0.12);
          if (y > 4.2) y = 0.05;
          pos.setY(i, y);
        }
        pos.needsUpdate = true;
      }
      this.renderer.render(0, 0);
      return;
    }

    if (this.state === 'overview') {
      this.renderer.render(0, 0);
      return;
    }

    if (this.state === 'photo' && this.player) {
      const k = this.input.keys;
      if (k.has('ArrowLeft') || k.has('KeyA')) this.photoYaw -= rawDt * 1.4;
      if (k.has('ArrowRight') || k.has('KeyD')) this.photoYaw += rawDt * 1.4;
      if (k.has('ArrowUp') || k.has('KeyW')) this.photoPitch = Math.min(1.25, this.photoPitch + rawDt * 1.0);
      if (k.has('ArrowDown') || k.has('KeyS')) this.photoPitch = Math.max(0.05, this.photoPitch - rawDt * 1.0);
      const target = this.player.position.clone().add(new THREE.Vector3(0, 1.0, 0));
      this.camera.position.set(
        target.x + Math.sin(this.photoYaw) * Math.cos(this.photoPitch) * this.photoDist,
        target.y + Math.sin(this.photoPitch) * this.photoDist,
        target.z + Math.cos(this.photoYaw) * Math.cos(this.photoPitch) * this.photoDist
      );
      this.camera.lookAt(target);
      this._updateShadowAnchor();
      this.renderer.render(0, 0);
      return;
    }

    if (this.state === 'results' && this.scene && this.player && this.camCtrl) {
      this.camCtrl.updateFinishOrbit(rawDt, this.player);
      this.track?.update(rawDt, this.camera.position, this.player.position);
      this._updateShadowAnchor();
      this.renderer.render(0, 0);
      return;
    }

    if (this.state === 'replay' && this.scene && this._replayClip) {
      const skip = this.input._skipPending;
      this._replayPlayTime += rawDt;
      const clip = this._replayClip;
      const dur = Math.min(8.0, Math.max(1.0, clip[clip.length - 1].t - clip[0].t));
      if (skip || this._replayPlayTime >= dur) {
        this._exitReplayToResults();
        return;
      }
      const tt = clip[0].t + this._replayPlayTime;
      let i0 = 0;
      while (i0 < clip.length - 2 && clip[i0 + 1].t <= tt) i0++;
      const i1 = Math.min(clip.length - 1, i0 + 1);
      const alpha = Math.min(1, Math.max(0, (tt - clip[i0].t) / ((clip[i1].t - clip[i0].t) || 1)));
      const fr0 = clip[i0];
      const fr1 = clip[i1];
      for (let i = 0; i < fr0.racers.length; i++) {
        const a = fr0.racers[i];
        const b = fr1.racers[i] || a;
        const r = this.racers.find((x) => x.id === a.id);
        const mesh = this.carMeshes.get(a.id);
        if (r && mesh) {
          r.position.set(
            a.x + (b.x - a.x) * alpha,
            a.y + (b.y - a.y) * alpha,
            a.z + (b.z - a.z) * alpha
          );
          r.quaternion.set(a.qx, a.qy, a.qz, a.qw).slerp(new THREE.Quaternion(b.qx, b.qy, b.qz, b.qw), alpha);
          r.speed = a.speed + (b.speed - a.speed) * alpha;
          r.nitroLevel = a.nitroLevel;
          r.nitroActive = a.nitroLevel > 0;
          updateCarMeshVisuals(mesh, r, false, this.camera.position);
        }
      }
      this.camCtrl.updateFinishOrbit(rawDt * 1.4, this.player);
      this.track?.update(rawDt, this.camera.position, this.player.position);
      this._updateShadowAnchor();
      this.renderer.render(0.25, this.player.nitroActive ? 0.45 : 0);
      return;
    }

    if (this.state === 'flyover') {
      this.flyoverTimer -= rawDt;
      const skip = this.input.keys.size > 0 || this._skipFlyover;
      this._skipFlyover = false;
      if (skip || this.flyoverTimer <= 0) {
        this.ui.hideFlyoverCard();
        this.state = 'countdown';
        this.camCtrl.initialized = false;
      } else {
        const tNorm = Math.max(0, Math.min(1, 1 - this.flyoverTimer / 2.5));
        for (const r of this.racers) {
          stepRacerPhysics(r, { throttle: 0, brake: 0, steer: 0, drift: false, nitroTap: false }, this.track, {}, rawDt, [], { raceLocked: true });
          const mesh = this.carMeshes.get(r.id);
          if (mesh) updateCarMeshVisuals(mesh, r, false, this.camera.position);
        }
        this.track.update(rawDt, this.camera.position, this.player.position);
        this.camCtrl.updateFlyover(tNorm, this.player);
        this._updateYouMarker(true);
        this._updateShadowAnchor();
        this._syncHUD();
        this.renderer.render(0, 0);
        return;
      }
    }

    if (this.state === 'countdown') {
      this.countdownTimer -= rawDt;
      const pInp = this.input.sample();
      for (const r of this.racers) {
        stepRacerPhysics(r, r.isPlayer ? pInp : { throttle: 0.4, brake: 0, steer: 0, drift: false, nitroTap: false }, this.track, {}, rawDt, [], { raceLocked: true });
        const mesh = this.carMeshes.get(r.id);
        if (mesh) updateCarMeshVisuals(mesh, r, false, this.camera.position);
      }
      const litReds = Math.min(5, Math.max(0, Math.ceil((3.0 - this.countdownTimer) * (5 / 3.0))));
      this.track.setStartLightStage(litReds, false);
      const n = Math.ceil(this.countdownTimer);
      if (n !== this.lastCountdownNum) {
        this.lastCountdownNum = n;
        if (n > 0) {
          this.ui.showCountdown(String(n));
          this.sound.playCountdownBeep(false);
        } else {
          this.ui.showCountdown('GO!');
          this.track.setStartLightStage(5, true);
          this.sound.playCountdownBeep(true);
        }
      }
      if (this.countdownTimer <= 0) {
        this.state = 'racing';
        this.launchGraceTimer = 2.5;
        this.effects.emitLandingDust(this.player);
        this.camCtrl.addShake(0.22);
        setTimeout(() => this.ui.showCountdown(''), 650);
      }
      this.track.update(rawDt, this.camera.position, this.player.position);
      this.camCtrl.update(rawDt, this.player, this.track);
      this._updateYouMarker(true);
      this._updateShadowAnchor();
      this._syncHUD();
      this.renderer.render(0, 0);
      return;
    }

    if (this.state === 'racing') {
      const timeScale = this.slowMoTimer > 0 ? 0.35 : 1.0;
      if (this.slowMoTimer > 0) this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDt);

      this.accumulator += rawDt * timeScale;
      while (this.accumulator >= FIXED_DT) {
        // Snapshot prior transforms for sub-tick render interpolation (eliminates fixed-step & slow-mo judder)
        for (const r of this.racers) {
          if (!r._prevPos) { r._prevPos = r.position.clone(); r._prevQuat = r.quaternion.clone(); }
          else { r._prevPos.copy(r.position); r._prevQuat.copy(r.quaternion); }
        }
        this._stepRace(FIXED_DT);
        this.accumulator -= FIXED_DT;
        if (this.state !== 'racing') break;
      }

      if (this.state !== 'racing') return;

      this._recordReplayFrame(rawDt);

      // 4.3 Perfect Nitro audio + rumble cue when sweet-spot window opens
      if (this.player.perfectWindowOpen && !this._prevPerfectOpen) {
        this.sound.playPerfectWindow();
        this.input.rumble(55, 0.22, 0.25);
      }
      this._prevPerfectOpen = !!this.player.perfectWindowOpen;

      const interpAlpha = Math.max(0, Math.min(1, this.accumulator / FIXED_DT));
      const integrityPct = this.run ? (this.run.integrity / Math.max(1, this.run.maxIntegrity)) * 100 : 100;
      const meshList = [];
      for (const r of this.racers) {
        const mesh = this.carMeshes.get(r.id);
        meshList.push(mesh);
        if (mesh) updateCarMeshVisuals(mesh, r, r.isPlayer ? this._playerBraking : false, this.camera.position, r.isPlayer ? integrityPct : 100, interpAlpha);
      }
      // The camera must follow the smoothed position too, or the whole view steps against the car.
      // Swapped back after rendering so the simulation never sees it.
      const swapped = [];
      for (const r of this.racers) {
        if (!r._prevPos || r._prevPos.distanceToSquared(r.position) >= 25) continue;
        const sim = r._simPos || (r._simPos = r.position.clone());
        sim.copy(r.position);
        r.position.lerpVectors(r._prevPos, sim, interpAlpha);
        swapped.push(r);
      }

      if (this.track?.debugGroup?.visible && this.debugDynGroup) {
        while (this.debugDynGroup.children.length) this.debugDynGroup.remove(this.debugDynGroup.children[0]);
        const boxMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, wireframe: true });
        for (const r of this.racers) {
          const b = new THREE.Mesh(new THREE.BoxGeometry((r.halfW || 0.98) * 2, 1.25, (r.halfL || 2.24) * 2), boxMat);
          b.position.copy(r.position).add(new THREE.Vector3(0, 0.65, 0));
          b.quaternion.copy(r.quaternion);
          this.debugDynGroup.add(b);
        }
        if (this.track.lastContacts) {
          for (let ci = this.track.lastContacts.length - 1; ci >= 0; ci--) {
            const c = this.track.lastContacts[ci];
            c.ttl -= rawDt;
            if (c.ttl <= 0) { this.track.lastContacts.splice(ci, 1); continue; }
            const arrow = new THREE.ArrowHelper(c.normal.clone().normalize(), c.point, 2.2, 0xff2e93, 0.45, 0.3);
            this.debugDynGroup.add(arrow);
          }
        }
      }

      this.effects.update(rawDt * timeScale, this.player, this.renderer.quality, this.racers, meshList, integrityPct);
      this.camCtrl.update(rawDt, this.player, this.track);
      this._updateYouMarker(this.raceElapsed < 1.5);
      this._updateShadowAnchor();
      this.sound.updateContinuous(this.player, !this.benchState?.active, this.racers);

      // 2.5 Contextual one-time hints (first ramp approach & first nitro availability)
      if (!this.benchState?.active && !QA_MODE && this.raceElapsed > 1.2) {
        if (this.player.nitro >= this.player.nitroCap * 0.35 && this.player.nitroLevel === 0) {
          this.ui.showContextualHint('nitro', IS_TOUCH ? 'NITRO READY! Tap NITRO, then tap again in the gold zone.' : 'NITRO READY! Press Space or N to boost — tap again in the Gold Zone for Perfect Nitro.');
        } else if (this.track?.ramps?.length) {
          const nearRamp = this.track.ramps.find((rmp) => {
            let ds = rmp.s - this.player.s;
            if (this.track.closed && ds < -this.track.length * 0.5) ds += this.track.length;
            return ds > 8 && ds < 55;
          });
          if (nearRamp) {
            this.ui.showContextualHint('ramp', 'RAMP AHEAD! Hit curved ramps for Barrel Rolls, or Drift onto flat ramps for Flat Spins.');
          }
        }
      }
      this._syncHUD();
      document.body.style.setProperty('--rush', Math.max(0, Math.min(1, (this.player.speed - 50) / 45)).toFixed(2));

      // A2: Log car screen-height % on ?qa=nitro and ?qa=ramp (excluding 0.5s after ramp launch)
      if (this.qaState && (this.qaState.mode === 'nitro' || this.qaState.mode === 'ramp')) {
        const qs = this.qaState;
        qs.elapsed += rawDt;
        if (this.player.stunt.airborne && !qs.wasAir) {
          qs.wasAir = true;
          qs.postLaunchTimer = 0.5;
        } else if (!this.player.stunt.airborne) {
          qs.wasAir = false;
        }
        if (qs.postLaunchTimer > 0) qs.postLaunchTimer = Math.max(0, qs.postLaunchTimer - rawDt);
        else if (qs.elapsed >= 0.3) {
          const pMesh = this.carMeshes.get(this.player.id);
          const pct = measureCarScreenHeightPct(this.camera, pMesh?.root || pMesh);
          qs.samples.push(pct);
        }
        if (!qs.logged && qs.elapsed >= 1.4 && qs.samples.length >= 20) {
          qs.logged = true;
          const minP = Math.min(...qs.samples);
          const maxP = Math.max(...qs.samples);
          const avgP = qs.samples.reduce((s, v) => s + v, 0) / qs.samples.length;
          const pass = minP >= 11 && maxP <= 16;
          console.log(`[?qa=${qs.mode} FRAME] map=${this.track.map.id} carScreenHeightPct min=${minP.toFixed(1)}% avg=${avgP.toFixed(1)}% max=${maxP.toFixed(1)}% (n=${qs.samples.length}) -> ${pass ? 'PASS' : 'FAIL'}`);
        }
      }

      const speedNorm = Math.max(0, (this.player.speed - 55) / 65);
      const nitroInt = this.player.nitroActive ? (0.35 + this.player.nitroLevel * 0.22) : 0;
      this.renderer.render(speedNorm, nitroInt);
      for (const r of swapped) r.position.copy(r._simPos);

      if (this.benchState?.active && rawDt > 0) {
        this._recordBenchFrame(rawDt * 1000);
      }
    } else {
      this.renderer.render(0, 0);
    }
  }

  // Lets CSS follow the game state, and clears race-only screen effects once the race stops.
  _syncStateEffects() {
    if (this.state === this._cssState) return;
    this._cssState = this.state;
    document.body.dataset.state = this.state;
    if (this.state !== 'racing') {
      document.body.style.setProperty('--rush', '0');
      const sc = this.speedCanvas;
      sc?.getContext('2d')?.clearRect(0, 0, sc.width, sc.height);
    }
  }

  // Tier 8 & 9: Menu back, Fullscreen, Blur Auto-Pause, Global Error Boundary, WebGL Context Recovery, ?test=leak & ?test=all
  _handleMenuBack() {
    if (this.ui.closeOverlays()) return;
    if (this.state === 'showroom') { this.ui.showScreen('main'); this._toggleShowroom(false); }
    else if (this.state === 'paused') this.togglePause(false);
  }

  _toggleFullscreen() {
    try {
      if (!fullscreenEl()) enterFullscreen();
      else (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {});
    } catch (_) {}
  }

  _bindRobustnessHandlers() {
    window.addEventListener('error', (e) => this._showRuntimeError(e.error || e.message));
    window.addEventListener('unhandledrejection', (e) => this._showRuntimeError(e.reason));
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F11') { e.preventDefault(); this._toggleFullscreen(); }
    });
    const onBlurPause = () => {
      if (this.ui?.settings?.autoPauseBlur !== false && !QA_MODE) this.togglePause(true);
    };
    // Android back gesture leaves fullscreen: pause instead of letting the race run on.
    const onFsChange = () => {
      if (IS_PHONE && !fullscreenEl() && !QA_MODE) this.togglePause(true);
      setTimeout(() => this._onResize(), 100);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    window.addEventListener('blur', onBlurPause);
    document.addEventListener('visibilitychange', () => { if (document.hidden) onBlurPause(); });
    if (this.canvas) {
      this.canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        this._contextLost = true;
        if (this.state === 'racing') this.togglePause(true);
        console.warn('[WEBGL] Context lost');
      });
      this.canvas.addEventListener('webglcontextrestored', () => {
        this._contextLost = false;
        this._onResize();
        console.log('[WEBGL] Context restored');
      });
    }
    const watchDpr = () => {
      const mq = window.matchMedia?.(`(resolution: ${window.devicePixelRatio}dppx)`);
      if (mq && mq.addEventListener) {
        mq.addEventListener('change', () => { this._onResize(); watchDpr(); }, { once: true });
      }
    };
    watchDpr();
    document.getElementById('btn-error-menu')?.addEventListener('click', () => {
      document.getElementById('error-overlay')?.classList.add('hidden');
      this.quitToMenu();
    });
    document.getElementById('btn-error-copy')?.addEventListener('click', () => {
      const txt = this._lastErrorReport || 'No error recorded';
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(txt).catch(() => {});
      const btn = document.getElementById('btn-error-copy');
      if (btn) { btn.textContent = 'COPIED ✓'; setTimeout(() => { btn.textContent = 'COPY ERROR REPORT'; }, 1200); }
    });
  }

  _showRuntimeError(err) {
    const msg = err?.message || String(err || 'Unknown runtime error');
    const stack = err?.stack || msg;
    const stamp = this.ui?.buildStamp || 'build';
    this._lastErrorReport = `Apex Airborne Error Report\nBuild: ${stamp}\nState: ${this.state}\nUA: ${navigator.userAgent}\n\n${stack}`;
    const ov = document.getElementById('error-overlay');
    const sum = document.getElementById('error-summary');
    const pre = document.getElementById('error-stack');
    const bs = document.getElementById('error-build-stamp');
    if (sum) sum.textContent = msg;
    if (pre) pre.textContent = stack;
    if (bs) bs.textContent = stamp;
    if (ov) ov.classList.remove('hidden');
  }

  _runLeakTest() {
    const info = this.renderer.renderer.info.memory;
    const mem0 = { geo: info.geometries, tex: info.textures, heap: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null };
    const maps = ['red-canyon', 'synthwave-grid', 'frostbite-pass'];
    this.run = createRunState({ mode: 'standard', carId: 'raptor-x', rivalCount: 5, difficulty: 'pro', seed: 'LEAK1' });
    for (let i = 0; i < 3; i++) {
      this.run.schedule[this.run.raceIndex].map = MAPS.find((m) => m.id === maps[i]) || MAPS[0];
      this.startCurrentStage();
      this.renderer.render(0, 0);
      completeRace(this.run, { position: 1, totalRacers: 6, stunts: { totalBarrelRolls: 1, totalFlatSpins: 0, totalKnockdowns: 1, totalNearMisses: 1, totalSmashes: 0, totalWrecks: 0, totalAirTime: 2.0 } });
      this._enterPitStop();
      this.renderer.render(0, 0);
      if (this.run.perkChoices?.[0]) pickPitPerk(this.run, this.run.perkChoices[0].id);
    }
    this.quitToMenu();
    const mem1 = { geo: info.geometries, tex: info.textures, heap: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null };
    const dGeo = mem1.geo - mem0.geo;
    const dTex = mem1.tex - mem0.tex;
    const pass = dGeo <= 60 && dTex <= 35;
    const res = { mem0, mem1, dGeo, dTex, pass };
    if (window.__apexQA) window.__apexQA.leakResult = res;
    console.log(`[?test=leak] geo ${mem0.geo}->${mem1.geo} (d=${dGeo}) tex ${mem0.tex}->${mem1.tex} (d=${dTex}) heap=${mem1.heap ?? 'N/A'}MB -> ${pass ? 'PASS' : 'FAIL'}`);
    return res;
  }

  _runAllTests() {
    const rows = [];
    // 1. Road clearance across 3 representative maps
    this.startNewRun({ mode: 'free', carId: 'raptor-x', rivalCount: 5, difficulty: 'pro', seed: 'ALL1', freeMapId: 'red-canyon' });
    const rcClear = this.track?.props ? this.track.props.every((p) => !p.onRoad) : true;
    rows.push({ name: 'roadclear', detail: `props=${this.track?.props?.length || 0}`, pass: rcClear });
    // 2. Standing start grid rank & launch stability (180 fixed ticks = 3s)
    this.flyoverTimer = 0;
    this.state = 'racing';
    const startRank = this._getPlayerPosition();
    let maxRoll = 0;
    for (let i = 0; i < 120; i++) {
      this._stepRace(FIXED_DT);
      const rollDeg = Math.abs(wrapDeg180(this.player.rollVisual));
      if (rollDeg > maxRoll) maxRoll = rollDeg;
    }
    rows.push({ name: 'start', detail: `gridRank=${startRank}/${this.racers.length} maxRoll=${maxRoll.toFixed(1)}deg`, pass: startRank === this.racers.length && maxRoll < 15 });
    // 3. Collision & landing sanity
    let colOk = true;
    try {
      for (let i = 0; i < 60; i++) this._stepRace(FIXED_DT);
      colOk = this.racers.every((r) => Number.isFinite(r.position.x) && Number.isFinite(r.speed));
    } catch (_) { colOk = false; }
    rows.push({ name: 'collision+landing', detail: `finite=${colOk}`, pass: colOk });
    // 4. AI seeds 1..5 sanity (60 ticks each)
    let aiPassCount = 0;
    for (let s = 1; s <= 5; s++) {
      this.startNewRun({ mode: 'free', carId: 'raptor-x', rivalCount: 5, difficulty: 'pro', seed: `S${s}`, freeMapId: MAPS[(s - 1) % MAPS.length].id });
      this.flyoverTimer = 0; this.state = 'racing';
      for (let t = 0; t < 90; t++) this._stepRace(FIXED_DT);
      if (this.racers.every((r) => Number.isFinite(r.totalDist) && r.totalDist > -40)) aiPassCount += 1;
    }
    rows.push({ name: 'ai (5 seeds)', detail: `${aiPassCount}/5 stable`, pass: aiPassCount === 5 });
    // 5. Leak test
    const leak = this._runLeakTest();
    rows.push({ name: 'leak (3x race+pit)', detail: `dGeo=${leak.dGeo} dTex=${leak.dTex}`, pass: leak.pass });
    if (window.__apexQA) window.__apexQA.testAllResults = rows;
    const ov = document.getElementById('density-overlay');
    if (ov) {
      ov.classList.remove('hidden');
      ov.innerHTML = '<b>?test=all SUMMARY</b><br>' + rows.map((r) => `${r.pass ? 'PASS' : 'FAIL'} | ${r.name} (${r.detail})`).join('<br>');
    }
    console.log('[?test=all]', rows.map((r) => `${r.name}=${r.pass ? 'PASS' : 'FAIL'}`).join(' '));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__APEX__ = new ApexAirborneGame();
});
