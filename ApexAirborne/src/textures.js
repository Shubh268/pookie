// Procedural Canvas Textures (<= 1024px) — zero external assets, cached & disposable.
import * as THREE from 'three';

export function makeSoftParticleTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeContactShadowTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 128, 12, 64, 128, 62);
  g.addColorStop(0, 'rgba(0,0,0,0.82)');
  g.addColorStop(0.6, 'rgba(0,0,0,0.48)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.scale(1, 2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  ctx.restore();
  return new THREE.CanvasTexture(c);
}

export function makeRoadTexture(map) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Dark, high-contrast calm asphalt (#101015 - #1a1a22) so road ALWAYS separates from terrain
  ctx.fillStyle = map.id === 'magma-rim' ? '#16181f' : (map.palette.road || '#14151c');
  ctx.fillRect(0, 0, 512, 512);

  // Procedural asphalt aggregate & micro-roughness noise
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = Math.random() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${0.02 + Math.random() * 0.045})`;
    ctx.fillRect(x, y, 2, 3);
  }

  // Racing-line tyre-mark decals (darker rubbered-in tracks in all lanes)
  const groove = (cx, w, alpha) => {
    const g = ctx.createLinearGradient(cx - w, 0, cx + w, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, `rgba(0,0,0,${alpha})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - w, 0, w * 2, 512);
  };
  groove(126, 26, 0.30);
  groove(176, 20, 0.24);
  groove(336, 20, 0.24);
  groove(386, 26, 0.30);

  // Subtle asphalt tar seams (NEVER lava veins on Magma Rim road!)
  ctx.strokeStyle = map.id === 'frostbite-pass' ? 'rgba(210,235,255,0.16)' : 'rgba(0,0,0,0.32)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 12; i++) {
    let cx = 64 + Math.random() * 384;
    let cy = Math.random() * 512;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 4; s++) {
      cx += (Math.random() - 0.5) * 22;
      cy += 14 + Math.random() * 20;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  // Subtle wet sheen on rain maps
  if (map.wetRoad) {
    const wg = ctx.createLinearGradient(0, 0, 512, 0);
    wg.addColorStop(0.08, 'rgba(255,255,255,0.0)');
    wg.addColorStop(0.30, 'rgba(255,255,255,0.05)');
    wg.addColorStop(0.50, 'rgba(255,255,255,0.02)');
    wg.addColorStop(0.70, 'rgba(255,255,255,0.05)');
    wg.addColorStop(0.92, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = wg;
    ctx.fillRect(0, 0, 512, 512);
  }

  // 6.3: Subtle asphalt repair patches, cracks, oil stains, and shoulder edge wear
  let sRand = 1337;
  const r01 = () => { sRand = (sRand * 16807) % 2147483647; return (sRand - 1) / 2147483646; };

  // Asphalt patches
  for (let i = 0; i < 6; i++) {
    const px = 48 + r01() * 350;
    const py = r01() * 440;
    const pw = 36 + r01() * 72;
    const ph = 28 + r01() * 58;
    ctx.fillStyle = 'rgba(8,10,16,0.16)';
    ctx.fillRect(px, py, pw, ph);
    ctx.strokeStyle = 'rgba(5,7,12,0.28)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(px, py, pw, ph);
  }

  // Oil stains along lane centers
  for (let i = 0; i < 8; i++) {
    const ox = (i % 2 === 0 ? 150 : 355) + (r01() - 0.5) * 65;
    const oy = r01() * 512;
    const orad = 14 + r01() * 26;
    const og = ctx.createRadialGradient(ox, oy, 2, ox, oy, orad);
    og.addColorStop(0, 'rgba(5,7,12,0.22)');
    og.addColorStop(1, 'rgba(5,7,12,0.0)');
    ctx.fillStyle = og;
    ctx.beginPath();
    ctx.arc(ox, oy, orad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle dark tar cracks
  ctx.strokeStyle = 'rgba(4,6,10,0.34)';
  ctx.lineWidth = 1.3;
  for (let i = 0; i < 10; i++) {
    let cx = 36 + r01() * 440;
    let cy = r01() * 480;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let k = 0; k < 5; k++) {
      cx += (r01() - 0.5) * 26;
      cy += 8 + r01() * 18;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  // Alternating painted rumble kerbs on outer shoulders + frayed edge wear
  const kerbH = 64;
  for (let y = 0; y < 512; y += kerbH) {
    const col = ((y / kerbH) % 2 === 0) ? map.palette.curbA : map.palette.curbB;
    ctx.fillStyle = col;
    ctx.fillRect(0, y, 20, kerbH);
    ctx.fillRect(492, y, 20, kerbH);
  }
  for (let y = 0; y < 512; y += 6) {
    const wear = 3 + r01() * 8;
    ctx.fillStyle = 'rgba(180,170,155,0.12)';
    ctx.fillRect(20, y, wear, 4);
    ctx.fillRect(492 - wear, y, wear, 4);
  }

  // Crisp high-visibility solid edge lines
  ctx.fillStyle = 'rgba(232,236,242,0.88)';
  ctx.fillRect(24, 0, 8, 512);
  ctx.fillRect(480, 0, 8, 512);

  // Subtle inner lane dashes
  ctx.fillStyle = 'rgba(232,236,242,0.30)';
  ctx.fillRect(142, 48, 4, 110);
  ctx.fillRect(142, 304, 4, 110);
  ctx.fillRect(366, 48, 4, 110);
  ctx.fillRect(366, 304, 4, 110);

  // 6.3: Double-yellow centre line (~0.15m wide per line on ~16m road => ~5px each, desaturated below car paint)
  ctx.fillStyle = '#c4a24c';
  ctx.fillRect(249, 0, 5, 512);
  ctx.fillRect(258, 0, 5, 512);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

export function makeTerrainTexture(map) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = map.palette.ground;
  ctx.fillRect(0, 0, 512, 512);

  if (map.skyMode === 'synthwave') {
    ctx.strokeStyle = '#ff00cc';
    ctx.lineWidth = 3;
    for (let i = 0; i <= 512; i += 32) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke();
    }
  } else if (map.id === 'magma-rim') {
    // Dark basalt with glowing magma veins
    for (let i = 0; i < 600; i++) {
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 16, 16);
    }
    ctx.strokeStyle = '#ff4500';
    ctx.lineWidth = 4;
    for (let i = 0; i < 10; i++) {
      let x = Math.random() * 512, y = 0;
      ctx.beginPath(); ctx.moveTo(x, y);
      while (y < 512) { x += (Math.random() - 0.5) * 40; y += 36; ctx.lineTo(x, y); }
      ctx.stroke();
    }
  } else if (map.id === 'pacific-coast' || map.id === 'harbor-docks') {
    // Water / wave ripples
    for (let y = 0; y < 512; y += 14) {
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(0, y, 512, 3);
    }
  } else {
    // 6.2: Ground macro variation (broad tonal mottling) + micro grit/strata
    for (let i = 0; i < 36; i++) {
      const mx = Math.random() * 512;
      const my = Math.random() * 512;
      const mr = 45 + Math.random() * 95;
      const mg = ctx.createRadialGradient(mx, my, 4, mx, my, mr);
      if (map.id === 'red-canyon') {
        const tint = i % 3 === 0 ? 'rgba(180,83,9,0.14)' : (i % 3 === 1 ? 'rgba(124,45,18,0.15)' : 'rgba(234,179,120,0.11)');
        mg.addColorStop(0, tint);
      } else {
        mg.addColorStop(0, i % 2 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.10)');
      }
      mg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.arc(mx, my, mr, 0, Math.PI * 2);
      ctx.fill();
    }
    // Micro grain & sediment streaks
    for (let i = 0; i < 2400; i++) {
      const sz = 3 + Math.random() * 14;
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.095)';
      ctx.fillRect(Math.random() * 512, Math.random() * 512, sz, sz * (map.id === 'red-canyon' ? 0.32 : 0.85));
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  return tex;
}

export function makeBuildingWindowTexture(isNight, accentHex) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = isNight ? '#0b1020' : '#475569';
  ctx.fillRect(0, 0, 256, 512);

  // Horizontal concrete/steel floor bands
  ctx.fillStyle = isNight ? '#111827' : '#334155';
  for (let y = 0; y < 512; y += 32) ctx.fillRect(0, y, 256, 6);

  // Window grid
  const litColors = isNight ? [accentHex, '#38bdf8', '#f472b6', '#fde047', '#e0f2fe'] : ['#93c5fd', '#bae6fd', '#cbd5e1', '#1e293b'];
  for (let y = 10; y < 504; y += 32) {
    for (let x = 12; x < 244; x += 28) {
      const lit = isNight ? (Math.random() < 0.42) : (Math.random() < 0.85);
      if (lit) {
        ctx.fillStyle = litColors[Math.floor(Math.random() * litColors.length)];
        ctx.fillRect(x, y, 18, 18);
      } else {
        ctx.fillStyle = '#060a12';
        ctx.fillRect(x, y, 18, 18);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function makeBillboardTexture(text, bgHex, fgHex) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = fgHex;
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 244, 116);
  ctx.fillStyle = fgHex;
  ctx.font = '900 36px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeCheckeredBannerTexture(accentHex) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, 512, 128);
  const sq = 24;
  for (let x = 0; x < 512; x += sq) {
    for (let y = 0; y < 48; y += sq) {
      ctx.fillStyle = ((x / sq + y / sq) % 2 === 0) ? '#f8fafc' : '#0f172a';
      ctx.fillRect(x, y, sq, sq);
    }
  }
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 50, 512, 6);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 42px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('APEX AIRBORNE', 256, 102);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeBasaltTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#262120';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1600; i++) {
    const v = Math.random() > 0.5 ? 180 : 12;
    ctx.fillStyle = `rgba(${v},${v * 0.9},${v * 0.85},${0.06 + Math.random() * 0.10})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 6, 8 + Math.random() * 22);
  }
  // Vertical columnar striations + warm ember bounce near bottom
  for (let x = 0; x < 256; x += 28) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x, 0, 3, 256);
  }
  const glow = ctx.createLinearGradient(0, 180, 0, 256);
  glow.addColorStop(0, 'rgba(255,90,0,0)');
  glow.addColorStop(1, 'rgba(255,90,0,0.42)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 180, 256, 76);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function makeContainerTexture(baseHex) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 128);
  for (let x = 0; x < 256; x += 12) {
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x, 0, 4, 128);
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.fillRect(x + 4, 0, 2, 128);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 120);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeCarLiveryTexture(primaryHex, secondaryHex, numberStr = '', stripeStyle = 'twin') {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = primaryHex;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle metallic paint micro-flake & clearcoat depth gradient
  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, 'rgba(255,255,255,0.06)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0.0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.08)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const a = 0.02 + Math.random() * 0.04;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 1.5);
  }

  if (stripeStyle === 'chevron') {
    // Angled aero chevrons + bold side speed bands
    ctx.fillStyle = secondaryHex;
    for (let y = 18; y < 230; y += 54) {
      ctx.beginPath();
      ctx.moveTo(128, y);
      ctx.lineTo(188, y + 28);
      ctx.lineTo(188, y + 42);
      ctx.lineTo(128, y + 14);
      ctx.lineTo(68, y + 42);
      ctx.lineTo(68, y + 28);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = secondaryHex;
    ctx.fillRect(6, 0, 12, 256);
    ctx.fillRect(238, 0, 12, 256);
  } else if (stripeStyle === 'clean') {
    // Stealth clean finish: subtle center carbon hood accent + crisp side pinstripes
    ctx.fillStyle = 'rgba(15,23,42,0.34)';
    ctx.fillRect(108, 0, 40, 256);
    ctx.fillStyle = secondaryHex;
    ctx.fillRect(14, 0, 4, 256);
    ctx.fillRect(238, 0, 4, 256);
  } else {
    // Twin racing stripes with crisp pinstripe borders
    ctx.fillStyle = secondaryHex;
    ctx.fillRect(102, 0, 18, 256);
    ctx.fillRect(136, 0, 18, 256);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(100, 0, 2, 256);
    ctx.fillRect(154, 0, 2, 256);
  }

  // Realistic hood / door panel seams
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(18, 16, 220, 92);
  ctx.strokeRect(22, 134, 212, 102);

  // Side accent slashes
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.fillRect(0, 0, 18, 256);
  ctx.fillRect(238, 0, 18, 256);

  if (numberStr) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(128, 128, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 32px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(numberStr, 128, 130);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Helper: convert a 2D grayscale height buffer (w x h, 0..255) into a tangent-space NormalMap CanvasTexture
function heightToNormalTexture(heights, w, h, strength = 2.2) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;
      const dx = (heights[y * w + xp] - heights[y * w + xm]) / 255.0 * strength;
      const dy = (heights[yp * w + x] - heights[ym * w + x]) / 255.0 * strength;
      let nx = -dx, ny = -dy, nz = 1.0;
      const invL = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invL; ny *= invL; nz *= invL;
      const idx = (y * w + x) * 4;
      d[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

// Full procedural PBR road texture suite: Albedo + Spatially-Varying Roughness (with wet puddles) + Asphalt NormalMap
export function makeRoadPBRMaps(map) {
  const albedo = makeRoadTexture(map);
  const w = 256, h = 256;
  const heights = new Float32Array(w * h);

  // Build asphalt aggregate heightfield + kerb bevels + tar cracks
  let seed = 1337;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const edge = (x < 12 || x > w - 12);
      const kerbRib = edge ? (Math.sin(y * 0.42) * 32 + 165) : 128;
      const grain = (rnd() - 0.5) * 58 + Math.sin(x * 0.25 + y * 0.11) * 10;
      heights[y * w + x] = Math.max(0, Math.min(255, kerbRib + grain));
    }
  }
  const normalMap = heightToNormalTexture(heights, w, h, 2.0);

  // Spatially varying roughness map: coarse tarmac (high roughness), polished tire tracks (medium), wet puddles (mirror-low)
  const rc = document.createElement('canvas');
  rc.width = w; rc.height = h;
  const rctx = rc.getContext('2d');
  const baseRough = map.wetRoad ? 140 : (map.id === 'frostbite-pass' ? 165 : 218);
  rctx.fillStyle = `rgb(${baseRough},${baseRough},${baseRough})`;
  rctx.fillRect(0, 0, w, h);

  // Micro-roughness speckle
  for (let i = 0; i < 3200; i++) {
    const v = Math.max(40, Math.min(250, baseRough + (rnd() - 0.5) * 48));
    rctx.fillStyle = `rgb(${v | 0},${v | 0},${v | 0})`;
    rctx.fillRect(rnd() * w, rnd() * h, 2, 2);
  }

  // Smoother rubbered-in tire grooves
  for (const cx of [63, 88, 168, 193]) {
    const g = rctx.createLinearGradient(cx - 14, 0, cx + 14, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, map.wetRoad ? 'rgba(20,20,20,0.65)' : 'rgba(90,90,90,0.42)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    rctx.fillStyle = g;
    rctx.fillRect(cx - 14, 0, 28, h);
  }

  // Realistic specular puddles on wet/night/coastal/ice maps!
  if (map.wetRoad || map.id === 'frostbite-pass' || map.id === 'pacific-coast') {
    const pCount = map.wetRoad ? 18 : 7;
    for (let i = 0; i < pCount; i++) {
      const px = 26 + rnd() * (w - 52);
      const py = rnd() * h;
      const rx = 12 + rnd() * 26;
      const ry = 18 + rnd() * 44;
      const pg = rctx.createRadialGradient(px, py, 2, px, py, Math.max(rx, ry));
      pg.addColorStop(0, 'rgba(18,18,18,0.92)');
      pg.addColorStop(0.65, 'rgba(38,38,38,0.62)');
      pg.addColorStop(1, 'rgba(140,140,140,0)');
      rctx.save();
      rctx.translate(px, py);
      rctx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
      rctx.translate(-px, -py);
      rctx.fillStyle = pg;
      rctx.beginPath();
      rctx.arc(px, py, Math.max(rx, ry), 0, Math.PI * 2);
      rctx.fill();
      rctx.restore();
    }
  }

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 8;

  return { map: albedo, roughnessMap, normalMap };
}

// Brushed corrugated metallic Armco highway guardrail texture
export function makeGuardrailTexture(map) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d');
  const base = map.id === 'magma-rim' ? '#2c2524' : '#586475';
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 128);

  // W-beam horizontal metal corrugation shading
  const bands = [
    [0, 18, 'rgba(255,255,255,0.16)'],
    [18, 22, 'rgba(0,0,0,0.34)'],
    [40, 20, 'rgba(255,255,255,0.22)'],
    [60, 24, 'rgba(0,0,0,0.38)'],
    [84, 18, 'rgba(255,255,255,0.14)'],
    [102, 26, 'rgba(0,0,0,0.45)'],
  ];
  for (const [y, bh, col] of bands) {
    ctx.fillStyle = col;
    ctx.fillRect(0, y, 256, bh);
  }
  // Vertical post seams & bolts
  for (let x = 0; x < 256; x += 64) {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(x, 0, 3, 128);
    ctx.fillStyle = 'rgba(220,230,245,0.45)';
    ctx.fillRect(x + 8, 24, 5, 5);
    ctx.fillRect(x + 8, 72, 5, 5);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

let _carbonTex = null;
export function makeCarbonWeaveTexture() {
  if (_carbonTex) return _carbonTex;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#11141a';
  ctx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      const diag = ((x + y) / 8) % 2 === 0;
      ctx.fillStyle = diag ? '#252b36' : '#181c24';
      ctx.fillRect(x, y, 7, 4);
      ctx.fillStyle = diag ? '#171b22' : '#2a313d';
      ctx.fillRect(x, y + 4, 7, 4);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  _carbonTex = tex;
  return tex;
}

let _tireTreadTex = null;
export function makeTireTreadTexture() {
  if (_tireTreadTex) return _tireTreadTex;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#14171d';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#090b0e';
  for (const x of [24, 58, 92]) ctx.fillRect(x, 0, 8, 128);
  ctx.strokeStyle = '#090b0e';
  ctx.lineWidth = 4;
  for (let y = 0; y < 128; y += 16) {
    ctx.beginPath(); ctx.moveTo(4, y); ctx.lineTo(24, y + 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(124, y); ctx.lineTo(100, y + 8); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  _tireTreadTex = tex;
  return tex;
}

let _brakeDiscTex = null;
export function makeBrakeDiscTexture() {
  if (_brakeDiscTex) return _brakeDiscTex;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 14, 64, 64, 60);
  g.addColorStop(0, '#334155');
  g.addColorStop(0.35, '#94a3b8');
  g.addColorStop(0.75, '#cbd5e1');
  g.addColorStop(1, '#475569');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(15,23,42,0.55)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(64 + Math.cos(a) * 24, 64 + Math.sin(a) * 24);
    ctx.lineTo(64 + Math.cos(a + 0.25) * 54, 64 + Math.sin(a + 0.25) * 54);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _brakeDiscTex = tex;
  return tex;
}

export function makeTerrainBumpTexture(map) {
  const w = 128, h = 128;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);
  let seed = 4242;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let i = 0; i < 900; i++) {
    const v = (80 + rnd() * 105) | 0;
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    const sx = 3 + rnd() * 14;
    const sy = map.id === 'red-canyon' ? 2 + rnd() * 4 : 3 + rnd() * 14;
    ctx.fillRect(rnd() * w, rnd() * h, sx, sy);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  return tex;
}
