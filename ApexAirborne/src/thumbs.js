// Painted map thumbnails with the track outline
export function mapThumb(map) {
  const c = document.createElement('canvas'); c.width = 240; c.height = 135;
  const g = c.getContext('2d');
  const P = map?.palette || { skyTop: '#0b1430', skyHorizon: '#7c3aed', sun: '#fde047', accent: '#22d3ee' };
  const t = map?.propType;
  const poly = (col, pts) => { g.fillStyle = col; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); };
  const rect = (col, ...r) => { g.fillStyle = col; g.fillRect(...r); };
  const disc = (col, x, y, r) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  const sky = g.createLinearGradient(0, 0, 0, 100); sky.addColorStop(0, P.skyTop); sky.addColorStop(1, P.skyHorizon);
  rect(sky, 0, 0, 240, 135);
  disc(t === 'lunar' ? '#3b82f6' : P.sun, 180, 36, t === 'synth' ? 28 : 15);
  const [far, near] = { alpine: ['#94a3b8', '#1f3b33'], jungle: ['#2f6b2a', '#123018'], coast: ['#4f7f45', '#0b5a85'], canyon: ['#b8683a', '#7c2d12'],
    volcano: ['#3a2a24', '#171010'], lunar: ['#8b94a3', '#475569'], synth: ['#3b1165', '#12071f'] }[t] || ['#334155', '#0b1120'];
  const ridge = (col, base, amp, k) => { const pts = [[0, 135]]; for (let x = 0; x <= 240; x += 12) pts.push([x, base - amp * Math.abs(Math.sin(x * 0.041 * k + k) + Math.sin(x * 0.13)) / 2]); pts.push([240, 135]); poly(col, pts); };
  if (['city', 'cyber', 'harbor', 'synth'].includes(t)) {
    for (let x = 0, i = 0; x < 240; x += 17, i++) {
      const h = 22 + ((i * 37) % 46);
      rect(far, x, 104 - h, 14, h);
      for (let y = 108 - h; y < 98; y += 8) rect(P.accent, x + 3 + (y % 3) * 2, y, 3, 2);
    }
    rect(near, 0, 100, 240, 35);
  } else {
    ridge(far, 100, 52, 1);
    if (t === 'volcano') {
      poly('#1c1210', [[40, 110], [98, 34], [122, 34], [185, 110]]);
      for (const x of [101, 110, 118]) poly('#f97316', [[x, 34], [x + 4, 34], [x + (x - 110) * 3 + 3, 96]]);
      for (let i = 0; i < 22; i++) disc(i % 2 ? '#fbbf24' : '#ef4444', 110 + Math.sin(i * 5) * i * 1.3, 32 - (i % 7) * 4, 1.8);
    }
    ridge(near, 116, 26, 1.7);
    if (t === 'jungle' || t === 'alpine' || t === 'coast') {
      poly('#4b5563', [[34, 112], [44, 48], [76, 48], [88, 112]]);
      rect('#e0f7ff', 55, 49, 10, 62); disc('#bae6fd', 60, 111, 11);
      for (let x = 6; x < 240; x += 15) poly('#14452a', [[x - 7, 132], [x, 108 + (x % 11)], [x + 7, 132]]);
    }
  }
  if (!map) { g.fillStyle = '#fff'; g.font = '900 52px sans-serif'; g.textAlign = 'center'; g.fillText('?', 120, 90); return c.toDataURL(); }
  const xs = map.points.map((p) => p[0]), zs = map.points.map((p) => p[2]);
  const x0 = Math.min(...xs), z0 = Math.min(...zs);
  const k = Math.min(76 / (Math.max(...xs) - x0 || 1), 50 / (Math.max(...zs) - z0 || 1));
  rect('rgba(2,6,23,0.7)', 150, 70, 86, 60);
  g.strokeStyle = P.accent; g.lineWidth = 3; g.lineJoin = 'round'; g.beginPath();
  xs.forEach((x, i) => g[i ? 'lineTo' : 'moveTo'](155 + (x - x0) * k, 75 + (zs[i] - z0) * k));
  if (map.closed !== false) g.closePath();
  g.stroke();
  return c.toDataURL();
}
