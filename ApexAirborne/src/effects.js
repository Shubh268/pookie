// Particle & VFX Manager (1 draw call per system, deterministic cosmetic RNG):
// - A1: Pooled additive soft-sprite exhaust flames (Lv1/2/3 ~1.5/2.5/3.5m, white-hot -> map accent)
// - A1: Flat world-space boost ribbons along car path behind taillights (~1.5s fade, never upright)
// - A7: Wheel-only low dust (<= 1.5m), speed-scaled continuous sparks (< 0.5m spacing, 0.6s fade)
// - A7: ALL particle shaders fade smoothly to 0 within 5m of camera (zero lens-edge blobs!)
import * as THREE from 'three';
import { createRng } from './rng.js';

const PARTICLE_VERT = `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float camDist = max(0.01, -mv.z);
    // Strictly fade to 0 within 5m of camera so no blob ever covers the screen!
    float nearFade = smoothstep(2.2, 5.0, camDist);
    vAlpha = aAlpha * nearFade;
    vColor = aColor;
    gl_PointSize = clamp(aSize * (320.0 / camDist), 0.0, 96.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const PARTICLE_FRAG = `
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vec2 d = gl_PointCoord - vec2(0.5);
    float r = length(d) * 2.0;
    if (r > 1.0) discard;
    float soft = pow(max(0.0, 1.0 - r), 2.1);
    float a = soft * vAlpha;
    if (a < 0.008) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

function createPointPool(maxCount, additive, name) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(maxCount * 3);
  const col = new Float32Array(maxCount * 3);
  const size = new Float32Array(maxCount);
  const alpha = new Float32Array(maxCount);
  pos.fill(99999);

  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));

  const mat = new THREE.ShaderMaterial({
    vertexShader: PARTICLE_VERT,
    fragmentShader: PARTICLE_FRAG,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });

  const mesh = new THREE.Points(geo, mat);
  mesh.name = name;
  mesh.frustumCulled = false;

  const vel = Array.from({ length: maxCount }, () => new THREE.Vector3());
  const life = new Float32Array(maxCount);
  const maxLife = new Float32Array(maxCount);
  const startSize = new Float32Array(maxCount);
  const endSize = new Float32Array(maxCount);
  const baseCol = Array.from({ length: maxCount }, () => new THREE.Color(1, 1, 1));
  const endCol = Array.from({ length: maxCount }, () => new THREE.Color(1, 1, 1));
  const baseAlpha = new Float32Array(maxCount);

  return {
    mesh, geo, mat, maxCount, cursor: 0,
    pos, col, size, alpha, vel, life, maxLife, startSize, endSize, baseCol, endCol, baseAlpha,
  };
}

function spawnParticle(pool, p, v, life, s0, s1, c0, c1, a0 = 0.9) {
  const i = pool.cursor;
  pool.cursor = (pool.cursor + 1) % pool.maxCount;
  pool.pos[i * 3] = p.x;
  pool.pos[i * 3 + 1] = p.y;
  pool.pos[i * 3 + 2] = p.z;
  pool.vel[i].copy(v);
  pool.life[i] = life;
  pool.maxLife[i] = life;
  pool.startSize[i] = s0;
  pool.endSize[i] = s1;
  pool.baseCol[i].copy(c0);
  pool.endCol[i].copy(c1);
  pool.baseAlpha[i] = a0;
  pool.size[i] = s0;
  pool.alpha[i] = a0;
  pool.col[i * 3] = c0.r;
  pool.col[i * 3 + 1] = c0.g;
  pool.col[i * 3 + 2] = c0.b;
}

function stepPool(pool, dt, gravity) {
  let active = false;
  for (let i = 0; i < pool.maxCount; i++) {
    if (pool.life[i] <= 0) continue;
    active = true;
    pool.life[i] -= dt;
    if (pool.life[i] <= 0) {
      pool.pos[i * 3 + 1] = 99999;
      pool.alpha[i] = 0;
      pool.size[i] = 0;
      continue;
    }
    const t = 1 - pool.life[i] / pool.maxLife[i];
    pool.vel[i].y -= gravity * dt;
    pool.pos[i * 3] += pool.vel[i].x * dt;
    pool.pos[i * 3 + 1] += pool.vel[i].y * dt;
    pool.pos[i * 3 + 2] += pool.vel[i].z * dt;
    pool.size[i] = pool.startSize[i] + (pool.endSize[i] - pool.startSize[i]) * t;
    pool.alpha[i] = pool.baseAlpha[i] * (1 - t) * (1 - t * 0.35);
    const c0 = pool.baseCol[i], c1 = pool.endCol[i];
    pool.col[i * 3] = c0.r + (c1.r - c0.r) * t;
    pool.col[i * 3 + 1] = c0.g + (c1.g - c0.g) * t;
    pool.col[i * 3 + 2] = c0.b + (c1.b - c0.b) * t;
  }
  if (active) {
    pool.geo.attributes.position.needsUpdate = true;
    pool.geo.attributes.aColor.needsUpdate = true;
    pool.geo.attributes.aSize.needsUpdate = true;
    pool.geo.attributes.aAlpha.needsUpdate = true;
  }
}

// A1: Flat world-space boost ribbons along car path behind taillights (1 draw call for both ribbons!)
const RIBBON_SEGS = 44;
class DualBoostRibbon {
  constructor(accentHex) {
    this.trails = [[], []]; // left, right: [{ pos, right, age }]
    const vertsPerTrail = RIBBON_SEGS * 2;
    const totalVerts = vertsPerTrail * 2;
    this.positions = new Float32Array(totalVerts * 3);
    this.colors = new Float32Array(totalVerts * 4);
    const indices = [];
    for (let t = 0; t < 2; t++) {
      const base = t * vertsPerTrail;
      for (let i = 0; i < RIBBON_SEGS - 1; i++) {
        const a = base + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 4));
    this.geo.setIndex(indices);
    this.mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.name = 'fx-boost-ribbons';
    this.mesh.frustumCulled = false;
    this.accent = new THREE.Color(accentHex || '#00f5ff');
    this.sampleAccum = 0;
  }

  update(dt, player, playerMesh) {
    for (let s = 0; s < 2; s++) {
      const arr = this.trails[s];
      for (let i = arr.length - 1; i >= 0; i--) {
        arr[i].age += dt;
        if (arr[i].age > 1.5) arr.splice(i, 1);
      }
    }

    this.sampleAccum += dt;
    const active = player && playerMesh && player.wreckTimer <= 0 && (player.nitroActive || player.speed > 76);
    if (active && this.sampleAccum >= 0.025) {
      this.sampleAccum = 0;
      const offs = playerMesh.userData?.tailOffsets;
      if (offs) {
        // Horizontal right vector so ribbon ALWAYS lies flat along the car's path (never upright!)
        const flatRight = player.right.clone();
        flatRight.y *= 0.15;
        if (flatRight.lengthSq() < 0.01) flatRight.set(1, 0, 0);
        flatRight.normalize();
        for (let s = 0; s < 2; s++) {
          const wp = offs[s].clone().applyQuaternion(player.quaternion).add(player.position);
          const arr = this.trails[s];
          arr.unshift({ pos: wp, right: flatRight.clone(), age: 0, nitro: player.nitroActive, lvl: player.nitroLevel });
          if (arr.length > RIBBON_SEGS) arr.pop();
        }
      }
    }

    // Write ribbon vertices
    const col = this.accent;
    for (let s = 0; s < 2; s++) {
      const arr = this.trails[s];
      const baseV = s * RIBBON_SEGS * 2;
      for (let i = 0; i < RIBBON_SEGS; i++) {
        const vi = (baseV + i * 2);
        const pt = arr[Math.min(i, Math.max(0, arr.length - 1))];
        if (!pt || arr.length < 2) {
          this.positions[vi * 3] = 99999; this.positions[vi * 3 + 1] = 99999; this.positions[vi * 3 + 2] = 99999;
          this.positions[(vi + 1) * 3] = 99999; this.positions[(vi + 1) * 3 + 1] = 99999; this.positions[(vi + 1) * 3 + 2] = 99999;
          this.colors[vi * 4 + 3] = 0; this.colors[(vi + 1) * 4 + 3] = 0;
          continue;
        }
        const frac = i / (RIBBON_SEGS - 1);
        const fade = Math.max(0, 1 - pt.age / 1.5) * (1 - frac);
        const halfW = (pt.nitro ? 0.24 : 0.12) * (1 - frac * 0.85);
        const p = pt.pos;
        const r = pt.right;
        this.positions[vi * 3] = p.x - r.x * halfW;
        this.positions[vi * 3 + 1] = p.y - r.y * halfW;
        this.positions[vi * 3 + 2] = p.z - r.z * halfW;
        this.positions[(vi + 1) * 3] = p.x + r.x * halfW;
        this.positions[(vi + 1) * 3 + 1] = p.y + r.y * halfW;
        this.positions[(vi + 1) * 3 + 2] = p.z + r.z * halfW;

        const a = fade * (pt.nitro ? 0.55 : 0.22);
        const cr = pt.lvl >= 3 ? 1.0 : col.r;
        const cg = pt.lvl >= 3 ? 0.25 : col.g;
        const cb = pt.lvl >= 3 ? 0.75 : col.b;
        this.colors[vi * 4] = cr; this.colors[vi * 4 + 1] = cg; this.colors[vi * 4 + 2] = cb; this.colors[vi * 4 + 3] = a;
        this.colors[(vi + 1) * 4] = cr; this.colors[(vi + 1) * 4 + 1] = cg; this.colors[(vi + 1) * 4 + 2] = cb; this.colors[(vi + 1) * 4 + 3] = a;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
  }
}

export class EffectsManager {
  constructor(scene, map, speedCanvas, rng = null, weatherOverride = null) {
    this.scene = scene;
    this.map = map;
    this.speedCanvas = speedCanvas;
    this.speedCtx = speedCanvas ? speedCanvas.getContext('2d') : null;
    this.rng = rng || createRng(`FX|${map.id}`);
    this.accentCol = new THREE.Color(map.palette.accent || '#00f5ff');
    this.whiteHot = new THREE.Color('#ffffff');

    // 6.3: Persistent pooled tyre marks on racing line (~10s fade, 1 draw call)
    const TYRE_CAP = 320;
    this.tyreMarks = {
      cap: TYRE_CAP,
      cursor: 0,
      ages: new Float32Array(TYRE_CAP).fill(99),
      pos: Array.from({ length: TYRE_CAP }, () => new THREE.Vector3(0, -9999, 0)),
      yaw: new Float32Array(TYRE_CAP),
      dummy: new THREE.Object3D(),
      geo: new THREE.PlaneGeometry(0.32, 1.35),
      mat: new THREE.MeshBasicMaterial({ color: '#090b10', transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }),
      accum: 0,
    };
    this.tyreMarks.geo.rotateX(-Math.PI * 0.5);
    this.tyreMarks.mesh = new THREE.InstancedMesh(this.tyreMarks.geo, this.tyreMarks.mat, TYRE_CAP);
    this.tyreMarks.mesh.name = 'fx-tyre-marks';
    this.tyreMarks.mesh.frustumCulled = false;
    const hideM = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < TYRE_CAP; i++) this.tyreMarks.mesh.setMatrixAt(i, hideM);
    this.tyreMarks.mesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.tyreMarks.mesh);

    // 1 draw call per particle system
    this.exhaustPool = createPointPool(280, true, 'fx-exhaust-flames');
    this.sparkPool = createPointPool(320, true, 'fx-sparks');
    this.dustPool = createPointPool(180, false, 'fx-dust');
    this.ribbon = new DualBoostRibbon(map.palette.accent);

    this.scene.add(this.exhaustPool.mesh, this.sparkPool.mesh, this.dustPool.mesh, this.ribbon.mesh);

    this.weatherType = weatherOverride !== null ? weatherOverride : map.weather;
    this.weatherPoints = null;
    this._initWeather();
    this._sparkAccum = 0;
    this._dmgAccum = 0;
  }

  _initWeather() {
    if (!this.weatherType || this.weatherType === 'none') return;
    const count = 220;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const alpha = new Float32Array(count);
    const c = new THREE.Color(
      this.weatherType === 'snow' ? '#e0f2fe'
      : this.weatherType === 'rain' ? '#93c5fd'
      : this.weatherType === 'ash' ? '#fb923c'
      : this.weatherType === 'sand' ? '#fde68a'
      : '#a5f3fc'
    );
    const sz = this.weatherType === 'snow' ? 0.45 : this.weatherType === 'rain' ? 0.30 : 0.38;
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (this.rng.next() - 0.5) * 68;
      pos[i * 3 + 1] = this.rng.next() * 22;
      pos[i * 3 + 2] = (this.rng.next() - 0.5) * 68;
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      size[i] = sz;
      alpha[i] = 0.55;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.weatherPoints = new THREE.Points(geo, mat);
    this.weatherPoints.name = 'fx-weather';
    this.weatherPoints.frustumCulled = false;
    this.weatherPos = pos;
    this.scene.add(this.weatherPoints);
  }

  emitBurst(pos, hexColor, count = 16, speed = 10, life = 0.6) {
    const c0 = this.whiteHot;
    const c1 = new THREE.Color(hexColor);
    const v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      v.set(
        (this.rng.next() - 0.5) * speed,
        this.rng.next() * speed * 0.45 + 1.0,
        (this.rng.next() - 0.5) * speed
      );
      const p = pos.clone().add(new THREE.Vector3((this.rng.next() - 0.5) * 0.5, this.rng.next() * 0.25, (this.rng.next() - 0.5) * 0.5));
      spawnParticle(this.sparkPool, p, v, life * (0.75 + this.rng.next() * 0.35), 0.42, 0.04, c0, c1, 0.92);
    }
  }

  // A7 + 4.1: Distinct landing grade bursts (PERFECT / GOOD / SLOPPY)
  emitLandingDust(player, grade = 'GOOD') {
    if (!player) return;
    const c0 = new THREE.Color(grade === 'SLOPPY' ? '#94a3b8' : '#64748b');
    const c1 = new THREE.Color('#334155');
    const v = new THREE.Vector3();
    for (const side of [-0.95, 0.95]) {
      const wp = player.position.clone()
        .addScaledVector(player.right, side)
        .addScaledVector(player.tangent, -1.3)
        .addScaledVector(player.up, 0.18);
      const n = grade === 'SLOPPY' ? 5 : 3;
      for (let k = 0; k < n; k++) {
        v.set((this.rng.next() - 0.5) * 2.4, 0.25 + this.rng.next() * 0.35, (this.rng.next() - 0.5) * 2.4);
        spawnParticle(this.dustPool, wp, v, 0.42, 0.55, 1.35, c0, c1, 0.26);
      }
    }
    if (grade === 'PERFECT') {
      this.emitBurst(player.position, '#00f5ff', 18, 11, 0.55);
      this.emitBurst(player.position, '#facc15', 10, 8, 0.45);
    } else if (grade === 'GOOD') {
      this.emitBurst(player.position, '#22c55e', 10, 8, 0.42);
    } else if (grade === 'SLOPPY') {
      this.emitBurst(player.position, '#fb923c', 16, 10, 0.52);
    }
  }

  // 4.4 Dramatic wreck explosion (fireball + dark smoke)
  emitWreckExplosion(pos) {
    if (!pos) return;
    this.emitBurst(pos, '#ff4500', 26, 15, 0.72);
    this.emitBurst(pos, '#facc15', 16, 11, 0.55);
    const s0 = new THREE.Color('#334155');
    const s1 = new THREE.Color('#0f172a');
    const v = new THREE.Vector3();
    for (let i = 0; i < 12; i++) {
      v.set((this.rng.next() - 0.5) * 6, 1.8 + this.rng.next() * 3.5, (this.rng.next() - 0.5) * 6);
      spawnParticle(this.dustPool, pos, v, 0.78, 0.85, 1.9, s0, s1, 0.45);
    }
  }

  emitSparks(pos, count = 10) {
    this.emitBurst(pos, '#facc15', count, 9, 0.55);
  }

  // A1: Pooled additive soft-sprite exhaust flames (length ~1.5m / 2.5m / 3.5m for Lv1/2/3)
  _emitExhaustForRacer(racer, mesh) {
    if (!racer || !mesh || !racer.nitroActive || racer.wreckTimer > 0) return;
    const offs = mesh.userData?.exhaustOffsets;
    if (!offs) return;
    const lvl = Math.max(1, Math.min(4, racer.nitroLevel || 1));
    const targetLen = lvl === 1 ? 1.5 : lvl === 2 ? 2.5 : 3.5;
    const life = 0.14 + lvl * 0.02;
    const jetSpeed = targetLen / life;
    const backDir = racer.tangent.clone().negate();
    const coreCol = this.whiteHot;
    const tipCol = lvl === 2 ? new THREE.Color('#ff8c1a') : lvl >= 3 ? this.accentCol : new THREE.Color('#38bdf8');
    const v = new THREE.Vector3();
    const p = new THREE.Vector3();

    for (const off of offs) {
      p.copy(off).applyQuaternion(racer.quaternion).add(racer.position);
      // 2 sub-steps along exhaust axis for smooth flicker with zero base disc
      for (let k = 0; k < 2; k++) {
        const frac = k * 0.45 + this.rng.next() * 0.25;
        const spPos = p.clone().addScaledVector(backDir, frac * 0.35);
        v.copy(backDir).multiplyScalar(jetSpeed * (0.88 + this.rng.next() * 0.24));
        v.addScaledVector(racer.right, (this.rng.next() - 0.5) * 0.55);
        v.addScaledVector(racer.up, (this.rng.next() - 0.5) * 0.45);
        const s0 = 0.6 + lvl * 0.14;
        spawnParticle(this.exhaustPool, spPos, v, life * (0.85 + this.rng.next() * 0.25), s0, 0.05, coreCol, tipCol, 0.88);
      }
    }
  }

  update(dt, player, quality = 'high', allRacers = null, racerMeshes = null, integrityPct = 100) {
    const playerMesh = (allRacers && racerMeshes) ? racerMeshes[allRacers.indexOf(player)] : null;

    // A1: Exhaust flames for player + nitro rivals
    if (allRacers && racerMeshes) {
      for (let i = 0; i < allRacers.length; i++) {
        if (allRacers[i].nitroActive) {
          this._emitExhaustForRacer(allRacers[i], racerMeshes[i]);
        }
      }
    }

    // A1: Flat boost ribbons behind player taillights
    this.ribbon.update(dt, player, playerMesh);

    if (player && player.wreckTimer <= 0) {
      // A7: Dust ONLY at grounded rear wheels during drift (low to ground, <= 1.4m radius)
      if (player.drifting && !player.stunt.airborne && player.y < 0.25) {
        const dustCol = new THREE.Color('#64748b');
        const dustEnd = new THREE.Color('#1e293b');
        const v = new THREE.Vector3();
        for (const side of [-0.92, 0.92]) {
          const wheelPos = player.position.clone()
            .addScaledVector(player.right, side)
            .addScaledVector(player.tangent, -1.35)
            .addScaledVector(player.up, 0.16);
          v.set((this.rng.next() - 0.5) * 1.4, 0.15 + this.rng.next() * 0.25, (this.rng.next() - 0.5) * 1.4);
          spawnParticle(this.dustPool, wheelPos, v, 0.36, 0.48, 1.25, dustCol, dustEnd, 0.22);
        }
      }

      // 4.2 Drift sparks colored by charge level (blue Lv1 / orange Lv2 / purple Lv3)
      if (player.nitroActive || (player.drifting && !player.stunt.airborne)) {
        const spacing = 0.42; // strictly < 0.5m
        this._sparkAccum += (Math.max(18, player.speed) * dt) / spacing;
        const toSpawn = Math.min(8, Math.floor(this._sparkAccum));
        if (toSpawn > 0) {
          this._sparkAccum -= toSpawn;
          const baseBack = player.position.clone()
            .addScaledVector(player.tangent, -2.2)
            .addScaledVector(player.up, 0.26);
          const nitroFrac = player.nitro / Math.max(1, player.nitroCap);
          let sparkHex = '#38bdf8'; // Lv1 blue
          if (player.drifting && !player.nitroActive) {
            sparkHex = nitroFrac >= 0.66 || player.driftTime >= 1.6 ? '#c026d3' : (nitroFrac >= 0.33 || player.driftTime >= 0.7 ? '#ff8c1a' : '#38bdf8');
          } else if (player.nitroLevel >= 3) {
            sparkHex = '#c026d3';
          } else if (player.nitroLevel === 2) {
            sparkHex = '#ff8c1a';
          }
          const sparkC1 = new THREE.Color(sparkHex);
          const v = new THREE.Vector3();
          for (let k = 0; k < toSpawn; k++) {
            const frac = k / toSpawn;
            const p = baseBack.clone()
              .addScaledVector(player.tangent, -frac * Math.min(1.6, player.speed * dt))
              .addScaledVector(player.right, (this.rng.next() - 0.5) * 0.85);
            v.copy(player.tangent).multiplyScalar(-Math.min(14, player.speed * 0.16))
              .addScaledVector(player.right, (this.rng.next() - 0.5) * 2.2)
              .addScaledVector(player.up, 0.6 + this.rng.next() * 1.4);
            spawnParticle(this.sparkPool, p, v, 0.58, 0.28, 0.03, this.whiteHot, sparkC1, 0.85);
          }
        }
      }

      // 4.4 Damage smoke (<50% integrity) and hood fire (<25% integrity)
      if (integrityPct < 50) {
        this._dmgAccum += dt * (integrityPct < 25 ? 24 : 12);
        const n = Math.min(4, Math.floor(this._dmgAccum));
        if (n > 0) {
          this._dmgAccum -= n;
          const hood = player.position.clone().addScaledVector(player.tangent, 1.35).addScaledVector(player.up, 0.72);
          const sm0 = new THREE.Color(integrityPct < 25 ? '#475569' : '#64748b');
          const sm1 = new THREE.Color('#0f172a');
          const fire0 = new THREE.Color('#fde047');
          const fire1 = new THREE.Color('#ef4444');
          const v = new THREE.Vector3();
          for (let k = 0; k < n; k++) {
            v.set((this.rng.next() - 0.5) * 1.5, 1.4 + this.rng.next() * 1.2, (this.rng.next() - 0.5) * 1.5);
            spawnParticle(this.dustPool, hood, v, 0.55, 0.35, 1.05, sm0, sm1, 0.34);
            if (integrityPct < 25) {
              v.set((this.rng.next() - 0.5) * 1.2, 1.8 + this.rng.next() * 1.6, (this.rng.next() - 0.5) * 1.2);
              spawnParticle(this.exhaustPool, hood, v, 0.24, 0.38, 0.06, fire0, fire1, 0.85);
            }
          }
        }
      }
    }

    // 6.3: Emit & decay persistent pooled tyre marks (~10s fade) when drifting or braking hard
    if (this.tyreMarks) {
      const tm = this.tyreMarks;
      if (player && !player.stunt?.airborne && (player.drifting || (player.braking && player.speed > 26))) {
        tm.accum += dt * Math.min(34, player.speed * 0.65);
        if (tm.accum >= 1) {
          tm.accum = 0;
          const yaw = Math.atan2(player.tangent.x, player.tangent.z);
          for (const side of [-0.88, 0.88]) {
            const idx = tm.cursor;
            tm.cursor = (tm.cursor + 1) % tm.cap;
            tm.ages[idx] = 0;
            tm.yaw[idx] = yaw;
            tm.pos[idx].copy(player.position)
              .addScaledVector(player.right, side)
              .addScaledVector(player.tangent, -1.25);
            tm.pos[idx].y += 0.032;
          }
        }
      }
      let anyDirty = false;
      for (let i = 0; i < tm.cap; i++) {
        if (tm.ages[i] >= 10.5) continue;
        tm.ages[i] += dt;
        const remain = Math.max(0, 1 - tm.ages[i] / 10.0);
        if (remain <= 0.01) {
          tm.dummy.position.set(0, -9999, 0);
          tm.dummy.scale.set(0, 0, 0);
        } else {
          tm.dummy.position.copy(tm.pos[i]);
          tm.dummy.rotation.set(0, tm.yaw[i], 0);
          tm.dummy.scale.set(remain, 1, 0.8 + remain * 0.2);
        }
        tm.dummy.updateMatrix();
        tm.mesh.setMatrixAt(i, tm.dummy.matrix);
        anyDirty = true;
      }
      if (anyDirty) tm.mesh.instanceMatrix.needsUpdate = true;
    }

    stepPool(this.exhaustPool, dt, 0.0);
    stepPool(this.sparkPool, dt, 5.5);
    stepPool(this.dustPool, dt, 1.2); // positive gravity keeps dust low to ground!

    // Ambient weather particles wrapping around player
    if (this.weatherPoints && player) {
      const pos = this.weatherPos;
      const vy = this.weatherType === 'rain' ? -24 : this.weatherType === 'snow' ? -3.2 : this.weatherType === 'ash' ? 1.8 : -1.2;
      const vx = this.weatherType === 'sand' ? 14 : 0.8;
      for (let i = 0; i < pos.length / 3; i++) {
        pos[i * 3] += vx * dt;
        pos[i * 3 + 1] += vy * dt;
        const dx = pos[i * 3] - player.position.x;
        const dz = pos[i * 3 + 2] - player.position.z;
        const dy = pos[i * 3 + 1] - player.position.y;
        if (Math.abs(dx) > 36 || Math.abs(dz) > 36 || dy < -4 || dy > 26) {
          pos[i * 3] = player.position.x + (this.rng.next() - 0.5) * 64;
          pos[i * 3 + 2] = player.position.z + (this.rng.next() - 0.5) * 64;
          pos[i * 3 + 1] = player.position.y + (vy > 0 ? this.rng.next() * 6 : 10 + this.rng.next() * 14);
        }
      }
      this.weatherPoints.geometry.attributes.position.needsUpdate = true;
    }

    // 2D Outer-Edge Speed Lines Overlay (strictly >78% from center!)
    if (this.speedCtx && this.speedCanvas) {
      const w = this.speedCanvas.width;
      const h = this.speedCanvas.height;
      this.speedCtx.clearRect(0, 0, w, h);
      if (player && quality !== 'low') {
        const kmh = player.speed * 3.6;
        const intensity = Math.max(0, (kmh - 240) / 220) + (player.nitroActive ? 0.30 : 0);
        if (intensity > 0.05) {
          const cx = w * 0.5;
          const cy = h * 0.5;
          const count = Math.floor(14 * Math.min(1.4, intensity));
          const color = player.nitroLevel >= 3 ? '#ff00aa' : player.nitroLevel === 2 ? '#facc15' : '#00f5ff';
          this.speedCtx.strokeStyle = color;
          this.speedCtx.globalAlpha = Math.min(0.32, intensity * 0.22);
          this.speedCtx.lineWidth = player.nitroActive ? 2.0 : 1.4;
          this.speedCtx.beginPath();
          const rOuter = Math.hypot(cx, cy);
          for (let i = 0; i < count; i++) {
            const ang = this.rng.next() * Math.PI * 2;
            const rIn = rOuter * (0.80 + this.rng.next() * 0.08);
            this.speedCtx.moveTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
            this.speedCtx.lineTo(cx + Math.cos(ang) * rOuter, cy + Math.sin(ang) * rOuter);
          }
          this.speedCtx.stroke();
          this.speedCtx.globalAlpha = 1;
        }
      }
    }
  }

  dispose() {
    if (this.tyreMarks) {
      this.scene.remove(this.tyreMarks.mesh);
      this.tyreMarks.geo.dispose();
      this.tyreMarks.mat.dispose();
    }
    for (const p of [this.exhaustPool, this.sparkPool, this.dustPool]) {
      this.scene.remove(p.mesh);
      p.geo.dispose();
      p.mat.dispose();
    }
    this.scene.remove(this.ribbon.mesh);
    this.ribbon.dispose();
    if (this.weatherPoints) {
      this.scene.remove(this.weatherPoints);
      this.weatherPoints.geometry.dispose();
      this.weatherPoints.material.dispose();
    }
  }
}
