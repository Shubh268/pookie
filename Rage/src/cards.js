/* ==========================================================================
   RAGE — HIGH-DPI CARD FACE & DESIGNER BACK RENDERER (360×512)
   Crisp enlarged corner rank/suit, rich illustrated J/Q/K court cards,
   suit pips, and engraved crimson-gold "RG" card back.
   ========================================================================== */

import { RANK_LABELS } from './engine.js';

const STANDARD_COLORS = {
  spades: '#161a24',
  hearts: '#c42034',
  clubs: '#161a24',
  diamonds: '#c42034',
};

const FOUR_COLORS = {
  spades: '#161a24',
  hearts: '#c42034',
  clubs: '#136b41',
  diamonds: '#1d4ed8',
};

const PIP_LAYOUTS = {
  7: [
    [-0.56, -0.78], [0.56, -0.78],
    [0, -0.38],
    [-0.56, 0], [0.56, 0],
    [-0.56, 0.78, true], [0.56, 0.78, true],
  ],
  8: [
    [-0.56, -0.78], [0.56, -0.78],
    [0, -0.38],
    [-0.56, 0], [0.56, 0],
    [0, 0.38, true],
    [-0.56, 0.78, true], [0.56, 0.78, true],
  ],
  9: [
    [-0.56, -0.82], [0.56, -0.82],
    [-0.56, -0.28], [0.56, -0.28],
    [0, 0],
    [-0.56, 0.28, true], [0.56, 0.28, true],
    [-0.56, 0.82, true], [0.56, 0.82, true],
  ],
  10: [
    [-0.56, -0.82], [0.56, -0.82],
    [0, -0.54],
    [-0.56, -0.26], [0.56, -0.26],
    [-0.56, 0.26, true], [0.56, 0.26, true],
    [0, 0.54, true],
    [-0.56, 0.82, true], [0.56, 0.82, true],
  ],
};

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Custom vector suits so Spades (sharp spearhead) and Clubs (3 separated clover lobes) stay distinct at hand scale.
function drawSuitShape(ctx, suit, cx, cy, size, color) {
  const s = size * 0.5;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;

  if (suit === 'spades') {
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.bezierCurveTo(s * 0.24, -s * 0.54, s * 0.88, -s * 0.14, s * 0.84, s * 0.28);
    ctx.bezierCurveTo(s * 0.80, s * 0.62, s * 0.34, s * 0.64, s * 0.12, s * 0.38);
    ctx.quadraticCurveTo(s * 0.14, s * 0.74, s * 0.34, s * 0.94);
    ctx.lineTo(-s * 0.34, s * 0.94);
    ctx.quadraticCurveTo(-s * 0.14, s * 0.74, -s * 0.12, s * 0.38);
    ctx.bezierCurveTo(-s * 0.34, s * 0.64, -s * 0.80, s * 0.62, -s * 0.84, s * 0.28);
    ctx.bezierCurveTo(-s * 0.88, -s * 0.14, -s * 0.24, -s * 0.54, 0, -s);
    ctx.closePath();
    ctx.fill();
  } else if (suit === 'clubs') {
    const r = s * 0.39;
    // Draw each clover lobe as its own path so Canvas does not connect arcs with a cutout chord.
    const lobes = [
      [0, -s * 0.44],
      [-s * 0.47, s * 0.16],
      [s * 0.47, s * 0.16],
    ];
    for (const [lx, ly] of lobes) {
      ctx.beginPath();
      ctx.arc(lx, ly, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Center bridge + flared stem
    ctx.beginPath();
    ctx.arc(0, s * 0.04, s * 0.22, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, s * 0.16);
    ctx.quadraticCurveTo(s * 0.13, s * 0.66, s * 0.34, s * 0.94);
    ctx.lineTo(-s * 0.34, s * 0.94);
    ctx.quadraticCurveTo(-s * 0.13, s * 0.66, 0, s * 0.16);
    ctx.closePath();
    ctx.fill();
  } else if (suit === 'hearts') {
    ctx.beginPath();
    ctx.moveTo(0, s * 0.94);
    ctx.bezierCurveTo(-s * 0.94, s * 0.34, -s * 0.96, -s * 0.48, -s * 0.46, -s * 0.82);
    ctx.bezierCurveTo(-s * 0.16, -s * 1.0, 0, -s * 0.72, 0, -s * 0.50);
    ctx.bezierCurveTo(0, -s * 0.72, s * 0.16, -s * 1.0, s * 0.46, -s * 0.82);
    ctx.bezierCurveTo(s * 0.96, -s * 0.48, s * 0.94, s * 0.34, 0, s * 0.94);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.quadraticCurveTo(s * 0.34, -s * 0.34, s * 0.78, 0);
    ctx.quadraticCurveTo(s * 0.34, s * 0.34, 0, s);
    ctx.quadraticCurveTo(-s * 0.34, s * 0.34, -s * 0.78, 0);
    ctx.quadraticCurveTo(-s * 0.34, -s * 0.34, 0, -s);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

function drawCrown(ctx, cx, cy, scale, fillColor, accentColor, rank) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  if (rank === 13) {
    // King: Sovereign imperial crown with cross & jewels
    ctx.beginPath();
    ctx.moveTo(-36, 16);
    ctx.lineTo(-42, -16);
    ctx.lineTo(-18, 0);
    ctx.lineTo(0, -26);
    ctx.lineTo(18, 0);
    ctx.lineTo(42, -16);
    ctx.lineTo(36, 16);
    ctx.closePath();
    ctx.fillStyle = accentColor;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = fillColor;
    ctx.stroke();

    // Base band
    ctx.fillStyle = fillColor;
    ctx.fillRect(-36, 14, 72, 10);
    // Jewels
    ctx.fillStyle = '#fffdf8';
    [-20, 0, 20].forEach((x) => {
      ctx.beginPath();
      ctx.arc(x, 19, 3, 0, Math.PI * 2);
      ctx.fill();
    });
    // Cross finial
    ctx.strokeStyle = fillColor;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(0, -26);
    ctx.lineTo(0, -40);
    ctx.moveTo(-7, -34);
    ctx.lineTo(7, -34);
    ctx.stroke();
  } else if (rank === 12) {
    // Queen: 5-point floral tiara with pearls
    ctx.beginPath();
    ctx.moveTo(-34, 16);
    ctx.quadraticCurveTo(-38, -4, -30, -14);
    ctx.quadraticCurveTo(-18, 2, -14, -20);
    ctx.quadraticCurveTo(-5, 0, 0, -26);
    ctx.quadraticCurveTo(5, 0, 14, -20);
    ctx.quadraticCurveTo(18, 2, 30, -14);
    ctx.quadraticCurveTo(38, -4, 34, 16);
    ctx.closePath();
    ctx.fillStyle = accentColor;
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = fillColor;
    ctx.stroke();

    // Pearl tips
    ctx.fillStyle = fillColor;
    [[-30, -16], [-14, -22], [0, -29], [14, -22], [30, -16]].forEach(([x, y]) => {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillRect(-34, 14, 68, 8);
  } else {
    // Jack: Knight's heraldic plumed crest & shield band
    ctx.beginPath();
    ctx.moveTo(-28, 16);
    ctx.quadraticCurveTo(-32, -14, 0, -24);
    ctx.quadraticCurveTo(32, -14, 28, 16);
    ctx.closePath();
    ctx.fillStyle = accentColor;
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = fillColor;
    ctx.stroke();

    // Plume feather
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.quadraticCurveTo(18, -38, 28, -22);
    ctx.quadraticCurveTo(12, -22, 0, -16);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.fillRect(-30, 14, 60, 8);
  }
  ctx.restore();
}

function drawCourtArt(ctx, w, h, rank, suit, color, isTrump) {
  const x = 78;
  const y = 84;
  const bw = w - 156;
  const bh = h - 168;
  const cx = w / 2;
  const cy = h / 2;
  const gold = isTrump ? '#d4a63e' : '#c79c3f';
  const softTint = color === '#c42034' ? 'rgba(196, 32, 52, 0.08)' : 'rgba(22, 26, 36, 0.07)';

  // Royal framed tapestry background
  drawRoundedRect(ctx, x, y, bw, bh, 14);
  const panelGrad = ctx.createLinearGradient(x, y, x + bw, y + bh);
  panelGrad.addColorStop(0, isTrump ? '#fff8e2' : '#fbf6eb');
  panelGrad.addColorStop(0.5, softTint);
  panelGrad.addColorStop(1, isTrump ? '#f7e9c0' : '#f2eadb');
  ctx.fillStyle = panelGrad;
  ctx.fill();

  // Subtle diagonal royal damask inside frame
  ctx.save();
  drawRoundedRect(ctx, x, y, bw, bh, 14);
  ctx.clip();
  ctx.strokeStyle = isTrump ? 'rgba(212, 166, 62, 0.22)' : 'rgba(30, 23, 18, 0.07)';
  ctx.lineWidth = 1.4;
  for (let d = -bh; d < bw + bh; d += 24) {
    ctx.beginPath();
    ctx.moveTo(x + d, y);
    ctx.lineTo(x + d + bh, y + bh);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + d + bh, y);
    ctx.lineTo(x + d, y + bh);
    ctx.stroke();
  }
  ctx.restore();

  // Double gold & ink ornamental border
  drawRoundedRect(ctx, x, y, bw, bh, 14);
  ctx.strokeStyle = gold;
  ctx.lineWidth = 3.5;
  ctx.stroke();

  drawRoundedRect(ctx, x + 7, y + 7, bw - 14, bh - 14, 9);
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Corner suit medallions inside the court frame
  drawSuitShape(ctx, suit, x + 24, y + 26, 26, color);
  drawSuitShape(ctx, suit, x + bw - 24, y + bh - 26, 26, color);

  // Diagonal royal sash
  ctx.save();
  drawRoundedRect(ctx, x + 8, y + 8, bw - 16, bh - 16, 8);
  ctx.clip();
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.1;
  ctx.beginPath();
  ctx.moveTo(x, y + bh * 0.72);
  ctx.lineTo(x + bw, y + bh * 0.2);
  ctx.lineTo(x + bw, y + bh * 0.36);
  ctx.lineTo(x, y + bh * 0.88);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Center emblem medallion
  ctx.beginPath();
  ctx.arc(cx, cy + 16, 56, 0, Math.PI * 2);
  ctx.fillStyle = '#fffdf8';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = gold;
  ctx.stroke();

  // Royal crown / crest perched above medallion
  drawCrown(ctx, cx, cy - 66, 0.92, color, gold, rank);

  // Bold serif court letter + suit inside medallion
  ctx.fillStyle = color;
  ctx.font = '900 58px Georgia, "Times New Roman", serif';
  ctx.fillText(RANK_LABELS[rank], cx, cy + 4);
  drawSuitShape(ctx, suit, cx, cy + 48, 42, color);

  // Royal title ribbon at bottom of frame
  const title = rank === 13 ? 'KING' : rank === 12 ? 'QUEEN' : 'JACK';
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.78;
  ctx.font = '800 13px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(title, cx, y + bh - 22);
  ctx.globalAlpha = 1;
}

export function createCardFaceCanvas(card, { fourColor = false, isTrump = false } = {}) {
  const w = 360;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Clear transparent outside rounded corners (used with alphaTest/DOM border-radius so zero black corners)
  ctx.clearRect(0, 0, w, h);

  // Warm crisp parchment stock
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#fffefb');
  bg.addColorStop(1, '#f4ede0');
  drawRoundedRect(ctx, 3, 3, w - 6, h - 6, 26);
  ctx.fillStyle = bg;
  ctx.fill();

  // Crisp outer border (rich gold trim when trump)
  ctx.lineWidth = isTrump ? 9 : 4;
  ctx.strokeStyle = isTrump ? '#e3be62' : '#cfc2aa';
  ctx.stroke();

  const palette = fourColor ? FOUR_COLORS : STANDARD_COLORS;
  const color = palette[card.suit];
  const label = RANK_LABELS[card.rank];

  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Enlarged, ultra-crisp top-left corner rank + vector suit directly beneath
  const rankFont = label === '10' ? '900 50px "Segoe UI", system-ui, sans-serif' : '900 56px "Segoe UI", system-ui, sans-serif';
  ctx.font = rankFont;
  ctx.fillText(label, 44, 52);
  drawSuitShape(ctx, card.suit, 44, 104, 44, color);

  // Bottom-right inverted corner rank + vector suit
  ctx.save();
  ctx.translate(w - 44, h - 52);
  ctx.rotate(Math.PI);
  ctx.font = rankFont;
  ctx.fillText(label, 0, 0);
  drawSuitShape(ctx, card.suit, 0, 52, 44, color);
  ctx.restore();

  // Center artwork
  if (card.rank >= 7 && card.rank <= 10) {
    const pips = PIP_LAYOUTS[card.rank];
    const cx = w / 2;
    const cy = h / 2;
    const rx = 78;
    const ry = 148;
    for (const [px, py, flip] of pips) {
      ctx.save();
      ctx.translate(cx + px * rx, cy + py * ry);
      if (flip) ctx.rotate(Math.PI);
      drawSuitShape(ctx, card.suit, 0, 0, 58, color);
      ctx.restore();
    }
  } else if (card.rank === 14) {
    // Ornate Ace centerpiece
    ctx.save();
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 82, 0, Math.PI * 2);
    ctx.fillStyle = isTrump ? 'rgba(227, 190, 98, 0.14)' : 'rgba(30, 23, 18, 0.04)';
    ctx.fill();
    ctx.strokeStyle = isTrump ? '#d4a63e' : 'rgba(30, 23, 18, 0.16)';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 70, 0, Math.PI * 2);
    ctx.strokeStyle = isTrump ? 'rgba(212, 166, 62, 0.45)' : 'rgba(30, 23, 18, 0.08)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    drawSuitShape(ctx, card.suit, w / 2, h / 2 + 2, 122, color);
    ctx.restore();
  } else {
    drawCourtArt(ctx, w, h, card.rank, card.suit, color, isTrump);
  }

  return canvas;
}

export function createCardBackCanvas() {
  const w = 360;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, w, h);

  // Cream card stock border
  drawRoundedRect(ctx, 3, 3, w - 6, h - 6, 26);
  ctx.fillStyle = '#f6f0e4';
  ctx.fill();

  // Deep crimson-burgundy designer back
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#781820');
  grad.addColorStop(0.5, '#4c0d14');
  grad.addColorStop(1, '#29060a');
  drawRoundedRect(ctx, 18, 18, w - 36, h - 36, 18);
  ctx.fillStyle = grad;
  ctx.fill();

  // Geometric diamond lattice
  ctx.save();
  drawRoundedRect(ctx, 28, 28, w - 56, h - 56, 13);
  ctx.clip();
  ctx.strokeStyle = 'rgba(227, 190, 98, 0.2)';
  ctx.lineWidth = 1.6;
  for (let x = -h; x < w + h; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + h, h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + h, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  ctx.restore();

  // Gold double filigree frame
  drawRoundedRect(ctx, 28, 28, w - 56, h - 56, 13);
  ctx.strokeStyle = '#e3be62';
  ctx.lineWidth = 4;
  ctx.stroke();

  drawRoundedRect(ctx, 38, 38, w - 76, h - 76, 9);
  ctx.strokeStyle = 'rgba(227, 190, 98, 0.5)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Engraved "RG" medallion
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 62, 0, Math.PI * 2);
  ctx.fillStyle = '#31070c';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#e3be62';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 51, 0, Math.PI * 2);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(227, 190, 98, 0.55)';
  ctx.stroke();

  ctx.fillStyle = '#f3d47c';
  ctx.font = '900 48px "Arial Rounded MT Bold", "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RG', w / 2, h / 2 + 2);

  return canvas;
}
