/* ==========================================================================
   POOKIE SHARED PLAYING CARD RENDERER (shared/cards.js)
   100% offline procedural Canvas 2D deck (no images, no web fonts, file:// safe).
   Loaded via a plain <script src="../shared/cards.js"></script> tag.
   Exposes window.PookieCards for TieBreak, Bluff, and Rage.
   ========================================================================== */
(function (global) {
  'use strict';

  const CARD_WIDTH = 400;
  const CARD_HEIGHT = 560;

  const SUITS = ['spades', 'hearts', 'clubs', 'diamonds'];
  const RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

  const RANK_LABELS = {
    1: 'A',
    2: '2',
    3: '3',
    4: '4',
    5: '5',
    6: '6',
    7: '7',
    8: '8',
    9: '9',
    10: '10',
    11: 'J',
    12: 'Q',
    13: 'K',
    14: 'A',
  };

  const SUIT_SYMBOLS = {
    spades: '\u2660',
    hearts: '\u2665',
    clubs: '\u2663',
    diamonds: '\u2666',
  };

  const STANDARD_COLORS = {
    spades: '#151923',
    hearts: '#c61f33',
    clubs: '#151923',
    diamonds: '#c61f33',
  };

  const FOUR_COLORS = {
    spades: '#151923',
    hearts: '#c61f33',
    clubs: '#136d43',
    diamonds: '#1c52b8',
  };

  const BACK_THEMES = {
    tiebreak: {
      name: 'TieBreak',
      monogram: 'TB',
      bgTop: '#1f3b6b',
      bgMid: '#13274a',
      bgBot: '#0a162c',
      accent: '#e4c167',
      accentSoft: 'rgba(228, 193, 103, 0.24)',
      accentMid: 'rgba(228, 193, 103, 0.55)',
      medallionBg: '#0e1e3a',
    },
    rage: {
      name: 'Rage',
      monogram: 'RG',
      bgTop: '#801b27',
      bgMid: '#510e17',
      bgBot: '#2c060c',
      accent: '#e4c167',
      accentSoft: 'rgba(228, 193, 103, 0.24)',
      accentMid: 'rgba(228, 193, 103, 0.55)',
      medallionBg: '#3c0910',
    },
    bluff: {
      name: 'Bluff',
      monogram: 'BL',
      bgTop: '#562578',
      bgMid: '#371452',
      bgBot: '#1d092e',
      accent: '#e4c167',
      accentSoft: 'rgba(228, 193, 103, 0.24)',
      accentMid: 'rgba(228, 193, 103, 0.55)',
      medallionBg: '#270d3d',
    },
  };

  // Standard playing-card pip coordinates normalized to [-1, 1] inside the pip box.
  // Spaced so 9 and 10 never touch or crowd the corner indices.
  const PIP_LAYOUTS = {
    2: [
      [0, -1],
      [0, 1, true],
    ],
    3: [
      [0, -1],
      [0, 0],
      [0, 1, true],
    ],
    4: [
      [-1, -1], [1, -1],
      [-1, 1, true], [1, 1, true],
    ],
    5: [
      [-1, -1], [1, -1],
      [0, 0],
      [-1, 1, true], [1, 1, true],
    ],
    6: [
      [-1, -1], [1, -1],
      [-1, 0], [1, 0],
      [-1, 1, true], [1, 1, true],
    ],
    7: [
      [-1, -1], [1, -1],
      [0, -0.5],
      [-1, 0], [1, 0],
      [-1, 1, true], [1, 1, true],
    ],
    8: [
      [-1, -1], [1, -1],
      [0, -0.5],
      [-1, 0], [1, 0],
      [0, 0.5, true],
      [-1, 1, true], [1, 1, true],
    ],
    9: [
      [-1, -1], [1, -1],
      [-1, -0.34], [1, -0.34],
      [0, 0],
      [-1, 0.34, true], [1, 0.34, true],
      [-1, 1, true], [1, 1, true],
    ],
    10: [
      [-1, -1], [1, -1],
      [0, -0.67],
      [-1, -0.34], [1, -0.34],
      [-1, 0.34, true], [1, 0.34, true],
      [0, 0.67, true],
      [-1, 1, true], [1, 1, true],
    ],
  };

  function normalizeRank(rank) {
    if (typeof rank === 'string') {
      const u = rank.trim().toUpperCase();
      if (u === 'A') return 14;
      if (u === 'K') return 13;
      if (u === 'Q') return 12;
      if (u === 'J') return 11;
      const n = parseInt(u, 10);
      if (!Number.isNaN(n)) return n === 1 ? 14 : n;
    }
    return rank === 1 ? 14 : Number(rank);
  }

  function normalizeSuit(suit) {
    const s = String(suit || '').trim().toLowerCase();
    if (s === 's' || s === 'spade' || s === 'spades' || s === '\u2660') return 'spades';
    if (s === 'h' || s === 'heart' || s === 'hearts' || s === '\u2665') return 'hearts';
    if (s === 'c' || s === 'club' || s === 'clubs' || s === '\u2663') return 'clubs';
    if (s === 'd' || s === 'diamond' || s === 'diamonds' || s === '\u2666') return 'diamonds';
    return 'spades';
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // Distinct vector suit silhouettes so Spades (pointed spearhead) and Clubs (3 separated lobes)
  // remain unmistakable even at small overlapping hand sizes.
  function drawSuitShape(ctx, suit, cx, cy, size, color) {
    const s = size * 0.5;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = color;

    if (suit === 'spades') {
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.bezierCurveTo(s * 0.24, -s * 0.52, s * 0.88, -s * 0.14, s * 0.84, s * 0.28);
      ctx.bezierCurveTo(s * 0.80, s * 0.62, s * 0.34, s * 0.64, s * 0.12, s * 0.38);
      ctx.quadraticCurveTo(s * 0.14, s * 0.74, s * 0.34, s * 0.94);
      ctx.lineTo(-s * 0.34, s * 0.94);
      ctx.quadraticCurveTo(-s * 0.14, s * 0.74, -s * 0.12, s * 0.38);
      ctx.bezierCurveTo(-s * 0.34, s * 0.64, -s * 0.80, s * 0.62, -s * 0.84, s * 0.28);
      ctx.bezierCurveTo(-s * 0.88, -s * 0.14, -s * 0.24, -s * 0.52, 0, -s);
      ctx.closePath();
      ctx.fill();
    } else if (suit === 'clubs') {
      const r = s * 0.38;
      // Draw each clover lobe as its own path so Canvas does not connect arcs with a cutout chord.
      const lobes = [
        [0, -s * 0.46],
        [-s * 0.48, s * 0.15],
        [s * 0.48, s * 0.15],
      ];
      for (let i = 0; i < lobes.length; i++) {
        ctx.beginPath();
        ctx.arc(lobes[i][0], lobes[i][1], r, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(0, s * 0.04, s * 0.21, 0, Math.PI * 2);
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

  // Flat heraldic 5-color palette for court cards (distinct per red/black suit while unified)
  function getCourtPalette(suit, suitColor) {
    const isRed = suit === 'hearts' || suit === 'diamonds';
    return {
      ink: '#1a2030',
      primary: isRed ? '#c62839' : '#21488a',
      secondary: isRed ? '#21488a' : '#c62839',
      gold: '#e3ad3b',
      goldDark: '#b6801d',
      skin: '#f7d9b9',
      skinShade: '#e4bb92',
      ivory: '#fffdf7',
      suit: suitColor,
    };
  }

  // Draws one half of a flat heraldic court figure (upper half in frame coordinates centered at cx, cy).
  // Called twice: once upright, once rotated 180deg around (cx, cy) for authentic mirrored court cards.
  function drawCourtHalf(ctx, rank, suit, pal, fx, fy, fw, fh) {
    const cx = fx + fw * 0.5;
    const midY = fy + fh * 0.5;

    ctx.save();
    // Clip to upper half with a gentle heraldic diagonal waist seam
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + fw, fy);
    ctx.lineTo(fx + fw, midY - 12);
    ctx.lineTo(fx, midY + 12);
    ctx.closePath();
    ctx.clip();

    if (rank === 13) {
      drawKingHalf(ctx, suit, pal, cx, fy, midY, fw);
    } else if (rank === 12) {
      drawQueenHalf(ctx, suit, pal, cx, fy, midY, fw);
    } else {
      drawJackHalf(ctx, suit, pal, cx, fy, midY, fw);
    }

    ctx.restore();
  }

  function drawKingHalf(ctx, suit, pal, cx, fy, midY, fw) {
    const headY = fy + 94;

    // 1. Broad royal mantle & shoulders
    ctx.beginPath();
    ctx.moveTo(cx - 88, midY + 16);
    ctx.lineTo(cx - 82, fy + 148);
    ctx.quadraticCurveTo(cx - 50, fy + 126, cx, fy + 128);
    ctx.quadraticCurveTo(cx + 50, fy + 126, cx + 82, fy + 148);
    ctx.lineTo(cx + 88, midY + 16);
    ctx.closePath();
    ctx.fillStyle = pal.primary;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = pal.ink;
    ctx.stroke();

    // Inner royal tunic panel (contrasting heraldic color)
    ctx.beginPath();
    ctx.moveTo(cx - 42, fy + 132);
    ctx.lineTo(cx + 42, fy + 132);
    ctx.lineTo(cx + 48, midY + 16);
    ctx.lineTo(cx - 48, midY + 16);
    ctx.closePath();
    ctx.fillStyle = pal.secondary;
    ctx.fill();
    ctx.stroke();

    // Gold vertical chest trim & heraldic belt
    ctx.fillStyle = pal.gold;
    ctx.fillRect(cx - 10, fy + 132, 20, midY - (fy + 116));
    ctx.strokeRect(cx - 10, fy + 132, 20, midY - (fy + 116));

    // Ermine white fur shoulder cape with ink spots
    ctx.beginPath();
    ctx.moveTo(cx - 72, fy + 142);
    ctx.quadraticCurveTo(cx - 32, fy + 158, cx, fy + 156);
    ctx.quadraticCurveTo(cx + 32, fy + 158, cx + 72, fy + 142);
    ctx.lineTo(cx + 58, fy + 126);
    ctx.quadraticCurveTo(cx, fy + 134, cx - 58, fy + 126);
    ctx.closePath();
    ctx.fillStyle = pal.ivory;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = pal.ink;
    ctx.stroke();

    ctx.fillStyle = pal.ink;
    [-46, -24, 0, 24, 46].forEach((dx) => {
      ctx.beginPath();
      ctx.arc(cx + dx, fy + 141, 2.8, 0, Math.PI * 2);
      ctx.fill();
    });

    // 2. Upright Broadsword held on the right side (iconic King silhouette)
    const sx = cx + 68;
    // Blade
    ctx.beginPath();
    ctx.moveTo(sx, fy + 24);
    ctx.lineTo(sx + 8, fy + 40);
    ctx.lineTo(sx + 7, fy + 136);
    ctx.lineTo(sx - 7, fy + 136);
    ctx.lineTo(sx - 8, fy + 40);
    ctx.closePath();
    ctx.fillStyle = '#dde5f0';
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = pal.ink;
    ctx.stroke();
    // Center fuller line
    ctx.beginPath();
    ctx.moveTo(sx, fy + 34);
    ctx.lineTo(sx, fy + 134);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#7e8ca3';
    ctx.stroke();
    // Gold crossguard & pommel
    drawRoundedRect(ctx, sx - 22, fy + 133, 44, 9, 4);
    ctx.fillStyle = pal.gold;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = pal.ink;
    ctx.stroke();
    // Gauntleted hand gripping hilt
    ctx.beginPath();
    ctx.arc(sx, fy + 152, 11, 0, Math.PI * 2);
    ctx.fillStyle = pal.skin;
    ctx.fill();
    ctx.stroke();

    // 3. Flowing shoulder-length royal hair behind head
    ctx.beginPath();
    ctx.moveTo(cx - 38, headY - 12);
    ctx.quadraticCurveTo(cx - 48, headY + 26, cx - 32, headY + 40);
    ctx.lineTo(cx + 32, headY + 40);
    ctx.quadraticCurveTo(cx + 48, headY + 26, cx + 38, headY - 12);
    ctx.closePath();
    ctx.fillStyle = pal.goldDark;
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = pal.ink;
    ctx.stroke();

    // 4. Head & full royal beard
    ctx.beginPath();
    ctx.ellipse(cx, headY, 27, 32, 0, 0, Math.PI * 2);
    ctx.fillStyle = pal.skin;
    ctx.fill();
    ctx.stroke();

    // Sculpted flat heraldic beard
    ctx.beginPath();
    ctx.moveTo(cx - 26, headY + 4);
    ctx.quadraticCurveTo(cx - 24, headY + 34, cx, headY + 40);
    ctx.quadraticCurveTo(cx + 24, headY + 34, cx + 26, headY + 4);
    ctx.quadraticCurveTo(cx + 12, headY + 14, cx, headY + 12);
    ctx.quadraticCurveTo(cx - 12, headY + 14, cx - 26, headY + 4);
    ctx.closePath();
    ctx.fillStyle = pal.goldDark;
    ctx.fill();
    ctx.stroke();

    // Mustache
    ctx.beginPath();
    ctx.moveTo(cx, headY + 11);
    ctx.quadraticCurveTo(cx - 10, headY + 7, cx - 18, headY + 15);
    ctx.quadraticCurveTo(cx - 8, headY + 19, cx, headY + 15);
    ctx.quadraticCurveTo(cx + 8, headY + 19, cx + 18, headY + 15);
    ctx.quadraticCurveTo(cx + 10, headY + 7, cx, headY + 11);
    ctx.closePath();
    ctx.fillStyle = pal.ivory;
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Eyes & brows
    ctx.fillStyle = pal.ink;
    ctx.beginPath();
    ctx.arc(cx - 10, headY - 4, 2.8, 0, Math.PI * 2);
    ctx.arc(cx + 10, headY - 4, 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx - 16, headY - 10);
    ctx.lineTo(cx - 5, headY - 9);
    ctx.moveTo(cx + 5, headY - 9);
    ctx.lineTo(cx + 16, headY - 10);
    ctx.stroke();

    // 5. Tall Sovereign Gold Crown with Cross & Jewels
    ctx.beginPath();
    ctx.moveTo(cx - 34, headY - 22);
    ctx.lineTo(cx - 40, headY - 58);
    ctx.lineTo(cx - 18, headY - 40);
    ctx.lineTo(cx, headY - 68);
    ctx.lineTo(cx + 18, headY - 40);
    ctx.lineTo(cx + 40, headY - 58);
    ctx.lineTo(cx + 34, headY - 22);
    ctx.closePath();
    ctx.fillStyle = pal.gold;
    ctx.fill();
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = pal.ink;
    ctx.stroke();

    // Crown crimson velvet cap accent & band
    drawRoundedRect(ctx, cx - 35, headY - 26, 70, 12, 3);
    ctx.fillStyle = pal.primary;
    ctx.fill();
    ctx.stroke();

    // Crown jewels
    ctx.fillStyle = pal.ivory;
    [-20, 0, 20].forEach((dx) => {
      ctx.beginPath();
      ctx.arc(cx + dx, headY - 20, 3.2, 0, Math.PI * 2);
      ctx.fill();
    });
    // Finial cross
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, headY - 68);
    ctx.lineTo(cx, headY - 82);
    ctx.moveTo(cx - 7, headY - 76);
    ctx.lineTo(cx + 7, headY - 76);
    ctx.stroke();

    // Suit emblem pinned on chest
    drawSuitShape(ctx, suit, cx - 44, fy + 174, 22, pal.ivory);
  }

  function drawQueenHalf(ctx, suit, pal, cx, fy, midY, fw) {
    const headY = fy + 96;

    // 1. Flowing veil / royal hair framing the face
    ctx.beginPath();
    ctx.moveTo(cx - 42, headY - 24);
    ctx.quadraticCurveTo(cx - 56, headY + 24, cx - 44, fy + 150);
    ctx.lineTo(cx + 44, fy + 150);
    ctx.quadraticCurveTo(cx + 56, headY + 24, cx + 42, headY - 24);
    ctx.closePath();
    ctx.fillStyle = pal.secondary;
    ctx.fill();
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = pal.ink;
    ctx.stroke();

    // 2. Scalloped royal gown & high lace collar
    ctx.beginPath();
    ctx.moveTo(cx - 78, midY + 16);
    ctx.quadraticCurveTo(cx - 72, fy + 148, cx - 34, fy + 132);
    ctx.lineTo(cx + 34, fy + 132);
    ctx.quadraticCurveTo(cx + 72, fy + 148, cx + 78, midY + 16);
    ctx.closePath();
    ctx.fillStyle = pal.primary;
    ctx.fill();
    ctx.stroke();

    // Golden sweetheart bodice inset
    ctx.beginPath();
    ctx.moveTo(cx - 32, fy + 138);
    ctx.lineTo(cx, fy + 164);
    ctx.lineTo(cx + 32, fy + 138);
    ctx.lineTo(cx + 38, midY + 16);
    ctx.lineTo(cx - 38, midY + 16);
    ctx.closePath();
    ctx.fillStyle = pal.gold;
    ctx.fill();
    ctx.stroke();

    // High ivory pleated ruff collar
    ctx.beginPath();
    ctx.moveTo(cx - 34, fy + 128);
    ctx.quadraticCurveTo(cx, fy + 152, cx + 34, fy + 128);
    ctx.lineTo(cx + 24, fy + 118);
    ctx.quadraticCurveTo(cx, fy + 134, cx - 24, fy + 118);
    ctx.closePath();
    ctx.fillStyle = pal.ivory;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Necklace pearls
    ctx.fillStyle = pal.ivory;
    [-16, -8, 0, 8, 16].forEach((dx) => {
      ctx.beginPath();
      ctx.arc(cx + dx, fy + 141 + Math.abs(dx) * -0.18, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.stroke();
    });

    // 3. Heraldic Tudor Rose held on the right (iconic Queen motif)
    const rx = cx + 64;
    const ry = fy + 114;
    // Stem
    ctx.beginPath();
    ctx.moveTo(rx, ry + 14);
    ctx.quadraticCurveTo(rx - 4, fy + 144, rx - 8, fy + 162);
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#1f7a4c';
    ctx.stroke();
    // 5 bold petals
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
      ctx.beginPath();
      ctx.arc(rx + Math.cos(a) * 11, ry + Math.sin(a) * 11, 9.5, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? pal.primary : pal.ivory;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = pal.ink;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(rx, ry, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = pal.gold;
    ctx.fill();
    ctx.stroke();
    // Hand holding stem
    ctx.beginPath();
    ctx.arc(rx - 5, fy + 150, 9.5, 0, Math.PI * 2);
    ctx.fillStyle = pal.skin;
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // 4. Golden hair waves + serene face
    ctx.beginPath();
    ctx.arc(cx, headY - 2, 30, Math.PI * 0.85, Math.PI * 2.15);
    ctx.fillStyle = pal.gold;
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(cx, headY + 2, 24, 29, 0, 0, Math.PI * 2);
    ctx.fillStyle = pal.skin;
    ctx.fill();
    ctx.stroke();

    // Eyes, lashes, soft rosy cheeks, lips
    ctx.fillStyle = pal.ink;
    ctx.beginPath();
    ctx.arc(cx - 9, headY - 1, 2.5, 0, Math.PI * 2);
    ctx.arc(cx + 9, headY - 1, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(198, 40, 57, 0.28)';
    ctx.beginPath();
    ctx.arc(cx - 14, headY + 7, 4.2, 0, Math.PI * 2);
    ctx.arc(cx + 14, headY + 7, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - 6, headY + 15);
    ctx.quadraticCurveTo(cx, headY + 19, cx + 6, headY + 15);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#c62839';
    ctx.stroke();

    // 5. Pointed Queen Tiara with Pearl Spires
    ctx.beginPath();
    ctx.moveTo(cx - 32, headY - 18);
    ctx.quadraticCurveTo(cx - 36, headY - 40, cx - 26, headY - 50);
    ctx.quadraticCurveTo(cx - 14, headY - 34, cx - 10, headY - 56);
    ctx.quadraticCurveTo(cx - 3, headY - 38, cx, headY - 64);
    ctx.quadraticCurveTo(cx + 3, headY - 38, cx + 10, headY - 56);
    ctx.quadraticCurveTo(cx + 14, headY - 34, cx + 26, headY - 50);
    ctx.quadraticCurveTo(cx + 36, headY - 40, cx + 32, headY - 18);
    ctx.closePath();
    ctx.fillStyle = pal.gold;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = pal.ink;
    ctx.stroke();

    // Pearls atop tiara spires
    [[-26, -52], [-10, -58], [0, -66], [10, -58], [26, -52]].forEach(([dx, dy]) => {
      ctx.beginPath();
      ctx.arc(cx + dx, headY + dy, 3.8, 0, Math.PI * 2);
      ctx.fillStyle = pal.ivory;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.stroke();
    });

    // Suit brooch on bodice
    drawSuitShape(ctx, suit, cx, fy + 178, 22, pal.primary);
  }

  function drawJackHalf(ctx, suit, pal, cx, fy, midY, fw) {
    const headY = fy + 98;

    // 1. Halberd / Poleaxe staff held on the left (distinct angled weapon & silhouette from King)
    const hx = cx - 66;
    ctx.beginPath();
    ctx.moveTo(hx, fy + 26);
    ctx.lineTo(hx, midY + 14);
    ctx.lineWidth = 6;
    ctx.strokeStyle = pal.goldDark;
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = pal.ink;
    ctx.strokeRect(hx - 3, fy + 26, 6, midY - fy - 12);

    // Halberd crescent axe head + spear tip
    ctx.beginPath();
    ctx.moveTo(hx, fy + 22);
    ctx.lineTo(hx + 7, fy + 44);
    ctx.lineTo(hx - 7, fy + 44);
    ctx.closePath();
    ctx.fillStyle = '#dde5f0';
    ctx.fill();
    ctx.lineWidth = 2.3;
    ctx.strokeStyle = pal.ink;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(hx + 3, fy + 48);
    ctx.quadraticCurveTo(hx + 30, fy + 56, hx + 26, fy + 82);
    ctx.quadraticCurveTo(hx + 14, fy + 74, hx + 3, fy + 82);
    ctx.closePath();
    ctx.fillStyle = '#dde5f0';
    ctx.fill();
    ctx.stroke();

    // 2. Quartered heraldic doublet & diagonal sash
    ctx.beginPath();
    ctx.moveTo(cx - 76, midY + 16);
    ctx.lineTo(cx - 68, fy + 146);
    ctx.quadraticCurveTo(cx - 32, fy + 128, cx, fy + 130);
    ctx.quadraticCurveTo(cx + 32, fy + 128, cx + 68, fy + 146);
    ctx.lineTo(cx + 76, midY + 16);
    ctx.closePath();
    ctx.fillStyle = pal.secondary;
    ctx.fill();
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = pal.ink;
    ctx.stroke();

    // Contrasting right quarter of doublet
    ctx.beginPath();
    ctx.moveTo(cx, fy + 130);
    ctx.quadraticCurveTo(cx + 32, fy + 128, cx + 68, fy + 146);
    ctx.lineTo(cx + 76, midY + 16);
    ctx.lineTo(cx, midY + 16);
    ctx.closePath();
    ctx.fillStyle = pal.primary;
    ctx.fill();
    ctx.stroke();

    // Bold gold diagonal knight's baldric sash
    ctx.beginPath();
    ctx.moveTo(cx - 56, fy + 138);
    ctx.lineTo(cx - 34, fy + 130);
    ctx.lineTo(cx + 58, midY + 16);
    ctx.lineTo(cx + 32, midY + 16);
    ctx.closePath();
    ctx.fillStyle = pal.gold;
    ctx.fill();
    ctx.stroke();

    // Hand gripping halberd
    ctx.beginPath();
    ctx.arc(hx + 2, fy + 148, 10, 0, Math.PI * 2);
    ctx.fillStyle = pal.skin;
    ctx.fill();
    ctx.stroke();

    // 3. Youthful clean-shaven face & short pageboy hair
    ctx.beginPath();
    ctx.arc(cx, headY - 4, 30, Math.PI * 0.9, Math.PI * 2.1);
    ctx.lineTo(cx + 30, headY + 20);
    ctx.lineTo(cx - 30, headY + 20);
    ctx.closePath();
    ctx.fillStyle = pal.ink;
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(cx, headY + 2, 24, 29, 0, 0, Math.PI * 2);
    ctx.fillStyle = pal.skin;
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = pal.ink;
    ctx.stroke();

    // Eyes, confident brow, smirk
    ctx.fillStyle = pal.ink;
    ctx.beginPath();
    ctx.arc(cx - 9, headY - 2, 2.6, 0, Math.PI * 2);
    ctx.arc(cx + 9, headY - 2, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx - 15, headY - 8);
    ctx.lineTo(cx - 4, headY - 7);
    ctx.moveTo(cx + 4, headY - 7);
    ctx.lineTo(cx + 15, headY - 8);
    ctx.moveTo(cx - 7, headY + 14);
    ctx.quadraticCurveTo(cx + 2, headY + 18, cx + 9, headY + 12);
    ctx.stroke();

    // 4. Jaunty Tilted Plumed Beret / Knight's Cap (no crown — unmistakable Jack silhouette!)
    // Sweeping white & gold feather plume
    ctx.beginPath();
    ctx.moveTo(cx + 16, headY - 36);
    ctx.quadraticCurveTo(cx + 66, headY - 72, cx + 76, headY - 26);
    ctx.quadraticCurveTo(cx + 52, headY - 34, cx + 22, headY - 22);
    ctx.closePath();
    ctx.fillStyle = pal.ivory;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = pal.ink;
    ctx.stroke();

    // Tilted heraldic beret
    ctx.save();
    ctx.translate(cx, headY - 24);
    ctx.rotate(-0.14);
    ctx.beginPath();
    ctx.moveTo(-36, 4);
    ctx.quadraticCurveTo(-44, -26, -4, -30);
    ctx.quadraticCurveTo(38, -32, 42, -2);
    ctx.quadraticCurveTo(18, 12, -36, 4);
    ctx.closePath();
    ctx.fillStyle = pal.primary;
    ctx.fill();
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = pal.ink;
    ctx.stroke();

    // Gold cap band & brooch
    drawRoundedRect(ctx, -35, -3, 72, 10, 4);
    ctx.fillStyle = pal.gold;
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(20, -10, 6, 0, Math.PI * 2);
    ctx.fillStyle = pal.gold;
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Suit badge on chest
    drawSuitShape(ctx, suit, cx + 38, fy + 168, 22, pal.ivory);
  }

  function drawCourtCard(ctx, w, h, rank, suit, color, isTrump) {
    const fx = 96;
    const fy = 66;
    const fw = w - 192; // 208px wide
    const fh = h - 132; // 428px tall
    const cx = w * 0.5;
    const cy = h * 0.5;
    const pal = getCourtPalette(suit, color);
    const frameGold = isTrump ? '#dfa834' : '#caa044';

    // Warm heraldic parchment panel inside frame
    drawRoundedRect(ctx, fx, fy, fw, fh, 12);
    ctx.fillStyle = isTrump ? '#fff8e3' : '#fbf6ea';
    ctx.fill();

    // Subtle vertical heraldic stripe backdrop
    ctx.save();
    drawRoundedRect(ctx, fx, fy, fw, fh, 12);
    ctx.clip();
    ctx.fillStyle = isTrump ? 'rgba(223, 168, 52, 0.12)' : 'rgba(26, 32, 48, 0.035)';
    for (let sx = fx; sx < fx + fw; sx += 26) {
      ctx.fillRect(sx, fy, 13, fh);
    }

    // Upper figure
    drawCourtHalf(ctx, rank, suit, pal, fx, fy, fw, fh);

    // Lower mirrored figure (180deg rotation around center)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI);
    ctx.translate(-cx, -cy);
    drawCourtHalf(ctx, rank, suit, pal, fx, fy, fw, fh);
    ctx.restore();

    // Clean diagonal gold waist band joining the two mirrored halves
    ctx.beginPath();
    ctx.moveTo(fx - 4, cy + 12);
    ctx.lineTo(fx + fw + 4, cy - 12);
    ctx.lineWidth = 7;
    ctx.strokeStyle = pal.gold;
    ctx.stroke();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = pal.ink;
    ctx.beginPath();
    ctx.moveTo(fx - 4, cy + 8.5);
    ctx.lineTo(fx + fw + 4, cy - 15.5);
    ctx.moveTo(fx - 4, cy + 15.5);
    ctx.lineTo(fx + fw + 4, cy - 8.5);
    ctx.stroke();

    // Inner-corner mini suit pips (classic deck touch)
    drawSuitShape(ctx, suit, fx + 20, fy + 24, 24, color);
    ctx.save();
    ctx.translate(fx + fw - 20, fy + fh - 24);
    ctx.rotate(Math.PI);
    drawSuitShape(ctx, suit, 0, 0, 24, color);
    ctx.restore();

    ctx.restore();

    // Crisp double ornamental court border
    drawRoundedRect(ctx, fx, fy, fw, fh, 12);
    ctx.strokeStyle = frameGold;
    ctx.lineWidth = 4;
    ctx.stroke();

    drawRoundedRect(ctx, fx + 5, fy + 5, fw - 10, fh - 10, 8);
    ctx.strokeStyle = pal.ink;
    ctx.globalAlpha = 0.24;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function drawOrnateAceOfSpades(ctx, w, h, color, isTrump) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const gold = '#d8a336';

    ctx.save();
    ctx.translate(cx, cy);

    // Subtle radiant sunburst rays
    ctx.strokeStyle = isTrump ? 'rgba(216, 163, 54, 0.34)' : 'rgba(21, 25, 35, 0.10)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI * 2) / 24;
      const r0 = i % 2 === 0 ? 78 : 88;
      const r1 = i % 2 === 0 ? 124 : 110;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.stroke();
    }

    // Outer & inner decorative filigree rings
    ctx.beginPath();
    ctx.arc(0, 0, 108, 0, Math.PI * 2);
    ctx.strokeStyle = gold;
    ctx.lineWidth = 3.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 98, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.globalAlpha = 1;

    // 4 cardinal gold diamond finials around ring
    [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].forEach((a) => {
      ctx.save();
      ctx.rotate(a);
      ctx.translate(0, -108);
      ctx.beginPath();
      ctx.moveTo(0, -9);
      ctx.lineTo(7, 0);
      ctx.lineTo(0, 9);
      ctx.lineTo(-7, 0);
      ctx.closePath();
      ctx.fillStyle = gold;
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    });

    // Large central Spade silhouette
    drawSuitShape(ctx, 'spades', 0, 2, 162, color);

    // Inner gold filigree spearhead detail inside the Spade
    drawSuitShape(ctx, 'spades', 0, 4, 92, gold);
    drawSuitShape(ctx, 'spades', 0, 6, 56, color);

    // Center gold star jewel
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const r = i % 2 === 0 ? 12 : 5;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r - 4);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r - 4);
    }
    ctx.closePath();
    ctx.fillStyle = '#fffdf7';
    ctx.fill();

    ctx.restore();
  }

  function drawCornerIndex(ctx, label, suit, color) {
    // Sized and positioned so the entire rank + suit remains legible when only ~25% of the card shows
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (label === '10') {
      ctx.save();
      ctx.translate(48, 56);
      ctx.scale(0.84, 1);
      ctx.font = '900 58px "Segoe UI", system-ui, -apple-system, sans-serif';
      ctx.fillText('10', 0, 0);
      ctx.restore();
    } else {
      ctx.font = '900 60px "Segoe UI", system-ui, -apple-system, sans-serif';
      ctx.fillText(label, 48, 56);
    }

    drawSuitShape(ctx, suit, 48, 112, 44, color);
  }

  function createCardFaceCanvas(card, options) {
    const opts = options || {};
    const fourColor = Boolean(opts.fourColor);
    const isTrump = Boolean(opts.isTrump);
    const outW = opts.width || CARD_WIDTH;
    const outH = opts.height || CARD_HEIGHT;

    const w = CARD_WIDTH;
    const h = CARD_HEIGHT;
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');

    ctx.save();
    if (outW !== w || outH !== h) {
      ctx.scale(outW / w, outH / h);
    }

    // Transparent outside rounded corners so 3D planes & DOM cards never get black corners
    ctx.clearRect(0, 0, w, h);

    // Bright, crisp ivory-white card stock
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#ffffff');
    bg.addColorStop(0.65, '#fdfbf6');
    bg.addColorStop(1, '#f5efe3');
    drawRoundedRect(ctx, 4, 4, w - 8, h - 8, 28);
    ctx.fillStyle = bg;
    ctx.fill();

    // Subtle inner depth highlight
    drawRoundedRect(ctx, 9, 9, w - 18, h - 18, 23);
    ctx.strokeStyle = isTrump ? 'rgba(227, 173, 59, 0.35)' : 'rgba(255, 255, 255, 0.8)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Outer edge (vivid gold trim for Trump cards)
    drawRoundedRect(ctx, 4, 4, w - 8, h - 8, 28);
    ctx.lineWidth = isTrump ? 11 : 4;
    ctx.strokeStyle = isTrump ? '#e6b843' : '#d2c7b4';
    ctx.stroke();

    const rank = normalizeRank(card.rank);
    const suit = normalizeSuit(card.suit);
    const palette = fourColor ? FOUR_COLORS : STANDARD_COLORS;
    const color = palette[suit];
    const label = RANK_LABELS[rank] || String(rank);

    // Top-left corner index
    drawCornerIndex(ctx, label, suit, color);

    // Bottom-right inverted corner index
    ctx.save();
    ctx.translate(w, h);
    ctx.rotate(Math.PI);
    drawCornerIndex(ctx, label, suit, color);
    ctx.restore();

    // Center artwork
    if (rank >= 2 && rank <= 10) {
      const pips = PIP_LAYOUTS[rank];
      const cx = w * 0.5;
      const cy = h * 0.5;
      const rx = 74;
      const ry = 174;
      const pipSize = rank <= 4 ? 64 : rank <= 6 ? 60 : 54;
      for (let i = 0; i < pips.length; i++) {
        const px = pips[i][0];
        const py = pips[i][1];
        const flip = pips[i][2];
        ctx.save();
        ctx.translate(cx + px * rx, cy + py * ry);
        if (flip) ctx.rotate(Math.PI);
        drawSuitShape(ctx, suit, 0, 0, pipSize, color);
        ctx.restore();
      }
    } else if (rank === 14) {
      if (suit === 'spades') {
        drawOrnateAceOfSpades(ctx, w, h, color, isTrump);
      } else {
        // Bold clean centerpiece for Hearts, Clubs, Diamonds Aces
        ctx.save();
        ctx.beginPath();
        ctx.arc(w * 0.5, h * 0.5, 92, 0, Math.PI * 2);
        ctx.fillStyle = isTrump ? 'rgba(230, 184, 67, 0.12)' : 'rgba(21, 25, 35, 0.03)';
        ctx.fill();
        ctx.strokeStyle = isTrump ? '#d8a336' : 'rgba(21, 25, 35, 0.14)';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        drawSuitShape(ctx, suit, w * 0.5, h * 0.5 + 2, 146, color);
        ctx.restore();
      }
    } else {
      drawCourtCard(ctx, w, h, rank, suit, color, isTrump);
    }

    ctx.restore();
    return canvas;
  }

  function createCardBackCanvas(themeOrOptions) {
    const opts = typeof themeOrOptions === 'string'
      ? { theme: themeOrOptions }
      : (themeOrOptions || {});
    const themeKey = String(opts.theme || 'rage').toLowerCase();
    const theme = BACK_THEMES[themeKey] || BACK_THEMES.rage;
    const outW = opts.width || CARD_WIDTH;
    const outH = opts.height || CARD_HEIGHT;

    const w = CARD_WIDTH;
    const h = CARD_HEIGHT;
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');

    ctx.save();
    if (outW !== w || outH !== h) {
      ctx.scale(outW / w, outH / h);
    }

    ctx.clearRect(0, 0, w, h);

    // Crisp warm ivory outer rim
    drawRoundedRect(ctx, 4, 4, w - 8, h - 8, 28);
    ctx.fillStyle = '#faf5ea';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#d4c9b6';
    ctx.stroke();

    // Rich themed field
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, theme.bgTop);
    grad.addColorStop(0.5, theme.bgMid);
    grad.addColorStop(1, theme.bgBot);
    drawRoundedRect(ctx, 20, 20, w - 40, h - 40, 18);
    ctx.fillStyle = grad;
    ctx.fill();

    // Shared diamond-trellis filigree pattern
    ctx.save();
    drawRoundedRect(ctx, 32, 32, w - 64, h - 64, 13);
    ctx.clip();
    ctx.strokeStyle = theme.accentSoft;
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
    // Subtle center radial glow
    const glow = ctx.createRadialGradient(w * 0.5, h * 0.5, 16, w * 0.5, h * 0.5, 220);
    glow.addColorStop(0, 'rgba(228, 193, 103, 0.16)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // Shared double gold ornamental border
    drawRoundedRect(ctx, 30, 30, w - 60, h - 60, 14);
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 4;
    ctx.stroke();

    drawRoundedRect(ctx, 42, 42, w - 84, h - 84, 9);
    ctx.strokeStyle = theme.accentMid;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Shared 4 corner gold diamond florets
    const corners = [
      [58, 58],
      [w - 58, 58],
      [58, h - 58],
      [w - 58, h - 58],
    ];
    corners.forEach(([cx, cy]) => {
      ctx.beginPath();
      ctx.moveTo(cx, cy - 10);
      ctx.lineTo(cx + 10, cy);
      ctx.lineTo(cx, cy + 10);
      ctx.lineTo(cx - 10, cy);
      ctx.closePath();
      ctx.fillStyle = theme.accent;
      ctx.fill();
    });

    // Shared central crest medallion + game monogram
    const cx = w * 0.5;
    const cy = h * 0.5;

    ctx.beginPath();
    ctx.arc(cx, cy, 74, 0, Math.PI * 2);
    ctx.fillStyle = theme.medallionBg;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = theme.accent;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 62, 0, Math.PI * 2);
    ctx.strokeStyle = theme.accentMid;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Small decorative crown/diamond dots above & below monogram
    [cy - 44, cy + 44].forEach((dy) => {
      ctx.beginPath();
      ctx.moveTo(cx, dy - 6);
      ctx.lineTo(cx + 6, dy);
      ctx.lineTo(cx, dy + 6);
      ctx.lineTo(cx - 6, dy);
      ctx.closePath();
      ctx.fillStyle = theme.accent;
      ctx.fill();
    });

    ctx.fillStyle = theme.accent;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 54px Georgia, "Times New Roman", serif';
    ctx.fillText(theme.monogram, cx, cy + 3);

    ctx.restore();
    return canvas;
  }

  // --- Rage front-side card design (shared across Rage, Bluff, and TieBreak) ---
  function drawRageCrown(ctx, cx, cy, scale, fillColor, accentColor, rank) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    if (rank === 13) {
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
      ctx.fillStyle = fillColor;
      ctx.fillRect(-36, 14, 72, 10);
      ctx.fillStyle = '#fffdf8';
      [-20, 0, 20].forEach((x) => {
        ctx.beginPath();
        ctx.arc(x, 19, 3, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.strokeStyle = fillColor;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(0, -26);
      ctx.lineTo(0, -40);
      ctx.moveTo(-7, -34);
      ctx.lineTo(7, -34);
      ctx.stroke();
    } else if (rank === 12) {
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
      ctx.fillStyle = fillColor;
      [[-30, -16], [-14, -22], [0, -29], [14, -22], [30, -16]].forEach(([x, y]) => {
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.fillRect(-34, 14, 68, 8);
    } else {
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

  function drawRageCourtArt(ctx, w, h, rank, suit, color, isTrump) {
    const x = 78;
    const y = 84;
    const bw = w - 156;
    const bh = h - 168;
    const cx = w / 2;
    const cy = h / 2;
    const gold = isTrump ? '#d4a63e' : '#c79c3f';
    const softTint = color === '#c61f33' ? 'rgba(196, 32, 52, 0.08)' : 'rgba(22, 26, 36, 0.07)';

    drawRoundedRect(ctx, x, y, bw, bh, 14);
    const panelGrad = ctx.createLinearGradient(x, y, x + bw, y + bh);
    panelGrad.addColorStop(0, isTrump ? '#fff8e2' : '#fbf6eb');
    panelGrad.addColorStop(0.5, softTint);
    panelGrad.addColorStop(1, isTrump ? '#f7e9c0' : '#f2eadb');
    ctx.fillStyle = panelGrad;
    ctx.fill();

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

    drawSuitShape(ctx, suit, x + 24, y + 26, 26, color);
    drawSuitShape(ctx, suit, x + bw - 24, y + bh - 26, 26, color);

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

    ctx.beginPath();
    ctx.arc(cx, cy + 16, 56, 0, Math.PI * 2);
    ctx.fillStyle = '#fffdf8';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = gold;
    ctx.stroke();

    drawRageCrown(ctx, cx, cy - 66, 0.92, color, gold, rank);

    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 58px Georgia, "Times New Roman", serif';
    ctx.fillText(RANK_LABELS[rank], cx, cy + 4);
    drawSuitShape(ctx, suit, cx, cy + 48, 42, color);

    const title = rank === 13 ? 'KING' : rank === 12 ? 'QUEEN' : 'JACK';
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.78;
    ctx.font = '800 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(title, cx, y + bh - 22);
    ctx.globalAlpha = 1;
  }

  function createRageCardFaceCanvas(card, options) {
    const opts = options || {};
    const fourColor = Boolean(opts.fourColor);
    const isTrump = Boolean(opts.isTrump);
    const opaqueCorners = Boolean(opts.opaqueCorners);
    const outW = opts.width || 360;
    const outH = opts.height || 512;

    const w = 360;
    const h = 512;
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');

    ctx.save();
    if (outW !== w || outH !== h) {
      ctx.scale(outW / w, outH / h);
    }

    if (opaqueCorners) {
      // Fill full rect for 3D BoxGeometry faces so corners never render black.
      ctx.fillStyle = '#f4ede0';
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.clearRect(0, 0, w, h);
    }

    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#fffefb');
    bg.addColorStop(1, '#f4ede0');
    drawRoundedRect(ctx, 3, 3, w - 6, h - 6, 26);
    ctx.fillStyle = bg;
    ctx.fill();

    ctx.lineWidth = isTrump ? 9 : 4;
    ctx.strokeStyle = isTrump ? '#e3be62' : '#cfc2aa';
    ctx.stroke();

    const rank = normalizeRank(card.rank);
    const suit = normalizeSuit(card.suit);
    const palette = fourColor ? FOUR_COLORS : STANDARD_COLORS;
    const color = palette[suit];
    const label = RANK_LABELS[rank] || String(rank);

    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const rankFont = label === '10'
      ? '900 50px "Segoe UI", system-ui, sans-serif'
      : '900 56px "Segoe UI", system-ui, sans-serif';
    ctx.font = rankFont;
    ctx.fillText(label, 44, 52);
    drawSuitShape(ctx, suit, 44, 104, 44, color);

    ctx.save();
    ctx.translate(w - 44, h - 52);
    ctx.rotate(Math.PI);
    ctx.font = rankFont;
    ctx.fillText(label, 0, 0);
    drawSuitShape(ctx, suit, 0, 52, 44, color);
    ctx.restore();

    if (rank >= 2 && rank <= 10) {
      const pips = PIP_LAYOUTS[rank] || [];
      const cx = w / 2;
      const cy = h / 2;
      const rx = 64;
      const ry = 152;
      const pipSize = rank <= 6 ? 60 : 54;
      for (let i = 0; i < pips.length; i++) {
        const px = pips[i][0];
        const py = pips[i][1];
        const flip = pips[i][2];
        ctx.save();
        ctx.translate(cx + px * rx, cy + py * ry);
        if (flip) ctx.rotate(Math.PI);
        drawSuitShape(ctx, suit, 0, 0, pipSize, color);
        ctx.restore();
      }
    } else if (rank === 14) {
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

      drawSuitShape(ctx, suit, w / 2, h / 2 + 2, 122, color);
      ctx.restore();
    } else {
      drawRageCourtArt(ctx, w, h, rank, suit, color, isTrump);
    }

    ctx.restore();
    return canvas;
  }

  global.PookieCards = {
    CARD_WIDTH,
    CARD_HEIGHT,
    CARD_ASPECT: CARD_WIDTH / CARD_HEIGHT,
    SUITS,
    createRageCardFaceCanvas,
    RANKS,
    RANK_LABELS,
    SUIT_SYMBOLS,
    BACK_THEMES,
    normalizeRank,
    normalizeSuit,
    drawSuitShape,
    createCardFaceCanvas,
    createCardBackCanvas,
  };
})(typeof window !== 'undefined' ? window : globalThis);
