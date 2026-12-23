// Showroom backdrop: gradient studio sky, light pillars, halo rings, floor circuits, dust
import * as THREE from 'three';

export function buildShowroomBackdrop(scene) {
  const glow = (hex, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), fog: false });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(42, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vD;
      void main(){
        float h = vD.y, a = atan(vD.z, vD.x);
        vec3 c = mix(vec3(0.012,0.016,0.045), vec3(0.002,0.003,0.01), smoothstep(0.0,0.45,h));
        vec3 tint = mix(vec3(0.02,0.30,0.45), vec3(0.32,0.05,0.38), 0.5 + 0.5*sin(a*2.0));
        c += tint * exp(-abs(h - 0.02) * 16.0);
        c += tint * 0.18 * pow(0.5 + 0.5*sin(a*14.0), 8.0) * exp(-max(h,0.0) * 7.0);
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  scene.add(sky);

  const bar = new THREE.BoxGeometry(0.09, 1, 0.09).translate(0, 0.5, 0);
  const d = new THREE.Object3D();
  [['#22d3ee', 0], ['#c026d3', 1]].forEach(([hex, odd]) => {
    const inst = new THREE.InstancedMesh(bar, glow(hex, 1.5), 24);
    for (let i = 0; i < 24; i++) {
      const a = ((i * 2 + odd) / 48) * Math.PI * 2;
      d.position.set(Math.cos(a) * 15, -0.2, Math.sin(a) * 15);
      d.scale.set(1, 0.9 + ((i * 7 + odd * 3) % 5) * 0.65, 1);
      d.updateMatrix();
      inst.setMatrixAt(i, d.matrix);
    }
    scene.add(inst);
  });

  [[12, 4.1, '#e0f2fe', 1.4], [17, 3.0, '#38bdf8', 0.9]].forEach(([r, y, hex, k]) => {
    const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.05, 6, 128), glow(hex, k));
    t.rotation.x = Math.PI / 2; t.position.y = y; scene.add(t);
  });
  [[5.4, '#00f5ff', 0.7], [7.6, '#8b5cf6', 0.55], [10.5, '#00f5ff', 0.3]].forEach(([r, hex, k]) => {
    const f = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.05, 128), glow(hex, k));
    f.rotation.x = -Math.PI / 2; f.position.y = -0.205; scene.add(f);
  });

  const pts = [];
  for (let i = 0; i < 260; i++) pts.push((Math.random() - 0.5) * 20, Math.random() * 5, (Math.random() - 0.5) * 20);
  const dustGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: '#7dd3fc', size: 0.035, transparent: true, opacity: 0.6, depthWrite: false }));
  dust.onBeforeRender = () => { dust.rotation.y = performance.now() * 0.000025; };
  scene.add(dust);

  const fill = new THREE.DirectionalLight(0xffffff, 1.3);
  fill.position.set(5, 3.5, 7);
  scene.add(fill);
}
