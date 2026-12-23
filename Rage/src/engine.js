/* ==========================================================================
   RAGE (3-2-5) — PURE RULES ENGINE & HAND-ISOLATED AI
   3 players (anticlockwise: 0 South -> 1 East -> 2 West -> 0), 30-card deck.
   ========================================================================== */

export const SUITS = ['spades', 'hearts', 'clubs', 'diamonds'];
export const SUIT_SYMBOLS = { spades: '♠', hearts: '♥', clubs: '♣', diamonds: '♦' };
export const SUIT_NAMES = { spades: 'Spades', hearts: 'Hearts', clubs: 'Clubs', diamonds: 'Diamonds' };

export const RANKS_ALL = [8, 9, 10, 11, 12, 13, 14];
export const RANK_LABELS = { 7: '7', 8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };

export const AI_CAPABILITY = { easy: 0.4, medium: 0.6, hard: 1.0 };

export const CHARACTER_POOL = [
  { id: 'mastermind', name: 'K A L K I', initial: 'K', color: '#dc2626', archetype: 'mastermind' },
  { id: 'nova', name: 'Nova', initial: 'N', color: '#3b82f6', archetype: 'strategist' },
  { id: 'kai', name: 'Kai', initial: 'K', color: '#ec4899', archetype: 'gambler' },
  { id: 'luna', name: 'Luna', initial: 'L', color: '#eab308', archetype: 'safe' },
  { id: 'vex', name: 'Vex', initial: 'V', color: '#a855f7', archetype: 'manipulator' },
];

export const LINEUP_PRESETS = {
  boss: ['mastermind', 'nova'],
  kalki_vex: ['mastermind', 'vex'],
  kalki_kai: ['mastermind', 'kai'],
  classic: ['nova', 'luna'],
  chaos: ['kai', 'vex'],
  tacticians: ['nova', 'vex'],
};

export function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (const rank of RANKS_ALL) {
      deck.push({ id: `${suit}_${rank}`, suit, rank });
    }
  }
  // Exact 30-card Rage deck: 8-A of all 4 suits + 7 of Spades and 7 of Diamonds
  deck.push({ id: 'spades_7', suit: 'spades', rank: 7 });
  deck.push({ id: 'diamonds_7', suit: 'diamonds', rank: 7 });
  return deck;
}

export function shuffle(arr, rng = Math.random) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function sortHand(hand, trumpSuit = null) {
  const suitOrder = { spades: 0, hearts: 1, clubs: 2, diamonds: 3 };
  return hand.slice().sort((a, b) => {
    if (trumpSuit) {
      const aT = a.suit === trumpSuit ? 0 : 1;
      const bT = b.suit === trumpSuit ? 0 : 1;
      if (aT !== bT) return aT - bT;
    }
    if (suitOrder[a.suit] !== suitOrder[b.suit]) return suitOrder[a.suit] - suitOrder[b.suit];
    return b.rank - a.rank;
  });
}

// Anticlockwise seating: 0 (South/You) -> 1 (East/Right) -> 2 (West/Left) -> 0
export function nextSeat(seat) {
  return (seat + 1) % 3;
}

export function getRoles(dealer) {
  const trumpMaker = nextSeat(dealer);
  const thirdPlayer = nextSeat(trumpMaker);
  const targets = [0, 0, 0];
  targets[trumpMaker] = 5;
  targets[dealer] = 3;
  targets[thirdPlayer] = 2;
  return { dealer, trumpMaker, thirdPlayer, targets };
}

/**
 * Deals the 30-card deck in the exact Rage sequence:
 * Wave 1: 5 to trumpMaker (inspects these 5 ONLY to pick trump), 5 to thirdPlayer, 5 to dealer.
 * Wave 2: 5 to trumpMaker, 5 to thirdPlayer, 5 to dealer.
 */
export function buildDealOrder(deck, dealer) {
  const { trumpMaker, thirdPlayer } = getRoles(dealer);
  return {
    firstFiveTrumpMaker: deck.slice(0, 5),
    firstFiveThird: deck.slice(5, 10),
    firstFiveDealer: deck.slice(10, 15),
    secondFiveTrumpMaker: deck.slice(15, 20),
    secondFiveThird: deck.slice(20, 25),
    secondFiveDealer: deck.slice(25, 30),
    trumpMaker,
    thirdPlayer,
    dealer,
  };
}

export function getLegalCards(hand, leadSuit, trumpSuit = null) {
  if (!leadSuit) return hand.slice();
  const matching = hand.filter((c) => c.suit === leadSuit);
  if (matching.length > 0) return matching;
  if (trumpSuit) {
    const trumps = hand.filter((c) => c.suit === trumpSuit);
    if (trumps.length > 0) return trumps;
  }
  return hand.slice();
}

export function cardBeats(candidate, currentBest, leadSuit, trumpSuit) {
  const cTrump = trumpSuit && candidate.suit === trumpSuit;
  const bTrump = trumpSuit && currentBest.suit === trumpSuit;
  if (cTrump && !bTrump) return true;
  if (!cTrump && bTrump) return false;
  if (cTrump && bTrump) return candidate.rank > currentBest.rank;
  if (candidate.suit === leadSuit && currentBest.suit !== leadSuit) return true;
  if (candidate.suit !== leadSuit) return false;
  return candidate.rank > currentBest.rank;
}

export function resolveTrick(plays, trumpSuit) {
  if (!plays.length) return -1;
  const leadSuit = plays[0].card.suit;
  let best = plays[0];
  for (let i = 1; i < plays.length; i++) {
    if (cardBeats(plays[i].card, best.card, leadSuit, trumpSuit)) {
      best = plays[i];
    }
  }
  return best.seat;
}

// Same scoring formula as TieBreak
export function calcScore(target, won) {
  return won >= target ? target + (won - target) * 0.5 : -target;
}

/**
 * Computes next-match card exchanges based on (won - target).
 * When 2 creditors draw from 1 debtor, the creditor closest to the debtor's right
 * (anticlockwise: (debtor + 1) % 3) goes first, then debtor's hand is shuffled before
 * the second creditor ((debtor + 2) % 3) draws.
 */
export function computeExchanges(targets, won) {
  const deltas = [0, 1, 2].map((s) => won[s] - targets[s]);
  const creditors = [0, 1, 2].filter((s) => deltas[s] > 0);
  const debtors = [0, 1, 2].filter((s) => deltas[s] < 0);
  const queue = [];

  if (creditors.length === 0 || debtors.length === 0) return queue;

  if (debtors.length === 1 && creditors.length === 2) {
    const debtor = debtors[0];
    const firstCred = nextSeat(debtor);
    const secondCred = nextSeat(firstCred);
    for (const cred of [firstCred, secondCred]) {
      if (deltas[cred] > 0) {
        queue.push({ creditor: cred, debtor, count: deltas[cred] });
      }
    }
  } else if (creditors.length === 1 && debtors.length === 2) {
    const creditor = creditors[0];
    const firstDebt = nextSeat(creditor);
    const secondDebt = nextSeat(firstDebt);
    for (const debt of [firstDebt, secondDebt]) {
      if (deltas[debt] < 0) {
        queue.push({ creditor, debtor: debt, count: -deltas[debt] });
      }
    }
  } else {
    // 1 creditor, 1 debtor
    queue.push({ creditor: creditors[0], debtor: debtors[0], count: deltas[creditors[0]] });
  }
  return queue;
}

/* ==========================================================================
   HAND-ISOLATED AI DECISIONS
   Only inspects ownHand + public table state; never reads opponents' hands.
   ========================================================================== */

const ARCHETYPE_BIAS = {
  mastermind: { trumpWeight: 1.15, aggression: 1.05, voidBonus: 1.25 },
  strategist: { trumpWeight: 1.05, aggression: 0.95, voidBonus: 1.1 },
  gambler: { trumpWeight: 0.9, aggression: 1.25, voidBonus: 0.85 },
  safe: { trumpWeight: 1.0, aggression: 0.8, voidBonus: 1.0 },
  manipulator: { trumpWeight: 1.1, aggression: 1.1, voidBonus: 1.2 },
};

export function aiChooseTrump(firstFive, archetype = 'strategist', difficulty = 'medium') {
  const cap = AI_CAPABILITY[difficulty] ?? 0.6;
  const bias = ARCHETYPE_BIAS[archetype] || ARCHETYPE_BIAS.strategist;
  const scores = {};

  for (const suit of SUITS) {
    const cards = firstFive.filter((c) => c.suit === suit);
    let score = cards.length * 2.4;
    for (const c of cards) {
      if (c.rank === 14) score += 3.1;
      else if (c.rank === 13) score += 2.2;
      else if (c.rank === 12) score += 1.4;
      else if (c.rank === 11) score += 0.9;
      else score += (c.rank - 6) * 0.12;
    }
    // Bonus for having Ace + King together
    if (cards.some((c) => c.rank === 14) && cards.some((c) => c.rank === 13)) {
      score += 1.5 * bias.trumpWeight;
    }
    // Slight noise at lower difficulties
    const noise = (1 - cap) * (Math.random() - 0.5) * 4.5;
    scores[suit] = score + noise;
  }

  let bestSuit = SUITS[0];
  for (const suit of SUITS) {
    if (scores[suit] > scores[bestSuit]) bestSuit = suit;
  }
  return bestSuit;
}

/**
 * Creditor AI picks `count` weakest cards from its hand (after receiving random drawn cards)
 * to return to the debtor. Keeps trumps and high honors; dumps low non-trumps.
 */
export function aiChooseReturnCards(hand, count, trumpSuit, archetype = 'strategist', difficulty = 'medium') {
  const cap = AI_CAPABILITY[difficulty] ?? 0.6;
  const bias = ARCHETYPE_BIAS[archetype] || ARCHETYPE_BIAS.strategist;

  const suitCounts = { spades: 0, hearts: 0, clubs: 0, diamonds: 0 };
  for (const c of hand) suitCounts[c.suit]++;

  const scored = hand.map((card) => {
    let keepVal = card.rank;
    if (card.suit === trumpSuit) {
      keepVal += 14;
    } else {
      if (card.rank === 14) keepVal += 9;
      else if (card.rank === 13 && suitCounts[card.suit] >= 2) keepVal += 5;
      else if (card.rank === 12 && suitCounts[card.suit] >= 3) keepVal += 2.5;
      // On higher difficulty, prefer creating a void in a weak singleton non-trump
      if (suitCounts[card.suit] === 1 && card.rank <= 11) {
        keepVal -= 2.2 * cap * bias.voidBonus;
      }
    }
    keepVal += (1 - cap) * (Math.random() - 0.5) * 6.0;
    return { card, keepVal };
  });

  scored.sort((a, b) => a.keepVal - b.keepVal);
  return scored.slice(0, count).map((s) => s.card);
}

/**
 * Hand-isolated trick play AI.
 * publicState: { seat, trumpSuit, trickPlays, targets, tricksWon, playedCardIds, knownVoids }
 */
export function aiChooseCard(ownHand, publicState, archetype = 'strategist', difficulty = 'medium') {
  const { seat, trumpSuit, trickPlays, targets, tricksWon, playedCardIds } = publicState;
  const leadSuit = trickPlays.length > 0 ? trickPlays[0].card.suit : null;
  const legal = getLegalCards(ownHand, leadSuit, trumpSuit);
  if (legal.length === 1) return legal[0];

  const cap = AI_CAPABILITY[difficulty] ?? 0.6;
  const bias = ARCHETYPE_BIAS[archetype] || ARCHETYPE_BIAS.strategist;
  const need = targets[seat] - tricksWon[seat];

  // Track highest unplayed card per suit (using only public playedCardIds + ownHand)
  const isHighestRemaining = (card) => {
    for (let r = 14; r > card.rank; r--) {
      const id = `${card.suit}_${r}`;
      if (!playedCardIds.has(id) && !ownHand.some((c) => c.id === id)) {
        return false;
      }
    }
    return true;
  };

  // Evaluate each legal card
  let bestCard = legal[0];
  let bestScore = -Infinity;

  for (const card of legal) {
    let score = 0;
    const isTrump = card.suit === trumpSuit;
    const boss = isHighestRemaining(card);

    if (trickPlays.length === 0) {
      // Leading the trick
      if (boss && !isTrump) {
        score += 12 * bias.aggression;
      } else if (boss && isTrump) {
        // Pull enemy trumps when we have boss trump and need tricks
        score += (need > 0 ? 10.5 : 6.0) * bias.trumpWeight;
      } else if (isTrump) {
        score += ownHand.filter((c) => c.suit === trumpSuit).length >= 4 ? 3.5 : -4.0;
      } else {
        // Lead low from weak suit or try to establish high honors
        score += (15 - card.rank) * 0.45;
        if (card.rank === 13 && !boss) score -= 3.5; // don't walk King into unplayed Ace
      }
    } else {
      // Following or cutting
      const currentWinnerSeat = resolveTrick(trickPlays, trumpSuit);
      const currentBest = trickPlays.find((p) => p.seat === currentWinnerSeat).card;
      const canWin = cardBeats(card, currentBest, leadSuit, trumpSuit);
      const isLastToAct = trickPlays.length === 2;

      if (canWin) {
        if (isLastToAct) {
          // Win as cheaply as possible!
          score += 15 + (15 - card.rank) * 0.6 - (isTrump && leadSuit !== trumpSuit ? 2.5 : 0);
        } else {
          // 2nd to act: win strong if boss or trump, else cautious
          score += boss ? 13.5 : 8.5 + (card.rank - 8) * 0.3;
          if (isTrump && leadSuit !== trumpSuit) score += 2.0 - (card.rank - 7) * 0.4;
        }
        // Extra bonus if we still need target tricks
        if (need > 0) score += 3.5;
        else score += 1.2 * bias.aggression; // extra tricks = +0.5 score & next-match card steals!
      } else {
        // Cannot beat current best — dump lowest non-trump
        score += (15 - card.rank) * 1.1;
        if (isTrump) score -= 9.0;
        if (card.rank === 14) score -= 8.0;
      }
    }

    // Difficulty noise
    score += (1 - cap) * (Math.random() - 0.5) * 10.5;
    if (score > bestScore) {
      bestScore = score;
      bestCard = card;
    }
  }

  return bestCard;
}

export function formatCardShort(card) {
  return `${RANK_LABELS[card.rank]}${SUIT_SYMBOLS[card.suit]}`;
}
