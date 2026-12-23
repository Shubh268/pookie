// Procedural Sculpted 3D Sports Cars (all 15 cars + rivals)
// Beveled ExtrudeGeometry side silhouettes, clearcoat paint + livery decals, dark reflective cabins,
// multi-spoke wheels + arches + brake discs, emissive lights/brake lights, spoilers, and contact shadows.
import * as THREE from 'three';
import { makeCarLiveryTexture, makeContactShadowTexture, makeCarbonWeaveTexture, makeTireTreadTexture, makeBrakeDiscTexture } from './textures.js';

let _contactShadowTex = null;
function getContactShadowTex() {
  if (!_contactShadowTex) _contactShadowTex = makeContactShadowTexture();
  return _contactShadowTex;
}

// Return 2D side-profile points [zFromFrontToBack, yFromBottom] in car-local meters (nose at -Z, tail at +Z)
function getBodyProfile(bodyType) {
  switch (bodyType) {
    case 'wedge':
      return [[-2.35, 0.24], [-1.95, 0.56], [-0.95, 0.72], [0.95, 0.86], [2.25, 0.82], [2.30, 0.30], [-2.20, 0.22]];
    case 'stealth':
      return [[-2.42, 0.22], [-1.85, 0.58], [-0.75, 0.76], [1.10, 0.84], [2.35, 0.74], [2.38, 0.28], [-2.25, 0.20]];
    case 'hyper':
      return [[-2.36, 0.22], [-1.80, 0.62], [-0.80, 0.76], [1.00, 0.82], [2.30, 0.76], [2.32, 0.28], [-2.18, 0.20]];
    case 'muscle':
      return [[-2.40, 0.30], [-2.32, 0.78], [-0.85, 0.84], [1.30, 0.86], [2.36, 0.80], [2.36, 0.30], [-2.32, 0.28]];
    case 'hatch':
      return [[-1.92, 0.28], [-1.82, 0.72], [-0.90, 0.86], [1.55, 0.88], [1.92, 0.80], [1.92, 0.30], [-1.86, 0.26]];
    case 'drag':
      return [[-2.58, 0.22], [-2.10, 0.64], [-0.75, 0.78], [1.45, 0.90], [2.46, 0.84], [2.46, 0.30], [-2.42, 0.20]];
    case 'barchetta':
      return [[-2.18, 0.22], [-1.65, 0.58], [-0.65, 0.68], [1.15, 0.74], [2.12, 0.68], [2.14, 0.26], [-2.05, 0.20]];
    case 'lmp':
      return [[-2.42, 0.20], [-1.85, 0.64], [-0.75, 0.70], [1.35, 0.78], [2.38, 0.72], [2.38, 0.24], [-2.28, 0.18]];
    case 'rally':
      return [[-2.15, 0.34], [-2.02, 0.78], [-0.85, 0.88], [1.40, 0.90], [2.12, 0.82], [2.12, 0.34], [-2.06, 0.32]];
    default: // gt, coupe, super, roadster
      return [[-2.28, 0.25], [-1.85, 0.66], [-0.75, 0.80], [1.15, 0.84], [2.22, 0.78], [2.25, 0.28], [-2.16, 0.23]];
  }
}

function makeExtrudedBody(bodyType, width) {
  const pts = getBodyProfile(bodyType);
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();

  const extrudeW = width - 0.18;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeW,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.07,
    bevelSegments: 2,
    curveSegments: 8,
  });
  // Rotate so profile's X maps to local +Z (front-to-back) and extrude depth maps to X (left-to-right)
  geo.translate(0, 0, -extrudeW * 0.5);
  geo.rotateY(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

export function countTriangles(obj) {
  let tris = 0;
  obj.traverse((c) => {
    if (c.isMesh && c.geometry) {
      const idx = c.geometry.index;
      const pos = c.geometry.attributes.position;
      if (idx) tris += idx.count / 3;
      else if (pos) tris += pos.count / 3;
    }
  });
  return Math.round(tris);
}

// Aero trim shared by every body: splitter, skirts, diffuser fins, accent light strip
function addAeroDetail(parent, width, length, accent) {
  const carbon = new THREE.MeshStandardMaterial({ color: '#0b0d12', roughness: 0.35, metalness: 0.7 });
  const glow = new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.9 });
  const box = (mat, w, h, d, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
  };
  for (const end of [-1, 1]) box(carbon, width * 0.98, 0.07, 0.3, 0, 0.27, end * length * 0.49);
  for (const side of [-1, 1]) {
    box(carbon, 0.12, 0.12, length * 0.52, side * width * 0.49, 0.3, 0);
    box(glow, 0.03, 0.03, length * 0.5, side * (width * 0.49 + 0.065), 0.32, 0);
  }
  for (let i = -2; i <= 2; i++) box(carbon, 0.04, 0.18, 0.34, i * width * 0.16, 0.26, -length * 0.5);
}

export function buildCarMesh(carConfig, accentOverride = null, rivalNumber = '', opts = {}) {
  const v = carConfig.visual;
  const isPlayer = !!opts.isPlayer;
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  const detailGroup = new THREE.Group();
  chassis.add(detailGroup);
  root.add(chassis);

  const liv = opts.livery || null;
  const primary = accentOverride ? accentOverride : (liv?.primary || v.primary);
  const secondary = accentOverride ? '#f8fafc' : (liv?.secondary || v.secondary);
  const stripeStyle = liv?.stripe || 'twin';
  const liveryTex = makeCarLiveryTexture(primary, secondary, rivalNumber, stripeStyle);

  // Photorealistic clearcoat automotive metallic paint (catches HDR sky/sun/horizon reflections)
  const bodyMat = new THREE.MeshPhysicalMaterial({
    map: liveryTex,
    metalness: 0.68,
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 1.0,
    envMapIntensity: 2.25,
    emissive: new THREE.Color(primary),
    emissiveIntensity: 0.035,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: secondary,
    metalness: 0.78,
    roughness: 0.20,
    envMapIntensity: 1.6,
    emissive: secondary,
    emissiveIntensity: 0.16,
  });

  const carbonMat = new THREE.MeshPhysicalMaterial({
    map: makeCarbonWeaveTexture(),
    color: '#d8dee9',
    metalness: 0.35,
    roughness: 0.36,
    clearcoat: 0.55,
    clearcoatRoughness: 0.22,
    envMapIntensity: 1.35,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#060c16',
    metalness: 0.18,
    roughness: 0.03,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    reflectivity: 1.0,
    envMapIntensity: 2.65,
  });

  const width = v.body === 'hatch' ? 1.84 : v.body === 'stealth' || v.body === 'hyper' ? 2.06 : 1.96;
  const length = v.body === 'hatch' ? 3.85 : v.body === 'drag' ? 5.0 : 4.48;
  addAeroDetail(chassis, width, length, accentOverride || '#22d3ee');

  // Sculpted beveled main chassis
  const bodyMesh = new THREE.Mesh(makeExtrudedBody(v.body, width), bodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  chassis.add(bodyMesh);

  // Front carbon splitter + rear diffuser with fins + license plate + side intakes
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(width + 0.08, 0.07, 0.52), carbonMat);
  splitter.position.set(0, 0.20, -length * 0.48);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(width * 0.92, 0.22, 0.36), carbonMat);
  diffuser.position.set(0, 0.26, length * 0.47);
  chassis.add(splitter, diffuser);
  for (let fi = -2; fi <= 2; fi++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.20, 0.28), carbonMat);
    fin.position.set(fi * (width * 0.16), 0.26, length * 0.50);
    detailGroup.add(fin);
  }
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.04), new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.4 }));
  plate.position.set(0, 0.44, length * 0.505);
  detailGroup.add(plate);
  for (const s of [-1, 1]) {
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.72), carbonMat);
    intake.position.set(s * (width * 0.50), 0.50, 0.32);
    detailGroup.add(intake);
  }
  if (carConfig.id === 'brute-69' || v.body === 'muscle' || v.body === 'drag') {
    const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.20, 0.88), carbonMat);
    scoop.position.set(0, 0.90, -0.95);
    const blower = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.10, 0.14), accentMat);
    blower.position.set(0, 0.92, -1.40);
    chassis.add(scoop, blower);
  } else if (carConfig.id === 'dune-fang' || v.body === 'rally') {
    const rScoop = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.55), carbonMat);
    rScoop.position.set(0, 1.32, -0.15);
    chassis.add(rScoop);
  } else if (carConfig.id === 'nova-lmp' || v.body === 'lmp') {
    const dorsal = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 1.35), accentMat);
    dorsal.position.set(0, 1.06, 1.18);
    chassis.add(dorsal);
  } else if (carConfig.id === 'ronin-86') {
    for (const s of [-1, 1]) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.32), bodyMat);
      pod.position.set(s * (width * 0.32), 0.74, -length * 0.40);
      chassis.add(pod);
    }
  }

  // Sculpted dark reflective cabin / cockpit
  if (v.cabin === 'open') {
    const screen = new THREE.Mesh(new THREE.BoxGeometry(width * 0.72, 0.28, 0.08), glassMat);
    screen.position.set(0, 0.84, -0.52);
    screen.rotation.x = -0.68;
    const rollHoop = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.055, 8, 16, Math.PI), accentMat);
    rollHoop.position.set(0, 0.76, 0.55);
    chassis.add(screen, rollHoop);
  } else if (v.cabin === 'bubble' || v.cabin === 'fighter' || v.cabin === 'teardrop') {
    const cab = new THREE.Mesh(new THREE.SphereGeometry(width * 0.38, 16, 10), glassMat);
    cab.scale.set(1.0, 0.56, 2.05);
    cab.position.set(0, 0.84, 0.05);
    cab.castShadow = true;
    chassis.add(cab);
  } else {
    // 6.1: Properly lofted tapered greenhouse with anchored A/B/C pillars and flush roof crown (zero floating plates)
    const cabH = v.cabin === 'hatch' || v.cabin === 'tall' ? 0.50 : 0.40;
    const cabLen = v.cabin === 'hatch' ? 2.12 : 1.76;
    const cabZ = v.cabin === 'mid' ? 0.22 : 0.12;
    const beltY = 0.76;
    const roofY = beltY + cabH;
    const cabGeo = new THREE.CylinderGeometry(width * 0.43, width * 0.61, cabH, 4);
    cabGeo.rotateY(Math.PI * 0.25);
    cabGeo.scale(1.0, 1.0, cabLen / (width * 0.86));
    const cab = new THREE.Mesh(cabGeo, glassMat);
    cab.position.set(0, beltY + cabH * 0.5, cabZ);
    cab.castShadow = true;
    chassis.add(cab);

    // Flush sculpted roof panel seated directly onto greenhouse top (no gap)
    const roofTopW = width * 0.61;
    const roofTopL = cabLen * 0.68;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(roofTopW, 0.055, roofTopL), bodyMat);
    roof.position.set(0, roofY - 0.01, cabZ);
    roof.castShadow = true;
    chassis.add(roof);

    // Structural A, B, and C pillars connecting beltline to roof corners
    const addPillar = (xBot, zBot, xTop, zTop, thick) => {
      const p0 = new THREE.Vector3(xBot, beltY - 0.02, zBot);
      const p1 = new THREE.Vector3(xTop, roofY - 0.01, zTop);
      const dir = new THREE.Vector3().subVectors(p1, p0);
      const len = dir.length();
      const pil = new THREE.Mesh(new THREE.BoxGeometry(thick, len, thick * 1.15), bodyMat);
      pil.position.copy(p0).addScaledVector(dir, 0.5);
      pil.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      chassis.add(pil);
    };
    const halfBotW = width * 0.43;
    const halfTopW = roofTopW * 0.49;
    const halfBotL = cabLen * 0.49;
    const halfTopL = roofTopL * 0.48;
    for (const s of [-1, 1]) {
      // A-pillar (front windshield)
      addPillar(s * halfBotW, cabZ - halfBotL, s * halfTopW, cabZ - halfTopL, 0.058);
      // B-pillar (center door)
      addPillar(s * halfBotW, cabZ - 0.04, s * halfTopW, cabZ - 0.04, 0.052);
      // C-pillar (rear fastback/quarter)
      addPillar(s * halfBotW, cabZ + halfBotL, s * halfTopW, cabZ + halfTopL, 0.072);
    }
  }

  // Sculpted hood scoop / power dome intake
  const scoop = new THREE.Mesh(new THREE.BoxGeometry(width * 0.28, 0.07, 0.56), carbonMat);
  scoop.position.set(0, 0.77, -length * 0.22);
  scoop.rotation.x = 0.06;
  chassis.add(scoop);

  // Side mirrors with anchored stalks (in detailGroup for rival LOD)
  for (const s of [-1, 1]) {
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.045, 0.06), carbonMat);
    stalk.position.set(s * (width * 0.46), 0.85, -0.45);
    const mir = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.10, 0.15), bodyMat);
    mir.position.set(s * (width * 0.54), 0.89, -0.45);
    detailGroup.add(stalk, mir);
  }

  // Rear Wing / Spoiler with uprights anchored into rear deck (zero floating parts!)
  if (v.wing && v.wing !== 'none') {
    const deckY = 0.76;
    const wingY = (v.wing === 'gt' || v.wing === 'lmp' || v.wing === 'rally') ? 1.24 : 1.04;
    const wingW = v.wing === 'drag' ? width * 1.08 : width * 0.96;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(wingW, 0.06, 0.34), carbonMat);
    blade.position.set(0, wingY, length * 0.44);
    blade.rotation.x = 0.14;
    blade.castShadow = true;
    chassis.add(blade);

    const endL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.42), accentMat);
    endL.position.set(-wingW * 0.5, wingY - 0.02, length * 0.44);
    const endR = endL.clone(); endR.position.x = wingW * 0.5;
    const strutH = (wingY - deckY) + 0.06;
    const strutL = new THREE.Mesh(new THREE.BoxGeometry(0.06, strutH, 0.22), carbonMat);
    strutL.position.set(-width * 0.28, deckY + strutH * 0.5 - 0.03, length * 0.43);
    const strutR = strutL.clone(); strutR.position.x = width * 0.28;
    chassis.add(endL, endR, strutL, strutR);
  }

  // Headlight lenses (+ real SpotLight on player car only!)
  const headMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#e0f2fe', emissiveIntensity: 1.5 });
  const hl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.11, 0.12), headMat);
  hl.position.set(-width * 0.34, 0.56, -length * 0.48);
  const hr = hl.clone(); hr.position.x = width * 0.34;
  chassis.add(hl, hr);
  if (isPlayer) {
    const spot = new THREE.SpotLight('#e0f2fe', 4.2, 42, Math.PI * 0.24, 0.55, 1.4);
    spot.position.set(0, 0.65, -length * 0.46);
    const spotTarget = new THREE.Object3D();
    spotTarget.position.set(0, 0.1, -length * 0.46 - 24);
    chassis.add(spot, spotTarget);
    spot.target = spotTarget;
  }

  // Taillight bar + sculpted outer L/R tail clusters (<= 1.5 normal, brightens on brake)
  const tailMat = new THREE.MeshStandardMaterial({ color: '#ff1e42', emissive: '#ff1e42', emissiveIntensity: 1.35 });
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(width * 0.86, 0.075, 0.08), tailMat);
  tailBar.position.set(0, 0.66, length * 0.49);
  const tailPodL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.15, 0.11), tailMat);
  tailPodL.position.set(-width * 0.34, 0.66, length * 0.492);
  const tailPodR = tailPodL.clone(); tailPodR.position.x = width * 0.34;
  chassis.add(tailBar, tailPodL, tailPodR);

  // Twin exhaust tips
  const exhGeo = new THREE.CylinderGeometry(0.09, 0.10, 0.24, 10);
  exhGeo.rotateX(Math.PI * 0.5);
  const exhMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.9, roughness: 0.2 });
  const exhL = new THREE.Mesh(exhGeo, exhMat); exhL.position.set(-0.42, 0.30, length * 0.50);
  const exhR = exhL.clone(); exhR.position.x = 0.42;
  chassis.add(exhL, exhR);

  // Subtle chassis underglow matching car accent
  const underglowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 1.18, length * 0.96),
    new THREE.MeshBasicMaterial({
      map: getSoftGroundGlowTex(carConfig.accent || '#38bdf8'),
      transparent: true,
      opacity: isPlayer ? 0.24 : 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  underglowMesh.name = 'car-underglow';
  underglowMesh.rotation.x = -Math.PI * 0.5;
  underglowMesh.position.y = 0.048;
  root.add(underglowMesh);

  // A1: Faint ground headlight & taillight glow only (<= 12m, NO volumetric cones!)
  let brakeGlowMat = null;
  let headGlowMesh = null;
  if (isPlayer) {
    brakeGlowMat = new THREE.MeshBasicMaterial({ map: getSoftGroundGlowTex('#ff1e42'), transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false });
    const tailPool = new THREE.Mesh(new THREE.PlaneGeometry(width * 1.35, 2.2), brakeGlowMat);
    tailPool.name = 'car-taillight-ground-glow';
    tailPool.rotation.x = -Math.PI * 0.5;
    tailPool.position.set(0, 0.045, length * 0.5 + 0.85);
    root.add(tailPool);

    const headGlowMat = new THREE.MeshBasicMaterial({ map: getSoftGroundGlowTex('#dff6ff'), transparent: true, opacity: 0.11, blending: THREE.AdditiveBlending, depthWrite: false });
    headGlowMesh = new THREE.Mesh(new THREE.PlaneGeometry(width * 2.2, 11.5), headGlowMat);
    headGlowMesh.name = 'car-headlight-ground-glow';
    headGlowMesh.rotation.x = -Math.PI * 0.5;
    headGlowMesh.position.set(0, 0.042, -length * 0.5 - 5.4);
    root.add(headGlowMesh);
  }

  // A2: Player car ground marker (crisp subtle ring + arrow under car so it stays findable at distance)
  let playerMarker = null;
  if (isPlayer) {
    playerMarker = new THREE.Mesh(
      new THREE.PlaneGeometry(width * 1.55, length * 1.18),
      new THREE.MeshBasicMaterial({ map: getPlayerMarkerTex(), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    playerMarker.name = 'player-ground-marker';
    playerMarker.rotation.x = -Math.PI * 0.5;
    playerMarker.position.y = 0.055;
    root.add(playerMarker);
  }

  // 6.1: Believable rounded-sidewall tyre profile (LatheGeometry) + recessed alloy rim
  const wR = 0.36 * (v.wheelScale || 1.0);
  const wW = 0.31 * (v.wheelScale || 1.0);
  const halfTW = wW * 0.5;
  const tireProfile = [
    new THREE.Vector2(wR * 0.62, -halfTW),
    new THREE.Vector2(wR * 0.90, -halfTW),
    new THREE.Vector2(wR * 1.00, -halfTW * 0.72),
    new THREE.Vector2(wR * 1.00,  halfTW * 0.72),
    new THREE.Vector2(wR * 0.90,  halfTW),
    new THREE.Vector2(wR * 0.62,  halfTW),
  ];
  const tireGeo = new THREE.LatheGeometry(tireProfile, 18);
  tireGeo.rotateZ(Math.PI * 0.5);
  const rimProfile = [
    new THREE.Vector2(0.01, -halfTW * 0.52),
    new THREE.Vector2(wR * 0.58, -halfTW * 0.52),
    new THREE.Vector2(wR * 0.64, -halfTW * 0.88),
    new THREE.Vector2(wR * 0.64,  halfTW * 0.88),
    new THREE.Vector2(wR * 0.58,  halfTW * 0.52),
    new THREE.Vector2(0.01,  halfTW * 0.52),
  ];
  const rimGeo = new THREE.LatheGeometry(rimProfile, 12);
  rimGeo.rotateZ(Math.PI * 0.5);
  const tireMat = new THREE.MeshStandardMaterial({ map: makeTireTreadTexture(), color: '#cbd5e1', roughness: 0.86, metalness: 0.08 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.94, roughness: 0.14, envMapIntensity: 2.0 });
  const wellMat = new THREE.MeshStandardMaterial({ color: '#05070b', roughness: 0.95 });
  const archGeo = new THREE.TorusGeometry(wR + 0.06, 0.065, 6, 12, Math.PI);
  archGeo.rotateY(Math.PI * 0.5);
  const wellGeo = new THREE.CylinderGeometry(wR + 0.05, wR + 0.05, wW + 0.12, 10, 1, false, 0, Math.PI);
  wellGeo.rotateZ(Math.PI * 0.5);

  const wheelCoords = [
    [-width * 0.49, wR, -length * 0.30, true],
    [ width * 0.49, wR, -length * 0.30, true],
    [-width * 0.49, wR,  length * 0.30, false],
    [ width * 0.49, wR,  length * 0.30, false],
  ];
  for (const [wx, wy, wz] of wheelCoords) {
    const well = new THREE.Mesh(wellGeo, wellMat);
    well.position.set(wx * 0.96, wy + 0.02, wz);
    chassis.add(well);
    const arch = new THREE.Mesh(archGeo, carbonMat);
    arch.position.set(wx * 1.03, wy + 0.02, wz);
    chassis.add(arch);
  }

  // B1: Merge static chassis sub-meshes by material (collapses ~33 draw calls into ~8) and remove unmerged source!
  const highDetailGroup = new THREE.Group();
  highDetailGroup.name = `${isPlayer ? 'player' : 'rival'}-${carConfig.id}-high`;
  const mergedChassis = mergeGroupByMaterial(chassis, `${isPlayer ? 'player' : 'rival'}-${carConfig.id}`, isPlayer);
  root.remove(chassis);
  highDetailGroup.add(mergedChassis);

  // B1: InstancedMesh for all 4 tires + 4 rims = 2 draw calls total for all 4 spinning/steering wheels!
  const tiresInst = new THREE.InstancedMesh(tireGeo, tireMat, 4);
  tiresInst.name = `${isPlayer ? 'player' : 'rival'}-${carConfig.id}-tires`;
  tiresInst.castShadow = isPlayer;
  const rimsInst = new THREE.InstancedMesh(rimGeo, rimMat, 4);
  rimsInst.name = `${isPlayer ? 'player' : 'rival'}-${carConfig.id}-rims`;
  highDetailGroup.add(tiresInst, rimsInst);
  root.add(highDetailGroup);

  // B1: 1-draw-call Rival LOD beyond 40m
  let lodGroup = null;
  if (!isPlayer) {
    lodGroup = new THREE.Group();
    lodGroup.name = `rival-${carConfig.id}-lod`;
    const lodMesh = new THREE.Mesh(new THREE.BoxGeometry(width * 0.96, 0.88, length * 0.96), bodyMat);
    lodMesh.name = `rival-${carConfig.id}-lod-body`;
    lodMesh.position.y = 0.56;
    lodMesh.castShadow = false;
    lodGroup.add(lodMesh);
    lodGroup.visible = false;
    root.add(lodGroup);
  }

  // Cheap soft contact blob shadow right under every car
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 1.38, length * 1.24),
    new THREE.MeshBasicMaterial({
      map: getContactShadowTex(),
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    })
  );
  contactShadow.name = `${isPlayer ? 'player' : 'rival'}-${carConfig.id}-blob-shadow`;
  contactShadow.rotation.x = -Math.PI * 0.5;
  contactShadow.position.y = 0.035;
  root.add(contactShadow);

  root.name = isPlayer ? `player-car-${carConfig.id}` : `rival-car-${carConfig.id}`;
  const exhaustOffsets = [
    new THREE.Vector3(-0.42, 0.30, length * 0.52),
    new THREE.Vector3( 0.42, 0.30, length * 0.52),
  ];
  const tailOffsets = [
    new THREE.Vector3(-width * 0.40, 0.66, length * 0.50),
    new THREE.Vector3( width * 0.40, 0.66, length * 0.50),
  ];
  const wheelDummy = new THREE.Object3D();
  for (let wi = 0; wi < 4; wi++) {
    const [wx, wy, wz] = wheelCoords[wi];
    wheelDummy.position.set(wx, wy, wz);
    wheelDummy.rotation.set(0, 0, 0);
    wheelDummy.updateMatrix();
    tiresInst.setMatrixAt(wi, wheelDummy.matrix);
    rimsInst.setMatrixAt(wi, wheelDummy.matrix);
  }
  tiresInst.instanceMatrix.needsUpdate = true;
  rimsInst.instanceMatrix.needsUpdate = true;

  root.userData = {
    wheelCoords,
    tiresInst,
    rimsInst,
    highDetailGroup,
    lodGroup,
    tailMat,
    brakeGlowMat,
    headGlowMesh,
    playerMarker,
    contactShadow,
    exhaustOffsets,
    tailOffsets,
    isPlayer,
    carWidth: width,
    carLength: length,
    triCount: countTriangles(root),
  };
  return root;
}

const _wDum = new THREE.Object3D();

function mergeGroupByMaterial(srcGroup, namePrefix, castShadow) {
  srcGroup.updateMatrixWorld(true);
  const byMat = new Map();
  const nonMeshes = [];
  srcGroup.traverse((obj) => {
    if (obj.isLight) nonMeshes.push(obj);
    if (!obj.isMesh || !obj.geometry || !obj.material) return;
    let list = byMat.get(obj.material);
    if (!list) { list = []; byMat.set(obj.material, list); }
    list.push(obj);
  });
  const out = new THREE.Group();
  out.name = `${namePrefix}-chassis`;
  for (const l of nonMeshes) out.add(l);
  let idx = 0;
  for (const [mat, meshes] of byMat.entries()) {
    const posArr = [];
    const normArr = [];
    const uvArr = [];
    for (const m of meshes) {
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(m.matrixWorld);
      const p = g.attributes.position;
      const n = g.attributes.normal || (g.computeVertexNormals(), g.attributes.normal);
      const u = g.attributes.uv;
      for (let i = 0; i < p.count; i++) {
        posArr.push(p.getX(i), p.getY(i), p.getZ(i));
        normArr.push(n.getX(i), n.getY(i), n.getZ(i));
        if (u) uvArr.push(u.getX(i), u.getY(i));
        else uvArr.push(0, 0);
      }
      g.dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    merged.setAttribute('normal', new THREE.Float32BufferAttribute(normArr, 3));
    merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = `${namePrefix}-part-${idx++}`;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    out.add(mesh);
  }
  return out;
}

const _groundGlowCache = {};
function getSoftGroundGlowTex(hex) {
  if (_groundGlowCache[hex]) return _groundGlowCache[hex];
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, hex);
  g.addColorStop(0.45, hex + '55');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  _groundGlowCache[hex] = tex;
  return tex;
}

let _playerMarkerTex = null;
function getPlayerMarkerTex() {
  if (_playerMarkerTex) return _playerMarkerTex;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(0, 245, 255, 0.72)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(64, 66, 44, 52, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(0, 245, 255, 0.92)';
  ctx.beginPath();
  ctx.moveTo(64, 4);
  ctx.lineTo(76, 18);
  ctx.lineTo(52, 18);
  ctx.closePath();
  ctx.fill();
  _playerMarkerTex = new THREE.CanvasTexture(c);
  return _playerMarkerTex;
}

export function setCarShadowQuality(mesh, quality) {
  const ud = mesh.userData;
  if (ud.highDetailGroup) {
    ud.highDetailGroup.traverse((o) => {
      if (!o.isMesh) return;
      if (quality === 'low') { o.castShadow = false; return; }
      if (ud.isPlayer) { o.castShadow = true; return; }
      // On High, rivals cast a crisp shadow from their main merged body (1 call/rival instead of 11)
      o.castShadow = (quality === 'high') && o.name.endsWith('-part-0');
    });
  }
}

// Layered jet flames at each exhaust while nitro is active
const FLAME_COLORS = ['#38bdf8', '#fb923c', '#e879f9', '#e879f9'];
function updateNitroFlames(mesh, racer) {
  const data = mesh.userData;
  const on = racer.nitroActive && racer.wreckTimer <= 0;
  if (!data.flames) {
    if (!on || !data.exhaustOffsets) return;
    const cone = (r, h) => new THREE.ConeGeometry(r, h, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -h / 2);
    const mat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    data.flames = data.exhaustOffsets.map((off) => {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(cone(0.24, 2.0), mat('#38bdf8', 0.55)), new THREE.Mesh(cone(0.11, 1.2), mat('#ffffff', 0.9)));
      g.position.copy(off);
      mesh.add(g);
      return g;
    });
  }
  const lvl = Math.max(1, Math.min(4, racer.nitroLevel || 1));
  const now = performance.now();
  data.flames.forEach((g, i) => {
    g.visible = on;
    const flick = 1 + 0.18 * Math.sin(now * 0.07 + i) + 0.1 * Math.sin(now * 0.19);
    g.scale.set(0.8 + lvl * 0.18, 0.8 + lvl * 0.18, (0.6 + lvl * 0.4) * flick);
    g.children[0].material.color.set(FLAME_COLORS[lvl - 1]);
  });
}

export function updateCarMeshVisuals(mesh, racer, isBraking = false, cameraPos = null, integrityPct = 100, interpAlpha = 1) {
  updateNitroFlames(mesh, racer);
  const ud = mesh.userData;
  if (interpAlpha < 1 && racer._prevPos && racer._prevQuat && racer._prevPos.distanceToSquared(racer.position) < 25) {
    mesh.position.lerpVectors(racer._prevPos, racer.position, interpAlpha);
    mesh.quaternion.slerpQuaternions(racer._prevQuat, racer.quaternion, interpAlpha);
  } else {
    mesh.position.copy(racer.position);
    mesh.quaternion.copy(racer.quaternion);
  }

  // 4.4 Respawn ghost flicker for 3s invulnerability window
  if (racer.invulnTimer > 0 && racer.wreckTimer <= 0) {
    mesh.visible = (Math.floor(performance.now() / 70) % 2) === 0;
    if (!mesh.visible) return;
  } else if (ud.isPlayer) {
    mesh.visible = true;
  }

  // B1: Rival LOD beyond 40m (1 draw call vs 6) + distance culling beyond 280m
  if (!ud.isPlayer && cameraPos) {
    const distSq = mesh.position.distanceToSquared(cameraPos);
    if (distSq > 78400) {
      mesh.visible = false;
      return;
    }
    if (racer.invulnTimer <= 0) mesh.visible = true;
    const useLod = distSq > 1600;
    if (ud.highDetailGroup) ud.highDetailGroup.visible = !useLod;
    if (ud.lodGroup) ud.lodGroup.visible = useLod;
  }

  // 4.4 Damage visuals (dents/body tilt + scuffed roughness + wheel wobble; auto-clears on repair)
  const dmgLvl = ud.isPlayer ? (integrityPct < 25 ? 3 : integrityPct < 50 ? 2 : integrityPct < 75 ? 1 : 0) : 0;
  if (ud.highDetailGroup) {
    const targetTiltZ = dmgLvl === 3 ? 0.055 : dmgLvl === 2 ? 0.032 : dmgLvl === 1 ? 0.015 : 0;
    const targetTiltX = dmgLvl === 3 ? -0.025 : dmgLvl === 2 ? -0.012 : 0;
    ud.highDetailGroup.rotation.z = targetTiltZ;
    ud.highDetailGroup.rotation.x = targetTiltX;
  }
  if (ud.bodyMat && ud._lastDmgLvl !== dmgLvl) {
    ud._lastDmgLvl = dmgLvl;
    ud.bodyMat.roughness = dmgLvl === 0 ? 0.22 : dmgLvl === 1 ? 0.34 : dmgLvl === 2 ? 0.48 : 0.62;
  }

  // Hide ground-projected markers/shadows while airborne so they never spin across the camera during barrel rolls
  const onGround = !racer.stunt?.airborne && racer.y < 0.6;
  if (ud.contactShadow) {
    ud.contactShadow.visible = onGround;
    ud.contactShadow.material.opacity = onGround ? Math.max(0, 0.82 * (1 - racer.y / 8)) : 0;
  }
  if (ud.headGlowMesh) {
    ud.headGlowMesh.visible = onGround;
  }
  if (ud.playerMarker) {
    ud.playerMarker.visible = onGround;
    if (onGround) ud.playerMarker.position.y = Math.max(-racer.y + 0.06, -4.5);
  }

  const hotBrakes = isBraking || racer.drifting;
  if (ud.tailMat) {
    ud.tailMat.emissiveIntensity = hotBrakes ? 2.2 : 1.35;
  }
  if (ud.brakeGlowMat) {
    ud.brakeGlowMat.opacity = racer.y < 0.5 ? (hotBrakes ? 0.28 : 0.11) : 0.0;
  }

  if (ud.tiresInst && (!ud.highDetailGroup || ud.highDetailGroup.visible)) {
    const steerY = -racer.steerInput * 0.38;
    const wobble = (dmgLvl >= 2 && racer.speed > 6) ? Math.sin(performance.now() * 0.024) * (dmgLvl === 3 ? 0.18 : 0.10) : 0;
    for (let wi = 0; wi < 4; wi++) {
      const [wx, wy, wz, isFront] = ud.wheelCoords[wi];
      _wDum.position.set(wx, wy, wz);
      _wDum.rotation.set(-racer.wheelSpin, isFront ? (steerY + wobble) : 0, isFront ? wobble * 0.45 : 0, 'YXZ');
      _wDum.updateMatrix();
      ud.tiresInst.setMatrixAt(wi, _wDum.matrix);
      ud.rimsInst.setMatrixAt(wi, _wDum.matrix);
    }
    ud.tiresInst.instanceMatrix.needsUpdate = true;
    ud.rimsInst.instanceMatrix.needsUpdate = true;
  }
}
