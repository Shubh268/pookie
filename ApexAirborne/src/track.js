// Procedural 3D Track & World Builder — Single Source of Truth (TrackSampler)
// Road-hugging terrain heightfield (zero gaps/clipping), solid closed-wedge ramps flush with road,
// strict HDR emissive budget + near-camera falloff (< 15m), automatic alignment validation, and F4 debug view.
import * as THREE from 'three';
import {
  makeRoadPBRMaps, makeGuardrailTexture, makeTerrainTexture, makeTerrainBumpTexture, makeBuildingWindowTexture,
  makeBillboardTexture, makeCheckeredBannerTexture, makeContainerTexture, makeSoftParticleTexture, makeBasaltTexture,
} from './textures.js';

// ONE constant in TrackSampler: +35% wider road (min 7 wide car widths = 14.7m)
export const ROAD_WIDTH_SCALE = 1.7;
export const MIN_ROAD_WIDTH = 14.7;
export function computeRoadWidth(baseWidth) {
  return Math.max(baseWidth * ROAD_WIDTH_SCALE, MIN_ROAD_WIDTH);
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Apply seeded variant (0=normal, 1=reverse, 2=mirror, 3=reverse+mirror) + optional <=6m interior jitter
function buildLayoutPoints(map, layoutVariant = 0, rng = null, applyJitter = true) {
  const v = ((layoutVariant % 4) + 4) % 4;
  const doReverse = (v === 1 || v === 3);
  const doMirror = (v === 2 || v === 3);
  let pts = map.points.map((p) => [p[0], p[1], p[2], p[3] || 0]);
  if (doMirror) { pts = pts.map(([x, y, z, b]) => [-x, y, z, -b]); }
  if (doReverse) {
    if (map.closed !== false) {
      const rev = [pts[0], ...pts.slice(1).reverse()];
      pts = rev.map(([x, y, z, b]) => [x, y, z, -b]);
    } else {
      pts = pts.reverse().map(([x, y, z, b]) => [x, y, z, -b]);
    }
  }
  if (applyJitter && rng) {
    pts = pts.map(([x, y, z, b], i) => {
      if (i < 3 || i >= pts.length - 2) return [x, y, z, b];
      if (map.layoutType === 'figure8' && Math.abs(x) < 20) return [x, y, z, b];
      const jx = (rng.next() - 0.5) * 10.0;
      const jz = (rng.next() - 0.5) * 10.0;
      return [x + jx, y, z + jz, b];
    });
  }
  return pts;
}

function buildFramesFromPoints(rawPts, closed, segments) {
  const controlPts = rawPts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const banks = rawPts.map((p) => (p[3] || 0) * Math.PI / 180);
  const curve = new THREE.CatmullRomCurve3(controlPts, closed, 'centripetal', 0.5);
  const length = curve.getLength();
  const frames = [];
  const upWorld = new THREE.Vector3(0, 1, 0);
  const nPts = rawPts.length;

  for (let i = 0; i <= segments; i++) {
    const u = closed ? (i / segments) % 1 : Math.min(1, i / segments);
    const pos = curve.getPointAt(u);
    const tangent = curve.getTangentAt(u).normalize();
    const baseRight = new THREE.Vector3().crossVectors(tangent, upWorld).normalize();
    const baseUp = new THREE.Vector3().crossVectors(baseRight, tangent).normalize();
    const bf = u * (closed ? nPts : (nPts - 1));
    const bi = Math.floor(bf) % nPts;
    const bn = closed ? (bi + 1) % nPts : Math.min(nPts - 1, bi + 1);
    const ba = bf - Math.floor(bf);
    const bankAngle = Math.max(-0.21, Math.min(0.21, banks[bi] * (1 - ba) + banks[bn] * ba));
    const right = baseRight.clone().applyAxisAngle(tangent, bankAngle).normalize();
    const up = baseUp.clone().applyAxisAngle(tangent, bankAngle).normalize();
    frames.push({ pos, tangent, right, up, bankAngle });
  }

  const curvatures = new Float32Array(segments + 1);
  const targetSpeeds = new Float32Array(segments + 1);
  const stepLen = length / segments;
  for (let i = 0; i < segments; i++) {
    const t0 = frames[i].tangent;
    const t1 = frames[closed ? (i + 1) % segments : Math.min(segments, i + 1)].tangent;
    const c = (t0.x * t1.z - t0.z * t1.x) / Math.max(0.1, stepLen);
    curvatures[i] = c;
    const absC = Math.abs(c);
    targetSpeeds[i] = absC < 0.008 ? 1.0 : absC < 0.018 ? (1.0 - (absC - 0.008) * 22) : Math.max(0.42, 0.78 - (absC - 0.018) * 18);
  }
  curvatures[segments] = closed ? curvatures[0] : curvatures[segments - 1];
  targetSpeeds[segments] = closed ? targetSpeeds[0] : targetSpeeds[segments - 1];
  return { curve, length, frames, curvatures, targetSpeeds };
}

export function validateTrackLayout(frames, curvatures, length, roadWidth, map) {
  const segs = frames.length - 1;
  const stepLen = length / segs;
  let maxCurv = 0;
  let maxGradeRad = 0;
  let minClearance = Infinity;
  let bridgeClearance = null;

  for (let i = 0; i < segs; i++) {
    const ac = Math.abs(curvatures[i]);
    if (ac > maxCurv) maxCurv = ac;
    const dy = Math.abs(frames[i + 1].pos.y - frames[i].pos.y);
    const g = Math.atan2(dy, Math.max(0.1, stepLen));
    if (g > maxGradeRad) maxGradeRad = g;
  }
  const skipSegs = Math.ceil(220 / Math.max(1, stepLen));
  for (let i = 0; i < segs; i += 3) {
    const pA = frames[i].pos;
    for (let j = i + skipSegs; j < segs; j += 3) {
      if (map.closed !== false && (segs - j + i) < skipSegs) continue;
      const pB = frames[j].pos;
      const hDist = Math.hypot(pA.x - pB.x, pA.z - pB.z);
      const vDist = Math.abs(pA.y - pB.y);
      if (hDist < roadWidth * 2.6 && vDist >= 8.0) {
        bridgeClearance = bridgeClearance === null ? vDist : Math.min(bridgeClearance, vDist);
        continue;
      }
      if (hDist < minClearance) minClearance = hDist;
    }
  }
  const minRadius = maxCurv > 1e-4 ? (1 / maxCurv) : 999;
  const maxGradeDeg = maxGradeRad * 180 / Math.PI;
  const reasons = [];
  if (map.closed !== false && (length < 6000 || length > 12000)) reasons.push(`len=${Math.round(length)}m`);
  if (map.closed === false && (length < 12000 || length > 20000)) reasons.push(`sprintLen=${Math.round(length)}m`);
  if (maxGradeDeg > 12.5) reasons.push(`grade=${maxGradeDeg.toFixed(1)}deg`);
  if (minRadius < 22) reasons.push(`minR=${minRadius.toFixed(1)}m`);
  if (minClearance < roadWidth * 2.5) reasons.push(`clear=${minClearance.toFixed(1)}m`);
  if (map.layoutType === 'figure8' && (bridgeClearance === null || bridgeClearance < 8.0)) reasons.push(`bridge=${bridgeClearance}`);
  return { pass: reasons.length === 0, reasons, length, minRadius, minClearance: isFinite(minClearance) ? minClearance : 999, maxGradeDeg, bridgeClearance };
}

export function computeTrackPreview(map, layoutVariant = 0) {
  const rawPts = buildLayoutPoints(map, layoutVariant, null, false);
  const built = buildFramesFromPoints(rawPts, map.closed !== false, 160);
  const pts = built.frames.map((f) => ({ x: f.pos.x, z: f.pos.z }));
  let splitPts = null;
  if (map.split) {
    splitPts = [];
    const sp = map.split;
    for (let i = 0; i <= 24; i++) {
      const u = sp.startT + (sp.endT - sp.startT) * (i / 24);
      const idx = Math.min(160, Math.floor(u * 160));
      const f = built.frames[idx];
      const arch = Math.sin((i / 24) * Math.PI);
      splitPts.push({ x: f.pos.x + f.right.x * sp.offsetD * arch, z: f.pos.z + f.right.z * sp.offsetD * arch });
    }
  }
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z;
  }
  if (splitPts) {
    for (const p of splitPts) {
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z;
    }
  }
  return { pts, splitPts, bounds: { minX, maxX, minZ, maxZ }, length: built.length, closed: map.closed !== false, layoutType: map.layoutType || 'circuit' };
}

// Build a single TrackSampler used by road, ramps, terrain, props, validation, AI, AND physics!
function createTrackSampler(map, curve, frames, curvatures, targetSpeeds, segments, length, ramps, roadWidth, splitCfg) {
  const halfW = roadWidth * 0.5;
  const closed = map.closed !== false;

  const normS = (s) => {
    if (closed) {
      let w = s % length;
      if (w < 0) w += length;
      return w;
    }
    return Math.max(0, Math.min(length - 0.01, s));
  };

  const getFrame = (s) => {
    const wrapped = normS(s);
    const f = (wrapped / length) * segments;
    const idx = Math.min(segments - 1, Math.floor(f));
    const next = closed ? (idx + 1) % segments : Math.min(segments, idx + 1);
    const alpha = f - Math.floor(f);
    const pos = frames[idx].pos.clone().lerp(frames[next].pos, alpha);
    const tangent = frames[idx].tangent.clone().lerp(frames[next].tangent, alpha).normalize();
    const right = frames[idx].right.clone().lerp(frames[next].right, alpha).normalize();
    const up = frames[idx].up.clone().lerp(frames[next].up, alpha).normalize();
    const bankAngle = frames[idx].bankAngle * (1 - alpha) + frames[next].bankAngle * alpha;
    return { pos, tangent, normal: up, binormal: right, right, up, roadWidth, bankAngle, groundHeight: pos.y };
  };

  const projectToTrack = (wx, wz) => {
    let bestIdx = 0;
    let bestSq = Infinity;
    let lowestNearY = Infinity;
    let lowestNearIdx = -1;
    // Check ALL segments (including both loops of figure-8 & split routes)
    let minAnyDistSq = Infinity;
    let minNearDeckY = Infinity;
    let maxNearDeckY = -Infinity;
    const corridorR = halfW + 6.5;
    const corridorRSq = corridorR * corridorR;
    for (let i = 0; i < segments; i++) {
      const p = frames[i].pos;
      const dx = wx - p.x;
      const dz = wz - p.z;
      const sq = dx * dx + dz * dz;
      if (sq < bestSq) { bestSq = sq; bestIdx = i; }
      if (sq < minAnyDistSq) minAnyDistSq = sq;
      if (sq < (halfW + 18) * (halfW + 18) && p.y < lowestNearY) {
        lowestNearY = p.y;
        lowestNearIdx = i;
      }
      if (sq < corridorRSq) {
        if (p.y < minNearDeckY) minNearDeckY = p.y;
        if (p.y > maxNearDeckY) maxNearDeckY = p.y;
      }
    }
    const useIdx = (map.layoutType === 'figure8' && lowestNearIdx >= 0) ? lowestNearIdx : bestIdx;
    const f = frames[useIdx];
    const relX = wx - f.pos.x;
    const relZ = wz - f.pos.z;
    const along = relX * f.tangent.x + relZ * f.tangent.z;
    const lateral = relX * f.right.x + relZ * f.right.z;
    const s = normS((useIdx / segments) * length + along);
    const exact = getFrame(s);
    return {
      s,
      lateralOffset: lateral,
      groundHeight: exact.groundHeight,
      frame: exact,
      minAnyDist: Math.sqrt(minAnyDistSq),
      minNearDeckY,
      maxNearDeckY,
    };
  };

  // Precompute split-route centerline samples for 45m exclusion & terrain corridor
  const splitCenters = [];
  if (splitCfg) {
    const sSteps = 44;
    for (let i = 0; i <= sSteps; i++) {
      const t = i / sSteps;
      const s = (splitCfg.startT + (splitCfg.endT - splitCfg.startT) * t) * length;
      const f = getFrame(s);
      const off = splitCfg.offsetD * Math.sin(t * Math.PI);
      splitCenters.push(f.pos.clone().addScaledVector(f.right, off));
    }
  }

  const getMinDistToAnyRoad = (wx, wz) => {
    let minSq = Infinity;
    for (let i = 0; i < segments; i += 2) {
      const p = frames[i].pos;
      const dx = wx - p.x, dz = wz - p.z;
      const sq = dx * dx + dz * dz;
      if (sq < minSq) minSq = sq;
    }
    for (let i = 0; i < splitCenters.length; i++) {
      const p = splitCenters[i];
      const dx = wx - p.x, dz = wz - p.z;
      const sq = dx * dx + dz * dz;
      if (sq < minSq) minSq = sq;
    }
    return Math.sqrt(minSq);
  };

  const getRoadBoundsAt = (s) => {
    let minD = -halfW;
    let maxD = halfW;
    if (splitCfg) {
      const u = normS(s) / length;
      if (u >= splitCfg.startT && u <= splitCfg.endT) {
        const t = (u - splitCfg.startT) / (splitCfg.endT - splitCfg.startT);
        const arch = Math.sin(t * Math.PI);
        const off = splitCfg.offsetD * arch;
        const sh = (splitCfg.width || roadWidth) * 0.5;
        if (off > 0) maxD = Math.max(maxD, off + sh);
        else minD = Math.min(minD, off - sh);
      }
    }
    return { minD, maxD };
  };

  // A3 + A4: Smoothstep terrain grading over 40m, strictly below deck within halfW+6m, >=3.5m drop under elevated bridges
  const getTerrainHeight = (wx, wz, precomputedProj = null) => {
    const proj = precomputedProj || projectToTrack(wx, wz);
    let distAny = proj.minAnyDist;
    let deckY = proj.minNearDeckY < Infinity ? proj.minNearDeckY : proj.groundHeight;
    if (splitCenters.length > 0) {
      for (let i = 0; i < splitCenters.length; i++) {
        const sp = splitCenters[i];
        const d = Math.hypot(wx - sp.x, wz - sp.z);
        if (d < distAny) {
          distAny = d;
          if (d < halfW + 6.5 && sp.y < deckY) deckY = sp.y;
        }
      }
    }

    const isBridge = deckY > 3.5;
    // Under elevated bridges, drop terrain cleanly >= 3.5m below the deck!
    const bridgeClearY = isBridge ? Math.min(0.0, deckY - 3.8) : (deckY - 0.52);
    const corridorEdge = halfW + 6.0;
    if (distAny <= corridorEdge) {
      return bridgeClearY;
    }

    // Smoothstep over 40m grading distance (A4) with gentle amplitude so natural slope stays well below 35 deg
    const distOut = distAny - corridorEdge;
    const blend = smoothstep(0, 40, distOut);
    const noiseH = (Math.sin(wx * 0.011) * Math.cos(wz * 0.012) * 7.5 + Math.sin(wx * 0.024 + wz * 0.021) * 2.4);
    if (map.id === 'pacific-coast' || map.id === 'harbor-docks') {
      return bridgeClearY - blend * Math.max(2.2, Math.min(8.0, deckY + 3.0));
    }
    return bridgeClearY + blend * noiseH;
  };

  const getRampElevation = (s, d) => {
    let extra = 0;
    for (const rmp of ramps) {
      let ds = s - rmp.s;
      if (closed) {
        if (ds > length * 0.5) ds -= length;
        if (ds < -length * 0.5) ds += length;
      }
      const halfL = rmp.length * 0.5;
      if (ds >= -halfL && ds <= halfL && Math.abs(d - rmp.d) <= rmp.width * 0.5) {
        const u = (ds + halfL) / rmp.length;
        let h = rmp.height * u * u;
        if (rmp.type === 'curved') {
          const latFrac = (d - rmp.d) / (rmp.width * 0.5);
          const tiltSign = rmp.d >= 0 ? -1 : 1;
          h = Math.max(0, h + latFrac * tiltSign * 0.45 * u);
        }
        if (h > extra) extra = h;
      }
    }
    return extra;
  };

  const getSurfaceHeight = (s, d) => getFrame(s).groundHeight + getRampElevation(s, d);

  const getCurvatureAt = (s) => {
    const wrapped = normS(s);
    return curvatures[Math.min(segments - 1, Math.floor((wrapped / length) * segments))];
  };

  const getTargetSpeedFactor = (s) => {
    const wrapped = normS(s);
    return targetSpeeds[Math.min(segments - 1, Math.floor((wrapped / length) * segments))];
  };

  return { roadWidth, halfW, closed, getFrame, projectToTrack, getMinDistToAnyRoad, getRoadBoundsAt, getTerrainHeight, getRampElevation, getSurfaceHeight, getCurvatureAt, getTargetSpeedFactor };
}

function createGradientSkyDome(map, rng) {
  // Stars ONLY on true night skies (never Magma Rim / volcano!)
  const isNight = (map.skyMode === 'cyberpunk' || map.skyMode === 'lunar' || map.skyMode === 'synthwave' || map.skyMode === 'alpine');
  // A8: Low on horizon for Synthwave (~5.5 deg elevation so lower part sits behind horizon/mountains)
  const rawSunPos = map.skyMode === 'synthwave' ? [0, 22, -240] : (map.sunPos || [120, 140, -100]);
  const sunDir = new THREE.Vector3(...rawSunPos).normalize();

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(map.palette.skyTop) },
      uHorizon: { value: new THREE.Color(map.palette.skyHorizon) },
      uBottom: { value: new THREE.Color(map.palette.skyBot) },
      uSunCol: { value: new THREE.Color(map.palette.sun) },
      uSunDir: { value: sunDir },
      uTime: { value: 0 },
      uStars: { value: isNight ? 1.0 : 0.0 },
      uAurora: { value: map.skyMode === 'alpine' ? 1.0 : 0.0 },
      uSynthSun: { value: map.skyMode === 'synthwave' ? 1.0 : 0.0 },
      uClouds: { value: (map.skyMode === 'lunar') ? 0.0 : 1.0 },
      uHalo: { value: map.skyHalo ?? 1.0 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uHorizon;
      uniform vec3 uBottom;
      uniform vec3 uSunCol;
      uniform vec3 uSunDir;
      uniform float uTime;
      uniform float uStars;
      uniform float uAurora;
      uniform float uSynthSun;
      uniform float uClouds;
      uniform float uHalo;
      varying vec3 vDir;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0; float a = 0.5;
        for (int i = 0; i < 6; i++) { v += a * noise(p); p = p * 2.1 + vec2(13.7, 7.3); a *= 0.5; }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = h >= 0.0
          ? mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.58))
          : mix(uHorizon, uBottom, clamp(-h * 3.0, 0.0, 1.0));

        // A8: Thin horizontal streak bands (2 parallax layers of stretched fbm, crisper edges, sun-tinted)
        if (uClouds > 0.5 && h > 0.04) {
          float sunLit = pow(max(0.0, dot(d, normalize(uSunDir))), 3.5);
          vec2 proj = d.xz / (h + 0.24);
          // Layer 1 (lower, faster)
          vec2 uv1 = vec2(proj.x * 0.55 + uTime * 0.010, proj.y * 1.6 + uTime * 0.002);
          float c1 = fbm(uv1);
          float m1 = smoothstep(0.46, 0.78, c1) * smoothstep(0.04, 0.16, h) * (1.0 - smoothstep(0.44, 0.78, h));
          // Layer 2 (higher, slower parallax)
          vec2 uv2 = vec2(proj.x * 0.38 - uTime * 0.005, proj.y * 2.2 + 5.2);
          float c2 = fbm(uv2);
          float m2 = smoothstep(0.48, 0.82, c2) * smoothstep(0.10, 0.26, h) * (1.0 - smoothstep(0.55, 0.88, h));

          vec3 cloudDark = mix(uTop, uHorizon, 0.52) * 0.85;
          vec3 cloudBright = mix(uHorizon, vec3(1.0, 0.96, 0.92), 0.42) + uSunCol * (0.28 + sunLit * 0.62);
          vec3 cCol1 = mix(cloudDark, cloudBright, smoothstep(0.48, 0.68, c1));
          vec3 cCol2 = mix(cloudDark, cloudBright, smoothstep(0.52, 0.72, c2));
          col = mix(col, cCol2, m2 * 0.36);
          col = mix(col, cCol1, m1 * 0.50);
        }

        // Tiny crisp round 1-2px stars in upper sky only
        if (uStars > 0.5 && h > 0.10) {
          vec2 stGrid = d.xz / (h + 0.65) * 210.0;
          vec2 cell = floor(stGrid);
          vec2 f = fract(stGrid) - 0.5;
          float s = hash(cell);
          if (s > 0.993) {
            float r = length(f);
            float pt = 1.0 - smoothstep(0.06, 0.18, r);
            float tw = 0.70 + 0.30 * sin(uTime * 2.5 + s * 90.0);
            col += vec3(0.92, 0.96, 1.0) * pt * tw * smoothstep(0.10, 0.28, h);
          }
        }

        if (uAurora > 0.5 && h > 0.12 && h < 0.72) {
          float wave = sin(d.x * 5.0 + uTime * 0.4 + sin(d.z * 3.0)) * 0.5 + 0.5;
          float band = smoothstep(0.42, 0.88, wave) * smoothstep(0.12, 0.30, h) * (1.0 - smoothstep(0.45, 0.72, h));
          vec3 aurCol = mix(vec3(0.08, 0.88, 0.58), vec3(0.22, 0.50, 0.95), d.z * 0.5 + 0.5);
          col += aurCol * band * 0.48;
        }

        float sunDot = dot(d, normalize(uSunDir));
        col += uSunCol * (pow(max(sunDot, 0.0), 600.0) * 1.4 + pow(max(sunDot, 0.0), 28.0) * 0.16) * (1.0 - uSynthSun) * uHalo;
        float milky = 1.0 - smoothstep(0.0, 0.35, abs(dot(d, vec3(0.74, -0.45, 0.5))));
        col += vec3(0.09, 0.10, 0.20) * uStars * milky * smoothstep(0.1, 0.4, h) * fbm(d.xz * 9.0 + d.y * 4.0);
        float horizonGlow = pow(1.0 - clamp(abs(h), 0.0, 1.0), 5.0);
        col += mix(uHorizon, uSunCol, 0.45) * horizonGlow * (0.14 + 0.22 * max(0.0, sunDot));
        col += uSunCol * pow(max(0.0, sunDot), 32.0) * 0.38;
        col += uSunCol * pow(max(0.0, sunDot), 180.0) * 0.68;
        if (uSynthSun > 0.5) {
          // A8: Retro Synthwave Sun ~13.5 deg apparent diameter (cos 6.75 deg = 0.993), low on horizon, scanline cut-outs
          if (sunDot > 0.9922 && h > 0.002) {
            float discH = clamp((d.y - 0.005) / 0.19, 0.0, 1.0);
            vec3 sCol = mix(vec3(1.0, 0.18, 0.576), vec3(1.0, 0.827, 0.353), discH);
            float scanPhase = fract(d.y * 68.0 - uTime * 0.28);
            float cutThresh = mix(0.46, 0.08, clamp(discH * 1.35, 0.0, 1.0));
            float mask = discH < 0.58 ? step(cutThresh, scanPhase) : 1.0;
            float edge = smoothstep(0.9922, 0.9932, sunDot);
            col = mix(col, sCol, mask * edge);
          }
        } else if (sunDot > 0.996) {
          col += uSunCol * 1.1;
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(980, 32, 20), mat);
  skyMesh.name = 'sky-dome';
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -10;
  skyMesh.onBeforeRender = (renderer, scene, camera) => {
    skyMesh.position.copy(camera.position);
    skyMesh.updateMatrixWorld();
  };
  skyMesh.userData.skyUniforms = mat.uniforms;

  if (map.skyMode === 'lunar') {
    const ec = document.createElement('canvas');
    ec.width = 256; ec.height = 128;
    const ectx = ec.getContext('2d');
    ectx.fillStyle = '#1d4ed8'; ectx.fillRect(0, 0, 256, 128);
    ectx.fillStyle = '#22c55e';
    const er = rng || { next: () => 0.5 };
    for (let i = 0; i < 14; i++) {
      ectx.beginPath();
      ectx.ellipse(er.next() * 256, 20 + er.next() * 88, 12 + er.next() * 28, 8 + er.next() * 16, er.next(), 0, Math.PI * 2);
      ectx.fill();
    }
    ectx.fillStyle = 'rgba(255,255,255,0.5)';
    for (let i = 0; i < 16; i++) ectx.fillRect(er.next() * 220, er.next() * 120, 28 + er.next() * 40, 4 + er.next() * 4);
    const eTex = new THREE.CanvasTexture(ec);
    eTex.colorSpace = THREE.SRGBColorSpace;
    const earth = new THREE.Mesh(
      new THREE.SphereGeometry(78, 24, 16),
      new THREE.MeshStandardMaterial({ map: eTex, roughness: 0.7, metalness: 0.1, emissive: '#1e3a8a', emissiveIntensity: 0.28 })
    );
    earth.name = 'sky-lunar-earth';
    earth.position.set(140, 240, -560);
    skyMesh.add(earth);
  }
  return skyMesh;
}

// Build a ridged/irregular mountain peak geometry (for A6 Synthwave & mountain horizons — not flat purple tents!)
function createRidgedPeakGeometry(radius, height, radialSegs = 7) {
  const geo = new THREE.ConeGeometry(radius, height, radialSegs, 3);
  geo.translate(0, height * 0.5, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const hFrac = y / height;
    if (hFrac > 0.05 && hFrac < 0.96) {
      const ang = Math.atan2(z, x);
      const ridge = 1.0 + 0.22 * Math.sin(ang * 3.0 + hFrac * 4.5) + 0.12 * Math.cos(ang * 5.0 - hFrac * 3.0);
      pos.setX(i, x * ridge);
      pos.setZ(i, z * ridge);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

function createHorizonRing(map, ctrX, ctrZ, trackRadius, sampler) {
  // A6: Dynamically centered outside track bounding radius, strictly >= 45m from ANY road, height <= 0.35 * dist!
  const group = new THREE.Group();
  group.name = 'horizon-ring';
  const isCity = map.propType === 'cyber' || map.propType === 'city';
  const isSynth = map.skyMode === 'synthwave';
  const baseR = Math.max(360, trackRadius + 135);
  const geo = isCity ? new THREE.BoxGeometry(28, 1, 28) : createRidgedPeakGeometry(46, 1, isSynth ? 6 : 7);
  const fogCol = new THREE.Color(map.palette.fog);
  const darkCol = new THREE.Color(map.palette.ground).lerp(fogCol, 0.32);
  const layers = [
    { radius: baseR,       count: 34, hMin: 36, hMax: 78,  col: darkCol.clone().lerp(fogCol, 0.25) },
    { radius: baseR + 120, count: 40, hMin: 58, hMax: 118, col: darkCol.clone().lerp(fogCol, 0.52) },
    { radius: baseR + 250, count: 44, hMin: 82, hMax: 155, col: darkCol.clone().lerp(fogCol, 0.76) },
  ];
  const dummy = new THREE.Object3D();
  layers.forEach((L, li) => {
    let mat;
    if (isSynth) {
      // A6: Synthwave pyramids/peaks with vertical gradient (dark base -> magenta rim), thin neon edge lines, and fog!
      mat = new THREE.ShaderMaterial({
        uniforms: {
          uBaseCol: { value: new THREE.Color('#120624') },
          uRimCol: { value: new THREE.Color('#e11d90') },
          uEdgeCol: { value: new THREE.Color('#ff2fd0') },
          uFogCol: { value: fogCol },
          uFogNear: { value: map.fogNear || 200 },
          uFogFar: { value: (map.fogFar || 920) * 1.15 },
        },
        vertexShader: `
          varying float vH;
          varying vec3 vNormal;
          varying float vCamDist;
          void main() {
            vH = clamp(position.y, 0.0, 1.0);
            vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
            vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
            vec4 mv = viewMatrix * wp;
            vCamDist = -mv.z;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform vec3 uBaseCol, uRimCol, uEdgeCol, uFogCol;
          uniform float uFogNear, uFogFar;
          varying float vH;
          varying vec3 vNormal;
          varying float vCamDist;
          void main() {
            vec3 col = mix(uBaseCol, uRimCol * 0.55, pow(vH, 1.6));
            float rim = pow(1.0 - abs(vNormal.y), 3.0) * smoothstep(0.15, 0.95, vH);
            // Thin neon ridge highlight
            float ridge = smoothstep(0.82, 0.98, abs(sin(atan(vNormal.z, vNormal.x) * 3.0))) * smoothstep(0.1, 0.85, vH);
            col += uEdgeCol * (rim * 0.25 + ridge * 0.42);
            float fogF = smoothstep(uFogNear, uFogFar, vCamDist);
            col = mix(col, uFogCol, fogF * 0.88);
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      });
    } else {
      mat = new THREE.MeshStandardMaterial({
        color: L.col,
        roughness: 0.92,
        emissive: map.skyMode === 'cyberpunk' ? '#082032' : '#000000',
        emissiveIntensity: map.skyMode === 'cyberpunk' ? 0.10 : 0.0,
      });
    }
    const matrices = [];
    for (let i = 0; i < L.count; i++) {
      const a = (i / L.count) * Math.PI * 2 + li * 0.21;
      const r = L.radius + ((i * 23) % 48);
      const wx = ctrX + Math.cos(a) * r;
      const wz = ctrZ + Math.sin(a) * r;
      const sx = 1 + (i % 3) * 0.32;
      const sz = 1 + ((i + 1) % 3) * 0.32;
      // Account for scaled peak base footprint (~62m ridged radius) so slopes never overlap the road
      const footR = (isCity ? 20 : 62) * Math.max(sx, sz);
      const distRoad = sampler ? sampler.getMinDistToAnyRoad(wx, wz) : r;
      if (distRoad < footR + (sampler ? sampler.halfW : 12) + 30) continue;
      const rawH = L.hMin + ((i * 37 + li * 23) % (L.hMax - L.hMin));
      const h = Math.min(rawH, distRoad * 0.35); // A6: Height cap <= 0.35 * distFromRoad
      dummy.position.set(wx, -12, wz);
      dummy.scale.set(sx, h, sz);
      dummy.rotation.set(0, a + (i % 5) * 0.3, 0);
      dummy.updateMatrix();
      matrices.push(dummy.matrix.clone());
    }
    if (matrices.length > 0) {
      const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
      inst.name = `horizon-ring-${li}`;
      matrices.forEach((m, idx) => inst.setMatrixAt(idx, m));
      inst.instanceMatrix.needsUpdate = true;
      group.add(inst);
    }
  });

  // Magma Rim landmark: distant volcano with glowing crater & rising smoke plume
  if (map.id === 'magma-rim') {
    const vGroup = new THREE.Group();
    vGroup.name = 'horizon-volcano';
    const cone = new THREE.Mesh(
      new THREE.CylinderGeometry(36, 165, 160, 10),
      new THREE.MeshStandardMaterial({ color: '#1f1615', roughness: 0.95 })
    );
    cone.name = 'horizon-volcano-cone';
    cone.position.set(0, 70, 0);
    const crater = new THREE.Mesh(
      new THREE.CircleGeometry(33, 14),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 0.55, 0.08) })
    );
    crater.name = 'horizon-volcano-crater';
    crater.rotation.x = -Math.PI * 0.5;
    crater.position.set(0, 150.5, 0);
    vGroup.add(cone, crater);
    vGroup.position.set(ctrX + 40, -10, ctrZ - baseR - 180);
    group.add(vGroup);
  }
  return group;
}

// Build a CLOSED solid 3D wedge ramp sitting flush at y=0 on the road with curved deck & closed side skirts!
function buildFlushRampMesh(rmp, sampler, emScale) {
  const steps = 10;
  const halfW = rmp.width * 0.5;
  const halfL = rmp.length * 0.5;
  const pos = [];
  const uvs = [];
  const idx = [];

  // Top deck + ground base vertices along ramp length so side skirts and back wall are completely sealed!
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const s = rmp.s - halfL + u * rmp.length;
    const f = sampler.getFrame(s);
    const hL = sampler.getRampElevation(s, rmp.d - halfW * 0.98);
    const hR = sampler.getRampElevation(s, rmp.d + halfW * 0.98);

    const pTopL = f.pos.clone().addScaledVector(f.right, rmp.d - halfW).addScaledVector(f.up, hL + 0.02);
    const pTopR = f.pos.clone().addScaledVector(f.right, rmp.d + halfW).addScaledVector(f.up, hR + 0.02);
    const pBotL = f.pos.clone().addScaledVector(f.right, rmp.d - halfW).addScaledVector(f.up, -0.02);
    const pBotR = f.pos.clone().addScaledVector(f.right, rmp.d + halfW).addScaledVector(f.up, -0.02);

    pos.push(
      pTopL.x, pTopL.y, pTopL.z,
      pTopR.x, pTopR.y, pTopR.z,
      pBotL.x, pBotL.y, pBotL.z,
      pBotR.x, pBotR.y, pBotR.z
    );
    uvs.push(0, u, 1, u, 0, u, 1, u);

    if (i < steps) {
      const a = i * 4, b = a + 4;
      // Top surface
      idx.push(a, b, a + 1, a + 1, b, b + 1);
      // Left closed skirt
      idx.push(a + 2, b + 2, a, a, b + 2, b);
      // Right closed skirt
      idx.push(a + 1, b + 1, a + 3, a + 3, b + 1, b + 3);
    }
  }
  // Back vertical face sealing the high take-off lip
  const last = steps * 4;
  idx.push(last, last + 2, last + 1, last + 1, last + 2, last + 3);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  // 4.1 Stunt readability: distinct ramp color by type (cyan barrel, magenta flatspin, gold big air)
  const accentHex = rmp.type === 'curved' ? '#00f5ff' : rmp.type === 'flatspin' ? '#ff2ec4' : '#facc15';
  const rc = document.createElement('canvas');
  rc.width = 256; rc.height = 256;
  const rctx = rc.getContext('2d');
  rctx.fillStyle = '#1b2230';
  rctx.fillRect(0, 0, 256, 256);
  // Edge accent rails
  rctx.fillStyle = accentHex;
  rctx.fillRect(0, 0, 18, 256);
  rctx.fillRect(238, 0, 18, 256);
  // Crisp directional chevrons
  rctx.strokeStyle = accentHex;
  rctx.lineWidth = 14;
  for (let y = 40; y <= 230; y += 64) {
    rctx.beginPath();
    rctx.moveTo(48, y + 26);
    rctx.lineTo(128, y - 16);
    rctx.lineTo(208, y + 26);
    rctx.stroke();
  }
  const tex = new THREE.CanvasTexture(rc);
  tex.colorSpace = THREE.SRGBColorSpace;

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissiveMap: tex,
    emissive: accentHex,
    emissiveIntensity: 0.72 * emScale,
    roughness: 0.45,
    metalness: 0.4,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  // 4.1 Elevated 80m-readable type beacon sign above ramp take-off lip
  const bc = document.createElement('canvas');
  bc.width = 256; bc.height = 96;
  const bctx = bc.getContext('2d');
  bctx.fillStyle = 'rgba(7, 11, 22, 0.88)';
  bctx.fillRect(4, 4, 248, 88);
  bctx.strokeStyle = accentHex;
  bctx.lineWidth = 7;
  bctx.strokeRect(6, 6, 244, 84);
  bctx.fillStyle = accentHex;
  bctx.font = 'bold 34px system-ui, sans-serif';
  bctx.textAlign = 'center';
  bctx.textBaseline = 'middle';
  const signLabel = rmp.type === 'curved' ? '↻ BARREL' : rmp.type === 'flatspin' ? '⟳ 360° SPIN' : '▲ BIG AIR';
  bctx.fillText(signLabel, 128, 49);
  const bTex = new THREE.CanvasTexture(bc);
  bTex.colorSpace = THREE.SRGBColorSpace;
  const bMat = new THREE.MeshBasicMaterial({ map: bTex, transparent: true, side: THREE.DoubleSide });
  const signW = Math.min(5.2, Math.max(3.6, rmp.width * 0.72));
  const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(signW, 1.45), bMat);
  const lipF = sampler.getFrame(rmp.s + halfL * 0.85);
  const lipH = Math.max(rmp.height || 2.2, 2.0);
  signMesh.position.copy(lipF.pos)
    .addScaledVector(lipF.right, rmp.d)
    .addScaledVector(lipF.up, lipH + 2.35);
  const basis = new THREE.Matrix4().makeBasis(lipF.right, lipF.up, lipF.tangent.clone().negate());
  signMesh.quaternion.setFromRotationMatrix(basis);
  mesh.add(signMesh);

  return mesh;
}

export function buildTrack(map, rng, layoutVariant = 0) {
  const group = new THREE.Group();
  const emScale = map.bloom?.emissiveScale ?? 0.85;
  const closed = map.closed !== false;
  const segments = closed ? 1500 : 2400;
  const roadWidth = computeRoadWidth(map.roadWidth);
  const halfW = roadWidth * 0.5;

  let rawPts = buildLayoutPoints(map, layoutVariant, rng, true);
  let built = buildFramesFromPoints(rawPts, closed, segments);
  let layoutValidation = validateTrackLayout(built.frames, built.curvatures, built.length, roadWidth, map);
  if (!layoutValidation.pass) {
    console.warn(`[${map.id}] layout v${layoutVariant} jitter failed (${layoutValidation.reasons.join(', ')}); falling back to safe layout`);
    rawPts = buildLayoutPoints(map, layoutVariant, null, false);
    built = buildFramesFromPoints(rawPts, closed, segments);
    layoutValidation = validateTrackLayout(built.frames, built.curvatures, built.length, roadWidth, map);
  }
  const { curve, length, frames, curvatures, targetSpeeds } = built;
  console.log(`[${map.id}] layout=${map.layoutType || 'circuit'} v${layoutVariant} len=${(length / 1000).toFixed(2)}km roadWidth=${roadWidth.toFixed(2)}m minR=${layoutValidation.minRadius.toFixed(0)}m grade=${layoutValidation.maxGradeDeg.toFixed(1)}deg valid=${layoutValidation.pass ? 'PASS' : 'FAIL'}`);

  // Build ramp metadata FIRST — widen ramps with ROAD_WIDTH_SCALE while keeping length/angle/height!
  const ramps = map.ramps.map((rDef) => ({
    s: rDef.t * length,
    d: rDef.d * ROAD_WIDTH_SCALE,
    width: rDef.width * ROAD_WIDTH_SCALE,
    length: 12.5,
    height: rDef.height || 2.3,
    type: rDef.type,
    power: rDef.power,
  }));
  if (map.split && map.split.hasRamp) {
    const midT = (map.split.startT + map.split.endT) * 0.5;
    ramps.push({
      s: midT * length,
      d: map.split.offsetD,
      width: 8.5,
      length: 13.0,
      height: 2.6,
      type: 'standard',
      power: 1.4,
    });
  }

  const sampler = createTrackSampler(map, curve, frames, curvatures, targetSpeeds, segments, length, ramps, roadWidth, map.split || null);
  const sampleAt = sampler.getFrame;
  const getCurvatureAt = sampler.getCurvatureAt;

  // Track validation registry for automatic ground-snap check
  const placedRecords = [];

  // 1. ROAD SURFACE (dark calm asphalt, continuous UVs, zero z-fighting)
  const roadPos = [], roadUvs = [], roadIdx = [];
  for (let i = 0; i <= segments; i++) {
    const f = frames[i];
    const pad = (!closed && i === 0) ? -1.0 : ((!closed && i === segments) ? 1.0 : 0);
    const basePos = pad !== 0 ? f.pos.clone().addScaledVector(f.tangent, pad) : f.pos;
    const L = basePos.clone().addScaledVector(f.right, -halfW);
    const R = basePos.clone().addScaledVector(f.right, halfW);
    roadPos.push(L.x, L.y, L.z, R.x, R.y, R.z);
    const vCoord = (i / segments) * (length / 16);
    roadUvs.push(0, vCoord, 1, vCoord);
    if (i < segments) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      // CCW winding when viewed from +up: (right x tangent = +up) so normals face UP and road is never backface-culled
      roadIdx.push(a, b, c, b, d, c);
    }
  }
  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
  roadGeo.setIndex(roadIdx);
  roadGeo.computeVertexNormals();

  const roadPBR = makeRoadPBRMaps(map);
  const roadMesh = new THREE.Mesh(roadGeo, new THREE.MeshPhysicalMaterial({
    map: roadPBR.map,
    roughnessMap: roadPBR.roughnessMap,
    normalMap: roadPBR.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 1.0,
    metalness: map.wetRoad ? 0.22 : 0.06,
    clearcoat: map.wetRoad ? 0.6 : (map.id === 'frostbite-pass' ? 0.25 : 0.0),
    clearcoatRoughness: map.wetRoad ? 0.14 : 0.52,
    envMapIntensity: map.wetRoad ? 1.3 : 0.35,
    side: THREE.DoubleSide,
  }));
  roadMesh.name = 'road-deck';
  roadMesh.material.transparent = false;
  roadMesh.material.depthWrite = true;
  roadMesh.material.depthTest = true;
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  const roadMeshes = [roadMesh];
  const terrainMeshes = [];
  const fadeableProps = [];

  // 2. CONSISTENT SYMMETRIC CORRUGATED ARMCO GUARDRAILS ON BOTH SIDES (brushed steel + reflector strip)
  const railPos = [], railUvs = [], railIdx = [];
  const stripPos = [], stripIdx = [];
  for (let i = 0; i <= segments; i++) {
    const f = frames[i];
    const glB = f.pos.clone().addScaledVector(f.right, -halfW - 0.14).addScaledVector(f.up, -0.20);
    const glT = f.pos.clone().addScaledVector(f.right, -halfW - 0.14).addScaledVector(f.up, 0.86);
    const grB = f.pos.clone().addScaledVector(f.right, halfW + 0.14).addScaledVector(f.up, -0.20);
    const grT = f.pos.clone().addScaledVector(f.right, halfW + 0.14).addScaledVector(f.up, 0.86);
    railPos.push(glB.x, glB.y, glB.z, glT.x, glT.y, glT.z, grB.x, grB.y, grB.z, grT.x, grT.y, grT.z);
    const uCoord = (i / segments) * (length / 6);
    railUvs.push(uCoord, 0, uCoord, 1, uCoord, 0, uCoord, 1);

    const slA = f.pos.clone().addScaledVector(f.right, -halfW - 0.04).addScaledVector(f.up, 0.68);
    const slB = slA.clone().addScaledVector(f.up, 0.11);
    const srA = f.pos.clone().addScaledVector(f.right, halfW + 0.04).addScaledVector(f.up, 0.68);
    const srB = srA.clone().addScaledVector(f.up, 0.11);
    stripPos.push(slA.x, slA.y, slA.z, slB.x, slB.y, slB.z, srA.x, srA.y, srA.z, srB.x, srB.y, srB.z);

    if (i < segments) {
      const o = i * 4, n = (i + 1) * 4;
      railIdx.push(o, o + 1, n, o + 1, n + 1, n, o + 2, n + 2, o + 3, o + 3, n + 2, n + 3);
      stripIdx.push(o, o + 1, n, o + 1, n + 1, n, o + 2, n + 2, o + 3, o + 3, n + 2, n + 3);
    }
  }
  const makeRibbon = (pos, idx, mat, name, uvs = null) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (uvs) g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.name = name;
    m.receiveShadow = true;
    return m;
  };
  const railTex = makeGuardrailTexture(map);
  group.add(makeRibbon(railPos, railIdx, new THREE.MeshStandardMaterial({
    map: railTex,
    metalness: 0.72,
    roughness: 0.34,
    envMapIntensity: 1.45,
    side: THREE.DoubleSide,
  }), 'guardrails-armco', railUvs));
  const stripCol = new THREE.Color(map.palette.accent);
  group.add(makeRibbon(stripPos, stripIdx, new THREE.MeshStandardMaterial({
    color: stripCol,
    emissive: stripCol,
    emissiveIntensity: (map.nightRoadStrip ? 0.85 : 0.25) * emScale,
    side: THREE.DoubleSide,
  }), 'guardrails-strip'));

  // 2b. A3: ELEVATED BRIDGE SUPPORT PIERS (every ~32m, strictly ground to deck underside, never poking above deck or onto lower road)
  {
    const pierStep = Math.max(6, Math.round((32 / Math.max(1, length)) * segments));
    const pierTransforms = [];
    for (let i = 0; i < segments; i += pierStep) {
      const f = frames[i];
      if (f.pos.y < 4.2) continue;
      for (const side of [-1, 1]) {
        const px = f.pos.x + f.right.x * side * (halfW - 1.4);
        const pz = f.pos.z + f.right.z * side * (halfW - 1.4);
        // Skip if this pier would land on a lower crossing road (figure-8 intersection)
        let hitsLowerRoad = false;
        for (let k = 0; k < segments; k += 2) {
          const fk = frames[k];
          if (Math.abs(k - i) < 12 || Math.abs(k - i) > segments - 12) continue;
          if (fk.pos.y >= f.pos.y - 2.0) continue;
          const dx = px - fk.pos.x;
          const dz = pz - fk.pos.z;
          if (dx * dx + dz * dz < (halfW + 3.0) * (halfW + 3.0)) {
            hitsLowerRoad = true;
            break;
          }
        }
        if (hitsLowerRoad) continue;
        const deckBottom = f.pos.y - 0.35;
        const groundY = sampler.getTerrainHeight(px, pz) - 1.5;
        const h = deckBottom - groundY;
        if (h < 2.2) continue;
        pierTransforms.push({ x: px, y: groundY + h * 0.5, z: pz, h });
      }
    }
    if (pierTransforms.length > 0) {
      const pierGeo = new THREE.CylinderGeometry(0.95, 1.25, 1, 8);
      const pierMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.78, metalness: 0.28 });
      const piers = new THREE.InstancedMesh(pierGeo, pierMat, pierTransforms.length);
      piers.name = 'bridge-piers';
      const dum = new THREE.Object3D();
      pierTransforms.forEach((pt, idx) => {
        dum.position.set(pt.x, pt.y, pt.z);
        dum.scale.set(1, pt.h, 1);
        dum.rotation.set(0, 0, 0);
        dum.updateMatrix();
        piers.setMatrixAt(idx, dum.matrix);
      });
      piers.instanceMatrix.needsUpdate = true;
      group.add(piers);
    }
  }

  // 2c. SPLIT SHORTCUT FULL-WIDTH BARRIERED ROAD RIBBON
  let splitMinimapPts = null;
  if (map.split) {
    const sp = map.split;
    const sSteps = 44;
    const spPos = [], spUvs = [], spIdx = [];
    const sHalf = (sp.width || roadWidth) * 0.5;
    splitMinimapPts = [];
    for (let i = 0; i <= sSteps; i++) {
      const t = i / sSteps;
      const s = (sp.startT + (sp.endT - sp.startT) * t) * length;
      const f = sampleAt(s);
      const off = sp.offsetD * Math.sin(t * Math.PI);
      const ctr = f.pos.clone().addScaledVector(f.right, off).addScaledVector(f.up, 0.03);
      splitMinimapPts.push({ x: ctr.x, y: ctr.y, z: ctr.z });
      const L = ctr.clone().addScaledVector(f.right, -sHalf);
      const R = ctr.clone().addScaledVector(f.right, sHalf);
      spPos.push(L.x, L.y, L.z, R.x, R.y, R.z);
      spUvs.push(0, t * 24, 1, t * 24);
      if (i < sSteps) {
        const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
        spIdx.push(a, b, c, b, d, c);
      }
    }
    const spGeo = new THREE.BufferGeometry();
    spGeo.setAttribute('position', new THREE.Float32BufferAttribute(spPos, 3));
    spGeo.setAttribute('uv', new THREE.Float32BufferAttribute(spUvs, 2));
    spGeo.setIndex(spIdx);
    spGeo.computeVertexNormals();
    const spMesh = new THREE.Mesh(spGeo, roadMesh.material);
    spMesh.name = 'road-split-shortcut';
    spMesh.receiveShadow = true;
    group.add(spMesh);
    roadMeshes.push(spMesh);
  }

  // 2d. CLOSE-SPACED ROADSIDE REFERENCE POSTS (<= 25m spacing for speed sensation via InstancedMesh)
  const postCount = Math.floor(length / 24);
  const postGeo = new THREE.BoxGeometry(0.18, 1.05, 0.18);
  const postMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', emissive: map.palette.curbA, emissiveIntensity: 0.45 * emScale, roughness: 0.35, metalness: 0.6 });
  const postInst = new THREE.InstancedMesh(postGeo, postMat, postCount * 2);
  postInst.name = 'roadside-ref-posts';
  const pDum = new THREE.Object3D();
  let pIdx = 0;
  for (let i = 0; i < postCount; i++) {
    const f = sampleAt((i / postCount) * length);
    for (const side of [-1, 1]) {
      pDum.position.copy(f.pos).addScaledVector(f.right, side * (halfW + 0.25)).addScaledVector(f.up, 0.52);
      pDum.rotation.set(0, Math.atan2(f.tangent.x, f.tangent.z), 0);
      pDum.updateMatrix();
      postInst.setMatrixAt(pIdx++, pDum.matrix);
    }
  }
  postInst.instanceMatrix.needsUpdate = true;
  group.add(postInst);

  // 3. A3 & A4: TWO-TIER TERRAIN (2.0m high-res near-road mesh within 68m + smooth outer skirt)
  let bMinX = Infinity, bMaxX = -Infinity, bMinZ = Infinity, bMaxZ = -Infinity;
  for (let i = 0; i <= segments; i += 2) {
    const p = frames[i].pos;
    if (p.x < bMinX) bMinX = p.x; if (p.x > bMaxX) bMaxX = p.x;
    if (p.z < bMinZ) bMinZ = p.z; if (p.z > bMaxZ) bMaxZ = p.z;
  }
  const ctrX = (bMinX + bMaxX) * 0.5;
  const ctrZ = (bMinZ + bMaxZ) * 0.5;
  const trackRadius = Math.max(120, Math.hypot(bMaxX - bMinX, bMaxZ - bMinZ) * 0.5);

  const createTerrainMaterial = () => {
    if (map.skyMode === 'synthwave') {
      return new THREE.ShaderMaterial({
        uniforms: {
          uBase: { value: new THREE.Color('#16082a') },
          uShoulder: { value: new THREE.Color('#0c0714') },
          uGridA: { value: new THREE.Color('#ff00cc') },
          uGridB: { value: new THREE.Color('#00d8f0') },
          uFogCol: { value: new THREE.Color(map.palette.fog) },
          uFogNear: { value: map.fogNear || 180 },
          uFogFar: { value: map.fogFar || 860 },
        },
        vertexShader: `
          attribute float aRoadDist;
          varying vec3 vWorldPos;
          varying float vRoadDist;
          varying float vCamDist;
          void main() {
            vRoadDist = aRoadDist;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vec4 mv = viewMatrix * wp;
            vCamDist = -mv.z;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform vec3 uBase, uShoulder, uGridA, uGridB, uFogCol;
          uniform float uFogNear, uFogFar;
          varying vec3 vWorldPos;
          varying float vRoadDist;
          varying float vCamDist;
          void main() {
            float shoulderMask = smoothstep(3.0, 7.5, vRoadDist);
            vec2 coord = vWorldPos.xz / 8.0;
            vec2 grid = abs(fract(coord - 0.5) - 0.5) / max(fwidth(coord), vec2(0.001));
            float line = 1.0 - min(min(grid.x, grid.y), 1.0);
            float distFade = 1.0 - smoothstep(110.0, 420.0, vCamDist);
            vec3 gridCol = mix(uGridA, uGridB, 0.25 + 0.25 * sin(vWorldPos.x * 0.012));
            vec3 col = mix(uShoulder, uBase, shoulderMask);
            col += gridCol * line * shoulderMask * distFade * 0.72;
            float fogF = smoothstep(uFogNear, uFogFar, vCamDist);
            col = mix(col, uFogCol, fogF);
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      });
    }
    if (map.id === 'magma-rim') {
      return new THREE.ShaderMaterial({
        uniforms: {
          uRock: { value: new THREE.Color('#241c1a') },
          uShoulder: { value: new THREE.Color('#1d1818') },
          uLava: { value: new THREE.Color('#ff5500') },
          uFogCol: { value: new THREE.Color(map.palette.fog) },
          uFogNear: { value: map.fogNear || 150 },
          uFogFar: { value: map.fogFar || 700 },
        },
        vertexShader: `
          attribute float aRoadDist;
          varying vec3 vWorldPos;
          varying float vRoadDist;
          varying float vCamDist;
          varying vec3 vNormal;
          void main() {
            vRoadDist = aRoadDist;
            vNormal = normalize(normalMatrix * normal);
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vec4 mv = viewMatrix * wp;
            vCamDist = -mv.z;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform vec3 uRock, uShoulder, uLava, uFogCol;
          uniform float uFogNear, uFogFar;
          varying vec3 vWorldPos;
          varying float vRoadDist;
          varying float vCamDist;
          varying vec3 vNormal;
          float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float noise(vec2 p){
            vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
            return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
          }
          void main() {
            float n1 = noise(vWorldPos.xz * 0.055);
            float n2 = noise(vWorldPos.xz * 0.16);
            float crack = 1.0 - smoothstep(0.0, 0.065, abs(n1 - 0.5) + abs(n2 - 0.5) * 0.35);
            float lavaMask = smoothstep(3.5, 9.0, vRoadDist);
            float lit = 0.55 + 0.45 * max(0.0, vNormal.y);
            vec3 col = mix(uShoulder, uRock * (0.75 + 0.35 * n2), smoothstep(0.5, 4.0, vRoadDist)) * lit;
            col += uLava * crack * lavaMask * 0.95;
            float fogF = smoothstep(uFogNear, uFogFar, vCamDist);
            col = mix(col, uFogCol, fogF);
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      });
    }
    const terrTex = makeTerrainTexture(map);
    const terrBump = makeTerrainBumpTexture(map);
    const isWater = (map.id === 'pacific-coast' || map.id === 'harbor-docks');
    return new THREE.MeshStandardMaterial({
      map: terrTex,
      bumpMap: terrBump,
      bumpScale: isWater ? 0.45 : 1.2,
      vertexColors: true,
      roughness: isWater ? (map.skyHalo ? 0.48 : 0.18) : 0.88,
      metalness: isWater ? 0.12 : 0.05,
      envMapIntensity: isWater ? (map.skyHalo ? 0.55 : 1.5) : 0.55,
    });
  };
  const sharedTerrainMat = createTerrainMaterial();

  // 3a. Sparse 2.0m resolution near-road terrain (within 68m of road, max slope <= 33 deg)
  const cellSize = 4.0;
  const nearPad = 72.0;
  const gMinX = Math.floor((bMinX - nearPad) / cellSize) * cellSize;
  const gMinZ = Math.floor((bMinZ - nearPad) / cellSize) * cellSize;
  const gMaxX = Math.ceil((bMaxX + nearPad) / cellSize) * cellSize;
  const gMaxZ = Math.ceil((bMaxZ + nearPad) / cellSize) * cellSize;
  const nx = Math.round((gMaxX - gMinX) / cellSize) + 1;
  const nz = Math.round((gMaxZ - gMinZ) / cellSize) + 1;
  const gridCount = nx * nz;
  const active = new Uint8Array(gridCount);
  const bestDistSq = new Float32Array(gridCount);
  const nearestDeckY = new Float32Array(gridCount);
  const minNearDeckY = new Float32Array(gridCount);
  bestDistSq.fill(1e12);
  minNearDeckY.fill(1e9);

  const stampWorldR = 66.0;
  const stampWorldR2 = stampWorldR * stampWorldR;
  const stampRadCells = Math.ceil(stampWorldR / cellSize);
  const nearDeckR = halfW + 6.5;
  const nearDeckR2 = nearDeckR * nearDeckR;

  const stampPoint = (px, py, pz) => {
    const cx = Math.round((px - gMinX) / cellSize);
    const cz = Math.round((pz - gMinZ) / cellSize);
    const x0 = Math.max(0, cx - stampRadCells);
    const x1 = Math.min(nx - 1, cx + stampRadCells);
    const z0 = Math.max(0, cz - stampRadCells);
    const z1 = Math.min(nz - 1, cz + stampRadCells);
    for (let z = z0; z <= z1; z++) {
      const dz = (gMinZ + z * cellSize) - pz;
      const dz2 = dz * dz;
      const row = z * nx;
      for (let x = x0; x <= x1; x++) {
        const dx = (gMinX + x * cellSize) - px;
        const d2 = dx * dx + dz2;
        if (d2 > stampWorldR2) continue;
        const idx = row + x;
        active[idx] = 1;
        if (d2 < bestDistSq[idx]) {
          bestDistSq[idx] = d2;
          nearestDeckY[idx] = py;
        }
        if (d2 < nearDeckR2 && py < minNearDeckY[idx]) {
          minNearDeckY[idx] = py;
        }
      }
    }
  };
  for (let i = 0; i <= segments; i++) {
    const f = frames[i];
    // Account for road banking drop on the low edge so terrain never pokes through banked corners
    const lowDeckY = f.pos.y - Math.abs(f.right.y) * (halfW + 1.5);
    stampPoint(f.pos.x, lowDeckY, f.pos.z);
  }
  if (splitMinimapPts) {
    for (const sp of splitMinimapPts) stampPoint(sp.x, sp.y - 0.5, sp.z);
  }

  const gridY = new Float32Array(gridCount);
  const gridMaxY = new Float32Array(gridCount);
  const gridRd = new Float32Array(gridCount);
  const vertIndex = new Int32Array(gridCount).fill(-1);
  gridMaxY.fill(1e9);

  const corridorEdge = halfW + 6.0;
  const isCoastalWater = (map.id === 'pacific-coast' || map.id === 'harbor-docks');
  let activeCount = 0;
  for (let z = 0; z < nz; z++) {
    const wz = gMinZ + z * cellSize;
    const row = z * nx;
    for (let x = 0; x < nx; x++) {
      const idx = row + x;
      if (!active[idx]) continue;
      const wx = gMinX + x * cellSize;
      const distAny = Math.sqrt(bestDistSq[idx]);
      const rd = Math.max(0, distAny - halfW);
      gridRd[idx] = rd;
      const minDeck = minNearDeckY[idx] < 1e8 ? minNearDeckY[idx] : nearestDeckY[idx];
      const isBridge = minDeck > 3.5;
      const bridgeClearY = isBridge ? Math.min(0.0, minDeck - 3.8) : (minDeck - 0.95);
      let y;
      if (distAny <= corridorEdge) {
        y = bridgeClearY;
        const maxAllowed = (nearestDeckY[idx] > 4.0) ? (minDeck - 3.6) : (minDeck - 0.95);
        gridMaxY[idx] = maxAllowed;
        if (y > maxAllowed) y = maxAllowed;
      } else {
        const blend = smoothstep(0, 40, distAny - corridorEdge);
        if (isCoastalWater) {
          y = bridgeClearY - blend * Math.max(2.2, Math.min(8.0, minDeck + 3.0));
        } else {
          const noiseH = (Math.sin(wx * 0.011) * Math.cos(wz * 0.012) * 7.5 + Math.sin(wx * 0.024 + wz * 0.021) * 2.4);
          y = bridgeClearY + blend * noiseH;
        }
      }
      gridY[idx] = y;
      vertIndex[idx] = activeCount++;
    }
  }

  // 4-sweep forward+backward Gauss-Seidel downward-safe slope relaxation (max 28 deg => 1.06m/2m cell, diagonal <= 36.9 deg)
  // Converges globally across the entire 66m near-road band in O(grid) while strictly preserving gridMaxY (100% roadclear)
  const maxStep = cellSize * Math.tan((28 * Math.PI) / 180);
  for (let pass = 0; pass < 4; pass++) {
    for (let z = 0; z < nz; z++) {
      const row = z * nx;
      for (let x = 0; x < nx; x++) {
        const idx = row + x;
        if (!active[idx]) continue;
        let y = gridY[idx];
        if (x > 0 && active[idx - 1] && y > gridY[idx - 1] + maxStep) y = gridY[idx - 1] + maxStep;
        if (x + 1 < nx && active[idx + 1] && y > gridY[idx + 1] + maxStep) y = gridY[idx + 1] + maxStep;
        if (z > 0 && active[idx - nx] && y > gridY[idx - nx] + maxStep) y = gridY[idx - nx] + maxStep;
        if (z + 1 < nz && active[idx + nx] && y > gridY[idx + nx] + maxStep) y = gridY[idx + nx] + maxStep;
        if (y > gridMaxY[idx]) y = gridMaxY[idx];
        gridY[idx] = y;
      }
    }
    for (let z = nz - 1; z >= 0; z--) {
      const row = z * nx;
      for (let x = nx - 1; x >= 0; x--) {
        const idx = row + x;
        if (!active[idx]) continue;
        let y = gridY[idx];
        if (x > 0 && active[idx - 1] && y > gridY[idx - 1] + maxStep) y = gridY[idx - 1] + maxStep;
        if (x + 1 < nx && active[idx + 1] && y > gridY[idx + 1] + maxStep) y = gridY[idx + 1] + maxStep;
        if (z > 0 && active[idx - nx] && y > gridY[idx - nx] + maxStep) y = gridY[idx - nx] + maxStep;
        if (z + 1 < nz && active[idx + nx] && y > gridY[idx + nx] + maxStep) y = gridY[idx + nx] + maxStep;
        if (y > gridMaxY[idx]) y = gridMaxY[idx];
        gridY[idx] = y;
      }
    }
  }

  const nearPositions = new Float32Array(activeCount * 3);
  const nearUvs = new Float32Array(activeCount * 2);
  const nearRd = new Float32Array(activeCount);
  const nearAo = new Float32Array(activeCount * 3);
  for (let z = 0; z < nz; z++) {
    const wz = gMinZ + z * cellSize;
    const row = z * nx;
    for (let x = 0; x < nx; x++) {
      const idx = row + x;
      const vi = vertIndex[idx];
      if (vi < 0) continue;
      const wx = gMinX + x * cellSize;
      nearPositions[vi * 3] = wx;
      nearPositions[vi * 3 + 1] = gridY[idx];
      nearPositions[vi * 3 + 2] = wz;
      nearUvs[vi * 2] = wx * 0.04;
      nearUvs[vi * 2 + 1] = wz * 0.04;
      const rd = gridRd[idx];
      nearRd[vi] = rd;
      const ao = Math.max(0.68, Math.min(1.0, 0.84 + smoothstep(0, 18, rd) * 0.16));
      nearAo[vi * 3] = ao; nearAo[vi * 3 + 1] = ao; nearAo[vi * 3 + 2] = ao;
    }
  }
  const nearIndices = [];
  for (let z = 0; z < nz - 1; z++) {
    const row = z * nx;
    const row1 = (z + 1) * nx;
    for (let x = 0; x < nx - 1; x++) {
      const a = vertIndex[row + x];
      const b = vertIndex[row + x + 1];
      const c = vertIndex[row1 + x];
      const d = vertIndex[row1 + x + 1];
      if (a >= 0 && b >= 0 && c >= 0 && d >= 0) {
        nearIndices.push(a, c, b, b, c, d);
      }
    }
  }
  const nearTerrGeo = new THREE.BufferGeometry();
  nearTerrGeo.setAttribute('position', new THREE.BufferAttribute(nearPositions, 3));
  nearTerrGeo.setAttribute('uv', new THREE.BufferAttribute(nearUvs, 2));
  nearTerrGeo.setAttribute('aRoadDist', new THREE.BufferAttribute(nearRd, 1));
  nearTerrGeo.setAttribute('color', new THREE.BufferAttribute(nearAo, 3));
  nearTerrGeo.setIndex(nearIndices);
  nearTerrGeo.computeVertexNormals();
  const nearTerrain = new THREE.Mesh(nearTerrGeo, sharedTerrainMat);
  nearTerrain.name = 'terrain-near-road';
  nearTerrain.receiveShadow = true;
  group.add(nearTerrain);
  terrainMeshes.push(nearTerrain);

  // 3b. Coarse outer terrain skirt (tucked down beneath near-road mesh within 60m so zero overlap)
  const spanX = Math.max(1500, (bMaxX - bMinX) + 900);
  const spanZ = Math.max(1500, (bMaxZ - bMinZ) + 900);
  const outerGeo = new THREE.PlaneGeometry(spanX, spanZ, 112, 112);
  outerGeo.rotateX(-Math.PI * 0.5);
  const oPos = outerGeo.attributes.position;
  const oRdArr = new Float32Array(oPos.count);
  const oAoColors = new Float32Array(oPos.count * 3);
  for (let i = 0; i < oPos.count; i++) {
    const vx = oPos.getX(i) + ctrX;
    const vz = oPos.getZ(i) + ctrZ;
    oPos.setX(i, vx);
    oPos.setZ(i, vz);
    const distAny = sampler.getMinDistToAnyRoad(vx, vz);
    const rd = Math.max(0, distAny - halfW);
    oRdArr[i] = rd;
    let y = sampler.getTerrainHeight(vx, vz);
    // Tuck smoothly beneath the 2m near-road mesh inside 62m
    const tuck = 1.0 - smoothstep(46, 62, distAny);
    y -= tuck * 5.5;
    oPos.setY(i, y);
    const ao = Math.max(0.68, Math.min(1.0, 0.84 + smoothstep(0, 18, rd) * 0.16));
    oAoColors[i * 3] = ao; oAoColors[i * 3 + 1] = ao; oAoColors[i * 3 + 2] = ao;
  }
  // Smooth outer skirt across bridge transitions so outer slopes stay well below 35 deg
  const oSide = 113;
  const oMaxStep = (Math.min(spanX, spanZ) / 112) * Math.tan((25 * Math.PI) / 180);
  const oTmpY = new Float32Array(oPos.count);
  for (let pass = 0; pass < 8; pass++) {
    for (let z = 1; z < oSide - 1; z++) {
      const row = z * oSide;
      for (let x = 1; x < oSide - 1; x++) {
        const idx = row + x;
        let y = oPos.getY(idx);
        const ny0 = oPos.getY(idx - 1), ny1 = oPos.getY(idx + 1), ny2 = oPos.getY(idx - oSide), ny3 = oPos.getY(idx + oSide);
        if (y > ny0 + oMaxStep) y = ny0 + oMaxStep; else if (y < ny0 - oMaxStep) y = ny0 - oMaxStep;
        if (y > ny1 + oMaxStep) y = ny1 + oMaxStep; else if (y < ny1 - oMaxStep) y = ny1 - oMaxStep;
        if (y > ny2 + oMaxStep) y = ny2 + oMaxStep; else if (y < ny2 - oMaxStep) y = ny2 - oMaxStep;
        if (y > ny3 + oMaxStep) y = ny3 + oMaxStep; else if (y < ny3 - oMaxStep) y = ny3 - oMaxStep;
        oTmpY[idx] = y;
      }
    }
    for (let z = 1; z < oSide - 1; z++) {
      const row = z * oSide;
      for (let x = 1; x < oSide - 1; x++) oPos.setY(row + x, oTmpY[row + x]);
    }
  }
  outerGeo.setAttribute('aRoadDist', new THREE.BufferAttribute(oRdArr, 1));
  outerGeo.setAttribute('color', new THREE.BufferAttribute(oAoColors, 3));
  outerGeo.computeVertexNormals();
  const outerTerrain = new THREE.Mesh(outerGeo, sharedTerrainMat);
  outerTerrain.name = 'terrain-outer-skirt';
  outerTerrain.receiveShadow = true;
  group.add(outerTerrain);
  terrainMeshes.push(outerTerrain);

  // 4. SKY DOME + 3-LAYER HORIZON SILHOUETTE RING (A6 & A8)
  const skyDome = createGradientSkyDome(map, rng);
  group.add(skyDome);
  group.add(createHorizonRing(map, ctrX, ctrZ, trackRadius, sampler));

  // 5. START/FINISH GANTRY (truss legs + billboard + attached 5-light housing bar + opaque checkered line)
  const startFrame = sampleAt(0);
  const archGroup = new THREE.Group();
  archGroup.name = 'start-gantry';
  const steelMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.72, roughness: 0.35 });
  const braceMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.65, roughness: 0.4 });
  for (const side of [-1, 1]) {
    const lx = side * (halfW + 1.05);
    const legF = new THREE.Mesh(new THREE.BoxGeometry(0.42, 10.4, 0.42), steelMat); legF.name = 'gantry-leg-f'; legF.position.set(lx, 5.2, 0.55);
    const legB = new THREE.Mesh(new THREE.BoxGeometry(0.42, 10.4, 0.42), steelMat); legB.name = 'gantry-leg-b'; legB.position.set(lx, 5.2, -0.55);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.45, 1.8), braceMat); foot.name = 'gantry-foot'; foot.position.set(lx, 0.22, 0);
    archGroup.add(legF, legB, foot);
    for (let h = 1.4; h < 9.2; h += 2.2) {
      const rung = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 1.2), braceMat); rung.name = 'gantry-rung'; rung.position.set(lx, h, 0);
      archGroup.add(rung);
    }
  }
  const bannerTex = makeCheckeredBannerTexture(map.palette.accent);
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(roadWidth + 3.0, 2.0, 0.92),
    new THREE.MeshStandardMaterial({ map: bannerTex, emissiveMap: bannerTex, emissive: '#ffffff', emissiveIntensity: 0.36 * emScale, roughness: 0.35 })
  );
  banner.name = 'gantry-banner';
  banner.position.set(0, 9.3, 0);
  archGroup.add(banner);

  // 6.4: Dynamic LED gantry countdown display
  const ledCanvas = document.createElement('canvas');
  ledCanvas.width = 512; ledCanvas.height = 96;
  const ledCtx = ledCanvas.getContext('2d');
  const ledTex = new THREE.CanvasTexture(ledCanvas);
  ledTex.colorSpace = THREE.SRGBColorSpace;
  const drawLedBoard = (text, color = '#00f5ff') => {
    ledCtx.fillStyle = '#070b14';
    ledCtx.fillRect(0, 0, 512, 96);
    ledCtx.strokeStyle = color;
    ledCtx.lineWidth = 4;
    ledCtx.strokeRect(4, 4, 504, 88);
    ledCtx.fillStyle = color;
    ledCtx.font = '900 54px Orbitron, monospace';
    ledCtx.textAlign = 'center';
    ledCtx.textBaseline = 'middle';
    ledCtx.fillText(text, 256, 52);
    ledTex.needsUpdate = true;
  };
  drawLedBoard('APEX AIRBORNE', map.palette.accent || '#00f5ff');
  const ledScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(roadWidth * 0.62, 1.35),
    new THREE.MeshStandardMaterial({ map: ledTex, emissiveMap: ledTex, emissive: '#ffffff', emissiveIntensity: 1.05 * emScale, roughness: 0.2 })
  );
  ledScreen.name = 'gantry-led-display';
  ledScreen.position.set(0, 9.3, 0.48);
  archGroup.add(ledScreen);

  const lightHousing = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.72, 0.62), steelMat);
  lightHousing.name = 'gantry-light-bar';
  lightHousing.position.set(0, 8.05, 0.28);
  archGroup.add(lightHousing);
  const startLightMats = [];
  for (let b = 0; b < 5; b++) {
    const lMat = new THREE.MeshStandardMaterial({ color: '#1f2937', emissive: '#111827', emissiveIntensity: 0.1 });
    const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 14), lMat);
    bulb.name = `gantry-bulb-${b}`;
    bulb.rotation.x = Math.PI * 0.5;
    bulb.position.set((b - 2) * 1.25, 8.05, 0.60);
    archGroup.add(bulb);
    startLightMats.push(lMat);
  }

  // 6.4: Start/Finish flags, fictional sponsor boards, spectator grandstands & pit building (safely outside road edge)
  const flagColors = [map.palette.accent || '#00f5ff', '#facc15', '#ff2a85', '#22c55e'];
  for (let fi = 0; fi < 4; fi++) {
    const side = fi < 2 ? -1 : 1;
    const fz = (fi % 2 === 0 ? -3.5 : 3.5);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 6.2, 6), steelMat);
    pole.position.set(side * (halfW + 2.4), 3.1, fz);
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(1.8, 0.95),
      new THREE.MeshStandardMaterial({ color: flagColors[fi], emissive: flagColors[fi], emissiveIntensity: 0.25 * emScale, side: THREE.DoubleSide, roughness: 0.6 })
    );
    flag.position.set(side * (halfW + 3.2), 5.6, fz);
    flag.rotation.y = side * 0.25;
    archGroup.add(pole, flag);
  }
  const sponsors = ['APEX OIL', 'VORTEX TIRES', 'KALKI AERO', 'NITRO CORE'];
  sponsors.forEach((label, si) => {
    const sc = document.createElement('canvas'); sc.width = 256; sc.height = 64;
    const sctx = sc.getContext('2d');
    sctx.fillStyle = si % 2 === 0 ? '#0f172a' : '#1e293b';
    sctx.fillRect(0, 0, 256, 64);
    sctx.fillStyle = flagColors[si % flagColors.length];
    sctx.fillRect(0, 0, 256, 8);
    sctx.fillStyle = '#f8fafc';
    sctx.font = '900 28px Orbitron, sans-serif';
    sctx.textAlign = 'center'; sctx.textBaseline = 'middle';
    sctx.fillText(label, 128, 38);
    const stex = new THREE.CanvasTexture(sc); stex.colorSpace = THREE.SRGBColorSpace;
    const side = si % 2 === 0 ? -1 : 1;
    const zOff = (si < 2 ? -10 : -22);
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.4, 7.6), new THREE.MeshStandardMaterial({ map: stex, roughness: 0.45 }));
    board.position.set(side * (halfW + 2.6), 0.72, zOff);
    archGroup.add(board);
  });
  // Spectator bleachers (left side, >= halfW + 7m) with colorful crowd dots
  const standX = -(halfW + 8.6);
  const standBase = new THREE.Mesh(new THREE.BoxGeometry(5.5, 2.8, 22), braceMat);
  standBase.position.set(standX, 1.4, -14);
  const standRoof = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.28, 23), steelMat);
  standRoof.position.set(standX, 5.4, -14);
  archGroup.add(standBase, standRoof);
  const crowdGeo = new THREE.BoxGeometry(0.45, 0.75, 0.45);
  const crowdInst = new THREE.InstancedMesh(crowdGeo, new THREE.MeshStandardMaterial({ roughness: 0.7 }), 48);
  const cDum = new THREE.Object3D();
  const cCol = new THREE.Color();
  const crowdPalette = ['#f43f5e', '#38bdf8', '#facc15', '#22c55e', '#e2e8f0', '#a855f7'];
  for (let ci = 0; ci < 48; ci++) {
    const row = ci % 3;
    const col = Math.floor(ci / 3);
    cDum.position.set(standX + 1.8 - row * 1.4, 1.6 + row * 0.78, -24 + col * 1.32);
    cDum.updateMatrix();
    crowdInst.setMatrixAt(ci, cDum.matrix);
    cCol.set(crowdPalette[(ci * 7) % crowdPalette.length]);
    crowdInst.setColorAt(ci, cCol);
  }
  crowdInst.instanceMatrix.needsUpdate = true;
  if (crowdInst.instanceColor) crowdInst.instanceColor.needsUpdate = true;
  archGroup.add(crowdInst);
  // Pit building with 4 illuminated garage bays (right side, >= halfW + 9m)
  const pitX = halfW + 10.2;
  const pitBody = new THREE.Mesh(new THREE.BoxGeometry(6.8, 4.6, 26), new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.5, metalness: 0.4 }));
  pitBody.position.set(pitX, 2.3, -14);
  const pitCanopy = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.26, 26), new THREE.MeshStandardMaterial({ color: map.palette.accent || '#00f5ff', emissive: map.palette.accent || '#00f5ff', emissiveIntensity: 0.35 * emScale }));
  pitCanopy.position.set(pitX - 4.2, 3.6, -14);
  archGroup.add(pitBody, pitCanopy);
  const bayMat = new THREE.MeshStandardMaterial({ color: '#090d16', emissive: '#38bdf8', emissiveIntensity: 0.22 * emScale });
  for (let bi = 0; bi < 4; bi++) {
    const bay = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.8, 4.6), bayMat);
    bay.position.set(pitX - 3.45, 1.45, -23 + bi * 6.0);
    archGroup.add(bay);
  }

  const chkC = document.createElement('canvas');
  chkC.width = 512; chkC.height = 64;
  const chkCtx = chkC.getContext('2d');
  for (let x = 0; x < 512; x += 32) {
    for (let y = 0; y < 64; y += 32) {
      chkCtx.fillStyle = ((x / 32 + y / 32) % 2 === 0) ? '#f8fafc' : '#0f172a';
      chkCtx.fillRect(x, y, 32, 32);
    }
  }
  const chkTex = new THREE.CanvasTexture(chkC);
  chkTex.colorSpace = THREE.SRGBColorSpace;
  const checkLine = new THREE.Mesh(
    new THREE.PlaneGeometry(roadWidth - 0.8, 2.2),
    new THREE.MeshStandardMaterial({ map: chkTex, roughness: 0.65, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
  );
  checkLine.name = 'start-checkered-line';
  checkLine.rotation.x = -Math.PI * 0.5;
  checkLine.position.y = 0.025;
  archGroup.add(checkLine);
  orientToFrame(archGroup, startFrame, 0, 0);
  group.add(archGroup);
  placedRecords.push({ obj: archGroup, targetY: startFrame.groundHeight, kind: 'gantry' });

  if (!closed) {
    const finGate = archGroup.clone();
    finGate.name = 'finish-gantry';
    const finFrame = sampleAt(length - 14);
    orientToFrame(finGate, finFrame, 0, 0);
    group.add(finGate);
    placedRecords.push({ obj: finGate, targetY: finFrame.groundHeight, kind: 'finish_gantry' });
  }

  // 6. SOLID FLUSH 3D RAMPS
  ramps.forEach((rmp, ri) => {
    const rMesh = buildFlushRampMesh(rmp, sampler, emScale);
    rMesh.name = `ramp-${ri}-${rmp.type}`;
    group.add(rMesh);
    placedRecords.push({ obj: rMesh, targetY: 0, isWorldBaked: true, kind: 'ramp', contactPos: sampler.getFrame(rmp.s).pos });
  });

  // 7. B1: INSTANCED NITRO CANISTER PICKUPS (2 draw calls total instead of 72!)
  const pickups = [];
  const canisterGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.80, 10);
  const ringGeo = new THREE.TorusGeometry(0.56, 0.05, 6, 16);
  const glowTex = makeSoftParticleTexture();
  for (let i = 0; i < 24; i++) {
    const s = ((i + 0.5) / 24) * length;
    if (s < 48 || s > length - 48) continue;
    const d = rng.range(-halfW * 0.60, halfW * 0.60);
    const large = i % 5 === 0;
    const f = sampleAt(s);
    const basePos = f.pos.clone().addScaledVector(f.right, d).addScaledVector(f.up, 1.0 + sampler.getRampElevation(s, d));
    pickups.push({ s, d, large, basePos, phase: i * 0.9, respawn: 0, rotY: i * 0.4 });
  }
  const pkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, emissive: 0x00d8f0, emissiveIntensity: 1.15 * emScale, roughness: 0.22,
  });
  const pkCanInst = new THREE.InstancedMesh(canisterGeo, pkMat, Math.max(1, pickups.length));
  pkCanInst.name = 'pickups-canisters';
  const pkRingInst = new THREE.InstancedMesh(ringGeo, pkMat, Math.max(1, pickups.length));
  pkRingInst.name = 'pickups-halos';
  const pkCol = new THREE.Color();
  const pkDum = new THREE.Object3D();
  pickups.forEach((pk, idx) => {
    pkCol.setHex(pk.large ? 0xfacc15 : 0x00d8f0);
    pkCanInst.setColorAt(idx, pkCol);
    pkRingInst.setColorAt(idx, pkCol);
    pkDum.position.copy(pk.basePos);
    pkDum.scale.setScalar(pk.large ? 1.15 : 1.0);
    pkDum.rotation.set(0, pk.rotY, 0.22);
    pkDum.updateMatrix();
    pkCanInst.setMatrixAt(idx, pkDum.matrix);
    pkDum.rotation.set(0, pk.rotY, 0);
    pkDum.updateMatrix();
    pkRingInst.setMatrixAt(idx, pkDum.matrix);
  });
  if (pkCanInst.instanceColor) pkCanInst.instanceColor.needsUpdate = true;
  if (pkRingInst.instanceColor) pkRingInst.instanceColor.needsUpdate = true;
  pkCanInst.instanceMatrix.needsUpdate = true;
  pkRingInst.instanceMatrix.needsUpdate = true;
  if (pickups.length > 0) group.add(pkCanInst, pkRingInst);

  // 8. B1: INSTANCED SMASHABLE BOLLARDS (1 draw call instead of 22!)
  const smashables = [];
  const bollardGeo = new THREE.CylinderGeometry(0.20, 0.30, 1.0, 8);
  const bollardMat = new THREE.MeshStandardMaterial({ color: map.palette.curbA, emissive: map.palette.curbA, emissiveIntensity: 0.55 * emScale });
  const bollardCount = 22;
  const bollardInst = new THREE.InstancedMesh(bollardGeo, bollardMat, bollardCount);
  bollardInst.name = 'smashables-bollards';
  for (let i = 0; i < bollardCount; i++) {
    const s = rng.range(55, length - 35);
    const side = rng.next() < 0.5 ? -1 : 1;
    const d = side * rng.range(halfW * 0.52, halfW * 0.80);
    const f = sampleAt(s);
    const basePos = f.pos.clone().addScaledVector(f.right, d).addScaledVector(f.up, 0.50);
    pkDum.position.copy(basePos);
    pkDum.rotation.set(0, 0, 0);
    pkDum.scale.set(1, 1, 1);
    pkDum.updateMatrix();
    bollardInst.setMatrixAt(i, pkDum.matrix);
    smashables.push({ s, d, basePos, idx: i, smashed: false, respawn: 0 });
  }
  bollardInst.instanceMatrix.needsUpdate = true;
  group.add(bollardInst);

  // 9. B1: INSTANCED TRAFFIC CARS (4 draw calls instead of 40!)
  const traffic = [];
  const tfColors = [0x94a3b8, 0xe2e8f0, 0x3b82f6, 0xeab308, 0xef4444];
  const tfCount = Math.max(0, map.trafficCount || 0);
  let tfBodyInst = null, tfCabInst = null, tfTailInst = null, tfHeadInst = null;
  if (tfCount > 0) {
    tfBodyInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.85, 0.65, 4.1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.5 }), tfCount);
    tfBodyInst.name = 'traffic-bodies';
    tfCabInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.52, 0.52, 2.0), new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.15, metalness: 0.6 }), tfCount);
    tfCabInst.name = 'traffic-cabins';
    tfTailInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 0.14, 0.08), new THREE.MeshStandardMaterial({ color: '#ff1e42', emissive: '#ff1e42', emissiveIntensity: 1.4 * emScale }), tfCount);
    tfTailInst.name = 'traffic-taillights';
    tfHeadInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 0.14, 0.08), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#e0f2fe', emissiveIntensity: 1.4 * emScale }), tfCount);
    tfHeadInst.name = 'traffic-headlights';
    for (let i = 0; i < tfCount; i++) {
      const s = 60 + ((i + 0.5) / tfCount) * (length - 110);
      const lane = (i % 2 === 0 ? -1 : 1) * (roadWidth * 0.22);
      const dir = i % 3 === 0 ? -1 : 1;
      pkCol.setHex(tfColors[i % tfColors.length]);
      tfBodyInst.setColorAt(i, pkCol);
      traffic.push({ s, d: lane, dir, speed: 22 + (i % 4) * 5, idx: i, smashedTimer: 0, nearMissed: false, nearMissReset: 0 });
    }
    if (tfBodyInst.instanceColor) tfBodyInst.instanceColor.needsUpdate = true;
    group.add(tfBodyInst, tfCabInst, tfTailInst, tfHeadInst);
  }

  // 10. HAZARDS (Ice patches, Lava glow, Swinging Cranes)
  const hazards = [];
  for (let i = 0; i < 4; i++) {
    const s = ((i + 0.35) / 4) * length;
    const d = (i % 2 === 0 ? -1 : 1) * (roadWidth * 0.14);
    const f = sampleAt(s);
    const hz = { s, d, width: roadWidth * 0.60, length: 28, kind: map.hazardType, phase: i * 1.7, mesh: null };
    if (map.hazardType === 'ice' || map.hazardType === 'lava') {
      const col = map.hazardType === 'ice' ? 0x38bdf8 : 0xff4500;
      const patch = new THREE.Mesh(
        new THREE.PlaneGeometry(hz.width, hz.length),
        new THREE.MeshStandardMaterial({
          color: col, emissive: col, emissiveIntensity: (map.hazardType === 'lava' ? 1.05 : 0.35) * emScale,
          transparent: true, opacity: 0.52, roughness: 0.12, side: THREE.DoubleSide,
          polygonOffset: true, polygonOffsetFactor: -1,
        })
      );
      patch.name = `hazard-${map.hazardType}-${i}`;
      patch.rotation.x = -Math.PI * 0.5;
      const holder = new THREE.Group();
      holder.name = `hazard-group-${i}`;
      holder.add(patch);
      orientToFrame(holder, f, d, 0.04);
      group.add(holder);
      hz.mesh = holder;
    } else if (map.hazardType === 'crane') {
      const beam = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 1.8, 2.0),
        new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xef4444, emissiveIntensity: 0.45 * emScale, roughness: 0.4 })
      );
      beam.name = `hazard-crane-${i}`;
      const holder = new THREE.Group();
      holder.name = `hazard-group-${i}`;
      holder.add(beam);
      orientToFrame(holder, f, 0, 1.5);
      group.add(holder);
      hz.mesh = beam;
    }
    hazards.push(hz);
  }

  // 11. ROADSIDE LAMP POSTS + BIOME PROPS + 6.2 NEAR SCATTER & DENSITY STATS
  const nearFalloffSprites = [];
  const nearFalloffMaterials = [];
  const animatedProps = [];
  const densityStats = buildLampsAndBiomeProps(group, map, sampler, frames, segments, roadWidth, rng, emScale, glowTex, nearFalloffSprites, nearFalloffMaterials, placedRecords, fadeableProps, animatedProps);

  // 6.5: Subtle sunset sun shafts & sun flare on sunset/golden-hour maps
  let sunShaftGroup = null;
  const isSunsetMap = map.id !== 'pacific-coast' && map.id !== 'magma-rim' && (map.id === 'red-canyon' || map.id === 'pacific-coast' || map.id === 'harbor-docks' || map.id === 'magma-rim' || map.skyMode === 'sunset' || map.skyMode === 'golden' || map.skyMode === 'dusk');
  if (isSunsetMap && map.sunPos) {
    sunShaftGroup = new THREE.Group();
    sunShaftGroup.name = 'sunset-sun-shafts';
    const sDir = new THREE.Vector3(...map.sunPos).normalize();
    const flareMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color(map.palette.sun || '#ffbe76'),
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const flare = new THREE.Sprite(flareMat);
    flare.scale.set(160, 160, 1);
    flare.position.copy(sDir).multiplyScalar(420);
    sunShaftGroup.add(flare);
    const shaftMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: new THREE.Color(map.palette.sun || '#ffaa55'),
      transparent: true,
      opacity: 0.065,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    for (let si = 0; si < 3; si++) {
      const shaft = new THREE.Mesh(new THREE.PlaneGeometry(55 + si * 24, 340), shaftMat);
      shaft.position.copy(sDir).multiplyScalar(320).add(new THREE.Vector3((si - 1) * 42, -55, (si - 1) * 28));
      shaft.lookAt(0, 0, 0);
      shaft.rotation.z = (si - 1) * 0.22;
      sunShaftGroup.add(shaft);
    }
    group.add(sunShaftGroup);
  }

  // 12. AUTOMATIC ALIGNMENT VALIDATION
  const validation = validatePlacedObjects(placedRecords);
  console.log(`[${map.id}] validated ${validation.total} objects, corrected ${validation.corrected}, max remaining gap ${(validation.maxGap * 100).toFixed(1)} cm`);

  // 13. F4 ALIGNMENT DEBUG OVERLAY
  const debugGroup = buildAlignmentDebugGroup(frames, segments, placedRecords);
  debugGroup.name = 'debug-alignment-group';
  debugGroup.visible = false;
  group.add(debugGroup);

  // ?overview=1 marker group
  const overviewGroup = new THREE.Group();
  overviewGroup.name = 'overview-markers';
  overviewGroup.visible = false;
  const mkMarker = (pos, col, rad = 14, label = 'marker') => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, 8, 12), new THREE.MeshBasicMaterial({ color: col }));
    m.name = `overview-${label}`;
    m.position.copy(pos).setY(pos.y + 8);
    overviewGroup.add(m);
  };
  mkMarker(sampleAt(0).pos, 0x22c55e, 18, 'start');
  if (!closed) mkMarker(sampleAt(length - 14).pos, 0xef4444, 18, 'finish');
  for (const rmp of ramps) mkMarker(sampleAt(rmp.s).pos, 0xfacc15, 11, 'ramp');
  if (splitMinimapPts) {
    const midSp = splitMinimapPts[Math.floor(splitMinimapPts.length * 0.5)];
    mkMarker(new THREE.Vector3(midSp.x, 12, midSp.z), 0x00f5ff, 14, 'split');
  }
  group.add(overviewGroup);

  const minimapPts = [];
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i <= segments; i += 4) {
    const p = frames[Math.min(segments, i)].pos;
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z;
    minimapPts.push({ x: p.x, z: p.z });
  }
  if (splitMinimapPts) {
    for (const sp of splitMinimapPts) {
      if (sp.x < minX) minX = sp.x; if (sp.x > maxX) maxX = sp.x;
      if (sp.z < minZ) minZ = sp.z; if (sp.z > maxZ) maxZ = sp.z;
    }
  }

  // A4 verification helper: steepest terrain triangle within maxDist of road
  const getSteepestTerrainSlopeDeg = (maxDist = 80) => {
    let maxDeg = 0;
    const va = new THREE.Vector3();
    const vb = new THREE.Vector3();
    const vc = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const n = new THREE.Vector3();
    for (const tm of terrainMeshes) {
      const pos = tm.geometry.attributes.position;
      const rdAttr = tm.geometry.attributes.aRoadDist;
      const idx = tm.geometry.index;
      if (!idx) continue;
      for (let i = 0; i < idx.count; i += 3) {
        const i0 = idx.getX(i), i1 = idx.getX(i + 1), i2 = idx.getX(i + 2);
        let distAny;
        if (rdAttr) {
          distAny = ((rdAttr.getX(i0) + rdAttr.getX(i1) + rdAttr.getX(i2)) / 3) + halfW;
        } else {
          va.fromBufferAttribute(pos, i0);
          vb.fromBufferAttribute(pos, i1);
          vc.fromBufferAttribute(pos, i2);
          distAny = sampler.getMinDistToAnyRoad((va.x + vb.x + vc.x) / 3, (va.z + vb.z + vc.z) / 3);
        }
        // Outer skirt is tucked beneath near-road mesh inside 62m; skip tucked inner triangles
        if (tm === outerTerrain && distAny < 64) continue;
        if (distAny > maxDist) continue;
        va.fromBufferAttribute(pos, i0);
        vb.fromBufferAttribute(pos, i1);
        vc.fromBufferAttribute(pos, i2);
        e1.subVectors(vb, va);
        e2.subVectors(vc, va);
        n.crossVectors(e1, e2);
        const len = n.length();
        if (len < 1e-6) continue;
        const cosA = Math.min(1, Math.abs(n.y) / len);
        const deg = Math.acos(cosA) * (180 / Math.PI);
        if (deg > maxDeg) maxDeg = deg;
      }
    }
    return maxDeg;
  };

  const _tfMat = new THREE.Matrix4();
  const _tfBasis = new THREE.Matrix4();
  const _tfNegTan = new THREE.Vector3();
  const _tfPos = new THREE.Vector3();
  const _tfQuat = new THREE.Quaternion();
  const _tfScale = new THREE.Vector3(1, 1, 1);
  const _tfOff = new THREE.Vector3();
  const _camToCar = new THREE.Vector3();
  const _fadeRay = new THREE.Raycaster();
  let _fadeRayAccum = 0;
  const _fadeHitSet = new Set();

  return {
    map,
    closed,
    layoutType: map.layoutType || 'circuit',
    layoutVariant,
    layoutValidation,
    group,
    sampler,
    skyDome,
    startLightMats,
    debugGroup,
    overviewGroup,
    roadMeshes,
    terrainMeshes,
    clearRayTargets: [...roadMeshes, ...terrainMeshes],
    fadeableProps,
    curve,
    length,
    roadWidth,
    frames,
    ramps,
    pickups,
    smashables,
    traffic,
    hazards,
    densityStats,
    minimapPts,
    splitMinimapPts,
    minimapBounds: { minX, maxX, minZ, maxZ },
    elapsed: 0,
    sampleAt,
    getCurvatureAt,
    getTargetSpeedFactor: sampler.getTargetSpeedFactor,
    getSteepestTerrainSlopeDeg,
    setStartLights(isGo) {
      this.setStartLightStage(isGo ? 0 : 5, isGo);
    },
    setStartLightStage(litRedCount, allGreen = false) {
      if (allGreen) drawLedBoard('GO! GO! GO!', '#22c55e');
      else if (litRedCount >= 5) drawLedBoard('1', '#ef4444');
      else if (litRedCount >= 3) drawLedBoard('2', '#facc15');
      else if (litRedCount >= 1) drawLedBoard('3', '#f97316');
      else drawLedBoard('READY', map.palette.accent || '#00f5ff');
      this.startLightMats.forEach((m, i) => {
        if (allGreen) {
          m.color.setHex(0x22c55e);
          m.emissive.setHex(0x22c55e);
          m.emissiveIntensity = 1.45 * emScale;
        } else if (i < litRedCount) {
          m.color.setHex(0xef4444);
          m.emissive.setHex(0xef4444);
          m.emissiveIntensity = 1.45 * emScale;
        } else {
          m.color.setHex(0x1f2937);
          m.emissive.setHex(0x111827);
          m.emissiveIntensity = 0.08;
        }
      });
    },
    update(dt, cameraPos = null, playerPos = null) {
      this.elapsed += dt;
      if (this.skyDome?.userData?.skyUniforms) {
        this.skyDome.userData.skyUniforms.uTime.value = this.elapsed;
      }
      if (sunShaftGroup && cameraPos) {
        sunShaftGroup.position.set(cameraPos.x, cameraPos.y, cameraPos.z);
      }
      for (const ap of animatedProps) {
        if (ap.kind === 'dustdevil') {
          ap.mesh.rotation.y += dt * 2.4;
        } else if (ap.kind === 'tumbleweed') {
          ap.mesh.rotation.x += dt * 3.1;
          ap.mesh.rotation.z += dt * 1.4;
          ap.mesh.position.x = ap.baseX + Math.sin(this.elapsed * 0.55 + ap.phase) * 3.2;
        }
      }
      if (cameraPos) {
        for (const item of nearFalloffSprites) {
          const dist = item.sprite.position.distanceTo(cameraPos);
          const fade = dist < 15.0 ? Math.max(0, (dist - 4.0) / 11.0) : 1.0;
          item.sprite.material.opacity = item.baseOpacity * fade;
        }
        for (const item of nearFalloffMaterials) {
          const dist = item.pos.distanceTo(cameraPos);
          const fade = dist < 15.0 ? Math.max(0.15, (dist - 3.0) / 12.0) : 1.0;
          item.mat.emissiveIntensity = item.baseEmissive * fade;
        }
        // A6 safety net: throttle instanced-prop raycast to ~7 Hz to avoid per-tick CPU stalls
        if (playerPos && fadeableProps.length > 0) {
          _fadeRayAccum += dt;
          if (_fadeRayAccum >= 0.14) {
            _fadeRayAccum = 0;
            _fadeHitSet.clear();
            _camToCar.subVectors(playerPos, cameraPos);
            const camDist = _camToCar.length();
            if (camDist > 1.5) {
              _camToCar.divideScalar(camDist);
              _fadeRay.set(cameraPos, _camToCar);
              _fadeRay.far = camDist - 1.2;
              const hits = _fadeRay.intersectObjects(fadeableProps, false);
              for (const h of hits) _fadeHitSet.add(h.object);
            }
          }
          for (const prop of fadeableProps) {
            const targetOp = _fadeHitSet.has(prop) ? 0.22 : 1.0;
            if (prop.material && prop.material.opacity !== undefined) {
              if (targetOp >= 0.99 && prop.material.opacity >= 0.999) continue;
              prop.material.transparent = targetOp < 0.99 || prop.material.opacity < 0.99;
              prop.material.opacity += (targetOp - prop.material.opacity) * Math.min(1, dt * 12);
              if (prop.material.opacity > 0.985) {
                prop.material.opacity = 1.0;
                prop.material.transparent = false;
              }
            }
          }
        }
      }

      // Instanced pickups update
      if (pickups.length > 0) {
        for (let i = 0; i < pickups.length; i++) {
          const pk = pickups[i];
          if (pk.respawn > 0) {
            pk.respawn -= dt;
            pkDum.position.set(0, -5000, 0);
            pkDum.scale.setScalar(0.001);
            pkDum.updateMatrix();
            pkCanInst.setMatrixAt(i, pkDum.matrix);
            pkRingInst.setMatrixAt(i, pkDum.matrix);
          } else {
            pk.rotY += dt * 2.4;
            let sc = pk.large ? 1.15 : 1.0;
            if (cameraPos) {
              const dist = pk.basePos.distanceTo(cameraPos);
              if (dist < 5.0) sc *= Math.max(0.001, (dist - 2.0) / 3.0);
            }
            pkDum.position.set(pk.basePos.x, pk.basePos.y + Math.sin(this.elapsed * 3.2 + pk.phase) * 0.20, pk.basePos.z);
            pkDum.scale.setScalar(sc);
            pkDum.rotation.set(0, pk.rotY, 0.22);
            pkDum.updateMatrix();
            pkCanInst.setMatrixAt(i, pkDum.matrix);
            pkDum.rotation.set(0, pk.rotY, 0);
            pkDum.updateMatrix();
            pkRingInst.setMatrixAt(i, pkDum.matrix);
          }
        }
        pkCanInst.instanceMatrix.needsUpdate = true;
        pkRingInst.instanceMatrix.needsUpdate = true;
      }

      // Instanced smashables update
      let smDirty = false;
      for (let i = 0; i < smashables.length; i++) {
        const sm = smashables[i];
        if (sm.smashed) {
          sm.respawn -= dt;
          if (sm.respawn <= 0) {
            sm.smashed = false;
            pkDum.position.copy(sm.basePos);
            pkDum.rotation.set(0, 0, 0);
            pkDum.scale.set(1, 1, 1);
            pkDum.updateMatrix();
            bollardInst.setMatrixAt(i, pkDum.matrix);
            smDirty = true;
          } else if (!sm._hidden) {
            sm._hidden = true;
            pkDum.position.set(0, -5000, 0);
            pkDum.scale.setScalar(0.001);
            pkDum.updateMatrix();
            bollardInst.setMatrixAt(i, pkDum.matrix);
            smDirty = true;
          }
        } else if (sm._hidden) {
          sm._hidden = false;
          pkDum.position.copy(sm.basePos);
          pkDum.rotation.set(0, 0, 0);
          pkDum.scale.set(1, 1, 1);
          pkDum.updateMatrix();
          bollardInst.setMatrixAt(i, pkDum.matrix);
          smDirty = true;
        }
      }
      if (smDirty) bollardInst.instanceMatrix.needsUpdate = true;

      // Instanced traffic update
      if (tfCount > 0) {
        for (let i = 0; i < traffic.length; i++) {
          const tf = traffic[i];
          if (tf.nearMissReset > 0) {
            tf.nearMissReset -= dt;
            if (tf.nearMissReset <= 0) tf.nearMissed = false;
          }
          if (tf.smashedTimer > 0) {
            tf.smashedTimer -= dt;
            _tfMat.makeScale(0.0001, 0.0001, 0.0001);
            _tfMat.setPosition(0, -5000, 0);
            tfBodyInst.setMatrixAt(i, _tfMat);
            tfCabInst.setMatrixAt(i, _tfMat);
            tfTailInst.setMatrixAt(i, _tfMat);
            tfHeadInst.setMatrixAt(i, _tfMat);
            continue;
          }
          tf.s = (tf.s + tf.dir * tf.speed * dt + length) % length;
          const f = sampleAt(tf.s);
          const yOff = sampler.getRampElevation(tf.s, tf.d) + 0.04;
          _tfPos.copy(f.pos).addScaledVector(f.right, tf.d).addScaledVector(f.up, yOff);
          _tfNegTan.copy(f.tangent).negate();
          _tfBasis.makeBasis(f.right, f.up, _tfNegTan);
          _tfQuat.setFromRotationMatrix(_tfBasis);

          const setPart = (inst, lx, ly, lz) => {
            _tfOff.set(lx, ly, lz).applyQuaternion(_tfQuat).add(_tfPos);
            _tfMat.compose(_tfOff, _tfQuat, _tfScale);
            inst.setMatrixAt(i, _tfMat);
          };
          setPart(tfBodyInst, 0, 0.42, 0);
          setPart(tfCabInst, 0, 0.96, 0.15);
          setPart(tfTailInst, 0, 0.52, tf.dir > 0 ? 2.06 : -2.06);
          setPart(tfHeadInst, 0, 0.52, tf.dir > 0 ? -2.06 : 2.06);
        }
        tfBodyInst.instanceMatrix.needsUpdate = true;
        tfCabInst.instanceMatrix.needsUpdate = true;
        tfTailInst.instanceMatrix.needsUpdate = true;
        tfHeadInst.instanceMatrix.needsUpdate = true;
      }

      for (const hz of this.hazards) {
        if (hz.kind === 'crane' && hz.mesh) {
          hz.mesh.position.x = Math.sin(this.elapsed * 1.8 + hz.phase) * (roadWidth * 0.35);
        }
      }
    },
  };
}

function orientToFrame(obj, frame, d = 0, y = 0) {
  obj.position.copy(frame.pos).addScaledVector(frame.right, d).addScaledVector(frame.up, y);
  const m = new THREE.Matrix4().makeBasis(frame.right, frame.up, frame.tangent.clone().negate());
  obj.quaternion.setFromRotationMatrix(m);
}

function validatePlacedObjects(records) {
  let corrected = 0;
  let maxGap = 0;
  for (const r of records) {
    if (r.isWorldBaked) continue;
    const gap = r.obj.position.y - r.targetY;
    if (gap > 0.05 || gap < -0.20) {
      r.obj.position.y = r.targetY;
      corrected += 1;
    }
    const rem = Math.abs(r.obj.position.y - r.targetY);
    if (rem > maxGap) maxGap = rem;
  }
  return { total: records.length, corrected, maxGap };
}

function buildAlignmentDebugGroup(frames, segments, records) {
  const dbg = new THREE.Group();
  // Bright green centerline 15cm above road
  const pts = [];
  for (let i = 0; i <= segments; i += 2) {
    pts.push(frames[i].pos.clone().add(new THREE.Vector3(0, 0.18, 0)));
  }
  const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
  dbg.add(new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0x22c55e })));

  // Periodic frame axes + ground contact dots
  const dotGeo = new THREE.SphereGeometry(0.22, 6, 6);
  const okMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  for (let i = 0; i < segments; i += 16) {
    const f = frames[i];
    const dot = new THREE.Mesh(dotGeo, okMat);
    dot.position.copy(f.pos).add(new THREE.Vector3(0, 0.2, 0));
    dbg.add(dot);
  }
  for (const r of records) {
    const pos = r.contactPos || r.obj.position;
    const dot = new THREE.Mesh(dotGeo, okMat);
    dot.position.copy(pos);
    dbg.add(dot);
  }
  return dbg;
}

// A6: Collect safe off-road prop coordinates with strict >= 45m exclusion from ANY road centerline!
// Tunnels, broken asphalt, gorge gaps and rooftop buildings for maps that declare them
function addMapFeatures(group, frames, segments, halfW, map, rng) {
  const dummy = new THREE.Object3D();
  const at = (t) => frames[Math.floor((((t % 1) + 1) % 1) * segments)];
  const inst = (geo, mat, list) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach(({ f, side = 0, up = 0, sx = 1, sy = 1, sz = 1, spin = 0 }, i) => {
      dummy.position.copy(f.pos).addScaledVector(f.right, side);
      dummy.position.y += up;
      dummy.rotation.set(0, Math.atan2(f.tangent.x, f.tangent.z) + spin, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    group.add(mesh);
  };
  const box = new THREE.BoxGeometry(1, 1, 1);
  const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...extra });
  const glow = (color) => new THREE.MeshBasicMaterial({ color });
  const walls = [], lights = [], cracks = [], rubble = [], voids = [], edges = [], roofs = [];
  const each = (ranges, step, fn) => (ranges || []).forEach(([a, b]) => {
    for (let i = Math.floor(a * segments); i < b * segments; i += step) fn(frames[i % segments], i);
  });
  each(map.tunnels, 2, (f, i) => {
    for (const s of [-1, 1]) walls.push({ f, side: s * (halfW + 2.5), up: 5, sx: 1.5, sy: 10, sz: 11 });
    walls.push({ f, up: 10.5, sx: halfW * 2 + 7, sy: 1, sz: 11 });
    if (i % 8 === 0) for (const s of [-1, 1]) lights.push({ f, side: s * (halfW + 1.6), up: 6, sx: 0.25, sy: 0.3, sz: 5 });
  });
  each(map.broken, 2, (f) => {
    cracks.push({ f, side: rng.range(-halfW, halfW) * 0.85, up: 0.07, sx: rng.range(0.2, 1.8), sy: 0.04, sz: rng.range(1, 5), spin: rng.range(-1.2, 1.2) });
    rubble.push({ f, side: (rng.range(0, 1) < 0.5 ? -1 : 1) * rng.range(halfW * 0.8, halfW), up: 0.2, sx: rng.range(0.3, 1.1), sy: rng.range(0.2, 0.6), sz: rng.range(0.3, 1.1), spin: rng.range(0, 3) });
  });
  const length = frames.reduce((sum, f, i) => (i ? sum + f.pos.distanceTo(frames[i - 1].pos) : 0), 0);
  for (const r of map.ramps.filter((x) => x.gap)) {
    const f = at(r.t + 25 / length);
    voids.push({ f, up: 0.1, sx: halfW * 2 + 14, sy: 0.05, sz: 22 });
    for (const d of [14, 36]) edges.push({ f: at(r.t + d / length), up: 0.2, sx: halfW * 2, sy: 0.15, sz: 0.8 });
  }
  if (map.rooftop) {
    each([map.rooftop], 14, (f) => {
      if (f.pos.y < 6) return;
      roofs.push({ f, up: -f.pos.y / 2 - 1.2, sx: halfW * 2 + 14, sy: f.pos.y, sz: 30 });
      for (const s of [-1, 1]) lights.push({ f, side: s * (halfW + 6), up: 0, sx: 0.4, sy: 0.3, sz: 28 });
    });
  }
  inst(box, std(map.rooftop ? '#141425' : '#4b4a3f'), walls);
  inst(box, glow(map.palette.curbB), lights);
  inst(box, std('#08080a'), cracks);
  inst(new THREE.DodecahedronGeometry(0.7, 0), std('#6b6558', { flatShading: true }), rubble);
  inst(box, glow('#030302'), voids);
  inst(box, glow('#ff7a18'), edges);
  inst(box, std('#1d2038', { emissive: '#0b1030' }), roofs);
}

// Dense instanced scenery band beside the road, themed per map
const SCENERY_THEMES = {
  'neon-sprawl': ['tower', '#1b1f45', '#00f5ff'], 'downtown-rush': ['tower', '#64748b', '#fde68a'],
  'synthwave-grid': ['tower', '#240a3d', '#ff2ec4'], 'harbor-docks': ['crate', '#b45309', '#0e7490'],
  'jungle-temple': ['tree', '#166534', '#4d7c0f'], 'frostbite-pass': ['tree', '#1f4e4a', '#dbeafe'],
  'pacific-coast': ['tree', '#2f7d4a', '#65a30d'], 'red-canyon': ['rock', '#9a3412', '#c2602a'],
  'wild-gorge': ['tree', '#14532d', '#3f6212'], 'undercity': ['tower', '#151935', '#00f5ff'],
  'moon-rim': ['rock', '#64748b', '#94a3b8'], 'magma-rim': ['rock', '#1c1917', '#ea580c'],
};
function addDenseScenery(group, sampler, frames, segments, halfW, map, rng) {
  const [kind, colA, colB] = SCENERY_THEMES[map.id] || SCENERY_THEMES['red-canyon'];
  if (kind === 'tree') return; // replaced by valley.js forests
  const geo = {
    tower: () => new THREE.BoxGeometry(8, 22, 8).translate(0, 11, 0),
    crate: () => new THREE.BoxGeometry(9, 4, 4).translate(0, 2, 0),
    tree: () => new THREE.ConeGeometry(2.6, 9, 7).translate(0, 5.5, 0),
    rock: () => new THREE.DodecahedronGeometry(2.8, 0).translate(0, 1.4, 0),
  }[kind]();
  const items = [];
  const total = 1100;
  for (let i = 0; i < total; i++) {
    const f = frames[Math.floor((i / total) * segments) % segments];
    const off = halfW + rng.range(kind === 'tower' ? 18 : 9, 42);
    const p = f.pos.clone().addScaledVector(f.right, (i % 2 ? 1 : -1) * off);
    if (sampler.getMinDistToAnyRoad(p.x, p.z) < halfW + 8) continue;
    p.y = sampler.getTerrainHeight(p.x, p.z) - 0.4;
    items.push(p);
  }
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true });
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const dummy = new THREE.Object3D();
  const a = new THREE.Color(colA), b = new THREE.Color(colB);
  items.forEach((p, i) => {
    const s = rng.range(0.6, 1.5);
    dummy.position.copy(p);
    dummy.rotation.set(0, rng.range(0, Math.PI * 2), 0);
    dummy.scale.set(s, s * rng.range(0.7, 1.4), s);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, a.clone().lerp(b, rng.range(0, kind === 'tower' ? 0.25 : 1)));
  });
  group.add(mesh);
  if (kind !== 'tower') return;
  const bands = new THREE.InstancedMesh(new THREE.BoxGeometry(8.2, 0.4, 8.2), new THREE.MeshBasicMaterial({ color: colB }), items.length);
  const m = new THREE.Matrix4();
  items.forEach((p, i) => bands.setMatrixAt(i, m.makeTranslation(p.x, p.y + 6 + (i % 4) * 2.5, p.z)));
  group.add(bands);
}

// Instanced glowing light posts on both verges for depth and sense of speed
function addRoadsideLamps(group, sampler, frames, segments, halfW, map) {
  const spots = [];
  const step = Math.max(1, Math.round(segments / 220));
  for (let i = 0; i < segments; i += step) {
    const f = frames[i];
    const side = (i / step) % 2 ? 1 : -1;
    const p = f.pos.clone().addScaledVector(f.right, side * (halfW + 5));
    if (sampler.getMinDistToAnyRoad(p.x, p.z) < halfW + 3.5) continue;
    spots.push(p);
  }
  const color = map.palette.curbA;
  const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.14, 5, 6), new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.6, metalness: 0.5 }), spots.length);
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.32, 8, 6), new THREE.MeshBasicMaterial({ color }), spots.length);
  const m = new THREE.Matrix4();
  spots.forEach((p, i) => {
    posts.setMatrixAt(i, m.makeTranslation(p.x, p.y + 2.5, p.z));
    heads.setMatrixAt(i, m.makeTranslation(p.x, p.y + 5.1, p.z));
  });
  group.add(posts, heads);
}

function collectSafeSlots(sampler, frames, segments, halfW, count, minCenterDist, maxCenterDist, rng) {
  const slots = [];
  const minD = Math.max(45.5, minCenterDist);
  const maxD = Math.max(minD + 20, maxCenterDist);
  for (let i = 0; i < count; i++) {
    const idx = Math.floor((i / count) * segments) % segments;
    const f = frames[idx];
    const side = i % 2 === 0 ? -1 : 1;
    const off = rng.range(minD, maxD);
    const wx = f.pos.x + f.right.x * side * off;
    const wz = f.pos.z + f.right.z * side * off;
    const distAny = sampler.getMinDistToAnyRoad(wx, wz);
    // Enforce full minD against every road segment so figure-8 / adjacent loops never get intruded on
    if (distAny >= minD) {
      const groundY = sampler.getTerrainHeight(wx, wz);
      slots.push({ pos: new THREE.Vector3(wx, groundY, wz), f, side, idx, distAny });
    }
  }
  return slots;
}

// 1.8: Screen-door Bayer dither-fade for any roadside prop within 4.0m of the camera
function applyCameraDitherFade(mat, fadeDist = 4.0) {
  if (!mat || mat.userData._ditherFadeApplied) return mat;
  mat.userData._ditherFadeApplied = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCamFadeWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvec4 _cfwp = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n_cfwp = instanceMatrix * _cfwp;\n#endif\nvCamFadeWPos = (modelMatrix * _cfwp).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCamFadeWPos;')
      .replace('#include <dithering_fragment>', `
        {
          float _cd = distance(vCamFadeWPos, cameraPosition);
          if (_cd < ${fadeDist.toFixed(1)}) {
            float _a = clamp((_cd - 1.1) / ${(fadeDist - 1.1).toFixed(1)}, 0.0, 1.0);
            vec2 _p = floor(mod(gl_FragCoord.xy, 4.0));
            float _b = fract(dot(_p, vec2(0.25, 0.0625)) * 4.0 + 0.125);
            if (_a < _b) discard;
          }
        }
        #include <dithering_fragment>`);
  };
  mat.customProgramCacheKey = () => `cam-dither-${fadeDist}`;
  return mat;
}

function buildStrataFormationGeo(kind, rng) {
  // 6.2: Noise-displaced strata mesa / flat-topped butte / hoodoo with vertex-color sandstone banding
  const radSegs = kind === 'hoodoo' ? 10 : 14;
  const hSegs = 8;
  const topR = kind === 'mesa' ? 8.2 : (kind === 'butte' ? 4.4 : 1.7);
  const botR = kind === 'mesa' ? 11.8 : (kind === 'butte' ? 7.6 : 1.3);
  const h = kind === 'mesa' ? 15.0 : (kind === 'butte' ? 19.5 : 11.5);
  const geo = new THREE.CylinderGeometry(topR, botR, h, radSegs, hSegs, false);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const bands = [
    new THREE.Color('#6b2410'),
    new THREE.Color('#9a3412'),
    new THREE.Color('#c2410c'),
    new THREE.Color('#b45309'),
    new THREE.Color('#d97706'),
    new THREE.Color('#8c2d19'),
    new THREE.Color('#d48c55'),
  ];
  const phaseA = rng.range(0, 6.28);
  const phaseB = rng.range(0, 6.28);
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    const yn = (y + h * 0.5) / h; // 0..1
    const ang = Math.atan2(z, x);
    const rad = Math.hypot(x, z);
    if (rad > 0.01) {
      let mult = 1.0 + 0.16 * Math.sin(ang * 3 + phaseA) + 0.10 * Math.cos(ang * 5 + phaseB);
      if (kind === 'mesa') {
        // Stepped talus ledges
        mult *= (yn < 0.25 ? 1.18 : yn < 0.55 ? 1.02 : yn < 0.85 ? 0.90 : 0.86);
      } else if (kind === 'butte') {
        mult *= (yn < 0.30 ? 1.24 : yn < 0.72 ? 0.88 : 0.80);
      } else {
        // Hoodoo pinched neck + wide caprock
        mult *= (yn > 0.72 ? 1.38 : yn > 0.35 ? 0.62 : 1.12);
      }
      const jitter = 1.0 + 0.07 * Math.sin(yn * 18 + ang * 2);
      x *= mult * jitter;
      z *= mult * jitter;
      pos.setXYZ(i, x, y, z);
    }
    const bIdx = Math.min(bands.length - 1, Math.floor(yn * bands.length));
    const c = bands[bIdx];
    const shade = 0.88 + 0.18 * Math.sin(yn * 26);
    colors[i * 3] = Math.min(1, c.r * shade);
    colors[i * 3 + 1] = Math.min(1, c.g * shade);
    colors[i * 3 + 2] = Math.min(1, c.b * shade);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildLampsAndBiomeProps(group, map, sampler, frames, segments, roadWidth, rng, emScale, glowTex, nearFalloffSprites, nearFalloffMaterials, placedRecords, fadeableProps, animatedProps = []) {
  const densityStats = {
    bands: { '0-20m': 0, '20-40m': 0, '40-60m': 0, '60-150m': 0, '150m+': 0 },
    nearTypes: new Set(),
    distinctNearTypes: 0,
    totalProps: 0,
  };
  const recordProp = (distFromEdge, typeName, count = 1) => {
    densityStats.totalProps += count;
    if (distFromEdge < 20) { densityStats.bands['0-20m'] += count; densityStats.nearTypes.add(typeName); }
    else if (distFromEdge < 40) { densityStats.bands['20-40m'] += count; densityStats.nearTypes.add(typeName); }
    else if (distFromEdge < 60) { densityStats.bands['40-60m'] += count; densityStats.nearTypes.add(typeName); }
    else if (distFromEdge < 150) densityStats.bands['60-150m'] += count;
    else densityStats.bands['150m+'] += count;
  };
  const halfW = roadWidth * 0.5;
  const dummy = new THREE.Object3D();
  const trackLen = sampler.length || 1400;

  // 1. A6 & B1 & 1.8: Roadside streetlamp posts >= 3.5m from road edge with 4m camera dither-fade
  const lampPairs = Math.max(18, Math.round(trackLen / 40));
  const lampCount = lampPairs * 2;
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 6.2, 6);
  const armGeo = new THREE.BoxGeometry(1.15, 0.08, 0.09);
  const headGeo = new THREE.BoxGeometry(0.32, 0.08, 0.20); // Strictly <= 0.35m!
  const poleMat = applyCameraDitherFade(new THREE.MeshStandardMaterial({ color: '#2a3342', metalness: 0.72, roughness: 0.35 }));
  const headMat = applyCameraDitherFade(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 1.25 * emScale,
    roughness: 0.2,
  }));
  const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampCount);
  poles.name = 'lamps-poles';
  const arms = new THREE.InstancedMesh(armGeo, poleMat, lampCount);
  arms.name = 'lamps-arms';
  const heads = new THREE.InstancedMesh(headGeo, headMat, lampCount);
  heads.name = 'lamps-heads';

  // Soft road-surface light pool (1 instanced draw call for all lamps)
  const poolGeo = new THREE.PlaneGeometry(5.2, 5.2);
  poolGeo.rotateX(-Math.PI * 0.5);
  const poolMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0xffffff,
    transparent: true,
    opacity: map.skyMode === 'synthwave' || map.skyMode === 'night' ? 0.24 : 0.11,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const roadGlows = new THREE.InstancedMesh(poolGeo, poolMat, lampCount);
  roadGlows.name = 'lamps-road-glow';

  const colA = new THREE.Color(map.skyMode === 'synthwave' ? '#ff2a9d' : map.palette.accent);
  const colB = new THREE.Color(map.skyMode === 'synthwave' ? '#00f0ff' : (map.palette.curbB || map.palette.accent));
  const instCol = new THREE.Color();

  let lIdx = 0;
  for (let p = 0; p < lampPairs; p++) {
    const idx = Math.floor((p / lampPairs) * segments) % segments;
    const f = frames[idx];
    const yaw = Math.atan2(f.tangent.x, f.tangent.z);
    for (const side of [-1, 1]) {
      // 1.8: Keep lamp poles >= 3.6m outside road edge so they never clip chase camera
      const baseX = f.pos.x + f.right.x * side * (halfW + 3.6);
      const baseZ = f.pos.z + f.right.z * side * (halfW + 3.6);
      const baseY = f.pos.y > 3.5 ? (f.pos.y - 0.15) : (sampler.getTerrainHeight(baseX, baseZ) - 0.15);

      dummy.position.set(baseX, baseY + 3.1, baseZ);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(lIdx, dummy.matrix);

      const headX = baseX - f.right.x * side * 0.55;
      const headZ = baseZ - f.right.z * side * 0.55;
      dummy.position.set(headX, baseY + 6.15, headZ);
      dummy.updateMatrix();
      arms.setMatrixAt(lIdx, dummy.matrix);

      dummy.position.set(headX - f.right.x * side * 0.42, baseY + 6.08, headZ - f.right.z * side * 0.42);
      dummy.updateMatrix();
      heads.setMatrixAt(lIdx, dummy.matrix);

      instCol.copy(((p + (side > 0 ? 1 : 0)) % 2 === 0) ? colA : colB);
      heads.setColorAt(lIdx, instCol);

      // Soft glow on the road surface beneath lamp head
      dummy.position.copy(f.pos).addScaledVector(f.right, side * (halfW - 1.6)).addScaledVector(f.up, 0.05);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      roadGlows.setMatrixAt(lIdx, dummy.matrix);
      roadGlows.setColorAt(lIdx, instCol);

      lIdx++;
    }
  }
  poles.instanceMatrix.needsUpdate = true;
  arms.instanceMatrix.needsUpdate = true;
  heads.instanceMatrix.needsUpdate = true;
  roadGlows.instanceMatrix.needsUpdate = true;
  if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
  if (roadGlows.instanceColor) roadGlows.instanceColor.needsUpdate = true;
  group.add(poles, arms, heads, roadGlows);

  // 1b. NEAR-FIELD ROADSIDE DETAIL: corner chevrons, tyre stacks & marshal cones
  const chevFrames = [];
  for (let i = 0; i < segments; i += 5) {
    const f = frames[i];
    const next = frames[(i + 2) % segments];
    const turn = f.tangent.x * next.tangent.z - f.tangent.z * next.tangent.x;
    if (Math.abs(turn) > 0.014) chevFrames.push({ f, side: turn > 0 ? -1 : 1 });
  }
  if (chevFrames.length > 0) {
    const chC = document.createElement('canvas'); chC.width = 128; chC.height = 128;
    const chCtx = chC.getContext('2d');
    chCtx.fillStyle = '#0f172a'; chCtx.fillRect(0, 0, 128, 128);
    chCtx.strokeStyle = map.palette.curbA; chCtx.lineWidth = 18;
    chCtx.beginPath(); chCtx.moveTo(40, 22); chCtx.lineTo(92, 64); chCtx.lineTo(40, 106); chCtx.stroke();
    const chTex = new THREE.CanvasTexture(chC); chTex.colorSpace = THREE.SRGBColorSpace;
    const chevMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.15, 1.15, 0.12),
      applyCameraDitherFade(new THREE.MeshStandardMaterial({ map: chTex, emissiveMap: chTex, emissive: '#ffffff', emissiveIntensity: 0.35 * emScale, roughness: 0.4 })),
      chevFrames.length
    );
    chevMesh.name = 'roadside-chevrons';
    chevFrames.forEach((cf, i) => {
      const cx = cf.f.pos.x + cf.f.right.x * cf.side * (halfW + 3.6);
      const cz = cf.f.pos.z + cf.f.right.z * cf.side * (halfW + 3.6);
      const cy = cf.f.pos.y > 3.5 ? cf.f.pos.y : sampler.getTerrainHeight(cx, cz);
      dummy.position.set(cx, cy + 1.35, cz);
      dummy.rotation.set(0, Math.atan2(cf.f.tangent.x, cf.f.tangent.z) + (cf.side > 0 ? -0.35 : 0.35), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      chevMesh.setMatrixAt(i, dummy.matrix);
    });
    chevMesh.instanceMatrix.needsUpdate = true;
    group.add(chevMesh);
  }

  const tyreCount = 48;
  const tyreMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.46, 0.46, 0.85, 10),
    applyCameraDitherFade(new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.88 })),
    tyreCount
  );
  tyreMesh.name = 'roadside-tyres';
  const coneMesh = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.24, 0.65, 8),
    applyCameraDitherFade(new THREE.MeshStandardMaterial({ color: map.palette.curbA, roughness: 0.45 })),
    tyreCount
  );
  coneMesh.name = 'roadside-cones';
  for (let i = 0; i < tyreCount; i++) {
    const idx = Math.floor((i / tyreCount) * segments) % segments;
    const f = frames[idx];
    const side = i % 2 === 0 ? -1 : 1;
    const tx = f.pos.x + f.right.x * side * (halfW + 3.8);
    const tz = f.pos.z + f.right.z * side * (halfW + 3.8);
    const ty = f.pos.y > 3.5 ? f.pos.y : sampler.getTerrainHeight(tx, tz);
    dummy.position.set(tx, ty + 0.42, tz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    tyreMesh.setMatrixAt(i, dummy.matrix);

    const cx = f.pos.x + f.right.x * (-side) * (halfW + 3.6);
    const cz = f.pos.z + f.right.z * (-side) * (halfW + 3.6);
    const cy = f.pos.y > 3.5 ? f.pos.y : sampler.getTerrainHeight(cx, cz);
    dummy.position.set(cx, cy + 0.32, cz);
    dummy.updateMatrix();
    coneMesh.setMatrixAt(i, dummy.matrix);
  }
  tyreMesh.instanceMatrix.needsUpdate = true;
  coneMesh.instanceMatrix.needsUpdate = true;
  group.add(tyreMesh, coneMesh);

  // 2. A6: Biome-specific sculpted props (>= 45m from ANY road centerline, height <= 0.35 * distAny)
  if (map.propType === 'cyber' || map.propType === 'city') {
    const isNight = map.propType === 'cyber';
    const slots = collectSafeSlots(sampler, frames, segments, halfW, 95, 50, 125, rng);
    if (slots.length > 0) {
      const winTex = makeBuildingWindowTexture(isNight, map.palette.accent);
      const bMat = new THREE.MeshStandardMaterial({
        map: winTex,
        emissiveMap: isNight ? winTex : null,
        emissive: isNight ? '#ffffff' : '#000000',
        emissiveIntensity: isNight ? 0.78 * emScale : 0,
        roughness: isNight ? 0.40 : 0.48,
        metalness: 0.42,
      });
      const bMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(11, 1, 11), bMat, slots.length);
      bMesh.name = 'biome-buildings';
      const capMat = new THREE.MeshStandardMaterial({ color: '#1e293b', emissive: isNight ? map.palette.curbB : '#000000', emissiveIntensity: isNight ? 0.9 * emScale : 0 });
      const capMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(11.3, 0.55, 11.3), capMat, slots.length);
      capMesh.name = 'biome-building-caps';
      slots.forEach((sl, i) => {
        const maxH = Math.max(12, sl.distAny * 0.35);
        const h = Math.min(maxH, rng.range(16, 44));
        const sx = rng.range(0.75, 1.35);
        const sz = rng.range(0.75, 1.35);
        dummy.position.set(sl.pos.x, sl.pos.y + h * 0.5 - 0.1, sl.pos.z);
        dummy.rotation.set(0, Math.atan2(sl.f.tangent.x, sl.f.tangent.z), 0);
        dummy.scale.set(sx, h, sz);
        dummy.updateMatrix();
        bMesh.setMatrixAt(i, dummy.matrix);
        dummy.position.y = sl.pos.y + h - 0.1;
        dummy.scale.set(sx, 1, sz);
        dummy.updateMatrix();
        capMesh.setMatrixAt(i, dummy.matrix);
      });
      bMesh.instanceMatrix.needsUpdate = true;
      capMesh.instanceMatrix.needsUpdate = true;
      group.add(bMesh, capMesh);
      fadeableProps.push(bMesh);
    }
  } else if (map.propType === 'alpine') {
    const slots = collectSafeSlots(sampler, frames, segments, halfW, 110, 48, 115, rng);
    if (slots.length > 0) {
      const trunkMat = new THREE.MeshStandardMaterial({ color: '#4a3525', roughness: 0.9 });
      const pineMat = new THREE.MeshStandardMaterial({ color: '#1b4332', roughness: 0.85 });
      const snowCapMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.6 });
      const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.26, 0.40, 3.0, 6), trunkMat, slots.length);
      trunks.name = 'biome-pine-trunks';
      const tier1 = new THREE.InstancedMesh(new THREE.ConeGeometry(2.5, 4.0, 7), pineMat, slots.length);
      tier1.name = 'biome-pine-tier1';
      const tier2 = new THREE.InstancedMesh(new THREE.ConeGeometry(1.9, 3.6, 7), pineMat, slots.length);
      tier2.name = 'biome-pine-tier2';
      const tier3 = new THREE.InstancedMesh(new THREE.ConeGeometry(1.25, 2.8, 7), snowCapMat, slots.length);
      tier3.name = 'biome-pine-snowcaps';
      slots.forEach((sl, i) => {
        const maxS = (sl.distAny * 0.35) / 10.0;
        const s = Math.min(maxS, rng.range(0.85, 1.55));
        const rot = rng.range(0, Math.PI * 2);
        const setM = (mesh, yOff) => {
          dummy.position.set(sl.pos.x, sl.pos.y + yOff * s - 0.1, sl.pos.z);
          dummy.rotation.set(0, rot, 0);
          dummy.scale.setScalar(s);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        };
        setM(trunks, 1.5); setM(tier1, 4.0); setM(tier2, 6.2); setM(tier3, 8.2);
      });
      [trunks, tier1, tier2, tier3].forEach((m) => { m.instanceMatrix.needsUpdate = true; group.add(m); });
      fadeableProps.push(tier1, tier2);
    }
  } else if (map.propType === 'canyon') {
    // 6.2: Noise-displaced strata mesas, flat-topped buttes, hoodoos (vertex-color banding) + canyon walls near road
    const strataMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.90, metalness: 0.04 });
    const mesaGeo = buildStrataFormationGeo('mesa', rng);
    const butteGeo = buildStrataFormationGeo('butte', rng);
    const hoodooGeo = buildStrataFormationGeo('hoodoo', rng);
    const slots = collectSafeSlots(sampler, frames, segments, halfW, 78, 48, 145, rng);
    if (slots.length > 0) {
      const mesas = new THREE.InstancedMesh(mesaGeo, strataMat, Math.ceil(slots.length / 3) + 1);
      mesas.name = 'biome-strata-mesas';
      const buttes = new THREE.InstancedMesh(butteGeo, strataMat, Math.ceil(slots.length / 3) + 1);
      buttes.name = 'biome-strata-buttes';
      const hoodoos = new THREE.InstancedMesh(hoodooGeo, strataMat, Math.ceil(slots.length / 3) + 1);
      hoodoos.name = 'biome-strata-hoodoos';
      let mi = 0, bi = 0, hi = 0;
      slots.forEach((sl, i) => {
        const kind = i % 3;
        const baseH = kind === 0 ? 15.0 : kind === 1 ? 19.5 : 11.5;
        const maxS = (sl.distAny * 0.35) / baseH;
        const s = Math.min(maxS, rng.range(0.72, 1.45));
        dummy.position.set(sl.pos.x, sl.pos.y + baseH * 0.48 * s - 0.5, sl.pos.z);
        dummy.rotation.set(0, rng.range(0, Math.PI * 2), 0);
        dummy.scale.set(s * rng.range(0.85, 1.35), s, s * rng.range(0.85, 1.35));
        dummy.updateMatrix();
        if (kind === 0 && mi < mesas.count) { mesas.setMatrixAt(mi++, dummy.matrix); recordProp(sl.distAny - halfW, 'strata-mesa'); }
        else if (kind === 1 && bi < buttes.count) { buttes.setMatrixAt(bi++, dummy.matrix); recordProp(sl.distAny - halfW, 'flat-butte'); }
        else if (hi < hoodoos.count) { hoodoos.setMatrixAt(hi++, dummy.matrix); recordProp(sl.distAny - halfW, 'hoodoo'); }
      });
      mesas.count = mi; buttes.count = bi; hoodoos.count = hi;
      [mesas, buttes, hoodoos].forEach((m) => { m.instanceMatrix.needsUpdate = true; group.add(m); });
      fadeableProps.push(mesas, buttes);
    }
    // Canyon walls flanking road (22-38m outside road edge, safe sightline height)
    const wallSlots = collectSafeSlots(sampler, frames, segments, halfW, 44, 24, 42, rng);
    if (wallSlots.length > 0) {
      const wallGeo = buildStrataFormationGeo('mesa', rng);
      const wallInst = new THREE.InstancedMesh(wallGeo, strataMat, wallSlots.length);
      wallInst.name = 'biome-canyon-walls';
      wallSlots.forEach((sl, i) => {
        const s = Math.min((sl.distAny * 0.34) / 15.0, rng.range(0.55, 1.05));
        dummy.position.set(sl.pos.x, sl.pos.y + 6.5 * s - 0.6, sl.pos.z);
        dummy.rotation.set(0, Math.atan2(sl.f.tangent.x, sl.f.tangent.z), 0);
        dummy.scale.set(s * 0.75, s, s * 1.45);
        dummy.updateMatrix();
        wallInst.setMatrixAt(i, dummy.matrix);
        recordProp(sl.distAny - halfW, 'canyon-wall');
      });
      wallInst.instanceMatrix.needsUpdate = true;
      group.add(wallInst);
    }
  } else if (map.propType === 'lunar') {
    const slots = collectSafeSlots(sampler, frames, segments, halfW, 68, 48, 120, rng);
    if (slots.length > 0) {
      const rimGeo = new THREE.TorusGeometry(5.0, 1.0, 6, 16); rimGeo.rotateX(Math.PI * 0.5);
      const rims = new THREE.InstancedMesh(rimGeo, new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.95 }), slots.length);
      rims.name = 'biome-lunar-craters';
      const domeGeo = new THREE.SphereGeometry(3.8, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
      const domes = new THREE.InstancedMesh(domeGeo, new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.55, roughness: 0.35 }), Math.ceil(slots.length / 4));
      domes.name = 'biome-lunar-domes';
      let dIdx = 0;
      slots.forEach((sl, i) => {
        const s = rng.range(0.6, 1.5);
        dummy.position.set(sl.pos.x, sl.pos.y + 0.1, sl.pos.z);
        dummy.rotation.set(0, rng.range(0, Math.PI), 0);
        dummy.scale.set(s, s * 0.5, s);
        dummy.updateMatrix();
        rims.setMatrixAt(i, dummy.matrix);
        if (i % 4 === 0 && dIdx < domes.count) {
          dummy.position.set(sl.pos.x, sl.pos.y - 0.05, sl.pos.z);
          dummy.scale.setScalar(rng.range(0.75, 1.15));
          dummy.updateMatrix();
          domes.setMatrixAt(dIdx++, dummy.matrix);
        }
      });
      rims.instanceMatrix.needsUpdate = true;
      domes.instanceMatrix.needsUpdate = true;
      group.add(rims, domes);
      fadeableProps.push(domes);
    }
  } else if (map.propType === 'harbor') {
    const slots = collectSafeSlots(sampler, frames, segments, halfW, 85, 48, 115, rng);
    if (slots.length > 0) {
      const colors = ['#dc2626', '#2563eb', '#d97706', '#059669'];
      const cGeo = new THREE.BoxGeometry(3.2, 3.0, 9.0);
      colors.forEach((hex, ci) => {
        const subset = slots.filter((_, idx) => idx % colors.length === ci);
        if (subset.length === 0) return;
        const tex = makeContainerTexture(hex);
        const inst = new THREE.InstancedMesh(cGeo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.35 }), subset.length);
        inst.name = `biome-containers-${ci}`;
        subset.forEach((sl, i) => {
          const stack = Math.min(3, Math.max(1, Math.floor((sl.distAny * 0.35) / 3.2)), (i % 3) + 1);
          dummy.position.set(sl.pos.x, sl.pos.y + stack * 1.5 - 0.1, sl.pos.z);
          dummy.rotation.set(0, Math.atan2(sl.f.tangent.x, sl.f.tangent.z), 0);
          dummy.scale.set(1, stack, 1);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
        });
        inst.instanceMatrix.needsUpdate = true;
        group.add(inst);
        fadeableProps.push(inst);
      });
    }
  } else if (map.propType === 'synth') {
    // A6: Removed scattered "+"-shaped palm posts completely; replaced with distant sleek neon obelisks (>= 52m from road)
    const slots = collectSafeSlots(sampler, frames, segments, halfW, 44, 52, 130, rng);
    if (slots.length > 0) {
      const bodyMat = new THREE.MeshStandardMaterial({ color: '#1b0b33', roughness: 0.45, metalness: 0.65 });
      const trimMat = new THREE.MeshStandardMaterial({ color: '#ff2a9d', emissive: '#ff2a9d', emissiveIntensity: 0.9 * emScale, roughness: 0.2 });
      const bodies = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 1.0, 2.4), bodyMat, slots.length);
      bodies.name = 'biome-synth-obelisks';
      const trims = new THREE.InstancedMesh(new THREE.BoxGeometry(2.55, 0.28, 2.55), trimMat, slots.length);
      trims.name = 'biome-synth-obelisk-trims';
      slots.forEach((sl, i) => {
        const h = Math.min(sl.distAny * 0.35, rng.range(12, 26));
        dummy.position.set(sl.pos.x, sl.pos.y + h * 0.5 - 0.2, sl.pos.z);
        dummy.rotation.set(0, Math.PI * 0.25, 0);
        dummy.scale.set(1, h, 1);
        dummy.updateMatrix();
        bodies.setMatrixAt(i, dummy.matrix);
        dummy.position.y = sl.pos.y + h - 0.3;
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        trims.setMatrixAt(i, dummy.matrix);
      });
      bodies.instanceMatrix.needsUpdate = true;
      trims.instanceMatrix.needsUpdate = true;
      group.add(bodies, trims);
      fadeableProps.push(bodies);
    }
  } else if (map.propType === 'coast' || map.propType === 'jungle') {
    const slots = collectSafeSlots(sampler, frames, segments, halfW, 80, 48, 115, rng);
    if (slots.length > 0) {
      const trMat = new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.88 });
      const lfMat = new THREE.MeshStandardMaterial({ color: map.propType === 'jungle' ? '#15803d' : '#16a34a', roughness: 0.78 });
      const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.32, 8.2, 6), trMat, slots.length);
      trunks.name = 'biome-palm-trunks';
      const frondGeo = new THREE.BoxGeometry(0.55, 0.08, 3.2);
      const fronds = new THREE.InstancedMesh(frondGeo, lfMat, slots.length * 4);
      fronds.name = 'biome-palm-fronds';
      let fIdx = 0;
      slots.forEach((sl, i) => {
        const maxS = (sl.distAny * 0.35) / 9.0;
        const s = Math.min(maxS, rng.range(0.75, 1.25));
        const baseRot = rng.range(0, Math.PI * 2);
        dummy.position.set(sl.pos.x, sl.pos.y + 4.0 * s - 0.1, sl.pos.z);
        dummy.rotation.set(0.08 * sl.side, baseRot, 0);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);
        for (let k = 0; k < 4; k++) {
          const a = baseRot + k * (Math.PI * 0.5);
          dummy.position.set(sl.pos.x + Math.sin(a) * 1.15 * s, sl.pos.y + 7.9 * s, sl.pos.z + Math.cos(a) * 1.15 * s);
          dummy.rotation.set(0.32, a, 0);
          dummy.scale.setScalar(s);
          dummy.updateMatrix();
          fronds.setMatrixAt(fIdx++, dummy.matrix);
        }
      });
      trunks.instanceMatrix.needsUpdate = true;
      fronds.instanceMatrix.needsUpdate = true;
      group.add(trunks, fronds);
      fadeableProps.push(trunks, fronds);
    }
  } else {
    const slots = collectSafeSlots(sampler, frames, segments, halfW, 70, 50, 125, rng);
    if (slots.length > 0) {
      const basaltTex = makeBasaltTexture();
      const colMat = new THREE.MeshStandardMaterial({
        map: basaltTex,
        color: '#524744',
        roughness: 0.86,
        metalness: 0.18,
        emissive: '#ff5500',
        emissiveIntensity: 0.14 * emScale,
      });
      const glowMat = new THREE.MeshStandardMaterial({ color: '#ea580c', emissive: '#ff5500', emissiveIntensity: 0.85 * emScale });
      const colGeo = new THREE.CylinderGeometry(1.45, 1.65, 1.0, 6);
      const cols = new THREE.InstancedMesh(colGeo, colMat, slots.length * 3);
      cols.name = 'biome-basalt-columns';
      const bases = new THREE.InstancedMesh(new THREE.CylinderGeometry(3.4, 3.8, 0.55, 6), glowMat, slots.length);
      bases.name = 'biome-basalt-bases';
      let cIdx = 0;
      slots.forEach((sl, i) => {
        const baseScale = rng.range(0.75, 1.35);
        const maxH = sl.distAny * 0.35;
        const offsets = [[0, 0, 1.0], [1.65, 0.9, 0.68], [-1.5, 1.1, 0.52]];
        for (const [ox, oz, hFrac] of offsets) {
          const h = Math.min(maxH, (8 + rng.range(0, 10)) * baseScale * hFrac);
          dummy.position.set(sl.pos.x + ox * baseScale, sl.pos.y + h * 0.5 - 0.3, sl.pos.z + oz * baseScale);
          dummy.rotation.set(rng.range(-0.06, 0.06), rng.range(0, Math.PI), rng.range(-0.06, 0.06));
          dummy.scale.set(baseScale * (0.85 + hFrac * 0.25), h, baseScale * (0.85 + hFrac * 0.25));
          dummy.updateMatrix();
          cols.setMatrixAt(cIdx++, dummy.matrix);
        }
        dummy.position.set(sl.pos.x, sl.pos.y + 0.12, sl.pos.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(baseScale, 1, baseScale);
        dummy.updateMatrix();
        bases.setMatrixAt(i, dummy.matrix);
      });
      cols.instanceMatrix.needsUpdate = true;
      bases.instanceMatrix.needsUpdate = true;
      group.add(cols, bases);
      fadeableProps.push(cols);
    }
  }

  // 6.2: Universal near-road scatter (0-60m, >= 8 distinct prop types across Red Canyon & all 10 maps) + 3 depth layers beyond 60m
  const isCanyon = map.propType === 'canyon';
  const nearTypes = isCanyon
    ? ['boulder', 'cactus', 'dry-brush', 'tumbleweed', 'dust-devil', 'shale-outcrop', 'fence-post', 'milepost', 'hoodoo-spire']
    : ['boulder', 'roadside-shrub', 'shale-outcrop', 'utility-crate', 'hazard-drum', 'milepost', 'signal-pylon', 'low-rock-cluster', 'marker-beacon'];

  const rockMat = new THREE.MeshStandardMaterial({ color: isCanyon ? '#9a4a24' : '#475569', roughness: 0.92 });
  const brushMat = new THREE.MeshStandardMaterial({ color: isCanyon ? '#7c6a38' : (map.propType === 'alpine' ? '#cbd5e1' : '#3f6212'), roughness: 0.88 });
  const cactusMat = new THREE.MeshStandardMaterial({ color: '#3b6e35', roughness: 0.82 });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#6b4c35', roughness: 0.9 });
  const accentSignMat = new THREE.MeshStandardMaterial({ color: map.palette.accent || '#facc15', emissive: map.palette.accent || '#facc15', emissiveIntensity: 0.3 * emScale, roughness: 0.4 });

  const scatterBuckets = nearTypes.map(() => []);
  const scatterCount = 135;
  for (let i = 0; i < scatterCount; i++) {
    const segIdx = Math.floor(rng.range(2, segments - 2));
    const f = frames[segIdx];
    const side = rng.next() > 0.5 ? 1 : -1;
    const edgeDist = rng.range(4.2, 54.0); // 0-60m band, safely >= 4.2m outside road edge
    const p = f.pos.clone().addScaledVector(f.right, side * (halfW + edgeDist));
    const distAny = sampler.getMinDistToAnyRoad(p.x, p.z);
    if (distAny < halfW + 3.8) continue;
    const gy = sampler.getTerrainHeight(p.x, p.z);
    const typeIdx = i % nearTypes.length;
    scatterBuckets[typeIdx].push({ x: p.x, y: gy, z: p.z, distEdge: distAny - halfW, rot: rng.range(0, Math.PI * 2), scale: rng.range(0.75, 1.45) });
  }

  const geoForNearType = (name) => {
    if (name === 'boulder' || name === 'low-rock-cluster') return { geo: new THREE.DodecahedronGeometry(0.95, 0), mat: rockMat, yOff: 0.45 };
    if (name === 'cactus') return { geo: new THREE.CylinderGeometry(0.24, 0.30, 3.2, 7), mat: cactusMat, yOff: 1.55 };
    if (name === 'dry-brush' || name === 'roadside-shrub') return { geo: new THREE.IcosahedronGeometry(0.72, 0), mat: brushMat, yOff: 0.42 };
    if (name === 'tumbleweed') return { geo: new THREE.IcosahedronGeometry(0.55, 1), mat: woodMat, yOff: 0.55 };
    if (name === 'dust-devil') return { geo: new THREE.ConeGeometry(1.4, 5.2, 8, 1, true), mat: new THREE.MeshBasicMaterial({ color: '#d6a472', transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }), yOff: 2.5 };
    if (name === 'shale-outcrop') return { geo: new THREE.ConeGeometry(1.3, 1.4, 5), mat: rockMat, yOff: 0.65 };
    if (name === 'fence-post' || name === 'utility-crate') return { geo: new THREE.BoxGeometry(0.55, 1.15, 0.55), mat: woodMat, yOff: 0.55 };
    if (name === 'milepost' || name === 'signal-pylon' || name === 'marker-beacon') return { geo: new THREE.BoxGeometry(0.24, 1.5, 0.24), mat: accentSignMat, yOff: 0.72 };
    if (name === 'hazard-drum') return { geo: new THREE.CylinderGeometry(0.36, 0.36, 0.95, 8), mat: accentSignMat, yOff: 0.46 };
    return { geo: new THREE.ConeGeometry(0.9, 3.8, 6), mat: rockMat, yOff: 1.8 };
  };

  scatterBuckets.forEach((items, ti) => {
    if (items.length === 0) return;
    const typeName = nearTypes[ti];
    const spec = geoForNearType(typeName);
    if (typeName === 'dust-devil' || typeName === 'tumbleweed') {
      items.slice(0, 8).forEach((it, idx) => {
        const m = new THREE.Mesh(spec.geo, spec.mat);
        m.name = `near-${typeName}-${idx}`;
        m.position.set(it.x, it.y + spec.yOff * it.scale, it.z);
        m.scale.setScalar(it.scale);
        group.add(m);
        animatedProps.push({ kind: typeName === 'dust-devil' ? 'dustdevil' : 'tumbleweed', mesh: m, baseX: it.x, phase: idx * 1.1 });
        recordProp(it.distEdge, typeName);
      });
    } else {
      const inst = new THREE.InstancedMesh(spec.geo, spec.mat, items.length);
      inst.name = `near-scatter-${typeName}`;
      items.forEach((it, idx) => {
        dummy.position.set(it.x, it.y + spec.yOff * it.scale - 0.08, it.z);
        dummy.rotation.set(0, it.rot, 0);
        dummy.scale.setScalar(it.scale);
        dummy.updateMatrix();
        inst.setMatrixAt(idx, dummy.matrix);
        recordProp(it.distEdge, typeName);
      });
      inst.instanceMatrix.needsUpdate = true;
      group.add(inst);
    }
  });

  // 6.2: 3 depth layers beyond 60m (60-150m mid ridges, 150-320m far silhouettes + existing horizon ring)
  const farMat = new THREE.MeshStandardMaterial({ color: isCanyon ? '#8c3b1c' : map.palette.fog, roughness: 0.95 });
  const ridgeGeo = isCanyon ? buildStrataFormationGeo('butte', rng) : new THREE.ConeGeometry(16, 26, 6);
  addMapFeatures(group, frames, segments, halfW, map, rng);
  addDenseScenery(group, sampler, frames, segments, halfW, map, rng);
  addRoadsideLamps(group, sampler, frames, segments, halfW, map);
  const farSlots = collectSafeSlots(sampler, frames, segments, halfW, 32, 95, 240, rng);
  if (farSlots.length > 0) {
    const farInst = new THREE.InstancedMesh(ridgeGeo, farMat, farSlots.length);
    farInst.name = 'depth-layer-far-silhouettes';
    farSlots.forEach((sl, i) => {
      // Cap cone base radius (16 * s * 1.4) so it stays strictly clear of the road edge
      const maxS = Math.max(0.6, (sl.distAny - halfW - 22) / (16 * 1.4));
      const s = Math.min(rng.range(1.2, 2.4), maxS);
      dummy.position.set(sl.pos.x, sl.pos.y + 10 * s - 2, sl.pos.z);
      dummy.rotation.set(0, rng.range(0, Math.PI * 2), 0);
      dummy.scale.set(s * 1.4, s, s * 1.4);
      dummy.updateMatrix();
      farInst.setMatrixAt(i, dummy.matrix);
      recordProp(sl.distAny - halfW, 'far-silhouette');
    });
    farInst.instanceMatrix.needsUpdate = true;
    group.add(farInst);
  }

  densityStats.distinctNearTypes = densityStats.nearTypes.size;
  densityStats.nearTypesList = Array.from(densityStats.nearTypes);
  return densityStats;
}
