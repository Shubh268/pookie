// Valley mountains, instanced forests, grass and boulders
import * as THREE from 'three';
import { addLandmarks } from './landmarks.js';

// [height, start, low, mid, rock, snowline, trees, grass, tree kind]
const THEMES = {
  alpine: [240, 70, '#2c4434', '#48604e', '#6b7280', 95, 1, 0.25, 'pine'],
  jungle: [190, 75, '#173d1f', '#2f6b2a', '#4b5a45', 999, 1.2, 1, 'mix'],
  coast: [160, 130, '#3f6b35', '#6b8f45', '#8a7c68', 140, 0.7, 1, 'mix'],
  canyon: [150, 70, '#8a4a24', '#b8683a', '#7c2d12', 999, 0.14, 0.25, 'bush'],
  volcano: [170, 80, '#171312', '#2b201d', '#3a2a24', 999, 0.07, 0, 'pine'],
  lunar: [120, 110, '#5b6472', '#8b94a3', '#3f4654', 999, 0, 0, null],
  synth: [125, 200, '#180a2e', '#3b1165', '#12071f', 999, 0, 0, null],
  city: [130, 230, '#2a4330', '#45603f', '#565f6b', 150, 0.16, 0.2, 'mix'],
};

const hash = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  let fx = x - ix, fz = z - iz;
  fx *= fx * (3 - 2 * fx); fz *= fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}
function ridged(x, z) {
  let v = 0, a = 0.55;
  for (let i = 0; i < 4; i++) { const n = 1 - Math.abs(noise(x, z) * 2 - 1); v += a * n * n; x = x * 2.1 + 17; z = z * 2.1 + 5; a *= 0.48; }
  return v;
}

function merge(parts) {
  const pos = [], nor = [], col = [];
  for (const [g, hex] of parts) {
    const n = g.index ? g.toNonIndexed() : g;
    const p = n.attributes.position;
    n.computeBoundingBox();
    const { min, max } = n.boundingBox;
    const c = new THREE.Color(hex);
    for (let i = 0; i < p.count; i++) {
      const k = 0.6 + 0.6 * ((p.getY(i) - min.y) / (max.y - min.y || 1));
      col.push(c.r * k, c.g * k, c.b * k);
    }
    pos.push(...p.array); nor.push(...n.attributes.normal.array);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

const cone = (r, h, y) => new THREE.ConeGeometry(r, h, 7, 1, true).translate(0, y, 0);
const blob = (r, x, y, z) => new THREE.IcosahedronGeometry(r, 0).translate(x, y, z);
const trunk = (h) => new THREE.CylinderGeometry(0.22, 0.42, h, 5, 1, true).translate(0, h / 2, 0);
const TREES = {
  pine: () => merge([[trunk(2.6), '#4a3426'], [cone(2.7, 4.2, 3.6), '#1f4d2b'], [cone(2.1, 3.8, 5.6), '#285c33'], [cone(1.35, 3.2, 7.5), '#37703e']]),
  broad: () => merge([[trunk(3.6), '#5a4130'], [blob(2.4, 0, 4.8, 0), '#2f6b2f'], [blob(1.8, 1.5, 4.0, 0.5), '#3d7a34'], [blob(1.7, -1.1, 5.6, -0.6), '#4d8c3a']]),
  bush: () => merge([[blob(1.1, 0, 0.7, 0), '#6b7a32'], [blob(0.8, 0.9, 0.5, 0.3), '#8a8a3e']]),
};

function grassGeo() {
  const pos = [], col = [], nor = [];
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26, x = Math.cos(a) * 0.3, z = Math.sin(a) * 0.3;
    pos.push(x - 0.09, 0, z, x + 0.09, 0, z, x * 2, 0.55 + (i % 3) * 0.18, z * 2);
    col.push(0.45, 0.45, 0.45, 0.45, 0.45, 0.45, 1.25, 1.25, 1.1);
    nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function windMaterial(amount, time, extra = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, ...extra });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = 'uniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
      transformed.x += sin(uTime * 1.6 + instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.17) * ${amount.toFixed(3)} * position.y;`);
  };
  m.customProgramCacheKey = () => 'wind' + amount;
  return m;
}

function mountainMaterial(low, mid, rock, snow, strata, lava) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.96 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uLow = { value: new THREE.Color(low) };
    s.uniforms.uMid = { value: new THREE.Color(mid) };
    s.uniforms.uRock = { value: new THREE.Color(rock) };
    s.vertexShader = 'varying vec3 vW; varying float vUp;\n' + s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vW = position; vUp = normal.y;');
    s.fragmentShader = `uniform vec3 uLow, uMid, uRock; varying vec3 vW; varying float vUp;
      float vh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(vh(i),vh(i+vec2(1,0)),f.x), mix(vh(i+vec2(0,1)),vh(i+vec2(1,1)),f.x), f.y); }\n` +
      s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float n = vn(vW.xz * 0.045), g = vn(vW.xz * 0.23 + vW.y * 0.17), fine = vn(vW.xz * 0.9 + vW.y);
      vec3 c = mix(uLow, uMid, smoothstep(0.25, 0.75, n));
      c = mix(c, uRock, 1.0 - smoothstep(0.62, 0.84, vUp + (g - 0.5) * 0.25));
      c *= 1.0 - ${strata.toFixed(2)} * (0.5 + 0.5 * sin(vW.y * 0.33 + n * 4.0));
      float sn = smoothstep(${(snow - 14).toFixed(1)}, ${(snow + 20).toFixed(1)}, vW.y + (g - 0.5) * 40.0) * smoothstep(0.45, 0.72, vUp);
      c = mix(c, vec3(0.82, 0.87, 0.94), sn);
      diffuseColor.rgb = c * (0.68 + 0.44 * g + 0.2 * fine);`);
  };
  if (lava) {
    const compile = m.onBeforeCompile;
    m.onBeforeCompile = (s) => {
      compile(s);
      s.uniforms.uCenter = { value: lava.center };
      s.uniforms.uTime = lava.time;
      s.fragmentShader = 'uniform vec2 uCenter; uniform float uTime;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      vec2 dv = vW.xz - uCenter; float an = atan(dv.y, dv.x), rr = length(dv);
      float flow = pow(max(0.0, sin(an*5.0 + sin(rr*0.06)*1.6 + sin(rr*0.17)*0.5)), 30.0) * (1.0 - smoothstep(35.0, 115.0 + 30.0*sin(an*3.0), rr));
      float hot = flow + (1.0 - smoothstep(14.0, 23.0, rr));
      diffuseColor.rgb *= 0.45 + 0.55 * smoothstep(40.0, 130.0, rr);
      totalEmissiveRadiance += vec3(3.0, 0.65, 0.04) * hot * (0.7 + 0.3*sin(rr*0.25 - uTime*2.6));`);
    };
  }
  m.customProgramCacheKey = () => `mtn${snow}${strata}${lava ? 'L' : ''}`;
  return m;
}

export function addValley(track, map, quality = 'high') {
  const q = quality === 'high' ? 1 : quality === 'med' ? 0.6 : 0.25;
  const [H, start, low, mid, rock, snow, treeD, grassD, kind] = THEMES[map.propType] || THEMES.city;
  const { frames, sampler, group } = track;
  const { halfW, getTerrainHeight: ground, getMinDistToAnyRoad: roadDist } = sampler;

  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const f of frames) { x0 = Math.min(x0, f.pos.x); x1 = Math.max(x1, f.pos.x); z0 = Math.min(z0, f.pos.z); z1 = Math.max(z1, f.pos.z); }
  x0 -= 650; z0 -= 650; x1 += 650; z1 += 650;
  const N = quality === 'low' ? 110 : 200;
  const sx = (x1 - x0) / N, sz = (z1 - z0) / N;

  const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, N, N).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const p = geo.attributes.position;
  const heights = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    let t = Math.min(1, Math.max(0, (roadDist(x, z) - start) / 260));
    t = t * t * (3 - 2 * t);
    let h = t * H * (0.25 + ridged(x / 270, z / 270));
    if (map.propType === 'canyon') { const k = h / 22, f = k - Math.floor(k); h = (Math.floor(k) + Math.min(1, Math.max(0, (f - 0.6) / 0.4))) * 22; }
    heights[i] = h - 14;
    p.setY(i, heights[i]);
  }
  const index = geo.index.array, kept = [];
  for (let i = 0; i < index.length; i += 3) {
    if (Math.max(heights[index[i]], heights[index[i + 1]], heights[index[i + 2]]) > -13) kept.push(index[i], index[i + 1], index[i + 2]);
  }
  geo.setIndex(kept);
  geo.computeVertexNormals();
  const mountains = new THREE.Mesh(geo, mountainMaterial(low, mid, rock, snow, map.propType === 'canyon' ? 0.35 : 0.08));
  mountains.name = 'valley-mountains';
  group.add(mountains);

  const heightAt = (x, z) => {
    const u = Math.min(N - 1e-3, Math.max(0, (x - x0) / sx)), v = Math.min(N - 1e-3, Math.max(0, (z - z0) / sz));
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, r = j * (N + 1) + i;
    return (heights[r] * (1 - a) + heights[r + 1] * a) * (1 - b) + (heights[r + N + 1] * (1 - a) + heights[r + N + 2] * a) * b;
  };

  let seed = 1337;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const time = { value: 0 };
  const strata = map.propType === 'canyon' ? 0.35 : 0.08;
  const nat = addLandmarks(track, map, q, heightAt, (center) => mountainMaterial(low, mid, rock, snow, strata, center && { center, time }));
  const dummy = new THREE.Object3D(), color = new THREE.Color();

  // Instances are grouped into map cells so off-screen cells are frustum culled
  function scatter(geometry, material, count, minOff, maxOff, bias, scale, cell, tint) {
    const cells = new Map();
    for (let i = 0; i < count; i++) {
      const f = frames[Math.floor(rnd() * frames.length)];
      const off = (rnd() < 0.5 ? -1 : 1) * (halfW + minOff + Math.pow(rnd(), bias) * maxOff);
      const x = f.pos.x + f.right.x * off + (rnd() - 0.5) * 8, z = f.pos.z + f.right.z * off + (rnd() - 0.5) * 8;
      if (roadDist(x, z) < halfW + minOff) continue;
      if (nat.blocked(x, z)) continue;
      const y = Math.max(ground(x, z), heightAt(x, z)) + nat.lift(x, z);
      const key = `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push([x, y, z, scale[0] + rnd() * (scale[1] - scale[0]), rnd() * 6.283, 0.75 + rnd() * 0.5]);
    }
    for (const list of cells.values()) {
      const mesh = new THREE.InstancedMesh(geometry, material, list.length);
      list.forEach(([x, y, z, s, r, k], i) => {
        dummy.position.set(x, y - 0.25, z);
        dummy.rotation.set(0, r, 0);
        dummy.scale.set(s, s * (0.8 + k * 0.3), s);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, color.set(tint).multiplyScalar(k));
      });
      mesh.name = 'valley-scatter';
      group.add(mesh);
    }
  }

  if (kind) {
    const mat = windMaterial(0.014, time);
    const total = 16000 * treeD * q;
    const kinds = kind === 'mix' ? [['pine', 0.45], ['broad', 0.55]] : [[kind, 1]];
    for (const [name, share] of kinds) scatter(TREES[name](), mat, total * share, 11, 280, 1.5, [0.75, 1.7], 350, '#ffffff');
  }
  if (grassD) scatter(grassGeo(), windMaterial(0.12, time, { side: THREE.DoubleSide }), 26000 * grassD * q, 6.5, 24, 1.3, [0.7, 1.5], 160, mid);
  scatter(new THREE.DodecahedronGeometry(1, 0).translate(0, 0.4, 0), new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }),
    2600 * q, 8.5, 55, 1.6, [0.25, 1.6], 250, rock);

  mountains.onBeforeRender = () => { time.value = performance.now() * 0.001; };
}
