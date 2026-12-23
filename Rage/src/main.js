/* ==========================================================================
   RAGE (3-2-5) — GAME CONTROLLER & POLISHED UI ORCHESTRATION
   Zero changes to rules, AI, or scoring (all in engine.js).
   ========================================================================== */

import {
  CHARACTER_POOL,
  LINEUP_PRESETS,
  RANK_LABELS,
  SUITS,
  SUIT_NAMES,
  SUIT_SYMBOLS,
  aiChooseCard,
  aiChooseReturnCards,
  aiChooseTrump,
  buildDealOrder,
  calcScore,
  computeExchanges,
  createDeck,
  formatCardShort,
  getLegalCards,
  getRoles,
  nextSeat,
  resolveTrick,
  shuffle,
  sortHand,
} from './engine.js';
import { sound } from './audio.js';
import { createCardBackCanvas, createCardFaceCanvas } from './cards.js';
import { RageTableScene } from './scene3d.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const state = {
  matchNum: 1,
  roundNum: 0,
  dealer: 2, // Seat 2 deals Match 1 so Seat 0 (You, anticlockwise right) picks Trump first
  trumpMaker: 0,
  thirdPlayer: 1,
  targets: [5, 2, 3],
  tricksWon: [0, 0, 0],
  totals: [0, 0, 0],
  history: [],
  exchangeLog: [],
  pendingExchanges: [],
  trumpSuit: null,
  aiFanHiddenCount: [0, 0, 0],
  hands: [[], [], []],
  trickPlays: [],
  playedCardIds: new Set(),
  currentLeader: 0,
  currentTurn: 0,
  sortTrumpFirst: true,
  difficulty: 'medium',
  lineupKey: 'random',
  players: [
    { id: 'you', name: 'You', initial: 'Y', color: '#2e9e5b', archetype: null },
    null,
    null,
  ],
  options: {
    sound: true,
    fourColor: false,
    reduceMotion: false,
    muteChatter: false,
  },
  phase: 'init', // init | deal | trump | exchange | play | summary
  humanTurnResolver: null,
  // Interactive hand display state
  handFaceDown: false,
  handShuffling: false,
  handHighlightIds: new Set(),
  handReturnMode: null, // { maxSelect, selectedIds, onSelectChange }
  legalIds: new Set(),
  humanInteractive: false,
};

let scene3d = null;
const faceDataUrlCache = new Map();
let backDataUrl = null;

function getCardFaceCanvasCached(card) {
  const isTrump = state.trumpSuit && card.suit === state.trumpSuit;
  const key = `${card.id}_${state.options.fourColor ? 4 : 2}_${isTrump ? 'T' : 'N'}`;
  if (!faceDataUrlCache.has(key)) {
    faceDataUrlCache.set(key, createCardFaceCanvas(card, { fourColor: state.options.fourColor, isTrump }));
  }
  return faceDataUrlCache.get(key);
}

function getCardBackCanvasCached() {
  if (!backDataUrl) backDataUrl = createCardBackCanvas();
  return backDataUrl;
}

function pickLineup(key) {
  let ids;
  if (key !== 'random' && LINEUP_PRESETS[key]) {
    ids = LINEUP_PRESETS[key];
  } else {
    ids = shuffle(CHARACTER_POOL).slice(0, 2).map((c) => c.id);
  }
  const p1 = CHARACTER_POOL.find((c) => c.id === ids[0]) || CHARACTER_POOL[0];
  const p2 = CHARACTER_POOL.find((c) => c.id === ids[1]) || CHARACTER_POOL[1];
  state.players[1] = p1;
  state.players[2] = p2;
  renderSeatIdentities();
}

function renderSeatIdentities() {
  for (const seat of [1, 2]) {
    const p = state.players[seat];
    const pawn = $(`pawn-${seat}`);
    const nameEl = $(`name-${seat}`);
    if (pawn) {
      pawn.textContent = p.initial;
      pawn.style.background = p.color;
    }
    if (nameEl) nameEl.textContent = p.name;
  }
  const sub = $('start-diff-opponents');
  if (sub && state.players[1] && state.players[2]) {
    sub.textContent = `Table: ${state.players[1].name} · ${state.players[2].name}`;
  }
}

function setStatus(msg, isYourTurn = false) {
  const el = $('status-line');
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle('your-turn', isYourTurn);
  const live = $('sr-live');
  if (live) live.textContent = msg;
}

function showBubble(seat, text, duration = 1700) {
  if (state.options.muteChatter || seat === 0) return;
  const el = $(`bubble-${seat}`);
  if (!el) return;
  el.textContent = text;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), duration);
}

function setThinking(seat, on) {
  const el = $(`think-${seat}`);
  if (el) el.classList.toggle('hidden', !on);
}

function showTrumpBanner(suit, chooserName) {
  const el = $('trump-banner');
  if (!el) return;
  const isRed = suit === 'hearts' || suit === 'diamonds';
  el.innerHTML = `<span class="tb-sym ${isRed ? 'red' : ''}">${SUIT_SYMBOLS[suit]}</span> <strong>${SUIT_NAMES[suit]}</strong> is Trump <span class="tb-by">· chosen by ${chooserName}</span>`;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 2400);
}

/* ==========================================================================
   AI MINI FANS & HUMAN HAND RENDERER (ZERO CLIPPING FOR 5, 10, OR 12 CARDS)
   ========================================================================== */

function renderAiFans() {
  for (const seat of [1, 2]) {
    const fanEl = $(`fan-${seat}`);
    const countEl = $(`count-${seat}`);
    const count = state.aiFanHiddenCount[seat] ? 0 : state.hands[seat].length;
    if (countEl) countEl.textContent = count;
    if (!fanEl) continue;

    // Show compact fan (up to 7 visual overlapping mini-backs)
    const visualCount = Math.min(count, 7);
    fanEl.innerHTML = '';
    for (let i = 0; i < visualCount; i++) {
      const t = visualCount <= 1 ? 0 : (i / (visualCount - 1)) * 2 - 1;
      const deg = t * 24;
      const dx = t * 20;
      const card = document.createElement('div');
      card.className = 'ai-mini-card';
      card.textContent = 'RG';
      card.style.zIndex = String(i + 1);
      card.style.transform = `translate(-50%, -50%) translateX(${dx.toFixed(1)}px) rotate(${deg.toFixed(1)}deg)`;
      fanEl.appendChild(card);
    }
  }
}

function renderHumanHand(animateNew = false) {
  const container = $('human-hand');
  if (!container) return;

  container.classList.toggle('shuffling', state.handShuffling);
  const cards = state.hands[0];
  const n = cards.length;
  container.innerHTML = '';
  if (n === 0) return;

  // Measure available width so 5, 10, or even 12 cards ALWAYS fit completely with zero clipping
  const availW = Math.max(320, container.clientWidth - 20);
  const sampleH = Math.max(148, Math.min(218, window.innerHeight * 0.25));
  const cardW = sampleH * (360 / 512);

  // Desired horizontal step per card; clamp so total width never exceeds availW
  let step = cardW * 0.72;
  if (n > 1) {
    const maxStep = (availW - cardW) / (n - 1);
    step = Math.min(step, maxStep);
  }
  const marginLeft = n > 1 ? Math.round(step - cardW) : 0;

  cards.forEach((card, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hand-card';
    // Strict left-to-right stacking: every card sits on top of the one to its left
    btn.style.zIndex = String(i + 1);
    if (i > 0) btn.style.marginLeft = `${marginLeft}px`;
    if (animateNew && !state.options.reduceMotion) {
      btn.classList.add('deal-in');
      btn.style.animationDelay = `${i * 26}ms`;
    }

    const srcCanvas = state.handFaceDown ? getCardBackCanvasCached() : getCardFaceCanvasCached(card);
    const c = document.createElement('canvas');
    c.width = srcCanvas.width;
    c.height = srcCanvas.height;
    c.getContext('2d').drawImage(srcCanvas, 0, 0);
    btn.appendChild(c);

    if (!state.handFaceDown) {
      btn.setAttribute('aria-label', `${formatCardShort(card)}${card.suit === state.trumpSuit ? ' Trump' : ''}`);
      const isNew = state.handHighlightIds.has(card.id);
      if (isNew) {
        btn.classList.add('highlight-new');
        const tag = document.createElement('span');
        tag.className = 'card-badge';
        tag.textContent = state.phase === 'exchange' ? 'NEW' : 'RECEIVED';
        btn.appendChild(tag);
      }

      if (state.handReturnMode) {
        const isSel = state.handReturnMode.selectedIds.has(card.id);
        btn.classList.add('ex-selectable');
        if (isSel) {
          btn.classList.add('ex-selected');
          const giveTag = document.createElement('span');
          giveTag.className = 'card-badge give';
          giveTag.textContent = 'GIVE';
          btn.appendChild(giveTag);
        }
        btn.onclick = () => {
          const { maxSelect, selectedIds, onSelectChange } = state.handReturnMode;
          if (selectedIds.has(card.id)) selectedIds.delete(card.id);
          else if (selectedIds.size < maxSelect) selectedIds.add(card.id);
          renderHumanHand(false);
          onSelectChange();
        };
      } else if (state.humanInteractive) {
        const isLegal = state.legalIds.has(card.id);
        if (isLegal) {
          btn.classList.add('playable');
          btn.onclick = () => submitHumanCard(card);
        } else {
          btn.classList.add('dimmed');
          btn.disabled = true;
        }
      }
    } else {
      btn.disabled = true;
    }

    container.appendChild(btn);
  });
}

function updateHUD() {
  const matchEl = $('match-label');
  const roundEl = $('round-value');
  if (matchEl) matchEl.textContent = `Match ${state.matchNum}`;
  if (roundEl) roundEl.textContent = `Round ${state.roundNum}/10`;

  // Trump medallion
  const tGlyph = $('trump-glyph');
  const tVal = $('trump-value');
  if (state.trumpSuit) {
    tGlyph.textContent = SUIT_SYMBOLS[state.trumpSuit];
    tGlyph.classList.remove('card-back-chip');
    tGlyph.classList.toggle('suit-red', state.trumpSuit === 'hearts' || state.trumpSuit === 'diamonds');
    tVal.textContent = SUIT_NAMES[state.trumpSuit];
  } else {
    tGlyph.textContent = 'RG';
    tGlyph.classList.add('card-back-chip');
    tGlyph.classList.remove('suit-red');
    tVal.textContent = 'Choosing…';
  }

  // Lead medallion
  const leadVal = $('lead-value');
  if (leadVal) {
    if (state.trickPlays.length > 0) {
      const s = state.trickPlays[0].card.suit;
      leadVal.textContent = `${SUIT_SYMBOLS[s]} ${SUIT_NAMES[s]}`;
    } else {
      leadVal.textContent = '—';
    }
  }

  // Seat badges: ONLY Dealer and Trump badges (no "SEAT" badge) + Gold/Red Target Chips
  for (let s = 0; s < 3; s++) {
    const tgtEl = $(`target-${s}`);
    const wonEl = $(`won-${s}`);
    const roleEl = $(`role-${s}`);
    const badge = $(`seat-${s}`);
    const chipsEl = $(`chips-${s}`);

    if (tgtEl) tgtEl.textContent = state.targets[s];
    if (wonEl) wonEl.textContent = state.tricksWon[s];

    if (roleEl) {
      roleEl.classList.remove('is-trump', 'is-dealer', 'hidden');
      if (s === state.trumpMaker) {
        roleEl.textContent = 'Trump';
        roleEl.classList.add('is-trump');
      } else if (s === state.dealer) {
        roleEl.textContent = 'Dealer';
        roleEl.classList.add('is-dealer');
      } else {
        roleEl.textContent = '';
        roleEl.classList.add('hidden');
      }
    }

    if (badge) {
      const isTurn =
        (state.phase === 'play' && state.currentTurn === s) ||
        (state.phase === 'trump' && state.trumpMaker === s);
      badge.classList.toggle('active-turn', isTurn);
    }

    if (chipsEl) {
      const target = state.targets[s];
      const won = state.tricksWon[s];
      chipsEl.innerHTML = '';
      // Empty gold chips = target; filled gold = won up to target
      for (let i = 0; i < target; i++) {
        const chip = document.createElement('span');
        chip.className = i < won ? 't-chip filled' : 't-chip';
        chipsEl.appendChild(chip);
      }
      // Extra wins above target = red chips
      for (let i = target; i < won; i++) {
        const chip = document.createElement('span');
        chip.className = 't-chip extra';
        chipsEl.appendChild(chip);
      }
    }
  }

  renderAiFans();
}

function updateLedgerUI() {
  const tbody = $('ledger-tbody');
  if (!tbody) return;
  const lastEntry = state.history[state.history.length - 1];
  tbody.innerHTML = [0, 1, 2]
    .map((s) => {
      const lastScore = lastEntry ? lastEntry.scores[s] : null;
      const lastText = lastScore == null ? '—' : `${lastScore >= 0 ? '+' : ''}${lastScore.toFixed(1)}`;
      return `<tr>
        <td><strong>${state.players[s].name}</strong></td>
        <td>${state.targets[s]}</td>
        <td>${state.tricksWon[s]}</td>
        <td class="${lastScore != null && lastScore < 0 ? 'neg' : 'pos'}">${lastText}</td>
        <td><strong>${state.totals[s].toFixed(1)}</strong></td>
      </tr>`;
    })
    .join('');

  const exWrap = $('ledger-exchanges');
  const exList = $('ledger-exchanges-list');
  if (exWrap && exList) {
    if (state.exchangeLog.length === 0) {
      exWrap.classList.add('hidden');
    } else {
      exWrap.classList.remove('hidden');
      exList.innerHTML = state.exchangeLog
        .slice()
        .reverse()
        .map(
          (entry) =>
            `<div class="ex-log-row"><span>M${entry.match}</span>${entry.credName} took <strong>${entry.taken
              .map(formatCardShort)
              .join(', ')}</strong> from ${entry.debtName} · gave <strong>${entry.given
              .map(formatCardShort)
              .join(', ')}</strong></div>`
        )
        .join('');
    }
  }

  const histEl = $('ledger-history');
  if (histEl) {
    if (state.history.length === 0) {
      histEl.innerHTML = '<p class="muted-note">Complete Match 1 to record ledger history.</p>';
    } else {
      histEl.innerHTML = state.history
        .slice()
        .reverse()
        .map(
          (h) => `<div class="hist-row">
            <span>M${h.match} (${SUIT_SYMBOLS[h.trump]})</span>
            <span>${h.scores.map((sc, i) => `${state.players[i].initial}: ${sc >= 0 ? '+' : ''}${sc.toFixed(1)}`).join(' · ')}</span>
          </div>`
        )
        .join('');
    }
  }

  const wrap = $('sparkline-wrap');
  const svg = $('ledger-sparkline');
  if (wrap && svg && state.history.length >= 2) {
    wrap.classList.remove('hidden');
    const pts = [0];
    let acc = 0;
    for (const h of state.history) {
      acc += h.scores[0];
      pts.push(acc);
    }
    const min = Math.min(...pts, -5);
    const max = Math.max(...pts, 5);
    const range = Math.max(1, max - min);
    const coords = pts
      .map((v, i) => {
        const x = 10 + (i / (pts.length - 1)) * 240;
        const y = 54 - ((v - min) / range) * 44;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    svg.innerHTML = `<polyline fill="none" stroke="#1c724e" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" points="${coords}" />`;
  }
}

/* ==========================================================================
   MATCH LIFECYCLE (DEAL IN GROUPS OF 5 -> TRUMP -> FULL DEAL -> EXCHANGE -> PLAY)
   ========================================================================== */

async function startMatch() {
  state.phase = 'deal';
  state.roundNum = 0;
  state.tricksWon = [0, 0, 0];
  state.trickPlays = [];
  state.playedCardIds = new Set();
  state.trumpSuit = null;
  state.hands = [[], [], []];
  state.handFaceDown = false;
  state.handShuffling = false;
  state.handHighlightIds = new Set();
  state.handReturnMode = null;
  state.humanInteractive = false;

  const roles = getRoles(state.dealer);
  state.trumpMaker = roles.trumpMaker;
  state.thirdPlayer = roles.thirdPlayer;
  state.targets = roles.targets;

  scene3d.setOptions({ trumpSuit: null });
  scene3d.clearTrick();
  updateHUD();
  updateLedgerUI();
  renderHumanHand(false);

  const deck = shuffle(createDeck());
  const deal = buildDealOrder(deck, state.dealer);
  const pause = (ms) => sleep(state.options.reduceMotion ? Math.min(120, ms) : ms);

  // Group 1: First 5 cards to Trump Maker (anticlockwise from dealer)
  setStatus(`Dealing first 5 cards to ${state.players[deal.trumpMaker].name}…`);
  state.hands[deal.trumpMaker] =
    deal.trumpMaker === 0 ? sortHand(deal.firstFiveTrumpMaker, null) : deal.firstFiveTrumpMaker.slice();
  sound.playDeal();
  updateHUD();
  if (deal.trumpMaker === 0) renderHumanHand(true);
  await pause(480);

  // Pause for Trump selection using ONLY those first 5 cards
  state.phase = 'trump';
  updateHUD();
  if (deal.trumpMaker === 0) {
    setStatus('Choose Trump from your first 5 cards', true);
    state.trumpSuit = await promptHumanTrump(state.hands[0]);
  } else {
    setStatus(`${state.players[deal.trumpMaker].name} is choosing trump…`);
    setThinking(deal.trumpMaker, true);
    await pause(820);
    state.trumpSuit = aiChooseTrump(
      deal.firstFiveTrumpMaker,
      state.players[deal.trumpMaker].archetype,
      state.difficulty
    );
    setThinking(deal.trumpMaker, false);
    showBubble(deal.trumpMaker, `${SUIT_SYMBOLS[state.trumpSuit]} ${SUIT_NAMES[state.trumpSuit]}!`);
  }

  sound.playTrumpSet();
  scene3d.setOptions({ trumpSuit: state.trumpSuit });
  showTrumpBanner(state.trumpSuit, state.players[deal.trumpMaker].name);
  updateHUD();
  if (deal.trumpMaker === 0) {
    state.hands[0] = sortHand(state.hands[0], state.sortTrumpFirst ? state.trumpSuit : null);
    renderHumanHand(false);
  }
  await pause(520);

  // Group 2 & 3: Next 5 to thirdPlayer, then 5 to dealer (15 cards distributed)
  state.phase = 'deal';
  setStatus(`Dealing 5 cards to ${state.players[deal.thirdPlayer].name}…`);
  state.hands[deal.thirdPlayer] = deal.firstFiveThird.slice();
  if (deal.thirdPlayer === 0) {
    state.hands[0] = sortHand(state.hands[0], state.sortTrumpFirst ? state.trumpSuit : null);
    renderHumanHand(true);
  }
  sound.playDeal();
  updateHUD();
  await pause(340);

  setStatus(`Dealing 5 cards to ${state.players[deal.dealer].name}…`);
  state.hands[deal.dealer] = deal.firstFiveDealer.slice();
  if (deal.dealer === 0) {
    state.hands[0] = sortHand(state.hands[0], state.sortTrumpFirst ? state.trumpSuit : null);
    renderHumanHand(true);
  }
  sound.playDeal();
  updateHUD();
  await pause(340);

  // Second wave: 5 more cards each in the same anticlockwise order
  const secondWave = [
    [deal.trumpMaker, deal.secondFiveTrumpMaker],
    [deal.thirdPlayer, deal.secondFiveThird],
    [deal.dealer, deal.secondFiveDealer],
  ];
  for (const [seat, cards5] of secondWave) {
    setStatus(`Dealing final 5 cards to ${state.players[seat].name}…`);
    state.hands[seat].push(...cards5);
    if (seat === 0) {
      state.hands[0] = sortHand(state.hands[0], state.sortTrumpFirst ? state.trumpSuit : null);
      renderHumanHand(true);
    }
    sound.playDeal();
    updateHUD();
    await pause(340);
  }

  // Card Exchange Phase (Match 2+ when owed from previous match)
  if (state.pendingExchanges.length > 0) {
    state.phase = 'exchange';
    await runCardExchanges(state.pendingExchanges);
    state.pendingExchanges = [];
    state.handFaceDown = false;
    state.handShuffling = false;
    state.handReturnMode = null;
    state.hands[0] = sortHand(state.hands[0], state.sortTrumpFirst ? state.trumpSuit : null);
    updateHUD();
    renderHumanHand(false);
    await pause(320);
  }

  // Start 10 rounds of trick-taking (Trump Maker leads Round 1)
  state.phase = 'play';
  state.currentLeader = state.trumpMaker;
  await runAllRounds();
}

function promptHumanTrump(firstFive) {
  return new Promise((resolve) => {
    const modal = $('trump-modal');
    const grid = $('trump-suit-grid');
    grid.innerHTML = SUITS.map((suit) => {
      const count = firstFive.filter((c) => c.suit === suit).length;
      const isRed = suit === 'hearts' || suit === 'diamonds';
      return `<button type="button" class="trump-suit-btn ${isRed ? 'red' : ''}" data-suit="${suit}">
        <span class="ts-sym">${SUIT_SYMBOLS[suit]}</span>
        <span class="ts-name">${SUIT_NAMES[suit]}</span>
        <span class="ts-count">${count} in hand</span>
      </button>`;
    }).join('');

    modal.classList.remove('hidden');
    const onClick = (e) => {
      const btn = e.target.closest('[data-suit]');
      if (!btn) return;
      grid.removeEventListener('click', onClick);
      modal.classList.add('hidden');
      resolve(btn.dataset.suit);
    };
    grid.addEventListener('click', onClick);
  });
}

/* ==========================================================================
   ON-TABLE PUBLIC CARD EXCHANGE PHASE (ZERO POP-UPS, ~1s PER STEP)
   ========================================================================== */

function seatPosClass(seat) {
  if (seat === 0) return 'pos-south';
  if (seat === 1) return 'pos-east';
  return 'pos-west';
}

function makeCardCanvasNode(card, faceUp) {
  const src = faceUp ? getCardFaceCanvasCached(card) : getCardBackCanvasCached();
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}

function renderTableRow(cards, posClass, { interactive = false, shuffling = false, revealedIndices = new Set(), onPick = null } = {}) {
  const row = $('ex-row');
  row.className = `ex-table-row ${posClass}${shuffling ? ' shuffling' : ''}`;
  row.innerHTML = '';
  cards.forEach((card, idx) => {
    const isRevealed = revealedIndices.has(idx);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `ex-table-card${interactive && !isRevealed ? ' interactive' : ''}${isRevealed ? ' picked' : ''}`;
    btn.dataset.idx = String(idx);
    btn.disabled = !interactive || isRevealed;
    btn.appendChild(makeCardCanvasNode(card, isRevealed));
    if (interactive && !isRevealed && onPick) {
      btn.onclick = () => onPick(idx);
    }
    row.appendChild(btn);
  });
  row.classList.remove('hidden');
}

function showPublicExchangeReveal(creditor, debtor, takenCards, givenCards, stepLabel) {
  return new Promise((resolve) => {
    const credName = state.players[creditor].name;
    const debtName = state.players[debtor].name;
    const takenText = takenCards.map(formatCardShort).join(', ');
    const givenText = givenCards.map(formatCardShort).join(', ');

    // Record every public swap in the Ledger
    state.exchangeLog.push({
      match: state.matchNum,
      credName,
      debtName,
      taken: takenCards.slice(),
      given: givenCards.slice(),
    });
    updateLedgerUI();

    const reveal = $('ex-reveal');
    reveal.innerHTML = '';

    const pair = document.createElement('div');
    pair.className = 'ex-reveal-pair';

    const buildGroup = (cards, labelHtml) => {
      const grp = document.createElement('div');
      grp.className = 'ex-reveal-group';
      const row = document.createElement('div');
      row.className = 'ex-reveal-cards';
      cards.forEach((c) => {
        const wrap = document.createElement('div');
        wrap.className = 'ex-reveal-card';
        wrap.appendChild(makeCardCanvasNode(c, true));
        row.appendChild(wrap);
      });
      const lbl = document.createElement('div');
      lbl.className = 'ex-reveal-label';
      lbl.innerHTML = labelHtml;
      grp.appendChild(row);
      grp.appendChild(lbl);
      return grp;
    };

    pair.appendChild(buildGroup(takenCards, `${credName} took <strong>${takenText}</strong> from ${debtName}`));
    pair.appendChild(buildGroup(givenCards, `${credName} gave <strong>${givenText}</strong> to ${debtName}`));

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'primary-btn';
    btn.textContent = 'Continue';
    btn.onclick = () => {
      reveal.classList.add('hidden');
      reveal.innerHTML = '';
      resolve();
    };

    reveal.appendChild(pair);
    reveal.appendChild(btn);
    reveal.classList.remove('hidden');
    setStatus(`${stepLabel}: press Continue when ready`, true);
  });
}

async function runCardExchanges(exchanges) {
  const stage = $('table-exchange-stage');
  const rowEl = $('ex-row');
  const actionBar = $('ex-action-bar');
  const stepMs = (ms) => sleep(state.options.reduceMotion ? Math.min(200, ms) : ms);
  const totalSteps = exchanges.length;

  stage.classList.remove('hidden');

  for (let idx = 0; idx < totalSteps; idx++) {
    const { creditor, debtor, count } = exchanges[idx];
    const stepLabel = totalSteps > 1 ? `Exchange ${idx + 1} of ${totalSteps}` : 'Exchange 1 of 1';

    // Always shuffle debtor's hand fresh before each creditor draws
    state.hands[debtor] = shuffle(state.hands[debtor]);

    if (creditor === 0) {
      await runOnTableHumanTakes(debtor, count, stepLabel, stepMs);
    } else if (debtor === 0) {
      await runOnTableAiTakesFromHuman(creditor, count, stepLabel, stepMs);
    } else {
      await runOnTableAiTakesFromAi(creditor, debtor, count, stepLabel, stepMs);
    }

    rowEl.classList.add('hidden');
    rowEl.innerHTML = '';
    actionBar.classList.add('hidden');
    actionBar.innerHTML = '';
  }

  stage.classList.add('hidden');
}

async function runOnTableHumanTakes(debtor, count, stepLabel, stepMs) {
  const debtName = state.players[debtor].name;
  const rowEl = $('ex-row');
  const actionBar = $('ex-action-bar');

  // 1. Debtor's 10 cards leave their fan, shuffle face down in front of you
  state.aiFanHiddenCount[debtor] = 1;
  updateHUD();
  setStatus(`${stepLabel}: ${debtName}'s cards shuffle in front of you…`);
  renderTableRow(state.hands[debtor], 'pos-south', { interactive: false, shuffling: true });
  sound.playDeal();
  await stepMs(950);

  // 2. Tap 1 or 2 face-down cards from the row
  const pickedIndices = new Set();
  await new Promise((resolve) => {
    const updatePickPrompt = () => {
      const rem = count - pickedIndices.size;
      setStatus(
        `${stepLabel}: tap ${rem === 1 ? 'a card' : `${rem} cards`} from ${debtName}`,
        true
      );
      renderTableRow(state.hands[debtor], 'pos-south', {
        interactive: true,
        shuffling: false,
        revealedIndices: pickedIndices,
        onPick: (i) => {
          pickedIndices.add(i);
          sound.playDeal();
          if (pickedIndices.size === count) {
            // 3. Flip picked card(s) face up on the table before joining hand
            renderTableRow(state.hands[debtor], 'pos-south', {
              interactive: false,
              shuffling: false,
              revealedIndices: pickedIndices,
            });
            resolve();
          } else {
            updatePickPrompt();
          }
        },
      });
    };
    updatePickPrompt();
  });

  setStatus(`${stepLabel}: flipping what you took from ${debtName}…`);
  await stepMs(950);

  // Move picked cards to your hand (highlighted) & return rest to debtor's fan
  const drawnCards = [];
  const sortedIdx = Array.from(pickedIndices).sort((a, b) => b - a);
  for (const i of sortedIdx) {
    const [card] = state.hands[debtor].splice(i, 1);
    drawnCards.push(card);
    state.hands[0].push(card);
  }
  rowEl.classList.add('hidden');
  state.aiFanHiddenCount[debtor] = 0;
  state.handHighlightIds = new Set(drawnCards.map((c) => c.id));
  state.hands[0] = sortHand(state.hands[0], state.sortTrumpFirst ? state.trumpSuit : null);
  updateHUD();
  renderHumanHand(false);
  await stepMs(650);

  // 4. Select from your own hand and press "Give to <Name>"
  const selectedIds = new Set();
  const givenCards = await new Promise((resolve) => {
    const updateGiveBar = () => {
      const rem = count - selectedIds.size;
      setStatus(
        rem > 0
          ? `${stepLabel}: select ${rem === 1 ? 'a card' : `${rem} cards`} from your hand to give to ${debtName}`
          : `${stepLabel}: press Give to ${debtName}`,
        true
      );
      actionBar.innerHTML = `<button id="btn-give-card" type="button" class="primary-btn" ${
        rem > 0 ? 'disabled' : ''
      }>Give to ${debtName}</button>`;
      actionBar.classList.remove('hidden');
      $('btn-give-card').onclick = () => {
        const returned = state.hands[0].filter((c) => selectedIds.has(c.id));
        state.hands[0] = state.hands[0].filter((c) => !selectedIds.has(c.id));
        state.hands[debtor].push(...returned);
        state.handReturnMode = null;
        state.handHighlightIds = new Set();
        actionBar.classList.add('hidden');
        sound.playExchange();
        updateHUD();
        renderHumanHand(false);
        resolve(returned);
      };
    };

    state.handReturnMode = { maxSelect: count, selectedIds, onSelectChange: updateGiveBar };
    renderHumanHand(false);
    updateGiveBar();
  });

  // 5. Public face-up reveal in center until Continue
  await showPublicExchangeReveal(0, debtor, drawnCards, givenCards, stepLabel);
}

async function runOnTableAiTakesFromHuman(creditor, count, stepLabel, stepMs) {
  const credName = state.players[creditor].name;
  const rowEl = $('ex-row');
  const posClass = seatPosClass(creditor);

  // 1. Your hand turns face down and shuffles
  setStatus(`${stepLabel}: your cards turn face down and shuffle…`);
  state.handFaceDown = true;
  state.handShuffling = true;
  renderHumanHand(false);
  sound.playDeal();
  await stepMs(950);

  // 2. Your 10 cards move face down in front of the AI
  const humanTableCards = state.hands[0].slice();
  state.hands[0] = [];
  state.handFaceDown = false;
  state.handShuffling = false;
  renderHumanHand(false);
  setStatus(`${stepLabel}: ${credName} is picking ${count === 1 ? 'a card' : `${count} cards`} from your hand…`);
  renderTableRow(humanTableCards, posClass, { interactive: false, shuffling: false });
  await stepMs(950);

  // 3. Watch AI pick 1 (or 2) cards and flip them face up
  const pickedIndices = new Set();
  for (let k = 0; k < count; k++) {
    pickedIndices.add(k);
    sound.playDeal();
    renderTableRow(humanTableCards, posClass, {
      interactive: false,
      shuffling: false,
      revealedIndices: pickedIndices,
    });
    await stepMs(950);
  }

  const drawnCards = humanTableCards.splice(0, count);
  state.hands[creditor].push(...drawnCards);
  state.hands[0] = humanTableCards; // Remaining cards return to your hand
  rowEl.classList.add('hidden');
  state.hands[0] = sortHand(state.hands[0], state.sortTrumpFirst ? state.trumpSuit : null);
  updateHUD();
  renderHumanHand(false);

  // 4. AI chooses return card(s) and gives them to you (highlighted)
  setStatus(`${stepLabel}: ${credName} is choosing ${count === 1 ? 'a card' : `${count} cards`} to give you…`);
  setThinking(creditor, true);
  await stepMs(950);
  setThinking(creditor, false);

  const givenCards = aiChooseReturnCards(
    state.hands[creditor],
    count,
    state.trumpSuit,
    state.players[creditor].archetype,
    state.difficulty
  );
  const giveIds = new Set(givenCards.map((c) => c.id));
  state.hands[creditor] = state.hands[creditor].filter((c) => !giveIds.has(c.id));
  state.hands[0].push(...givenCards);
  state.handHighlightIds = new Set(givenCards.map((c) => c.id));
  state.hands[0] = sortHand(state.hands[0], state.sortTrumpFirst ? state.trumpSuit : null);
  sound.playExchange();
  updateHUD();
  renderHumanHand(false);

  // 5. Public face-up reveal in center until Continue
  await showPublicExchangeReveal(creditor, 0, drawnCards, givenCards, stepLabel);
}

async function runOnTableAiTakesFromAi(creditor, debtor, count, stepLabel, stepMs) {
  const credName = state.players[creditor].name;
  const debtName = state.players[debtor].name;
  const rowEl = $('ex-row');
  const posClass = seatPosClass(creditor);

  // 1. Debtor's 10 cards leave their fan, shuffle face down in front of creditor
  state.aiFanHiddenCount[debtor] = 1;
  updateHUD();
  setStatus(`${stepLabel}: ${debtName}'s cards shuffle in front of ${credName}…`);
  renderTableRow(state.hands[debtor], posClass, { interactive: false, shuffling: true });
  sound.playDeal();
  await stepMs(950);

  // 2. Creditor picks card(s) blind; picked card(s) flip face up (rest stay hidden)
  setStatus(`${stepLabel}: ${credName} picks ${count === 1 ? 'a card' : `${count} cards`} from ${debtName}…`);
  const pickedIndices = new Set();
  for (let k = 0; k < count; k++) {
    pickedIndices.add(k);
    sound.playDeal();
    renderTableRow(state.hands[debtor], posClass, {
      interactive: false,
      shuffling: false,
      revealedIndices: pickedIndices,
    });
    await stepMs(950);
  }

  const drawnCards = state.hands[debtor].splice(0, count);
  state.hands[creditor].push(...drawnCards);
  rowEl.classList.add('hidden');
  state.aiFanHiddenCount[debtor] = 0;
  updateHUD();

  // 3. Creditor chooses return card(s) to give back
  setStatus(`${stepLabel}: ${credName} chooses ${count === 1 ? 'a card' : `${count} cards`} to give to ${debtName}…`);
  setThinking(creditor, true);
  await stepMs(950);
  setThinking(creditor, false);

  const givenCards = aiChooseReturnCards(
    state.hands[creditor],
    count,
    state.trumpSuit,
    state.players[creditor].archetype,
    state.difficulty
  );
  const giveIds = new Set(givenCards.map((c) => c.id));
  state.hands[creditor] = state.hands[creditor].filter((c) => !giveIds.has(c.id));
  state.hands[debtor].push(...givenCards);
  sound.playExchange();
  updateHUD();

  // 4. Public face-up reveal in center until Continue
  await showPublicExchangeReveal(creditor, debtor, drawnCards, givenCards, stepLabel);
}

/* ==========================================================================
   10 TRICK-TAKING ROUNDS
   ========================================================================== */

async function runAllRounds() {
  for (let r = 1; r <= 10; r++) {
    state.roundNum = r;
    state.trickPlays = [];
    if (r === 2) state.handHighlightIds = new Set(); // Clear "RECEIVED" glow after Round 1
    let turn = state.currentLeader;

    for (let step = 0; step < 3; step++) {
      state.currentTurn = turn;
      updateHUD();

      const leadSuit = state.trickPlays.length > 0 ? state.trickPlays[0].card.suit : null;
      let chosenCard;

      if (turn === 0) {
        const legal = getLegalCards(state.hands[0], leadSuit, state.trumpSuit);
        state.legalIds = new Set(legal.map((c) => c.id));
        state.humanInteractive = true;
        renderHumanHand(false);
        let turnMsg = 'Your turn — lead any card';
        if (leadSuit) {
          const hasLead = state.hands[0].some((c) => c.suit === leadSuit);
          const hasTrump = state.trumpSuit && state.hands[0].some((c) => c.suit === state.trumpSuit);
          if (hasLead) turnMsg = `Your turn — follow ${SUIT_NAMES[leadSuit]}`;
          else if (hasTrump) turnMsg = `Your turn — void in ${SUIT_NAMES[leadSuit]}, play ${SUIT_NAMES[state.trumpSuit]} (Trump)`;
          else turnMsg = `Your turn — void in ${SUIT_NAMES[leadSuit]} & Trump, play any card`;
        }
        setStatus(turnMsg, true);
        chosenCard = await waitForHumanPlay();
        state.humanInteractive = false;
        state.legalIds = new Set();
      } else {
        setStatus(`${state.players[turn].name}'s turn`);
        setThinking(turn, true);
        await sleep(state.options.reduceMotion ? 140 : 480 + Math.random() * 240);
        chosenCard = aiChooseCard(
          state.hands[turn],
          {
            seat: turn,
            trumpSuit: state.trumpSuit,
            trickPlays: state.trickPlays,
            targets: state.targets,
            tricksWon: state.tricksWon,
            playedCardIds: state.playedCardIds,
          },
          state.players[turn].archetype,
          state.difficulty
        );
        setThinking(turn, false);
      }

      // Commit play
      state.hands[turn] = state.hands[turn].filter((c) => c.id !== chosenCard.id);
      state.trickPlays.push({ seat: turn, card: chosenCard });
      state.playedCardIds.add(chosenCard.id);

      sound.playCardSnap();
      if (turn === 0) renderHumanHand(false);
      scene3d.playCardToTable(turn, chosenCard);
      updateHUD();

      turn = nextSeat(turn);
    }

    // Highlight winning card on the 3D table, then sweep all 3 cards to the winner
    const winner = resolveTrick(state.trickPlays, state.trumpSuit);
    await sleep(state.options.reduceMotion ? 160 : 320);
    scene3d.highlightTrickWinner(winner);
    state.tricksWon[winner]++;
    state.currentLeader = winner;

    sound.playTrickWin(winner === 0);
    if (winner === 0) flashFloatPlus();
    setStatus(`${state.players[winner].name} wins Round ${r}`);
    updateHUD();

    await sleep(state.options.reduceMotion ? 180 : 640);
    await scene3d.sweepTrickToWinner(winner);
    await sleep(state.options.reduceMotion ? 80 : 220);
  }

  finishMatch();
}

function waitForHumanPlay() {
  return new Promise((resolve) => {
    state.humanTurnResolver = resolve;
  });
}

function submitHumanCard(card) {
  if (!state.humanTurnResolver) return;
  const resolve = state.humanTurnResolver;
  state.humanTurnResolver = null;
  resolve(card);
}

function flashFloatPlus() {
  const el = $('float-plus');
  if (!el) return;
  el.classList.remove('hidden', 'pop');
  void el.offsetWidth;
  el.classList.add('pop');
  setTimeout(() => el.classList.add('hidden'), 900);
}

/* ==========================================================================
   MATCH END & SCORING (TIEBREAK FORMULA) + NEXT-MATCH SWAP PREVIEW
   ========================================================================== */

function finishMatch() {
  state.phase = 'summary';
  state.handHighlightIds = new Set();
  updateHUD();

  const scores = [0, 1, 2].map((s) => calcScore(state.targets[s], state.tricksWon[s]));
  for (let s = 0; s < 3; s++) state.totals[s] += scores[s];

  state.history.push({
    match: state.matchNum,
    trump: state.trumpSuit,
    targets: state.targets.slice(),
    won: state.tricksWon.slice(),
    scores,
  });

  state.pendingExchanges = computeExchanges(state.targets, state.tricksWon);
  sound.playMatchEnd(scores[0] >= 0);
  updateLedgerUI();

  $('summary-title').textContent = `Match ${state.matchNum} Complete`;

  const ranked = [0, 1, 2].sort((a, b) => state.totals[b] - state.totals[a]);
  $('podium').innerHTML = ranked
    .map(
      (s, rank) => `<div class="podium-slot rank-${rank + 1}">
        <span class="podium-medal">${rank === 0 ? '1st' : rank === 1 ? '2nd' : '3rd'}</span>
        <strong>${state.players[s].name}</strong>
        <span>${state.totals[s].toFixed(1)} pts</span>
      </div>`
    )
    .join('');

  $('summary-tbody').innerHTML = [0, 1, 2]
    .map((s) => {
      const sc = scores[s];
      const diff = state.tricksWon[s] - state.targets[s];
      const diffText = diff > 0 ? `+${diff}` : `${diff}`;
      const diffClass = diff > 0 ? 'pos' : diff < 0 ? 'neg' : '';
      return `<tr>
        <td><strong>${state.players[s].name}</strong></td>
        <td>${state.targets[s]}</td>
        <td>${state.tricksWon[s]}</td>
        <td class="${diffClass}">${diffText}</td>
        <td class="${sc < 0 ? 'neg' : 'pos'}">${sc >= 0 ? '+' : ''}${sc.toFixed(1)}</td>
        <td><strong>${state.totals[s].toFixed(1)}</strong></td>
      </tr>`;
    })
    .join('');

  const exPreview = $('summary-exchange-preview');
  if (state.pendingExchanges.length === 0) {
    exPreview.innerHTML = '<strong>Next Game Swaps:</strong> Everyone hit their exact target — no cards owed!';
  } else {
    const lines = state.pendingExchanges
      .map(
        (ex, i) =>
          `${i + 1}. <strong>${state.players[ex.creditor].name}</strong> draws <strong>${ex.count}</strong> blind card${
            ex.count > 1 ? 's' : ''
          } from <strong>${state.players[ex.debtor].name}</strong> and gives ${ex.count} back.`
      )
      .join('<br/>');
    exPreview.innerHTML = `<strong>Next Game Swaps (in order):</strong><br/>${lines}`;
  }

  $('summary-modal').classList.remove('hidden');
}

/* ==========================================================================
   UI CONTROLS, MENU ACTIONS & KEYBOARD SHORTCUTS
   ========================================================================== */

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement
      .requestFullscreen?.()
      .then(() => screen.orientation?.lock?.('landscape').catch(() => {}))
      .catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
}

function bindUI() {
  const curtain = $('enter-curtain');
  const dismissCurtain = () => curtain?.classList.add('done');
  curtain?.addEventListener('click', dismissCurtain);
  setTimeout(dismissCurtain, 480);

  const gate = $('landscape-gate');
  $('btn-enter-landscape')?.addEventListener('click', () => {
    toggleFullscreen();
    gate?.classList.add('dismissed');
  });
  $('btn-dismiss-landscape')?.addEventListener('click', () => gate?.classList.add('dismissed'));

  $('start-diff-cards')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-diff]');
    if (!btn) return;
    state.difficulty = btn.dataset.diff;
    const optDiff = $('opt-difficulty');
    if (optDiff) optDiff.value = state.difficulty;
    $('start-difficulty-modal').classList.add('hidden');
    startMatch();
  });

  $('btn-sort')?.addEventListener('click', () => {
    state.sortTrumpFirst = !state.sortTrumpFirst;
    state.hands[0] = sortHand(state.hands[0], state.sortTrumpFirst ? state.trumpSuit : null);
    renderHumanHand(false);
    setStatus(state.sortTrumpFirst ? 'Hand sorted: Trump first' : 'Hand sorted: Standard suits', state.humanInteractive);
  });

  $('btn-ledger')?.addEventListener('click', () => {
    updateLedgerUI();
    $('ledger-drawer').classList.toggle('hidden');
    $('rules-drawer').classList.add('hidden');
  });
  $('btn-close-ledger')?.addEventListener('click', () => $('ledger-drawer').classList.add('hidden'));

  const toggleSettings = () => $('settings-modal').classList.toggle('hidden');
  $('btn-settings')?.addEventListener('click', toggleSettings);
  $('btn-close-settings')?.addEventListener('click', toggleSettings);
  $('btn-resume')?.addEventListener('click', toggleSettings);

  // Moved into Menu: Camera (Top View), Rules, Fullscreen, Sound
  $('btn-camera')?.addEventListener('click', () => {
    const mode = scene3d.toggleCamera();
    $('cam-label').textContent = mode === 'top' ? 'Table View' : 'Top View';
  });
  $('btn-rules')?.addEventListener('click', () => {
    $('settings-modal').classList.add('hidden');
    $('rules-drawer').classList.remove('hidden');
    $('ledger-drawer').classList.add('hidden');
  });
  $('btn-close-rules')?.addEventListener('click', () => $('rules-drawer').classList.add('hidden'));
  $('btn-fullscreen')?.addEventListener('click', toggleFullscreen);

  $('opt-difficulty')?.addEventListener('change', (e) => {
    state.difficulty = e.target.value;
  });
  $('opt-lineup')?.addEventListener('change', (e) => {
    state.lineupKey = e.target.value;
    pickLineup(state.lineupKey);
  });
  $('opt-sound')?.addEventListener('change', (e) => {
    state.options.sound = e.target.checked;
    sound.enabled = state.options.sound;
  });
  $('opt-fourcolor')?.addEventListener('change', (e) => {
    state.options.fourColor = e.target.checked;
    faceDataUrlCache.clear();
    scene3d.setOptions({ fourColor: state.options.fourColor });
    renderHumanHand(false);
  });
  $('opt-reduce-motion')?.addEventListener('change', (e) => {
    state.options.reduceMotion = e.target.checked;
    scene3d.setOptions({ reduceMotion: state.options.reduceMotion });
  });
  $('opt-mute-chatter')?.addEventListener('change', (e) => {
    state.options.muteChatter = e.target.checked;
  });

  $('btn-next-match')?.addEventListener('click', () => {
    $('summary-modal').classList.add('hidden');
    state.matchNum++;
    state.dealer = nextSeat(state.dealer);
    startMatch();
  });

  window.addEventListener('resize', () => renderHumanHand(false));

  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    const k = e.key.toLowerCase();
    if (k === 'escape') toggleSettings();
    else if (k === 's') $('btn-sort')?.click();
    else if (k === 'l') $('btn-ledger')?.click();
    else if (k === 'r') {
      $('rules-drawer').classList.toggle('hidden');
      $('ledger-drawer').classList.add('hidden');
    } else if (k === 'v') $('btn-camera')?.click();
    else if (k === 'm') {
      state.options.sound = !state.options.sound;
      sound.enabled = state.options.sound;
      $('opt-sound').checked = state.options.sound;
    } else if (k === 'f') toggleFullscreen();
    else if (state.phase === 'play' && state.humanTurnResolver && /^[1-90]$/.test(k)) {
      const idx = k === '0' ? 9 : Number(k) - 1;
      const card = state.hands[0][idx];
      if (card && state.legalIds.has(card.id)) submitHumanCard(card);
    }
  });
}

function init() {
  pickLineup('random');
  scene3d = new RageTableScene($('canvas-root'));
  bindUI();
  updateHUD();
  $('start-difficulty-modal').classList.remove('hidden');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
