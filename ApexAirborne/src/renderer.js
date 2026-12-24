// Three.js Half-Float HDR Renderer Pipeline (Tier 1.4 Optimized):
// RenderPass -> Half-Res Bilateral AO (Med/High) -> Half-Res 5-Mip Selective Bloom -> Edge AA -> Unified OutputPass (Grade + Vignette + Grain + Nitro CA + CAS Sharpen + ACESFilmic + sRGB)
// Includes GPU/CPU pass profiler, dynamic resolution (0.70 floor, 0.05 steps, auto High->Med drop < 0.85), 120-frame first-launch warmup, and full scene disposal.
import * as THREE from 'three';
import { EffectComposer } from '../vendor/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from '../vendor/postprocessing/ShaderPass.js';
import { IS_PHONE } from './device.js';

// Half-res bilateral-weighted crevice AO pass (depth/luma edge-preserving)
const SubtleAOShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(640, 360) },
    uStrength: { value: 0.65 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uStrength;
    varying vec2 vUv;
    float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec2 px = 1.5 / max(uResolution, vec2(160.0));
      float c = luma(base.rgb);
      float wSum = 0.0001;
      float lSum = 0.0;
      for (int dx = -1; dx <= 1; dx++) {
        for (int dy = -1; dy <= 1; dy++) {
          if (dx == 0 && dy == 0) continue;
          float s = luma(texture2D(tDiffuse, vUv + vec2(float(dx), float(dy)) * px).rgb);
          float w = exp(-abs(s - c) * 7.0);
          lSum += s * w;
          wSum += w;
        }
      }
      float avg = lSum / wSum;
      float diff = max(0.0, avg - c - 0.015);
      float occ = smoothstep(0.0, 0.18, diff) * 0.28;
      gl_FragColor = vec4(base.rgb * (1.0 - occ * uStrength), base.a);
    }
  `,
};

// Lightweight morphological edge-directed AA pass (SMAA-inspired subpixel edge smoothing)
const EdgeAAShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    varying vec2 vUv;
    float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
    void main() {
      vec2 inv = 1.0 / max(uResolution, vec2(320.0));
      vec3 rgbM = texture2D(tDiffuse, vUv).rgb;
      vec3 rgbNW = texture2D(tDiffuse, vUv + vec2(-inv.x, -inv.y)).rgb;
      vec3 rgbNE = texture2D(tDiffuse, vUv + vec2( inv.x, -inv.y)).rgb;
      vec3 rgbSW = texture2D(tDiffuse, vUv + vec2(-inv.x,  inv.y)).rgb;
      vec3 rgbSE = texture2D(tDiffuse, vUv + vec2( inv.x,  inv.y)).rgb;
      float lM = luma(rgbM), lNW = luma(rgbNW), lNE = luma(rgbNE), lSW = luma(rgbSW), lSE = luma(rgbSE);
      float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
      float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
      if ((lMax - lMin) < max(0.035, lMax * 0.10)) {
        gl_FragColor = vec4(rgbM, 1.0);
        return;
      }
      vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));
      float dirReduce = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078125);
      float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
      dir = clamp(dir * rcpDirMin, vec2(-4.0), vec2(4.0)) * inv;
      vec3 rgbA = 0.5 * (texture2D(tDiffuse, vUv + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(tDiffuse, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
      vec3 rgbB = rgbA * 0.5 + 0.25 * (texture2D(tDiffuse, vUv + dir * -0.5).rgb + texture2D(tDiffuse, vUv + dir * 0.5).rgb);
      float lB = luma(rgbB);
      gl_FragColor = vec4((lB < lMin || lB > lMax) ? rgbA : rgbB, 1.0);
    }
  `,
};

// Merged Final Output Pass: Color Grade + Vignette + Film Grain + Nitro CA + Motion Blur + CAS Sharpen (when scale < 1) + ACESFilmic + Linear->sRGB
const UnifiedOutputShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uExposure: { value: 1.02 },
    uSharpen: { value: 0.0 },
    uMotionBlur: { value: 0.0 },
    uChromaticPx: { value: 0.0 },
    uVignette: { value: 0.10 },
    uLift: { value: new THREE.Vector3(0, 0, 0) },
    uGamma: { value: new THREE.Vector3(1, 1, 1) },
    uGain: { value: new THREE.Vector3(1, 1, 1) },
    uSaturation: { value: 1.06 },
    uGrain: { value: 0.0 },
    uTime: { value: 0.0 },
    uGrayscale: { value: 0.0 },
    uDof: { value: 0.0 },
    uClarity: { value: 0.35 },
    uStreak: { value: 0.0 },
    uPhotoFilter: { value: 0.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uExposure;
    uniform float uSharpen;
    uniform float uMotionBlur;
    uniform float uChromaticPx;
    uniform float uVignette;
    uniform vec3 uLift;
    uniform vec3 uGamma;
    uniform vec3 uGain;
    uniform float uSaturation;
    uniform float uGrain;
    uniform float uTime;
    uniform float uGrayscale;
    uniform float uDof;
    uniform float uClarity;
    uniform float uStreak;
    uniform float uPhotoFilter;
    varying vec2 vUv;

    float rand(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

    // ACESFilmic tone mapping (matching Three.js ACESFilmicToneMapping)
    vec3 acesFilmic(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    vec3 linearToSRGB(vec3 c) {
      vec3 lo = c * 12.92;
      vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
      return mix(lo, hi, step(vec3(0.0031308), c));
    }

    void main() {
      vec2 invRes = 1.0 / max(uResolution, vec2(320.0));
      vec2 dir = vUv - vec2(0.5);
      float dist = length(dir);
      vec3 col;
      if (uChromaticPx > 0.001 && dist > 0.20) {
        float edgeMask = smoothstep(0.20, 0.65, dist);
        vec2 pxOff = normalize(dir + vec2(1e-5)) * (min(0.4, uChromaticPx) * edgeMask) * invRes;
        col = vec3(
          texture2D(tDiffuse, vUv + pxOff).r,
          texture2D(tDiffuse, vUv).g,
          texture2D(tDiffuse, vUv - pxOff).b
        );
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      // CAS-style contrast-adaptive sharpen when dynamic resolution scale < 1.0
      if (uSharpen > 0.001) {
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, invRes.y)).rgb;
        vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, invRes.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(invRes.x, 0.0)).rgb;
        vec3 w = texture2D(tDiffuse, vUv - vec2(invRes.x, 0.0)).rgb;
        vec3 mn = min(col, min(min(n, s), min(e, w)));
        vec3 mx = max(col, max(max(n, s), max(e, w)));
        vec3 amp = clamp(min(mn, 2.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0);
        vec3 wt = -sqrt(amp) * (0.18 * uSharpen);
        col = max(vec3(0.0), (col + (n + s + e + w) * wt) / (1.0 + 4.0 * wt));
      }

      if (uMotionBlur > 0.005) {
        vec2 blurStep = dir * dist * uMotionBlur * 0.012;
        col += texture2D(tDiffuse, vUv - blurStep).rgb * 0.36;
        col += texture2D(tDiffuse, vUv - blurStep * 2.0).rgb * 0.18;
        col /= 1.54;
      }

      if (uClarity > 0.001) {
        vec2 o = invRes * 6.0;
        vec3 bl = 0.25 * (texture2D(tDiffuse, vUv + o).rgb + texture2D(tDiffuse, vUv - o).rgb
          + texture2D(tDiffuse, vUv + vec2(o.x, -o.y)).rgb + texture2D(tDiffuse, vUv + vec2(-o.x, o.y)).rgb);
        float l0 = dot(col, vec3(0.2126, 0.7152, 0.0722)), l1 = dot(bl, vec3(0.2126, 0.7152, 0.0722));
        col *= clamp(1.0 + (l0 - l1) / (l0 + l1 + 0.1) * uClarity, 0.82, 1.22);
      }
      if (uStreak > 0.001) {
        vec3 st = vec3(0.0);
        for (int i = 1; i <= 8; i++) {
          float fi = float(i);
          vec2 o = vec2(invRes.x * fi * fi * 1.6, 0.0);
          st += (max(texture2D(tDiffuse, vUv + o).rgb - 1.3, 0.0) + max(texture2D(tDiffuse, vUv - o).rgb - 1.3, 0.0)) * (1.0 - fi / 9.0);
        }
        col += min(st, vec3(5.0)) * vec3(0.5, 0.7, 1.0) * uStreak;
      }

      // 6.6: Photo Mode radial tilt-shift DOF blur
      if (uDof > 0.01) {
        float coc = smoothstep(0.18, 0.62, dist) * uDof * 5.0;
        if (coc > 0.05) {
          vec2 r = invRes * coc;
          vec3 b = col;
          b += texture2D(tDiffuse, vUv + vec2( r.x,  0.0)).rgb;
          b += texture2D(tDiffuse, vUv + vec2(-r.x,  0.0)).rgb;
          b += texture2D(tDiffuse, vUv + vec2( 0.0,  r.y)).rgb;
          b += texture2D(tDiffuse, vUv + vec2( 0.0, -r.y)).rgb;
          b += texture2D(tDiffuse, vUv + vec2( r.x,  r.y) * 0.7).rgb;
          b += texture2D(tDiffuse, vUv + vec2(-r.x, -r.y) * 0.7).rgb;
          b += texture2D(tDiffuse, vUv + vec2( r.x, -r.y) * 0.7).rgb;
          b += texture2D(tDiffuse, vUv + vec2(-r.x,  r.y) * 0.7).rgb;
          col = b / 9.0;
        }
      }

      col = max(col, vec3(0.0));
      col = max(vec3(0.0), col * uGain + uLift);
      col = pow(col, 1.0 / max(uGamma, vec3(0.2)));
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);
      // Vibrance (boosts dull colours most) + cool shadows / warm highlights
      float mx = max(col.r, max(col.g, col.b)), mn = min(col.r, min(col.g, col.b));
      float sat = clamp((mx - mn) / (mx + 1e-4), 0.0, 1.0);
      col = max(vec3(0.0), mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 1.0 + 0.16 * (1.0 - sat)));
      col *= mix(vec3(0.95, 0.99, 1.07), vec3(1.05, 1.0, 0.95), smoothstep(0.05, 0.7, dot(col, vec3(0.2126, 0.7152, 0.0722))));

      // 6.6: Photo Mode filter presets (1=Vivid, 2=Noir, 3=Sunset, 4=Cyber)
      if (uPhotoFilter > 0.5 && uPhotoFilter < 1.5) {
        float lv = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(lv), col, 1.38) * 1.06;
      } else if (uPhotoFilter >= 1.5 && uPhotoFilter < 2.5) {
        float ln = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = vec3(pow(clamp(ln, 0.0, 1.0), 1.15) * 1.08);
      } else if (uPhotoFilter >= 2.5 && uPhotoFilter < 3.5) {
        col *= vec3(1.18, 0.96, 0.80);
        col += vec3(0.03, 0.01, 0.0);
      } else if (uPhotoFilter >= 3.5) {
        col *= vec3(0.92, 1.04, 1.22);
        col += vec3(0.02, 0.0, 0.05);
      }

      float vig = smoothstep(0.95, 0.38, dist);
      col *= mix(1.0 - uVignette, 1.0, vig);

      if (uGrain > 0.0005) {
        float g = (rand(vUv * 512.0 + fract(uTime)) - 0.5) * min(0.03, uGrain);
        col += vec3(g);
      }

      if (uGrayscale > 0.5) {
        float gy = dot(max(col, vec3(0.0)), vec3(0.2126, 0.7152, 0.0722));
        col = vec3(gy);
      }

      col = acesFilmic(max(col, vec3(0.0)) * uExposure);
      col = linearToSRGB(col);
      col += (rand(gl_FragCoord.xy * 0.013) - 0.5) / 255.0; // dither: no sky banding
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

const GLOW_SCALES = { off: 0, low: 0.65, med: 1.0, high: 1.35 };

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.info.autoReset = false;

    const gl = this.renderer.getContext();
    this.timerExt = gl ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();
    this.currentEnvRT = null;
    this.studioEnvRT = null;

    this.quality = IS_PHONE ? 'low' : 'high';
    this.renderer.shadowMap.enabled = !IS_PHONE;
    this.glowSetting = 'low';
    this.postFxMode = 'clean';
    this.filmGrain = 0.0;
    this.aoEnabled = true;
    this.aaEnabled = true;
    this.motionBlurEnabled = false;
    this.grayscaleMode = false;

    this.mapBloom = { strength: 0.38, radius: 0.28, threshold: 0.92 };
    this.mapGrade = { lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1, 1, 1], saturation: 1.06 };
    this.autoScale = 1.0;
    this.slowTimeAcc = 0;
    this.fastTimeAcc = 0;
    this.frameTimeMs = 16.6;
    this.onQualityAutoDrop = null;

    // 1.4: First-launch 120-frame warm-up auto-preset picker
    this._warmup = null;

    this.composer = null;
    this.hdrTarget = null;
    this.aoPass = null;
    this.bloomPass = null;
    this.fxaaPass = null;
    this.gradePass = null;
    this.scene = null;
    this.camera = null;
  }

  startWarmup(onComplete) {
    this._warmup = { frames: 0, totalMs: 0, onComplete };
  }

  setExposure(val) {
    const exp = val || 1.02;
    this.renderer.toneMappingExposure = exp;
    if (this.gradePass) this.gradePass.uniforms.uExposure.value = exp;
  }

  setMapBloom(cfg) {
    this.mapBloom = cfg || { strength: 0.38, radius: 0.28, threshold: 0.92 };
    this._applyPassStates();
  }

  setMapColorGrade(grade) {
    this.mapGrade = grade || { lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1, 1, 1], saturation: 1.06 };
    if (this.gradePass) {
      this.gradePass.uniforms.uLift.value.set(...(this.mapGrade.lift || [0, 0, 0]));
      this.gradePass.uniforms.uGamma.value.set(...(this.mapGrade.gamma || [1, 1, 1]));
      this.gradePass.uniforms.uGain.value.set(...(this.mapGrade.gain || [1, 1, 1]));
      this.gradePass.uniforms.uSaturation.value = this.mapGrade.saturation ?? 1.06;
    }
  }

  setGlowSetting(level) {
    this.glowSetting = level in GLOW_SCALES ? level : 'low';
    this._applyPassStates();
  }

  setAO(enabled) {
    this.aoEnabled = !!enabled;
    this._applyPassStates();
  }

  setAA(enabled) {
    this.aaEnabled = !!enabled;
    this._applyPassStates();
  }

  setMotionBlur(enabled) {
    this.motionBlurEnabled = !!enabled;
  }

  setPostFxMode(mode) {
    this.postFxMode = (mode === 'cinematic') ? 'cinematic' : 'clean';
    this._applyPassStates();
  }

  setFilmGrain(val) {
    this.filmGrain = Math.max(0, Math.min(0.03, Number(val) || 0));
  }

  setGrayscale(enabled) {
    this.grayscaleMode = !!enabled;
    if (this.gradePass) this.gradePass.uniforms.uGrayscale.value = this.grayscaleMode ? 1.0 : 0.0;
  }

  setPhotoModeFX(dof = 0, filterIdx = 0) {
    this.photoDof = Math.max(0, Math.min(1, Number(dof) || 0));
    this.photoFilter = Math.max(0, Math.min(4, Number(filterIdx) || 0));
    if (this.gradePass) {
      this.gradePass.uniforms.uDof.value = this.photoDof;
      this.gradePass.uniforms.uPhotoFilter.value = this.photoFilter;
    }
  }

  _applyPassStates() {
    if (this.aoPass) {
      // Run 8-tap full-res AO only on high quality so medium stays smooth at 60 FPS
      this.aoPass.enabled = (this.quality === 'high') && this.aoEnabled && !IS_PHONE;
    }
    if (this.bloomPass) {
      const mult = GLOW_SCALES[this.glowSetting] ?? 0.65;
      this.bloomPass.enabled = (this.quality !== 'low') && mult > 0;
      this.bloomPass.strength = this.mapBloom.strength * mult * 0.85;
      this.bloomPass.radius = this.mapBloom.radius;
      this.bloomPass.threshold = this.mapBloom.threshold;
    }
    if (this.fxaaPass) {
      // FXAA on top of MSAA only smears detail on phone screens.
      this.fxaaPass.enabled = this.aaEnabled && !IS_PHONE;
    }
    if (this.gradePass) {
      this.gradePass.uniforms.uGrayscale.value = this.grayscaleMode ? 1.0 : 0.0;
      this.gradePass.uniforms.uExposure.value = this.renderer.toneMappingExposure || 1.02;
      // Enable CAS sharpening whenever dynamic resolution scale < 1.0
      this.gradePass.uniforms.uSharpen.value = this.autoScale < 0.99 ? Math.min(1.0, (1.0 - this.autoScale) * 3.5) : 0.0;
    }
  }

  generateEnvFromSky(skyMesh, map = null) {
    if (this.currentEnvRT) {
      this.currentEnvRT.dispose();
      this.currentEnvRT = null;
    }
    const envScene = new THREE.Scene();
    const clone = skyMesh.clone();
    clone.scale.setScalar(0.05);
    envScene.add(clone);

    const sunDir = new THREE.Vector3(...(map?.sunPos || [110, 140, -90])).normalize();
    const sunCol = new THREE.Color(map?.palette?.sun || '#fff7d6');
    const accCol = new THREE.Color(map?.palette?.accent || '#38bdf8');
    const tmpGeos = [];
    const tmpMats = [];
    const addCard = (w, h, pos, color, intensity) => {
      const g = new THREE.PlaneGeometry(w, h);
      const m = new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(intensity), side: THREE.DoubleSide });
      const card = new THREE.Mesh(g, m);
      card.position.copy(pos);
      card.lookAt(0, 0, 0);
      envScene.add(card);
      tmpGeos.push(g); tmpMats.push(m);
    };
    addCard(10, 10, sunDir.clone().multiplyScalar(32), sunCol, 4.5);
    addCard(38, 12, new THREE.Vector3(0, 28, 0), new THREE.Color(map?.palette?.hemiSky || '#e0f2fe'), 1.8);
    addCard(32, 6, new THREE.Vector3(-sunDir.x * 26, 7, -sunDir.z * 26), accCol, 1.6);
    addCard(30, 5, new THREE.Vector3(sunDir.z * 26, 5, -sunDir.x * 26), sunCol, 1.2);

    addCard(44, 1.4, new THREE.Vector3(0, 13, 30), new THREE.Color('#ffffff'), 2.4);
    addCard(44, 1.4, new THREE.Vector3(0, 17, -30), sunCol, 2.0);

    this.currentEnvRT = this.pmrem.fromScene(envScene, 0.025);
    for (const g of tmpGeos) g.dispose();
    for (const m of tmpMats) m.dispose();
    return this.currentEnvRT.texture;
  }

  generateStudioEnv() {
    if (this.studioEnvRT) return this.studioEnvRT.texture;
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color('#090d16');
    const tmpGeos = [];
    const tmpMats = [];
    const addStrip = (w, h, x, y, z, hex, mult) => {
      const g = new THREE.PlaneGeometry(w, h);
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(mult), side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.lookAt(0, 0, 0);
      envScene.add(mesh);
      tmpGeos.push(g); tmpMats.push(m);
    };
    addStrip(22, 4, 0, 14, 2, '#ffffff', 3.4);
    addStrip(16, 3, -14, 6, 8, '#bae6fd', 2.4);
    addStrip(16, 3, 14, 5, -8, '#fef3c7', 2.2);
    addStrip(24, 2, 0, 2, -16, '#38bdf8', 1.8);
    this.studioEnvRT = this.pmrem.fromScene(envScene, 0.02);
    for (const g of tmpGeos) g.dispose();
    for (const m of tmpMats) m.dispose();
    return this.studioEnvRT.texture;
  }

  attach(scene, camera) {
    this._disposeComposer();
    this.scene = scene;
    this.camera = camera;

    this._applyAnisotropy();
    this.setMapColorGrade(this.mapGrade);
    this.setQuality(this.quality);
  }

  _applyAnisotropy() {
    if (!this.scene) return;
    // Max anisotropic filtering: crisp road and ground at grazing angles (capped on Low to save bandwidth)
    const max = this.renderer.capabilities.getMaxAnisotropy();
    const aniso = this.quality === 'low' ? Math.min(IS_PHONE ? 8 : 4, max) : max;
    this.scene.traverse((o) => {
      for (const m of [].concat(o.material || [])) {
        for (const k of ['map', 'normalMap', 'roughnessMap', 'emissiveMap']) {
          const t = m[k];
          if (t && t.image && !t.isRenderTargetTexture && t.anisotropy < aniso) { t.anisotropy = aniso; t.needsUpdate = true; }
        }
      }
    });
  }

  // Post-processing buffers are only allocated for Medium/High: Low draws straight to the screen.
  _disposeComposer() {
    for (const pass of [this.aoPass, this.bloomPass, this.fxaaPass, this.gradePass]) pass?.dispose?.();
    this.composer?.dispose();
    this.hdrTarget?.dispose();
    this.composer = this.hdrTarget = this.aoPass = this.bloomPass = this.fxaaPass = this.gradePass = null;
  }

  _buildComposer() {
    const { scene, camera } = this;
    const w = Math.max(320, window.innerWidth);
    const h = Math.max(240, window.innerHeight);
    this.hdrTarget = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 0 });
    this.composer = new EffectComposer(this.renderer, this.hdrTarget);
    // Optimized pipeline: RenderPass -> Half-Res AO -> Half-Res 5-Mip Bloom -> Edge AA -> Unified Output (Grade+Vignette+Grain+CA+CAS+ACES+sRGB)
    this.composer.addPass(new RenderPass(scene, camera));
    this.aoPass = new ShaderPass(SubtleAOShader);
    this.composer.addPass(this.aoPass);
    // Half-resolution bloom (UnrealBloomPass uses nMips=5 internally)
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(160, Math.floor(w * 0.5)), Math.max(120, Math.floor(h * 0.5))),
      this.mapBloom.strength,
      this.mapBloom.radius,
      this.mapBloom.threshold
    );
    this.composer.addPass(this.bloomPass);
    this.fxaaPass = new ShaderPass(EdgeAAShader);
    this.composer.addPass(this.fxaaPass);
    this.gradePass = new ShaderPass(UnifiedOutputShader);
    this.composer.addPass(this.gradePass);

    this.setMapColorGrade(this.mapGrade);
    this.setPhotoModeFX(this.photoDof, this.photoFilter);
  }

  setQuality(level) {
    this.quality = level;
    document.body.classList.toggle('q-low', level === 'low');
    this.renderer.shadowMap.enabled = (level !== 'low');
    if (level === 'low') this._disposeComposer();
    else if (!this.composer && this.scene) { this._buildComposer(); this._applyAnisotropy(); }
    // Phones use MSAA on Medium too (cheap on tile GPUs, sharper than a post-process edge blur).
    const s = level === 'high' || (IS_PHONE && level === 'med') ? 2 : 0;
    for (const rt of [this.composer?.renderTarget1, this.composer?.renderTarget2]) {
      if (rt && rt.samples !== s) { rt.samples = s; rt.dispose(); }
    }
    this.autoScale = IS_PHONE ? 1.0 : level === 'low' ? 0.80 : level === 'med' ? 0.95 : 1.0;
    this.slowTimeAcc = 0;
    this.fastTimeAcc = 0;
    this._applyPassStates();
    this.resize();
  }

  resize() {
    const w = Math.max(320, window.innerWidth);
    const h = Math.max(240, window.innerHeight);
    // Phone screens are 2.5-3x dense, so desktop caps look soft there.
    const caps = IS_PHONE ? { low: 1.25, med: 1.6, high: 2.0 } : { low: 1.0, med: 1.25, high: 1.5 };
    const maxDpr = caps[this.quality] || 1.5;
    const floor = IS_PHONE ? 0.8 : this.quality === 'low' ? 0.65 : 0.70;
    const clampedScale = Math.max(floor, Math.min(1.0, this.autoScale));
    const dpr = Math.max(floor, Math.min(window.devicePixelRatio || 1, maxDpr) * clampedScale);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    if (this.camera) {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    const rw = w * dpr;
    const rh = h * dpr;
    if (this.aoPass) this.aoPass.uniforms.uResolution.value.set(rw * 0.5, rh * 0.5);
    if (this.bloomPass) this.bloomPass.setSize(Math.max(160, Math.floor(w * 0.5)), Math.max(120, Math.floor(h * 0.5)));
    if (this.fxaaPass) this.fxaaPass.uniforms.uResolution.value.set(rw, rh);
    if (this.gradePass) {
      this.gradePass.uniforms.uResolution.value.set(rw, rh);
      this.gradePass.uniforms.uSharpen.value = clampedScale < 0.99 ? Math.min(1.0, (1.0 - clampedScale) * 3.5) : 0.0;
    }
  }

  // 1.4: Dynamic resolution floor 0.70 in 0.05 steps, slow recovery; High drops to Medium if scale < 0.85
  trackFrameTime(dtMs, sunLight = null) {
    this.frameTimeMs = this.frameTimeMs * 0.9 + dtMs * 0.1;

    if (this._warmup) {
      this._warmup.frames += 1;
      this._warmup.totalMs += dtMs;
      if (this._warmup.frames >= 120) {
        const avg = this._warmup.totalMs / this._warmup.frames;
        const picked = avg <= 17.5 ? 'high' : avg <= 24.5 ? 'med' : 'low';
        const cb = this._warmup.onComplete;
        this._warmup = null;
        if (picked !== this.quality) {
          this.setQuality(picked);
          if (cb) cb(picked, avg);
        } else if (cb) {
          cb(picked, avg);
        }
      }
      return;
    }

    if (this.quality === 'low') {
      // Phones: trade resolution for frame rate if Low still can't hold ~45 fps.
      if (!IS_PHONE) return;
      const slow = this.frameTimeMs > 22.0;
      const fast = this.frameTimeMs < 17.3;
      this.slowTimeAcc = slow ? this.slowTimeAcc + dtMs / 1000 : 0;
      this.fastTimeAcc = fast ? this.fastTimeAcc + dtMs / 1000 : 0;
      const step = this.slowTimeAcc >= 1.0 ? -0.05 : this.fastTimeAcc >= 5.0 ? 0.05 : 0;
      if (!step) return;
      this.slowTimeAcc = this.fastTimeAcc = 0;
      const next = Math.max(0.8, Math.min(1.0, Math.round((this.autoScale + step) * 100) / 100));
      if (next !== this.autoScale) { this.autoScale = next; this.resize(); }
      return;
    }
    if (this.frameTimeMs > 19.0) {
      this.slowTimeAcc += dtMs / 1000;
      this.fastTimeAcc = 0;
      // Each step reallocates buffers (a visible hitch), so phones wait longer before stepping.
      if (this.slowTimeAcc >= (IS_PHONE ? 1.5 : 0.6)) {
        this.slowTimeAcc = 0;
        const nextScale = Math.max(IS_PHONE ? 0.8 : 0.70, Math.round((this.autoScale - 0.05) * 100) / 100);
        if (this.allowPresetDrop && nextScale < 0.85) {
          // Drop High -> Medium rather than running High blurry below 0.85
          this.setQuality('med');
          if (sunLight && sunLight.shadow && sunLight.shadow.mapSize.x !== 1024) {
            sunLight.shadow.mapSize.set(1024, 1024);
            if (sunLight.shadow.map) { sunLight.shadow.map.dispose(); sunLight.shadow.map = null; }
          }
          if (this.onQualityAutoDrop) this.onQualityAutoDrop('med');
          return;
        }
        if (nextScale !== this.autoScale) {
          this.autoScale = nextScale;
          this._applyPassStates();
          this.resize();
        }
      }
    } else if (this.frameTimeMs < 17.3) {
      this.fastTimeAcc += dtMs / 1000;
      this.slowTimeAcc = Math.max(0, this.slowTimeAcc - dtMs / 2000);
      const maxScale = this.quality === 'med' && !IS_PHONE ? 0.95 : 1.0;
      if (this.fastTimeAcc >= 4.0 && this.autoScale < maxScale) {
        this.fastTimeAcc = 0;
        this.autoScale = Math.min(maxScale, Math.round((this.autoScale + 0.05) * 100) / 100);
        this._applyPassStates();
        this.resize();
      }
    }
  }

  trackFps(fps, sunLight = null) {
    this.trackFrameTime(1000 / Math.max(10, fps), sunLight);
  }

  // 1.4: Measure per-pass cost via toggle-pass timing (and report timer query availability)
  profilePasses(samples = 12) {
    if (!this.scene || !this.camera || !this.composer) return null;
    const gl = this.renderer.getContext();
    const prev = {
      ao: this.aoPass?.enabled,
      bloom: this.bloomPass?.enabled,
      aa: this.fxaaPass?.enabled,
      grade: this.gradePass?.enabled,
    };
    const measure = (fn) => {
      if (gl) gl.finish();
      const t0 = performance.now();
      for (let i = 0; i < samples; i++) fn();
      if (gl) gl.finish();
      return (performance.now() - t0) / samples;
    };
    const setOnly = (ao, bloom, aa, grade) => {
      if (this.aoPass) this.aoPass.enabled = ao;
      if (this.bloomPass) this.bloomPass.enabled = bloom;
      if (this.fxaaPass) this.fxaaPass.enabled = aa;
      if (this.gradePass) this.gradePass.enabled = grade;
    };
    const baseMs = measure(() => {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.render(this.scene, this.camera);
    });
    setOnly(false, false, false, true);
    const outTotal = measure(() => { this.renderer.toneMapping = THREE.NoToneMapping; this.composer.render(); });
    setOnly(true, false, false, true);
    const aoTotal = measure(() => { this.renderer.toneMapping = THREE.NoToneMapping; this.composer.render(); });
    setOnly(false, true, false, true);
    const bloomTotal = measure(() => { this.renderer.toneMapping = THREE.NoToneMapping; this.composer.render(); });
    setOnly(false, false, true, true);
    const aaTotal = measure(() => { this.renderer.toneMapping = THREE.NoToneMapping; this.composer.render(); });
    setOnly(prev.ao, prev.bloom, prev.aa, prev.grade);
    const fullMs = measure(() => { this.renderer.toneMapping = THREE.NoToneMapping; this.composer.render(); });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    return {
      timerQuerySupported: !!this.timerExt,
      quality: this.quality,
      scale: this.autoScale,
      sceneMs: +baseMs.toFixed(2),
      outputMs: +Math.max(0, outTotal - baseMs).toFixed(2),
      aoMs: +Math.max(0, aoTotal - outTotal).toFixed(2),
      bloomMs: +Math.max(0, bloomTotal - outTotal).toFixed(2),
      aaMs: +Math.max(0, aaTotal - outTotal).toFixed(2),
      fullFrameMs: +fullMs.toFixed(2),
    };
  }

  _computeBreakdown() {
    const b = { terrain: 0, road: 0, props: 0, player: 0, rivals: 0, particles: 0, sky: 0, shadow: 0, post: 0 };
    if (this.scene) {
      const shadowOn = this.renderer.shadowMap.enabled;
      this.scene.traverseVisible((obj) => {
        if (!obj.isMesh && !obj.isPoints && !obj.isSprite && !obj.isLine) return;
        const n = (obj.name || '').toLowerCase();
        if (n.includes('terrain')) b.terrain++;
        else if (n.includes('road') || n.includes('curb') || n.includes('rail') || n.includes('bridge') || n.includes('ramp') || n.includes('gantry') || n.includes('split') || n.includes('hazard')) b.road++;
        else if (n.includes('player')) b.player++;
        else if (n.includes('rival')) b.rivals++;
        else if (n.startsWith('fx-') || obj.isPoints) b.particles++;
        else if (n.includes('sky') || n.includes('horizon') || n.includes('earth') || n.includes('volcano')) b.sky++;
        else b.props++;
        if (shadowOn && obj.castShadow) b.shadow++;
      });
    }
    if (this.quality !== 'low' && this.composer) {
      let p = 1;
      if (this.aoPass?.enabled) p++;
      if (this.bloomPass?.enabled) p += 11;
      if (this.fxaaPass?.enabled) p++;
      b.post = p;
    }
    return b;
  }

  getRenderStats(withBreakdown = false) {
    const info = this.renderer.info;
    return {
      calls: info.render.calls,
      triangles: info.render.triangles,
      textures: info.memory.textures,
      scale: this.autoScale,
      ms: this.frameTimeMs,
      breakdown: withBreakdown ? this._computeBreakdown() : null,
    };
  }

  render(speedNorm = 0, nitroIntensity = 0) {
    if (!this.scene || !this.camera) return;
    this.renderer.info.reset();
    if (this.quality === 'low' || !this.composer) {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.render(this.scene, this.camera);
      return;
    }
    if (this.gradePass) {
      const isCin = this.postFxMode === 'cinematic';
      this.gradePass.uniforms.uMotionBlur.value = this.motionBlurEnabled ? Math.min(0.9, nitroIntensity * 0.65 + Math.max(0, speedNorm - 0.6) * 0.6) : 0.0;
      this.gradePass.uniforms.uChromaticPx.value = isCin ? Math.min(0.4, nitroIntensity * 0.4) : 0.0;
      this.gradePass.uniforms.uVignette.value = (isCin ? 0.18 : 0.08) + Math.min(0.10, speedNorm * 0.06 + nitroIntensity * 0.04);
      this.gradePass.uniforms.uGrain.value = this.filmGrain;
      this.gradePass.uniforms.uStreak.value = this.quality === 'high' && this.glowSetting !== 'off' ? 0.045 : 0.0;
      this.gradePass.uniforms.uTime.value = performance.now() * 0.001;
    }
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.composer.render();
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
  }
}

export function disposeScene(scene) {
  if (!scene) return;
  scene.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        for (const k of Object.keys(m)) {
          const val = m[k];
          if (val && val.isTexture) val.dispose();
        }
        m.dispose();
      }
    }
  });
  scene.clear();
  scene.fog = null;
  scene.background = null;
  scene.environment = null;
}
