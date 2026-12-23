// Per-world landmarks placed beside the road: volcanoes, waterfalls, arches, balloons, etc.
import * as THREE from 'three';

const PLAN = {
  volcano: { volcano: 3 }, jungle: { waterfall: 6, temple: 4, birds: 4 }, alpine: { waterfall: 6, birds: 2 },
  coast: { waterfall: 3, lighthouse: 5, birds: 4 }, canyon: { rockArch: 6, waterfall: 3, balloon: 5 },
  lunar: { dome: 7 }, city: { balloon: 7, beam: 6 }, cyber: { beam: 8, neonArch: 7 },
  harbor: { lighthouse: 4, beam: 4, birds: 4 }, synth: { neonArch: 11 },
};

export function addLandmarks(track, map, q, heightAt, terrainMat) {
  const features = [];
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const rough = (x, z) => Math.sin(x * 0.11 + z * 0.07) * Math.sin(z * 0.13 - x * 0.05) + 0.5 * Math.sin(x * 0.31 + z * 0.23);
  const { frames, sampler, group, ramps, length } = track;
  const { halfW, getTerrainHeight: ground, getMinDistToAnyRoad: roadDist } = sampler;
  const time = { value: 0 };
  const now = () => performance.now() * 0.001;
  const tick = () => { time.value = now(); };
  const std = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true, ...extra });
  const lit = (hex, k = 1.8) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k) });
  const add = (parent, geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };

  function spots(count, radius, phase) {
    const out = [];
    for (let i = 0; i < count; i++) {
      const f = frames[Math.floor(((i + phase) / count) * frames.length) % frames.length];
      search: for (let k = 0; k < 6; k++) {
        for (const side of i % 2 ? [1, -1] : [-1, 1]) {
          const off = side * (halfW + radius + 26 + k * 28);
          const x = f.pos.x + f.right.x * off, z = f.pos.z + f.right.z * off;
          if (roadDist(x, z) >= radius + halfW + 20) { out.push({ x, z, y: ground(x, z), f }); break search; }
        }
      }
    }
    return out;
  }
  const site = (s) => {
    const g = new THREE.Group();
    g.position.set(s.x, s.y, s.z);
    g.lookAt(s.f.pos.x, s.y, s.f.pos.z);
    g.updateMatrixWorld();
    group.add(g);
    return g;
  };

  const base = (x, z) => Math.max(ground(x, z), heightAt(x, z));
  // Grid surface from a (u, v) -> [x, y, z] function
  function patch(nu, nv, fn, mat, flow) {
    const pos = [], uv = [], idx = [];
    const dist = new Array(nu + 1).fill(0), prev = [];
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        const p = fn(i / nu, j / nv);
        if (j) dist[i] += Math.hypot(p[0] - prev[i][0], p[1] - prev[i][1], p[2] - prev[i][2]);
        prev[i] = p;
        pos.push(...p);
        uv.push(i / nu, flow ? dist[i] / 10 : j / nv);
        if (i < nu && j < nv) { const a = j * (nu + 1) + i, b = a + nu + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.onBeforeRender = tick;
    group.add(m);
  }

  // GPU particle fountain (lava, smoke, mist)
  function particles(at, { count, spread, up, out, gravity, life, size, a, b, opacity, additive }) {
    const n = Math.ceil(count * q), pos = [], vel = [], ph = [];
    const r = () => Math.random() - 0.5;
    for (let i = 0; i < n; i++) {
      pos.push(at.x + r() * spread, at.y, at.z + r() * spread);
      vel.push(r() * out, up * (0.55 + Math.random() * 0.6), r() * out);
      ph.push(Math.random());
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aV', new THREE.Float32BufferAttribute(vel, 3));
    geo.setAttribute('aP', new THREE.Float32BufferAttribute(ph, 1));
    geo.boundingSphere = new THREE.Sphere(at.clone(), 220);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uTime: time, uG: { value: gravity }, uLife: { value: life }, uSize: { value: size }, uOp: { value: opacity },
        uA: { value: new THREE.Color(...a) }, uB: { value: new THREE.Color(...b) } },
      vertexShader: `attribute vec3 aV; attribute float aP; uniform float uTime, uG, uLife, uSize; varying float vK;
        void main(){ float t = mod(uTime + aP * uLife, uLife); vec3 p = position + aV * t; p.y -= 0.5 * uG * t * t;
          vK = t / uLife; vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = min(uSize * (0.5 + vK) * 600.0 / -mv.z, 220.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uA, uB; uniform float uOp; varying float vK;
        void main(){ float d = length(gl_PointCoord - 0.5);
          gl_FragColor = vec4(mix(uA, uB, vK), uOp * (1.0 - vK) * (1.0 - smoothstep(0.15, 0.5, d))); }`,
    });
    const pts = new THREE.Points(geo, mat);
    pts.onBeforeRender = tick;
    group.add(pts);
  }

  const build = {
    volcano() {
      const R = 170, H = 170, lip = H * Math.pow(1 - 20 / R, 1.6);
      for (const s of spots(PLAN.volcano.volcano, R, 0.08)) {
        const cone = (r, a) => r < 20 ? lip - (1 - r / 20) * 18
          : H * Math.pow(Math.max(0, 1 - r / R), 1.6) * (1 + Math.min(1, r / 60) * (0.14 * Math.sin(a * 9 + r * 0.05) + 0.08 * Math.sin(a * 17 - r * 0.09)));
        patch(40, 96, (u, v) => {
          const r = u * R, a = v * Math.PI * 2, x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r;
          return [x, base(x, z) + cone(r, a) - 3 * ss(0.85, 1, u) + rough(x, z) * 2 * Math.min(1, (R - r) / 50), z];
        }, terrainMat(new THREE.Vector2(s.x, s.z)));
        features.push({
          lift: (x, z) => { const dx = x - s.x, dz = z - s.z, r = Math.hypot(dx, dz); return r < R ? cone(r, Math.atan2(dz, dx)) : 0; },
          blocked: (x, z) => Math.hypot(x - s.x, z - s.z) < R * 0.6,
        });
        const top = new THREE.Vector3(s.x, base(s.x, s.z) + lip - 10, s.z);
        particles(top, { count: 260, spread: 18, up: 40, out: 20, gravity: 15, life: 5.5, size: 3.5, a: [5, 2, 0.3], b: [1.6, 0.15, 0], opacity: 1, additive: true });
        particles(top, { count: 50, spread: 22, up: 13, out: 6, gravity: -0.3, life: 12, size: 34, a: [0.1, 0.06, 0.05], b: [0.04, 0.035, 0.04], opacity: 0.35 });
      }
    },
    // A rock bluff shaped into the ground, with a stream running over its face into a pool
    waterfall() {
      const H = 72, W = 160, L = 120, nu = 50, nv = 40;
      const water = (pool) => {
        const m = new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
          uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
          vertexShader: `#include <fog_pars_vertex>
            varying vec2 vU; void main(){ vU = uv; vec4 mvPosition = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
            }`,
          fragmentShader: `#include <fog_pars_fragment>
            uniform float uTime; varying vec2 vU;
            float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5); }
            float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
            void main(){
              ${pool ? `float d = length(vU - 0.5);
              float s = n(vec2(d*38.0 - uTime*3.0, atan(vU.y-0.5, vU.x-0.5)*4.0));
              float al = (1.0 - smoothstep(0.34, 0.5, d)) * 0.9;
              float foam = smoothstep(0.55, 0.9, s) * (1.0 - smoothstep(0.1, 0.45, d));`
              : `float s = n(vec2(vU.x*9.0, vU.y*2.2 - uTime*5.0))*0.65 + n(vec2(vU.x*23.0, vU.y*5.0 - uTime*9.0))*0.35;
              float al = smoothstep(0.0,0.3,vU.x) * smoothstep(0.0,0.3,1.0-vU.x) * smoothstep(0.0,1.2,vU.y) * (0.6+0.4*s);
              float foam = smoothstep(0.38, 0.75, s);`}
              gl_FragColor = vec4(mix(vec3(0.05,0.22,0.27), vec3(0.85,0.95,1.0), foam), al);
              #include <fog_fragment>
            }`,
        });
        m.uniforms.uTime = time;
        return m;
      };
      const stream = water(false), pond = water(true);
      for (const s of spots(PLAN[map.propType].waterfall, 85, 0.11)) {
        const d = Math.hypot(s.f.pos.x - s.x, s.f.pos.z - s.z), fx = (s.f.pos.x - s.x) / d, fz = (s.f.pos.z - s.z) / d;
        const world = (lx, lz) => [s.x + fz * lx + fx * lz, s.z - fx * lx + fz * lz];
        const local = (x, z) => [(x - s.x) * fz - (z - s.z) * fx, (x - s.x) * fx + (z - s.z) * fz];
        const shape = (lx, lz) => {
          const side = 1 - ss(16, 78, Math.abs(lx)), bend = Math.sin(lx * 0.21) * 5 * ss(8, 20, Math.abs(lx));
          const face = 1 - ss(-4, 8, lz + bend), rear = ss(-72, -25, lz);
          let h = H * side * face * rear + H * 0.12 * side * ss(-4, 6, lz) * (1 - ss(6, 34, lz));
          h += rough(lx, lz) * 4.5 * side * rear * ss(8, 16, Math.abs(lx)) - 5 * (1 - ss(5, 11, Math.abs(lx))) * face * rear;
          return h;
        };
        const at = (lx, lz, up = 0, fwd = 0) => {
          const [x, z] = world(lx, lz), edge = ss(0.82, 1, Math.max(Math.abs(lx) / 80, lz / 48, -lz / 72));
          const [ox, oz] = world(lx, lz + fwd);
          return [ox, base(x, z) + shape(lx, lz) - 2.5 * edge + up, oz];
        };
        patch(nu, nv, (u, v) => at(u * W - W / 2, v * L - 72), terrainMat());
        // stream reuses the bluff's own grid lines (columns 23-27, rows 14-34) so it hugs the rock
        patch(4, 20, (u, v) => at((23 + u * 4) * (W / nu) - W / 2, (14 + v * 20) * (L / nv) - 72, 0.9, 0.5), stream, true);
        const [px, py, pz] = at(0, 30);
        add(group, new THREE.CircleGeometry(15, 32).rotateX(-Math.PI / 2), pond, px, py + 0.7, pz).onBeforeRender = tick;
        const stone = std('#5b5f63');
        for (let i = 0; i < 16; i++) {
          const a = i * 0.43, [x, y, z] = at(Math.sin(a) * 14, 30 + Math.cos(a) * 12);
          add(group, new THREE.DodecahedronGeometry(1.2 + (i % 4) * 0.6, 0), stone, x, y + 0.5, z).rotation.set(i, i * 2, 0);
        }
        const [mx, my, mz] = at(0, 14);
        particles(new THREE.Vector3(mx, my + 1, mz), { count: 90, spread: 11, up: 8, out: 8, gravity: 6, life: 2.4, size: 5.5, a: [0.8, 0.9, 0.95], b: [0.55, 0.7, 0.8], opacity: 0.35 });
        features.push({
          lift: (x, z) => { const [lx, lz] = local(x, z); return Math.abs(lx) < 80 && lz > -72 && lz < 48 ? shape(lx, lz) : 0; },
          blocked: (x, z) => { const [lx, lz] = local(x, z); return (Math.abs(lx) < 16 && lz > -36 && lz < 46) || (Math.abs(lx) < 60 && lz > -9 && lz < 12); },
        });
      }
    },
    temple() {
      for (const s of spots(PLAN.jungle.temple, 26, 0.55)) {
        const g = site(s);
        for (let i = 0; i < 5; i++) add(g, new THREE.BoxGeometry(36 - i * 6, 6, 36 - i * 6), std(i % 2 ? '#8a8568' : '#6f6e55'), 0, 3 + i * 6, 0);
        add(g, new THREE.ConeGeometry(6, 8, 4), std('#d4a017', { metalness: 0.6 }), 0, 34, 0).rotation.y = Math.PI / 4;
        add(g, new THREE.BoxGeometry(7, 27, 3), std('#b3a982'), 0, 13, 17).rotation.x = -0.46;
      }
    },
    lighthouse() {
      for (const s of spots(PLAN[map.propType].lighthouse, 10, 0.33)) {
        const g = site(s);
        for (let i = 0; i < 6; i++) add(g, new THREE.CylinderGeometry(4.2 - (i + 1) * 0.3, 4.2 - i * 0.3, 7, 14), std(i % 2 ? '#dc2626' : '#f8fafc'), 0, 3.5 + i * 7, 0);
        add(g, new THREE.SphereGeometry(2.6, 12, 8), lit('#fde68a', 3), 0, 45, 0);
        const beam = add(g, new THREE.ConeGeometry(7, 90, 16, 1, true).translate(0, -45, 0).rotateZ(Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: '#fef3c7', transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), 0, 45, 0);
        beam.geometry.type = 'Beam';
        beam.onBeforeRender = () => { beam.rotation.y = now() * 0.8; };
      }
    },
    beam() {
      const geo = new THREE.ConeGeometry(11, 170, 16, 1, true).translate(0, -85, 0).rotateX(Math.PI);
      geo.type = 'Beam'; // keep _shadeCones off the light beams
      spots(PLAN[map.propType].beam, 14, 0.2).forEach((s, i) => {
        const m = add(site(s), geo, new THREE.MeshBasicMaterial({ color: i % 2 ? '#e879f9' : '#67e8f9', transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        m.onBeforeRender = () => { m.rotation.z = Math.sin(now() * 0.4 + i) * 0.4; };
      });
    },
    balloon() {
      const colors = ['#ef4444', '#f59e0b', '#8b5cf6', '#06b6d4', '#ec4899'];
      spots(PLAN[map.propType].balloon, 18, 0.15).forEach((s, i) => {
        const g = site(s), y = 55 + (i % 3) * 18;
        const top = add(g, new THREE.SphereGeometry(11, 14, 12), std(colors[i % 5], { flatShading: true }), 0, y, 0);
        top.scale.y = 1.18;
        add(g, new THREE.BoxGeometry(4, 3, 4), std('#5a3a1e'), 0, y - 18, 0);
        add(g, new THREE.CylinderGeometry(7, 2, 8, 8, 1, true), std('#e2e8f0', { side: THREE.DoubleSide }), 0, y - 13, 0);
        top.onBeforeRender = () => { g.position.y = s.y + Math.sin(now() * 0.5 + i) * 3; };
      });
    },
    dome() {
      for (const s of spots(PLAN.lunar.dome, 22, 0.21)) {
        const g = site(s);
        add(g, new THREE.SphereGeometry(16, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), std('#cbd5e1', { metalness: 0.7, roughness: 0.3 }));
        add(g, new THREE.TorusGeometry(15.6, 0.5, 6, 40).rotateX(Math.PI / 2), lit('#38bdf8', 2.5), 0, 4, 0);
        add(g, new THREE.CylinderGeometry(0.4, 0.4, 24, 6), std('#94a3b8'), 0, 27, 0);
        add(g, new THREE.SphereGeometry(1.3, 8, 6), lit('#f87171', 3), 0, 40, 0);
      }
    },
    rockArch() { arches(PLAN.canyon.rockArch, 4.5, std('#a4512c'), 0.16); },
    neonArch() { arches(PLAN[map.propType].neonArch, 0.45, lit(map.palette.accent, 2.4), 0); },
    birds() {
      const pos = [];
      for (let i = 0; i < 18; i++) {
        const x = Math.sin(i * 2.4) * 16 + 30, z = Math.cos(i * 1.7) * 16;
        pos.push(x, 0, z, x - 0.5, 0, z + 0.8, x - 2.2, 1.1, z, x, 0, z, x + 2.2, 1.1, z, x + 0.5, 0, z + 0.8);
      }
      const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const mat = new THREE.MeshBasicMaterial({ color: '#111827', side: THREE.DoubleSide });
      spots(PLAN[map.propType].birds, 10, 0.4).forEach((s, i) => {
        const m = add(group, geo, mat, s.x, s.y + 45, s.z);
        m.onBeforeRender = () => { m.rotation.y = now() * 0.3 + i; m.scale.y = Math.sin(now() * 7 + i); };
      });
    },
  };

  // Arches span the road; skipped near ramps (airborne cars) and tunnels
  function arches(count, tube, mat, jag) {
    const geo = new THREE.TorusGeometry(halfW + 12 + tube, tube, 8, 40, Math.PI);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 1 + jag * Math.sin(p.getX(i) * 0.9) * Math.sin(p.getY(i) * 0.7 + p.getZ(i));
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * (1 + jag * 3));
    }
    geo.computeVertexNormals();
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const f = frames[Math.floor(t * frames.length)];
      if (ramps.some((r) => Math.abs(r.s - t * length) < 160) || (map.tunnels || []).some(([a, b]) => t >= a && t <= b)) continue;
      const m = add(group, geo, mat, f.pos.x, f.pos.y - 1, f.pos.z);
      m.lookAt(f.pos.x + f.right.z, f.pos.y - 1, f.pos.z - f.right.x);
    }
  }

  for (const name of Object.keys(PLAN[map.propType] || {})) build[name]();
  const old = group.getObjectByName('horizon-volcano');
  if (old) old.visible = false;
  return {
    lift: (x, z) => features.reduce((h, f) => Math.max(h, f.lift(x, z)), 0),
    blocked: (x, z) => features.some((f) => f.blocked(x, z)),
  };
}
