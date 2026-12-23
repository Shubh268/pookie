// Tier 7: Pure Procedural WebAudio Sound Engine (zero external asset files)
// - Master -> DynamicsCompressor -> Limiter -> destination, with Master / SFX / Music / Engine buses
// - 24-voice cap, auto-resume on first gesture, auto-suspend when tab hidden
// - Per-car engine timbre with 6-gear RPM steps, load filter, turbo blow-off flutter
// - Nitro whoosh per level, wind, tyre squeal, off-road gravel, impulse-scaled impacts, climbing combo chime, countdown beeps, UI hover/click/confirm
// - Spatialised Doppler rivals (max 4 audible stereo-panned voices)
// - 3-layer adaptive per-map music (base / drive / nitro) ducked under SFX + Menu, Pit Lounge, and Win/Lose stings

const MAX_VOICES = 24;
const MAX_RIVAL_VOICES = 4;

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxBus = null;
    this.musicBus = null;
    this.engineBus = null;
    this.compressor = null;
    this.limiter = null;

    this.volume = 0.65;
    this.sfxVolume = 0.80;
    this.musicVolume = 0.35;
    this.engineVolume = 0.70;
    this.muted = false;
    this.started = false;
    this.activeVoices = 0;

    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineFilter = null;
    this.engineGain = null;
    this.squealGain = null;
    this.gravelGain = null;
    this.windGain = null;
    this.nitroFilter = null;
    this.nitroGain = null;
    this.noiseBuf = null;

    this.rivalVoices = [];
    this.musicTimer = null;
    this.musicStep = 0;
    this.musicConfig = null;
    this.musicMode = 'none'; // 'race' | 'menu' | 'pit'
    this.musicIntensity = 0; // 0=base, 1=drive, 2=nitro
    this.soundProfile = 'v8';
    this._prevGear = 1;
    this._prevThrottle = 0;
    this._lastHoverAt = 0;

    // Mobile browsers suspend audio after calls / app switches and only allow resume from a touch.
    window.addEventListener('pointerup', () => {
      if (this.ctx && this.ctx.state !== 'running' && !document.hidden) this.ctx.resume().catch(() => {});
    });

    // Auto-suspend when tab is hidden, auto-resume on return
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) {
        if (this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
      } else if (!this.muted && this.started) {
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      }
    });
  }

  unlock() {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended' && !document.hidden) {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();

    // Master bus -> Compressor -> Brickwall Limiter -> Destination
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;

    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -16;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.008;
    this.compressor.release.value = 0.16;

    this.limiter = this.ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -2;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.06;

    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = this.sfxVolume;
    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = this.musicVolume;
    this.engineBus = this.ctx.createGain();
    this.engineBus.gain.value = this.engineVolume;

    this.sfxBus.connect(this.master);
    this.musicBus.connect(this.master);
    this.engineBus.connect(this.master);
    this.master.connect(this.compressor);
    this.compressor.connect(this.limiter);
    this.limiter.connect(this.ctx.destination);

    // Continuous Engine Synth (2 oscillators + dynamic load lowpass)
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 620;
    this.engineFilter.Q.value = 1.6;
    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc2.type = 'triangle';
    this.engineOsc2.detune.value = 9;
    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    const drive = this.ctx.createWaveShaper();
    drive.curve = Float32Array.from({ length: 512 }, (_, i) => Math.tanh(((i / 255.5) - 1) * 2.2));
    const pre = this.ctx.createGain();
    pre.gain.value = 0.7;
    this.engineFilter.connect(pre).connect(drive).connect(this.engineGain);
    this.engineGain.connect(this.engineBus);
    this.engineOsc1.start();
    // Sub-octave body
    this.engineSub = this.ctx.createOscillator();
    this.engineSub.type = 'sine';
    const subGain = this.ctx.createGain();
    subGain.gain.value = 0.9;
    this.engineSub.connect(subGain).connect(this.engineGain);
    this.engineSub.start();
    // Short synthetic room reverb shared by music and effects
    const irLen = Math.floor(this.ctx.sampleRate * 1.4);
    const ir = this.ctx.createBuffer(2, irLen, this.ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < irLen; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 3);
    }
    const reverb = this.ctx.createConvolver();
    reverb.buffer = ir;
    const wet = this.ctx.createGain();
    wet.gain.value = 0.16;
    this.sfxBus.connect(reverb);
    this.musicBus.connect(reverb);
    reverb.connect(wet).connect(this.master);
    this.engineOsc2.start();

    // Shared 2s white noise buffer for tire squeal, gravel, wind, and nitro roar
    const bufSize = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

    // Tire squeal (bandpass noise)
    const sqSrc = this.ctx.createBufferSource();
    sqSrc.buffer = this.noiseBuf;
    sqSrc.loop = true;
    const sqFilter = this.ctx.createBiquadFilter();
    sqFilter.type = 'bandpass';
    sqFilter.frequency.value = 1480;
    sqFilter.Q.value = 2.2;
    this.squealGain = this.ctx.createGain();
    this.squealGain.gain.value = 0;
    sqSrc.connect(sqFilter).connect(this.squealGain).connect(this.sfxBus);
    sqSrc.start();

    // Off-road gravel crunch (low-mid bandpass noise)
    const grSrc = this.ctx.createBufferSource();
    grSrc.buffer = this.noiseBuf;
    grSrc.loop = true;
    const grFilter = this.ctx.createBiquadFilter();
    grFilter.type = 'bandpass';
    grFilter.frequency.value = 520;
    grFilter.Q.value = 1.2;
    this.gravelGain = this.ctx.createGain();
    this.gravelGain.gain.value = 0;
    grSrc.connect(grFilter).connect(this.gravelGain).connect(this.sfxBus);
    grSrc.start();

    // Wind rush (highpass noise)
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.noiseBuf;
    windSrc.loop = true;
    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 900;
    windFilter.Q.value = 0.5;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    windSrc.connect(windFilter).connect(this.windGain).connect(this.sfxBus);
    windSrc.start();

    // Nitro whoosh (tunable bandpass noise per nitro level)
    const nitSrc = this.ctx.createBufferSource();
    nitSrc.buffer = this.noiseBuf;
    nitSrc.loop = true;
    this.nitroFilter = this.ctx.createBiquadFilter();
    this.nitroFilter.type = 'bandpass';
    this.nitroFilter.frequency.value = 340;
    this.nitroFilter.Q.value = 1.6;
    this.nitroGain = this.ctx.createGain();
    this.nitroGain.gain.value = 0;
    nitSrc.connect(this.nitroFilter).connect(this.nitroGain).connect(this.sfxBus);
    nitSrc.start();

    // 4 pooled spatialised Doppler rival engine voices
    this.rivalVoices = [];
    for (let i = 0; i < MAX_RIVAL_VOICES; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sawtooth' : 'triangle';
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.value = 460;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      const pan = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
      if (pan) {
        osc.connect(flt).connect(gain).connect(pan).connect(this.engineBus);
      } else {
        osc.connect(flt).connect(gain).connect(this.engineBus);
      }
      osc.start();
      this.rivalVoices.push({ osc, flt, gain, pan });
    }

    this.started = true;
    this.setCarProfile(this.soundProfile);
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master && !this.muted) this.master.gain.value = this.volume;
  }

  setBusVolumes({ master, sfx, music, engine } = {}) {
    if (master !== undefined) this.setVolume(master);
    if (sfx !== undefined) {
      this.sfxVolume = Math.max(0, Math.min(1, sfx));
      if (this.sfxBus) this.sfxBus.gain.value = this.sfxVolume;
    }
    if (music !== undefined) {
      this.musicVolume = Math.max(0, Math.min(1, music));
      if (this.musicBus) this.musicBus.gain.value = this.musicVolume;
    }
    if (engine !== undefined) {
      this.engineVolume = Math.max(0, Math.min(1, engine));
      if (this.engineBus) this.engineBus.gain.value = this.engineVolume;
    }
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
  }

  setCarProfile(profile) {
    this.soundProfile = profile || 'v8';
    if (!this.started || !this.engineOsc1) return;
    if (profile === 'electric') {
      this.engineOsc1.type = 'sine';
      this.engineOsc2.type = 'triangle';
    } else if (profile === 'turbine') {
      this.engineOsc1.type = 'triangle';
      this.engineOsc2.type = 'sine';
    } else if (profile === 'muscle') {
      this.engineOsc1.type = 'sawtooth';
      this.engineOsc2.type = 'square';
    } else {
      this.engineOsc1.type = 'sawtooth';
      this.engineOsc2.type = 'triangle';
    }
  }

  _duckMusic(amount = 0.45, holdSec = 0.22) {
    if (!this.started || !this.ctx || !this.musicBus) return;
    const t = this.ctx.currentTime;
    const target = Math.max(0.05, this.musicVolume * (1 - amount));
    this.musicBus.gain.cancelScheduledValues(t);
    this.musicBus.gain.setTargetAtTime(target, t, 0.02);
    this.musicBus.gain.setTargetAtTime(this.musicVolume, t + holdSec, 0.14);
  }

  stopAllRaceAudio() {
    this.stopMusic();
    if (!this.started || !this.ctx) return;
    const t = this.ctx.currentTime;
    const nodes = [this.engineGain, this.squealGain, this.gravelGain, this.windGain, this.nitroGain];
    for (const rv of this.rivalVoices) nodes.push(rv.gain);
    for (const g of nodes) {
      if (!g) continue;
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(0, t + 0.04);
      g.gain.setValueAtTime(0, t + 0.05);
    }
  }

  updateContinuous(player, racing, rivals = null) {
    if (!this.started || !this.ctx) return;
    if (!racing || !player) {
      this.stopAllRaceAudio();
      return;
    }
    const t = this.ctx.currentTime;
    const kmh = player.speed * 3.6;

    // 6-gear RPM simulation with audible upshift steps
    const gearEdges = [0, 75, 135, 195, 255, 320, 440];
    let gear = 1;
    for (let g = 1; g <= 6; g++) {
      if (kmh >= gearEdges[g - 1]) gear = g;
    }
    const gMin = gearEdges[gear - 1];
    const gMax = gearEdges[gear];
    const gearFrac = Math.max(0, Math.min(1.12, (kmh - gMin) / Math.max(25, gMax - gMin)));
    const rpmNorm = Math.min(1.2, 0.25 + gearFrac * 0.78 + (player.nitroActive ? 0.14 : 0));

    // Turbo blow-off flutter on upshift or sudden throttle lift
    const throttle = player.throttle || (player.speed > 5 ? 0.85 : 0.1);
    if ((gear > this._prevGear && kmh > 95) || (this._prevThrottle > 0.7 && throttle < 0.2 && kmh > 110)) {
      this.playTurboFlutter();
    }
    this._prevGear = gear;
    this._prevThrottle = throttle;

    let baseFreq = 54 + rpmNorm * 130;
    let ratio2 = 1.5;
    if (this.soundProfile === 'electric') { baseFreq = 185 + (kmh / 360) * 440; ratio2 = 2.0; }
    else if (this.soundProfile === 'turbine') { baseFreq = 140 + rpmNorm * 310; ratio2 = 2.5; }
    else if (this.soundProfile === 'muscle') { baseFreq = 40 + rpmNorm * 92; ratio2 = 1.33; }
    else if (this.soundProfile === 'v12') { baseFreq = 72 + rpmNorm * 178; ratio2 = 2.0; }

    this.engineOsc1.frequency.setTargetAtTime(baseFreq, t, 0.035);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * ratio2, t, 0.035);
    this.engineSub.frequency.setTargetAtTime(baseFreq * 0.5, t, 0.035);
    this.engineFilter.frequency.setTargetAtTime(380 + throttle * 640 + rpmNorm * 420 + (player.nitroActive ? 500 : 0), t, 0.05);
    this.engineGain.gain.setTargetAtTime((this.soundProfile === 'electric' ? 0.08 : 0.125) * (0.65 + throttle * 0.35), t, 0.05);

    const squeal = (player.drifting && !player.stunt?.airborne && player.speed > 24) ? 0.065 : 0;
    this.squealGain.gain.setTargetAtTime(squeal, t, 0.05);

    // Off-road gravel crunch
    const offRoad = !player.stunt?.airborne && Math.abs(player.lateral || 0) > 6.8 && player.speed > 12;
    this.gravelGain.gain.setTargetAtTime(offRoad ? Math.min(0.14, player.speed / 280) : 0, t, 0.05);

    const speedNorm = Math.min(1.5, player.speed / 85);
    const wind = Math.max(0, (speedNorm - 0.35) * 0.12) + (player.stunt?.airborne ? 0.09 : 0);
    this.windGain.gain.setTargetAtTime(wind, t, 0.08);

    // Nitro whoosh pitch/filter scales by level 1 / 2 / 3
    const nitLvl = player.nitroActive ? Math.max(1, player.nitroLevel || 1) : 0;
    if (nitLvl > (this._prevNitro || 0)) {
      this.playTone(150, 40, 0.45, 'sine', 0.45, true);
      this.playTone(300, 1100 + nitLvl * 200, 0.35, 'triangle', 0.12);
    }
    this._prevNitro = nitLvl;
    if (nitLvl > 0) {
      this.nitroFilter.frequency.setTargetAtTime(280 + nitLvl * 210, t, 0.05);
      this.nitroGain.gain.setTargetAtTime(0.13 + nitLvl * 0.045, t, 0.04);
    } else {
      this.nitroGain.gain.setTargetAtTime(0, t, 0.05);
    }

    // Adaptive 3-layer music intensity (0=base, 1=drive, 2=nitro)
    this.musicIntensity = player.nitroActive ? 2 : (kmh > 155 ? 1 : 0);

    // Spatialised Doppler rivals (max 4 audible closest rivals within 55m)
    if (rivals && this.rivalVoices.length > 0 && player.position) {
      const nearby = [];
      for (const r of rivals) {
        if (r.isPlayer || !r.position || r.eliminated) continue;
        const dx = r.position.x - player.position.x;
        const dy = r.position.y - player.position.y;
        const dz = r.position.z - player.position.z;
        const d = Math.hypot(dx, dy, dz);
        if (d < 55) nearby.push({ r, d, dx, dz });
      }
      nearby.sort((a, b) => a.d - b.d);
      for (let i = 0; i < this.rivalVoices.length; i++) {
        const rv = this.rivalVoices[i];
        const entry = nearby[i];
        if (!entry) {
          rv.gain.gain.setTargetAtTime(0, t, 0.08);
          continue;
        }
        const { r, d, dx, dz } = entry;
        const atten = Math.pow(1 - d / 55, 1.8) * 0.075;
        const relSpeed = (r.speed || 0) - (player.speed || 0);
        const doppler = Math.max(0.76, Math.min(1.32, 1 + (relSpeed / 120) * (d < 18 ? 0.35 : 0.15)));
        const freq = (62 + Math.min(1.3, (r.speed || 0) / 80) * 115) * doppler;
        rv.osc.frequency.setTargetAtTime(freq, t, 0.05);
        rv.gain.gain.setTargetAtTime(atten, t, 0.05);
        if (rv.pan && player.right) {
          const panVal = Math.max(-1, Math.min(1, (dx * player.right.x + dz * player.right.z) / Math.max(6, d)));
          rv.pan.pan.setTargetAtTime(panVal, t, 0.05);
        }
      }
    }
  }

  _canSpawnVoice() {
    return this.started && !this.muted && this.ctx && this.ctx.state === 'running' && this.activeVoices < MAX_VOICES;
  }

  _trackVoice(osc, stopAt) {
    this.activeVoices++;
    osc.onended = () => { this.activeVoices = Math.max(0, this.activeVoices - 1); };
    osc.stop(stopAt);
  }

  startMusic(musicCfg) {
    this.stopMusic();
    this.musicConfig = musicCfg;
    this.musicMode = 'race';
    this.musicStep = 0;
    if (!musicCfg) return;
    const stepMs = (60000 / (musicCfg.bpm || 132)) / 2;
    this.musicTimer = setInterval(() => {
      if (!this._canSpawnVoice()) return;
      const step = this.musicStep++;
      const t = this.ctx.currentTime;
      const scale = musicCfg.scale || [0, 3, 5, 7, 10];
      const root = musicCfg.root || 45;
      const layer = this.musicIntensity;

      // Layer 0 (Base): Kick + deep bass pulse
      if (step % 2 === 0) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.frequency.setValueAtTime(122, t);
        osc.frequency.exponentialRampToValueAtTime(36, t + 0.11);
        g.gain.setValueAtTime(0.14, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
        osc.connect(g).connect(this.musicBus);
        osc.start(t);
        this._trackVoice(osc, t + 0.14);
      }

      const noteIdx = [0, 0, 3, 2, 4, 2, 5, 3][step % 8] % scale.length;
      const midi = root + scale[noteIdx] + (step % 16 >= 8 ? 12 : 0);
      const freq = 440 * Math.pow(2, (midi - 69) / 12);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.value = layer >= 2 ? 1750 : layer === 1 ? 1150 : 720;
      osc.type = musicCfg.synth || 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(layer >= 1 ? 0.068 : 0.048, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + (stepMs / 1000) * 0.85);
      osc.connect(flt).connect(g).connect(this.musicBus);
      osc.start(t);
      this._trackVoice(osc, t + (stepMs / 1000));

      // Layer 1 (Drive): Hi-hat / off-beat pulse
      if (layer >= 1 && step % 2 === 1 && this._canSpawnVoice() && this.noiseBuf) {
        const hat = this.ctx.createBufferSource();
        hat.buffer = this.noiseBuf;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 6500;
        const hg = this.ctx.createGain();
        hg.gain.setValueAtTime(0.032, t);
        hg.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
        hat.connect(hp).connect(hg).connect(this.musicBus);
        hat.start(t);
        this._trackVoice(hat, t + 0.05);
      }

      // Layer 2 (Nitro): Octave shimmer lead arp
      if (layer >= 2 && step % 2 === 0 && this._canSpawnVoice()) {
        const lead = this.ctx.createOscillator();
        const lg = this.ctx.createGain();
        lead.type = 'triangle';
        lead.frequency.setValueAtTime(freq * 2, t);
        lg.gain.setValueAtTime(0.042, t);
        lg.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
        lead.connect(lg).connect(this.musicBus);
        lead.start(t);
        this._trackVoice(lead, t + 0.12);
      }
    }, stepMs);
  }

  startMenuMusic() {
    if (this.musicMode === 'menu' && this.musicTimer) return;
    this.stopMusic();
    this.musicMode = 'menu';
    this.musicStep = 0;
    const notes = [45, 48, 52, 55, 57, 55, 52, 48];
    this.musicTimer = setInterval(() => {
      if (!this._canSpawnVoice()) return;
      const t = this.ctx.currentTime;
      const midi = notes[this.musicStep++ % notes.length];
      const freq = 440 * Math.pow(2, (midi - 69) / 12);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.04, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      osc.connect(g).connect(this.musicBus);
      osc.start(t);
      this._trackVoice(osc, t + 0.45);
    }, 460);
  }

  startPitMusic() {
    if (this.musicMode === 'pit' && this.musicTimer) return;
    this.stopMusic();
    this.musicMode = 'pit';
    this.musicStep = 0;
    const chords = [50, 53, 57, 60, 55, 59, 62, 57];
    this.musicTimer = setInterval(() => {
      if (!this._canSpawnVoice()) return;
      const t = this.ctx.currentTime;
      const midi = chords[this.musicStep++ % chords.length];
      const freq = 440 * Math.pow(2, (midi - 69) / 12);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.045, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      osc.connect(g).connect(this.musicBus);
      osc.start(t);
      this._trackVoice(osc, t + 0.58);
    }, 520);
  }

  stopMusic() {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    this.musicMode = 'none';
  }

  playTone(freqStart, freqEnd, duration, type = 'sine', gainVal = 0.2, duck = false) {
    if (!this._canSpawnVoice()) return;
    if (duck) this._duckMusic(0.4, duration);
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + duration);
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(g).connect(this.sfxBus);
    osc.start(t);
    this._trackVoice(osc, t + duration + 0.02);
  }

  playHover() {
    const now = performance.now();
    if (now - this._lastHoverAt < 65) return;
    this._lastHoverAt = now;
    this.playTone(540, 620, 0.035, 'sine', 0.05);
  }
  playClick()          { this.playTone(680, 960, 0.06, 'triangle', 0.14); }
  playConfirm()        { this.playTone(580, 880, 0.09, 'triangle', 0.16); setTimeout(() => this.playTone(880, 1180, 0.11, 'sine', 0.14), 55); }
  playCountdownBeep(isGo = false) {
    if (isGo) this.playTone(880, 1320, 0.28, 'triangle', 0.24, true);
    else this.playTone(440, 440, 0.14, 'sine', 0.18);
  }
  playTurboFlutter()   { this.playTone(1350, 720, 0.09, 'sine', 0.055); setTimeout(() => this.playTone(1050, 560, 0.07, 'sine', 0.04), 55); }
  playImpact(impulse = 0.6) {
    const k = Math.max(0.2, Math.min(1.4, impulse));
    this.playTone(140 * k, 34, 0.14 + k * 0.12, 'sawtooth', Math.min(0.32, 0.14 + k * 0.14), k > 0.65);
  }
  playStuntWhoosh()    { this.playTone(260, 680, 0.22, 'sine', 0.12); }
  playNitro(lvl = 1)   { this.playTone(220 + lvl * 95, 540 + lvl * 155, 0.22, 'sawtooth', 0.18, true); }
  playPerfectNitro()   { this.playTone(520, 1040, 0.18, 'triangle', 0.24, true); setTimeout(() => this.playTone(780, 1560, 0.26, 'sine', 0.22), 70); }
  playPerfectWindow()  { this.playTone(880, 1180, 0.08, 'sine', 0.10); }
  playRampLaunch()     { this.playTone(180, 560, 0.28, 'sine', 0.18); }
  playCleanLand()      { this.playTone(150, 52, 0.18, 'triangle', 0.26); this.playTone(480, 720, 0.14, 'sine', 0.14); }
  playPerfectLand()    { this.playTone(165, 58, 0.20, 'triangle', 0.28, true); this.playTone(580, 1120, 0.22, 'sine', 0.18); }
  playSloppyLand()     { this.playTone(120, 42, 0.24, 'sawtooth', 0.24); }
  playBossShieldBreak(){ this.playTone(940, 260, 0.32, 'sawtooth', 0.28, true); setTimeout(() => this.playTone(620, 1240, 0.20, 'triangle', 0.20), 90); }
  playStuntChime(combo = 1) {
    const mult = Math.pow(1.09, Math.min(10, Math.max(0, combo - 1)));
    this.playTone(560 * mult, 920 * mult, 0.16, 'triangle', 0.20);
  }
  playWreck()          { this.playTone(160, 34, 0.45, 'sawtooth', 0.30, true); }
  playKnockdown()      { this.playTone(260, 62, 0.35, 'sawtooth', 0.32, true); setTimeout(() => this.playTone(540, 920, 0.22, 'triangle', 0.20), 90); }
  playPickup()         { this.playTone(580, 1120, 0.12, 'sine', 0.16); }
  playWinSting() {
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.playTone(f, f * 1.02, 0.22, 'triangle', 0.18), i * 95));
  }
  playLoseSting() {
    [392, 349, 311, 261].forEach((f, i) => setTimeout(() => this.playTone(f, f * 0.96, 0.26, 'sawtooth', 0.14), i * 120));
  }
}

// Recorded samples replace the synth one-shots when available (engine and music stay synthesized)
const proto = SoundEngine.prototype;
proto._sample = function (name, gain = 0.6, rate = 1) {
  const b64 = window.APEX_SOUNDS?.[name];
  if (!this.started || !this.ctx || !b64) return false;
  this._buffers ||= {};
  if (!this._buffers[name]) {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    this._buffers[name] = this.ctx.decodeAudioData(bytes.buffer).catch(() => null);
  }
  this._buffers[name].then((buf) => {
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    const g = this.ctx.createGain();
    src.buffer = buf;
    src.playbackRate.value = rate;
    g.gain.value = gain;
    src.connect(g).connect(this.sfxBus);
    src.start();
  });
  return true;
};
const useSample = (method, name, gain, rate) => {
  const synth = proto[method];
  proto[method] = function (...args) {
    if (!this._sample(name, gain, typeof rate === 'function' ? rate(...args) : rate)) synth.apply(this, args);
  };
};
useSample('playClick', 'click', 0.5);
useSample('playConfirm', 'click', 0.7, 0.85);
useSample('playPerfectNitro', 'perfect', 0.6);
useSample('playStuntChime', 'chime', 0.45, (combo = 1) => 1 + Math.min(10, combo) * 0.05);
useSample('playImpact', 'crash', 0.8, (k = 0.6) => 1.2 - Math.min(1, k) * 0.35);
useSample('playCleanLand', 'land', 0.7);
useSample('playWinSting', 'win', 0.7);
useSample('playLoseSting', 'lose', 0.7);
const synthBeep = proto.playCountdownBeep;
proto.playCountdownBeep = function (isGo) { if (!this._sample(isGo ? 'go' : 'beep', 0.6)) synthBeep.call(this, isGo); };
