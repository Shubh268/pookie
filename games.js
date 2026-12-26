/* ==========================================================================
   POOKIE GAME REGISTRY (Classic script — works directly on file://)
   Adding a new game to the Pookie hub = adding ONE object to POOKIE_GAMES.
   ========================================================================== */

window.POOKIE_GAMES = [
  {
    id: 'tiebreak',
    title: 'TieBreak',
    tagline: 'Call your tricks, spring Dynamic Trump, guard the ledger.',
    description:
      'Four players around a round felt table for 13 rounds of sharp trick-taking. Predict your wins before round one—the first player who runs out of a suit decides Trump on the spot.',
    href: './TieBreak/index.html', // Keep exact relative target
    status: 'playable', // "playable" | "beta" | "coming-soon"
    isNew: true,
    added: '2026-12-18',
    tags: ['cards', 'trick-taking', 'strategy'],
    players: { min: 4, max: 4 },
    humanVsAI: '1 Human vs 3 AI',
    minutes: { min: 8, max: 15 },
    difficulty: 2, // 1 = Easy, 2 = Medium, 3 = Deep
    accent: '#1c724e',
    prop: 'card-fan', // 3D prop factory name used by hero3d.js
    art: `<svg viewBox="0 0 240 150" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="TieBreak felt table and cards">
      <defs>
        <radialGradient id="tb-felt" cx="50%" cy="45%" r="60%">
          <stop offset="0%" stop-color="#1f7a54"/>
          <stop offset="100%" stop-color="#0b3624"/>
        </radialGradient>
      </defs>
      <rect width="240" height="150" rx="12" fill="url(#tb-felt)"/>
      <circle cx="120" cy="76" r="56" fill="none" stroke="#e3be62" stroke-opacity="0.38" stroke-width="2" stroke-dasharray="6 5"/>
      <g transform="translate(84 36) rotate(-12)">
        <rect width="54" height="76" rx="7" fill="#fdfaf3" stroke="#d3c8b4" stroke-width="2"/>
        <text x="10" y="20" font-size="14" font-weight="900" fill="#181c28" font-family="Segoe UI,sans-serif">A♠</text>
        <text x="27" y="52" text-anchor="middle" font-size="28" fill="#181c28">♠</text>
      </g>
      <g transform="translate(114 32) rotate(9)">
        <rect width="54" height="76" rx="7" fill="#fdfaf3" stroke="#e3be62" stroke-width="2.5"/>
        <text x="10" y="20" font-size="14" font-weight="900" fill="#c7283b" font-family="Segoe UI,sans-serif">2♥</text>
        <text x="27" y="52" text-anchor="middle" font-size="28" fill="#c7283b">♥</text>
      </g>
    </svg>`,
    howToPlay: [
      {
        title: 'Call your wins',
        text: 'Inspect your 13 cards and predict how many rounds you will win before the first card hits the felt.',
        art: `<svg viewBox="0 0 180 56" xmlns="http://www.w3.org/2000/svg">
          <circle cx="48" cy="28" r="16" fill="#fdfaf3" stroke="#c49a3a" stroke-width="2" stroke-dasharray="4 3"/>
          <text x="48" y="33" text-anchor="middle" font-size="14" font-weight="900" fill="#1e1712">2</text>
          <circle cx="90" cy="24" r="18" fill="#e3be62" stroke="#24150d" stroke-width="2.5"/>
          <text x="90" y="30" text-anchor="middle" font-size="15" font-weight="900" fill="#24150d">3</text>
          <circle cx="132" cy="28" r="16" fill="#fdfaf3" stroke="#c49a3a" stroke-width="2" stroke-dasharray="4 3"/>
          <text x="132" y="33" text-anchor="middle" font-size="14" font-weight="900" fill="#1e1712">4</text>
        </svg>`,
      },
      {
        title: 'Play tricks (Dynamic Trump)',
        text: 'Follow the led suit if you hold it. Out of that suit? Drop any card to crown the Trump suit—even a 2 of Trump beats an Ace.',
        art: `<svg viewBox="0 0 180 56" xmlns="http://www.w3.org/2000/svg">
          <rect x="34" y="8" width="34" height="42" rx="5" fill="#fdfaf3" opacity="0.75"/>
          <text x="51" y="34" text-anchor="middle" font-size="13" font-weight="900" fill="#181c28">A♠</text>
          <text x="90" y="33" text-anchor="middle" font-size="12" font-weight="800" fill="#e3be62">beats</text>
          <rect x="112" y="5" width="36" height="46" rx="5" fill="#fdfaf3" stroke="#e3be62" stroke-width="2.5"/>
          <text x="130" y="34" text-anchor="middle" font-size="14" font-weight="900" fill="#145a3d">2♣</text>
        </svg>`,
      },
      {
        title: 'Protect your ledger',
        text: 'Meet your call and earn +0.5 for every extra win. Miss by even one trick and your entire prediction turns negative.',
        art: `<svg viewBox="0 0 180 56" xmlns="http://www.w3.org/2000/svg">
          <rect x="20" y="6" width="140" height="44" rx="6" fill="#f6f0e4"/>
          <text x="32" y="24" font-size="11" font-weight="700" fill="#1e1712">Bid 3 · Won 4</text>
          <text x="148" y="24" text-anchor="end" font-size="12" font-weight="900" fill="#13683b">+3.5</text>
          <line x1="28" y1="30" x2="152" y2="30" stroke="#1e1712" stroke-opacity="0.15"/>
          <text x="32" y="44" font-size="11" font-weight="700" fill="#1e1712">Bid 3 · Won 2</text>
          <text x="148" y="44" text-anchor="end" font-size="12" font-weight="900" fill="#c7283b">-3.0</text>
        </svg>`,
      },
    ],
  },
  {
    id: 'bluff',
    title: 'Bluff',
    tagline: 'Play it straight or lie with a poker face—just don’t get caught.',
    description:
      'Classic 3-to-8 player shedding card game with 1 to 6 decks and 7 distinct AI personalities (K A L K I, Rhea, Orion, Nova, Kai, Luna, Vex). Lay cards face-down, declare a rank, or call Bluff to flip the pile.',
    href: './Bluff/index.html',
    status: 'playable',
    isNew: true,
    added: '2026-12-18',
    tags: ['cards', 'bluffing', 'party', 'strategy'],
    players: { min: 3, max: 8 },
    humanVsAI: '1 Human vs 2–7 AI',
    minutes: { min: 6, max: 15 },
    difficulty: 2,
    accent: '#8a2538',
    prop: 'card-fan',
    art: `<svg viewBox="0 0 240 150" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Bluff felt table and face-down cards">
      <defs>
        <radialGradient id="bl-felt" cx="50%" cy="45%" r="60%">
          <stop offset="0%" stop-color="#1f7a54"/>
          <stop offset="100%" stop-color="#0b3624"/>
        </radialGradient>
      </defs>
      <rect width="240" height="150" rx="12" fill="url(#bl-felt)"/>
      <circle cx="120" cy="76" r="56" fill="none" stroke="#e3be62" stroke-opacity="0.38" stroke-width="2" stroke-dasharray="6 5"/>
      <g transform="translate(76 36) rotate(-14)">
        <rect width="54" height="76" rx="7" fill="#4a1120" stroke="#e3be62" stroke-width="2.5"/>
        <text x="27" y="44" text-anchor="middle" font-size="18" font-weight="900" fill="#e3be62" font-family="Segoe UI,sans-serif">BL</text>
      </g>
      <g transform="translate(116 32) rotate(11)">
        <rect width="54" height="76" rx="7" fill="#fdfaf3" stroke="#e3be62" stroke-width="2.5"/>
        <text x="10" y="20" font-size="14" font-weight="900" fill="#c7283b" font-family="Segoe UI,sans-serif">K♥</text>
        <text x="27" y="52" text-anchor="middle" font-size="28" fill="#c7283b">♥</text>
      </g>
    </svg>`,
    howToPlay: [
      {
        title: 'Declare & lay face-down',
        text: 'Start a round by dropping 1–4 cards face-down and claiming any rank. Follow with the same rank—honestly or by bluffing—or Pass.',
      },
      {
        title: 'Call "Bluff!"',
        text: 'Challenge any play to flip it face-up. A caught bluffer takes the whole center pile; a false call gives the pile to the challenger.',
      },
      {
        title: '3–8 players, 1–6 decks',
        text: 'Scale from a quick 3-player single-deck duel up to an 8-player 6-deck showdown with difficulty synced from TieBreak.',
      },
    ],
  },
  {
    id: 'apex-airborne',
    title: 'Apex Airborne',
    tagline: 'Big stunts, 3-level nitro, and a 10-world roguelike gauntlet.',
    description:
      'Asphalt 8-inspired 3D arcade racing roguelike with 15 procedural cars, 10 themed worlds (including low-gravity Moon Rim), 9 AI rivals (the 7 Bluff rivals + Zara & Nyx), whole-turn barrel rolls, knockdowns, and Pit Stop perk drafts.',
    href: './ApexAirborne/index.html',
    status: 'playable',
    isNew: true,
    added: '2026-12-19',
    tags: ['racing', 'roguelike', 'arcade', '3d'],
    players: { min: 1, max: 10 },
    humanVsAI: '1 Human vs 0–9 AI',
    minutes: { min: 8, max: 20 },
    difficulty: 2,
    accent: '#0284c7',
    prop: 'game-box',
    art: `<svg viewBox="0 0 240 150" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Apex Airborne neon racing track and nitro car">
      <defs>
        <linearGradient id="aa-sky" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#050816"/>
          <stop offset="55%" stop-color="#1e1b4b"/>
          <stop offset="100%" stop-color="#0f172a"/>
        </linearGradient>
      </defs>
      <rect width="240" height="150" rx="12" fill="url(#aa-sky)"/>
      <circle cx="120" cy="56" r="28" fill="#f43f5e" opacity="0.85"/>
      <rect x="88" y="54" width="64" height="3" fill="#1e1b4b"/>
      <rect x="88" y="62" width="64" height="4" fill="#1e1b4b"/>
      <polygon points="84,82 156,82 224,150 16,150" fill="#111622"/>
      <line x1="84" y1="82" x2="16" y2="150" stroke="#00f5ff" stroke-width="3"/>
      <line x1="156" y1="82" x2="224" y2="150" stroke="#f43f5e" stroke-width="3"/>
      <line x1="120" y1="84" x2="120" y2="148" stroke="#facc15" stroke-width="2" stroke-dasharray="8 7"/>
      <g transform="translate(94 94)">
        <polygon points="8,14 44,14 52,26 0,26" fill="#00f5ff"/>
        <rect x="14" y="6" width="24" height="10" rx="3" fill="#090d16"/>
        <rect x="6" y="21" width="40" height="3" fill="#ff1e42"/>
        <polygon points="14,26 20,26 17,40" fill="#facc15"/>
        <polygon points="32,26 38,26 35,40" fill="#facc15"/>
      </g>
    </svg>`,
    howToPlay: [
      {
        title: 'Chase ramps & stunts',
        text: 'Hit curved ramps for whole-turn barrel rolls, drift into flat-spin ramps, and stick clean landings for speed bursts and Nitro.',
      },
      {
        title: '3-Level & Perfect Nitro',
        text: 'Tap Space/N to step through Nitro Lv 1–3, or tap inside the sweeping gold zone for a supercharged Perfect Nitro surge.',
      },
      {
        title: 'Survive the Pit Stop gauntlet',
        text: 'Protect your chassis Integrity across 5 or 10 shuffled worlds, spend Scrap on repairs, and draft 1 of 3 perk cards after every race.',
      },
    ],
  },
  {
    id: 'rage',
    title: 'Rage',
    tagline: '30 cards, 5-3-2 targets, and next-match card steals.',
    description:
      'Three-player 3-2-5 trick-taking card game with a 30-card deck (8–A plus 7♠ & 7♦). Call Trump from your first 5 cards, chase your fixed target, and raid the hands of anyone who falls short next match.',
    href: './Rage/index.html',
    status: 'playable',
    isNew: true,
    added: '2026-12-23',
    tags: ['cards', 'trick-taking', '3-player', 'strategy'],
    players: { min: 3, max: 3 },
    humanVsAI: '1 Human vs 2 AI',
    minutes: { min: 6, max: 12 },
    difficulty: 2,
    accent: '#9c2b23',
    prop: 'card-fan',
    art: `<svg viewBox="0 0 240 150" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Rage 3-player crimson card back and 7 of spades">
      <defs>
        <radialGradient id="rg-felt" cx="50%" cy="45%" r="60%">
          <stop offset="0%" stop-color="#1f7a54"/>
          <stop offset="100%" stop-color="#0b3624"/>
        </radialGradient>
      </defs>
      <rect width="240" height="150" rx="12" fill="url(#rg-felt)"/>
      <circle cx="120" cy="76" r="56" fill="none" stroke="#e3be62" stroke-opacity="0.38" stroke-width="2" stroke-dasharray="6 5"/>
      <g transform="translate(74 36) rotate(-14)">
        <rect width="54" height="76" rx="7" fill="#4c0d14" stroke="#e3be62" stroke-width="2.5"/>
        <text x="27" y="45" text-anchor="middle" font-size="18" font-weight="900" fill="#e3be62" font-family="Segoe UI,sans-serif">RG</text>
      </g>
      <g transform="translate(114 30) rotate(10)">
        <rect width="54" height="76" rx="7" fill="#fdfaf3" stroke="#e3be62" stroke-width="2.5"/>
        <text x="10" y="20" font-size="14" font-weight="900" fill="#181c28" font-family="Segoe UI,sans-serif">7♠</text>
        <text x="27" y="52" text-anchor="middle" font-size="28" fill="#181c28">♠</text>
      </g>
    </svg>`,
    howToPlay: [
      {
        title: 'Call Trump on 5 cards',
        text: '30 cards (8–A of all suits plus 7♠ & 7♦). Anticlockwise from the dealer, the first player inspects their first 5 cards to pick Trump before the rest are dealt.',
      },
      {
        title: 'Hit your 5 · 3 · 2 target',
        text: 'Trump Maker targets 5 rounds, Dealer targets 3, and the third seat targets 2 across 10 tricks.',
      },
      {
        title: 'Raid hands next match',
        text: 'Whoever wins extra rounds steals that many random cards from short players next match and hands back cards of their choice. Same scoring ledger as TieBreak.',
      },
    ],
  },
  {
    id: 'the-longest-night',
    title: 'The Longest Night',
    tagline: 'One boss, one winter arena—he learns every habit you repeat.',
    description:
      'Forty days of night and one name left on the list. Face Saint Nicholas in a 3D WebGL 2 boss duel where every habit you repeat goes on his list—adapt, parry, and break his pattern to survive.',
    href: './TheLongestNight/index.html',
    status: 'playable',
    isNew: true,
    added: '2026-12-26',
    tags: ['action', 'boss-fight', '3d', 'souls-like'],
    players: { min: 1, max: 1, label: '1 player' },
    humanVsAI: '1 Human vs Boss AI',
    minutes: { min: 10, max: 25 },
    difficulty: 3,
    accent: '#b3202a',
    prop: 'game-box',
    art: `<svg viewBox="0 0 240 150" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="The Longest Night winter arena and sword">
      <defs>
        <radialGradient id="tln-sky" cx="50%" cy="22%" r="75%">
          <stop offset="0%" stop-color="#1b2c4a"/>
          <stop offset="58%" stop-color="#080c16"/>
          <stop offset="100%" stop-color="#04060a"/>
        </radialGradient>
      </defs>
      <rect width="240" height="150" rx="12" fill="url(#tln-sky)"/>
      <circle cx="120" cy="48" r="24" fill="#ffd98a" opacity="0.18"/>
      <circle cx="120" cy="48" r="15" fill="#e8e2d2" opacity="0.88"/>
      <rect x="116" y="34" width="8" height="72" rx="2" fill="#d5dfec"/>
      <rect x="98" y="88" width="44" height="7" rx="3" fill="#e3be62"/>
      <rect x="117" y="95" width="6" height="18" rx="2" fill="#b3202a"/>
      <circle cx="120" cy="116" r="5" fill="#e3be62"/>
      <ellipse cx="120" cy="126" rx="58" ry="10" fill="#d8e4f2" opacity="0.22"/>
    </svg>`,
    howToPlay: [
      {
        title: 'Read the Saint, break your habits',
        text: 'Every pattern you repeat gets written on his list and punished. Mix up light swings, charged heavies, rolls, and timed guards to cross habits off.',
      },
      {
        title: 'Controls (Keyboard & Controller)',
        text: 'WASD + Mouse to move and look, Left Click to swing, F for heavy, Right Click to guard/parry, Space to roll, Q to lock on, R to drink. Full controller support included.',
      },
      {
        title: 'Practice mode built in',
        text: 'Select Practice from the menu to learn every boss move name, counter, and timing window without dying.',
      },
    ],
  },

  /* ========================================================================
     SAMPLE COMING-SOON ENTRIES (Safe to delete anytime to test 1-game mode!)
     ======================================================================== */
  {
    id: 'sample-dice-parlour',
    title: 'Dice Parlour',
    tagline: 'Push your luck in a brass tray—sample teaser.',
    description:
      'Sample coming-soon entry. Roll five ivory dice in a leather cup, bank your combos, or risk one more throw before the table turns.',
    href: '',
    status: 'coming-soon',
    isNew: false,
    added: '2026-12-20',
    tags: ['dice', 'push-your-luck', 'quick'],
    players: { min: 1, max: 4 },
    humanVsAI: '1–4 Players or AI',
    minutes: { min: 4, max: 8 },
    difficulty: 1,
    accent: '#b86b2b',
    prop: 'dice-cup',
    art: `<svg viewBox="0 0 240 150" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Dice Parlour preview">
      <rect width="240" height="150" rx="12" fill="#2c1b13"/>
      <rect x="74" y="46" width="42" height="42" rx="8" fill="#fdfaf3" stroke="#e3be62" stroke-width="2"/>
      <circle cx="88" cy="60" r="3.5" fill="#1e1712"/><circle cx="102" cy="74" r="3.5" fill="#1e1712"/><circle cx="95" cy="67" r="3.5" fill="#c7283b"/>
      <rect x="124" y="60" width="42" height="42" rx="8" fill="#fdfaf3" stroke="#e3be62" stroke-width="2" transform="rotate(10 145 81)"/>
      <circle cx="145" cy="81" r="4" fill="#c7283b"/>
    </svg>`,
    howToPlay: [
      { title: 'Roll & lock', text: 'Keep scoring dice after each throw and decide whether to stop.' },
      { title: 'Beat the house', text: 'First player to 100 points takes the brass bell.' },
    ],
  },
  {
    id: 'sample-brass-dominoes',
    title: 'Brass Dominoes',
    tagline: 'Click heavy walnut-and-ivory tiles across the felt.',
    description:
      'Sample coming-soon entry. Match pip chains, block opponents at the ends, and empty your rack before anyone notices your plan.',
    href: '',
    status: 'coming-soon',
    isNew: false,
    added: '2026-12-22',
    tags: ['tiles', 'classic', 'strategy'],
    players: { min: 2, max: 4 },
    humanVsAI: '1 Human vs AI',
    minutes: { min: 6, max: 12 },
    difficulty: 2,
    accent: '#2f5d8a',
    prop: 'domino-set',
    art: `<svg viewBox="0 0 240 150" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Brass Dominoes preview">
      <rect width="240" height="150" rx="12" fill="#182b5c"/>
      <rect x="66" y="54" width="108" height="44" rx="8" fill="#fdfaf3" stroke="#e3be62" stroke-width="2"/>
      <line x1="120" y1="58" x2="120" y2="94" stroke="#c49a3a" stroke-width="2"/>
      <circle cx="84" cy="68" r="4" fill="#1e1712"/><circle cx="102" cy="84" r="4" fill="#1e1712"/>
      <circle cx="138" cy="68" r="4" fill="#1e1712"/><circle cx="156" cy="68" r="4" fill="#1e1712"/><circle cx="147" cy="84" r="4" fill="#1e1712"/>
    </svg>`,
    howToPlay: [
      { title: 'Match the ends', text: 'Connect matching pip counts to either open side of the chain.' },
    ],
  },
  {
    id: 'sample-tile-shift',
    title: 'Café Checkers',
    tagline: 'Quick wooden-piece duels between classes.',
    description:
      'Sample coming-soon entry. A brisk 3D tabletop board where double-jumps earn you the brass crown and bragging rights.',
    href: '',
    status: 'coming-soon',
    isNew: false,
    added: '2026-12-24',
    tags: ['board', 'classic', '2-player'],
    players: { min: 2, max: 2 },
    humanVsAI: '1 vs 1 AI',
    minutes: { min: 5, max: 10 },
    difficulty: 1,
    accent: '#8a3444',
    prop: 'game-box',
    art: `<svg viewBox="0 0 240 150" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Café Checkers preview">
      <rect width="240" height="150" rx="12" fill="#3b2416"/>
      <circle cx="96" cy="76" r="22" fill="#c7283b" stroke="#e3be62" stroke-width="3"/>
      <circle cx="144" cy="76" r="22" fill="#fdfaf3" stroke="#c49a3a" stroke-width="3"/>
    </svg>`,
    howToPlay: [
      { title: 'Diagonal leaps', text: 'Jump opponent pieces to capture them and crown your kings.' },
    ],
  },
];
