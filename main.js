/* ==========================================================================
   POOKIE HUB — UNIVERSAL CONTROLLER (Classic script, zero dependencies)
   Namespace: window.Pookie
   Works directly via file:// double-click (no ES modules, no fetch).
   ========================================================================== */
(function () {
  'use strict';

  /* ========================================================================
     EDITABLE BRAND COPY (Tweak all hub copy in one place)
     ======================================================================== */
  var BRAND_COPY = {
    tagline: 'A cozy offline café of 3D table games.',
    heroKicker: 'Open Offline · Zero Wi-Fi Needed',
    heroTitle: 'Pull up a chair. Pick a table.',
    heroSub:
      'Every box on the shelf runs right here in your browser—no accounts, no timers, just felt, brass, and good company.',
    surpriseSingle: [
      'Only one table is open tonight—TieBreak it is! Pull up a chair.',
      'The wheel spun dramatically... and landed right back on TieBreak.',
    ],
    surpriseNone: 'Every table is still being set—check back once a game is playable!',
    bellLines: [
      'Ding! Fresh felt on Table 1.',
      'Ding! Coffee is imaginary, the games are real.',
      'Ding! Pick any box from the shelf below.',
      'Ding! Tip: press / to search the shelf fast.',
    ],
    houseRules: [
      'House Rule #1: No leaning over the felt when someone is thinking.',
      'House Rule #2: Every game on the shelf works 100% offline.',
      'House Rule #3: Winner clears the invisible coffee cups.',
      'House Rule #4: Adding a new game only takes one object in games.js.',
    ],
  };

  var PAWN_COLORS = [
    { id: 'green', label: 'Emerald', hex: '#1c724e' },
    { id: 'blue', label: 'Cobalt', hex: '#2864b8' },
    { id: 'gold', label: 'Marigold', hex: '#c78c18' },
    { id: 'pink', label: 'Berry', hex: '#c84276' },
    { id: 'plum', label: 'Plum', hex: '#7143a3' },
    { id: 'copper', label: 'Copper', hex: '#b8562b' },
  ];

  var PAGE_BATCH = 24;

  /* ========================================================================
     SAFE STORAGE HELPERS (pookie:* prefix, wrapped in try/catch for file://)
     ======================================================================== */
  function lsGet(key, fallback) {
    try {
      var val = window.localStorage.getItem(key);
      return val === null ? fallback : val;
    } catch (_) {
      return fallback;
    }
  }

  function lsSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (_) {
      /* ignore private-mode or file:// storage restriction */
    }
  }

  function lsGetJSON(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function lsSetJSON(key, obj) {
    try {
      window.localStorage.setItem(key, JSON.stringify(obj));
    } catch (_) {
      /* ignore */
    }
  }

  function ssGet(key) {
    try {
      return window.sessionStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function ssSet(key, val) {
    try {
      window.sessionStorage.setItem(key, val);
    } catch (_) {
      /* ignore */
    }
  }

  function ssRemove(key) {
    try {
      window.sessionStorage.removeItem(key);
    } catch (_) {
      /* ignore */
    }
  }

  /* ========================================================================
     PROCEDURAL CAFÉ SOUND (Web Audio API — Off by default)
     ======================================================================== */
  var audioCtx = null;

  function isSoundOn() {
    return state.sound === 'on';
  }

  function ensureAudio() {
    if (!audioCtx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(function () {});
    }
    return audioCtx;
  }

  function playSound(kind) {
    if (!isSoundOn()) return;
    var ctx = ensureAudio();
    if (!ctx) return;
    var now = ctx.currentTime;

    if (kind === 'bell') {
      [1318.5, 2637.0].forEach(function (freq, i) {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(i === 0 ? 0.14 : 0.05, now);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.9);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.92);
      });
      return;
    }

    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    if (kind === 'flip') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.09);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    } else if (kind === 'sweep') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.24);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(kind === 'hover' ? 480 : 390, now);
      gain.gain.setValueAtTime(kind === 'hover' ? 0.03 : 0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.07);
    }
  }

  /* ========================================================================
     DEV HELPER: ?demo=N (Injects synthetic games ONLY when ?demo= is in URL)
     ======================================================================== */
  function buildDemoGames(count, existing) {
    var palettes = ['#1c724e', '#2f5d8a', '#b86b2b', '#8a3444', '#6b4291', '#2c6e6b'];
    var tagSets = [
      ['cards', 'strategy'],
      ['dice', 'quick'],
      ['tiles', 'classic'],
      ['board', '2-player'],
      ['party', 'quick'],
      ['puzzle', 'solo'],
    ];
    var titles = [
      'Velvet Spades', 'Copper Backgammon', 'Lantern Mahjong', 'Parlour Cribbage',
      'Oak Mancala', 'Espresso Rummy', 'Brass Liar Dice', 'Midnight Reversi',
      'Caramel Checkers', 'Tactile Hex', 'Bistro Hearts', 'Walnut Nine-Men',
      'Amber Go-Stop', 'Café Yatzy', 'Felt Euchre', 'Clover Solitaire',
    ];
    var out = existing.slice();
    var needed = Math.max(0, count - out.length);
    for (var i = 0; i < needed; i++) {
      var idx = i + 1;
      var color = palettes[i % palettes.length];
      var tags = tagSets[i % tagSets.length];
      var isPlayable = i % 3 !== 2;
      var minP = (i % 4) + 1;
      var maxP = Math.min(6, minP + (i % 3));
      var name = titles[i % titles.length] + (i >= titles.length ? ' ' + (Math.floor(i / titles.length) + 1) : '');
      out.push({
        id: 'demo-game-' + idx,
        title: name,
        tagline: 'Demo table #' + idx + ' — testing shelf scaling and filters.',
        description:
          'Synthetic demo entry generated by ?demo=' + count + ' so you can verify search, tag chips, sorting, and grid density.',
        href: isPlayable ? './TieBreak/index.html' : '',
        status: isPlayable ? (i % 5 === 0 ? 'beta' : 'playable') : 'coming-soon',
        isNew: i < 2,
        added: '2026-11-' + String((i % 28) + 1).padStart(2, '0'),
        tags: tags,
        players: { min: minP, max: maxP },
        humanVsAI: minP === 1 ? 'Solo or AI' : minP + '–' + maxP + ' Players',
        minutes: { min: 5 + (i % 4) * 3, max: 12 + (i % 4) * 5 },
        difficulty: (i % 3) + 1,
        accent: color,
        prop: 'game-box',
        art:
          '<svg viewBox="0 0 240 150" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + name + '">' +
          '<rect width="240" height="150" rx="12" fill="' + color + '"/>' +
          '<circle cx="120" cy="75" r="42" fill="rgba(255,250,240,0.12)" stroke="#e3be62" stroke-width="2" stroke-dasharray="5 5"/>' +
          '<text x="120" y="83" text-anchor="middle" font-size="22" font-weight="900" fill="#fdfaf3">#' + idx + '</text>' +
          '</svg>',
        howToPlay: [
          { title: 'Demo Step 1', text: 'Synthetic preview step generated for ?demo=' + count + '.' },
        ],
      });
    }
    return out;
  }

  function loadGamesList() {
    var base = Array.isArray(window.POOKIE_GAMES) ? window.POOKIE_GAMES.slice() : [];
    try {
      var params = new URLSearchParams(window.location.search);
      var demoVal = parseInt(params.get('demo'), 10);
      if (demoVal && demoVal > 0) {
        return buildDemoGames(Math.min(demoVal, 60), base);
      }
    } catch (_) {
      /* ignore */
    }
    return base;
  }

  /* ========================================================================
     STATE
     ======================================================================== */
  var allGames = loadGamesList();
  var state = {
    theme: lsGet('pookie:theme', 'light'),
    sound: lsGet('pookie:hubSound', 'off'),
    reduceMotion: lsGet('pookie:reduceMotion', 'off'),
    quality3d: lsGet('pookie:quality3d', 'auto'),
    profile: lsGetJSON('pookie:profile', { name: 'Guest', color: '#1c724e' }),
    favs: lsGetJSON('pookie:favs', []),
    recent: lsGetJSON('pookie:recent', []),
    query: '',
    tag: 'all',
    players: 'all',
    sort: 'featured',
    visibleLimit: PAGE_BATCH,
    activeGameId: null,
    justPlayedId: ssGet('pookie:justPlayed'),
    bellIndex: 0,
    logoClicks: 0,
    logoClickTimer: null,
    lastFocusedEl: null,
  };

  if (state.justPlayedId) {
    ssRemove('pookie:justPlayed');
  }

  /* ========================================================================
     DOM REFERENCES
     ======================================================================== */
  var $ = function (id) { return document.getElementById(id); };
  var dom = {
    intro: $('intro-overlay'),
    exitSweep: $('exit-sweep'),
    confetti: $('confetti-layer'),
    srLive: $('sr-live'),
    wordmarkBtn: $('wordmark-btn'),
    brandTagline: $('brand-tagline'),
    btnProfile: $('btn-profile'),
    profilePawn: $('profile-pawn'),
    profileName: $('profile-name'),
    btnSound: $('btn-sound'),
    soundLabel: $('sound-label'),
    btnTheme: $('btn-theme'),
    themeLabel: $('theme-label'),
    btnSettings: $('btn-settings'),
    heroKicker: $('hero-kicker'),
    heroHeading: $('hero-heading'),
    heroSub: $('hero-sub'),
    btnSurprise: $('btn-surprise'),
    surpriseNote: $('surprise-note'),
    btnBell: $('btn-bell'),
    bellLabel: $('bell-label'),
    recentSection: $('recent-section'),
    recentRow: $('recent-row'),
    shelfCountNote: $('shelf-count-note'),
    shelfControls: $('shelf-controls'),
    searchInput: $('search-input'),
    filterPlayers: $('filter-players'),
    sortSelect: $('sort-select'),
    tagChips: $('tag-chips'),
    gameGrid: $('game-grid'),
    loadMoreWrap: $('load-more-wrap'),
    btnLoadMore: $('btn-load-more'),
    emptyState: $('empty-state'),
    btnClearFilters: $('btn-clear-filters'),
    footerRule: $('footer-rule'),
    detailBackdrop: $('detail-backdrop'),
    detailDrawer: $('detail-drawer'),
    detailStatus: $('detail-status'),
    btnCloseDetail: $('btn-close-detail'),
    detailArt: $('detail-art'),
    detailTitle: $('detail-title'),
    detailDesc: $('detail-desc'),
    detailChips: $('detail-chips'),
    detailStats: $('detail-stats'),
    detailHow: $('detail-how'),
    detailSteps: $('detail-steps'),
    detailFavBtn: $('detail-fav-btn'),
    detailRulesLink: $('detail-rules-link'),
    detailPlayBtn: $('detail-play-btn'),
    profileModal: $('profile-modal'),
    btnCloseProfile: $('btn-close-profile'),
    inputPlayerName: $('input-player-name'),
    pawnSwatches: $('pawn-swatches'),
    btnSaveProfile: $('btn-save-profile'),
    settingsModal: $('settings-modal'),
    btnCloseSettings: $('btn-close-settings'),
    optReduceMotion: $('opt-reduce-motion'),
    opt3dQuality: $('opt-3d-quality'),
    btnDoneSettings: $('btn-done-settings'),
  };

  /* ========================================================================
     UTILITIES
     ======================================================================== */
  function announce(msg) {
    if (!dom.srLive) return;
    dom.srLive.textContent = '';
    window.setTimeout(function () {
      dom.srLive.textContent = msg;
    }, 20);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getGameById(id) {
    for (var i = 0; i < allGames.length; i++) {
      if (allGames[i].id === id) return allGames[i];
    }
    return null;
  }

  function isFav(id) {
    return state.favs.indexOf(id) !== -1;
  }

  function toggleFav(id) {
    var idx = state.favs.indexOf(id);
    if (idx === -1) state.favs.push(id);
    else state.favs.splice(idx, 1);
    lsSetJSON('pookie:favs', state.favs);
    playSound('click');
    renderShelf();
    if (state.activeGameId === id) {
      updateDetailFavButton(id);
    }
  }

  function formatPlayers(p) {
    if (!p) return '1+ players';
    return p.min === p.max ? p.min + ' players' : p.min + '–' + p.max + ' players';
  }

  function formatMinutes(m) {
    if (!m) return '5–10 min';
    return m.min === m.max ? m.min + ' min' : m.min + '–' + m.max + ' min';
  }

  function formatDifficulty(d) {
    if (d === 1) return '★☆☆ Easy';
    if (d === 3) return '★★★ Deep';
    return '★★☆ Medium';
  }

  function isReducedMotion() {
    return (
      state.reduceMotion === 'on' ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    );
  }

  /* ========================================================================
     THEME, PROFILE & SETTINGS
     ======================================================================== */
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    var isDark = state.theme === 'dark';
    dom.btnTheme.setAttribute('aria-pressed', String(isDark));
    dom.themeLabel.textContent = isDark ? 'Daylight' : 'Lounge';
  }

  function applySoundUI() {
    var on = state.sound === 'on';
    dom.btnSound.setAttribute('aria-pressed', String(on));
    dom.soundLabel.textContent = on ? 'Sound: On' : 'Sound: Off';
  }

  function applyMotionSetting() {
    document.documentElement.setAttribute('data-reduce-motion', state.reduceMotion);
    if (dom.optReduceMotion) dom.optReduceMotion.checked = state.reduceMotion === 'on';
    if (dom.opt3dQuality) dom.opt3dQuality.value = state.quality3d;
  }

  function applyProfileUI() {
    var name = (state.profile && state.profile.name) || 'Guest';
    var color = (state.profile && state.profile.color) || '#1c724e';
    dom.profileName.textContent = name;
    dom.profilePawn.textContent = name.charAt(0).toUpperCase() || 'G';
    dom.profilePawn.style.background = color;
  }

  function emitSettingsChanged() {
    try {
      window.dispatchEvent(
        new CustomEvent('pookie:settings-changed', {
          detail: {
            theme: state.theme,
            reduceMotion: state.reduceMotion,
            quality3d: state.quality3d,
            sound: state.sound,
          },
        })
      );
    } catch (_) {
      /* ignore */
    }
  }

  /* ========================================================================
     LAUNCH GAME HANDOFF (~400ms sweep + pookie:recent + sessionStorage)
     ======================================================================== */
  function launchGame(game) {
    if (!game || !game.href || game.status === 'coming-soon') return;

    // Record recent play
    var nextRecent = state.recent.filter(function (id) { return id !== game.id; });
    nextRecent.unshift(game.id);
    state.recent = nextRecent.slice(0, 6);
    lsSetJSON('pookie:recent', state.recent);
    ssSet('pookie:justPlayed', game.id);

    playSound('sweep');

    if (isReducedMotion()) {
      window.location.href = game.href;
      return;
    }

    dom.exitSweep.classList.add('active');
    window.setTimeout(function () {
      window.location.href = game.href;
    }, 390);
  }

  /* ========================================================================
     RENDER: CONTINUE / RECENTLY PLAYED
     ======================================================================== */
  function renderRecent() {
    var valid = state.recent
      .map(getGameById)
      .filter(function (g) { return g && g.status !== 'coming-soon' && g.href; });

    if (!valid.length) {
      dom.recentSection.classList.add('hidden');
      return;
    }

    dom.recentSection.classList.remove('hidden');
    dom.recentRow.innerHTML = valid
      .map(function (g) {
        var stats = lsGetJSON('pookie:stats:' + g.id, null);
        var metaText = stats && stats.played
          ? stats.played + ' played · ' + (stats.wins || 0) + ' wins'
          : g.humanVsAI || formatPlayers(g.players);
        return (
          '<div class="recent-card" data-recent-id="' + escapeHtml(g.id) + '">' +
            '<div class="recent-thumb">' + (g.art || '') + '</div>' +
            '<div class="recent-info">' +
              '<div class="recent-title">' + escapeHtml(g.title) + '</div>' +
              '<div class="recent-meta">' + escapeHtml(metaText) + '</div>' +
            '</div>' +
            '<a class="recent-play" href="' + escapeHtml(g.href) + '" data-launch-id="' + escapeHtml(g.id) + '">Play</a>' +
          '</div>'
        );
      })
      .join('');
  }

  /* ========================================================================
     RENDER: TAG CHIPS
     ======================================================================== */
  function renderTagChips() {
    var tagSet = {};
    allGames.forEach(function (g) {
      (g.tags || []).forEach(function (t) { tagSet[t] = true; });
    });
    var tags = Object.keys(tagSet).sort();

    if (tags.length <= 1 && allGames.length <= 1) {
      dom.tagChips.classList.add('hidden');
      return;
    }

    dom.tagChips.classList.remove('hidden');
    var html =
      '<button type="button" class="tag-chip' + (state.tag === 'all' ? ' active' : '') + '" data-tag="all">All tables</button>';
    tags.forEach(function (t) {
      html +=
        '<button type="button" class="tag-chip' + (state.tag === t ? ' active' : '') + '" data-tag="' + escapeHtml(t) + '">' +
          escapeHtml(t) +
        '</button>';
    });
    dom.tagChips.innerHTML = html;
  }

  /* ========================================================================
     FILTER & SORT GAMES
     ======================================================================== */
  function getFilteredGames() {
    var q = state.query.trim().toLowerCase();
    var list = allGames.filter(function (g) {
      if (state.tag !== 'all' && (!g.tags || g.tags.indexOf(state.tag) === -1)) return false;

      if (state.players === 'favs' && !isFav(g.id)) return false;
      if (state.players === '1-2' && !(g.players && g.players.min <= 2)) return false;
      if (state.players === '3-4' && !(g.players && g.players.min <= 4 && g.players.max >= 3)) return false;
      if (state.players === '5+' && !(g.players && g.players.max >= 5)) return false;

      if (q) {
        var hay = [g.title, g.tagline, g.description, (g.tags || []).join(' ')].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    list.sort(function (a, b) {
      if (state.sort === 'az') return a.title.localeCompare(b.title);
      if (state.sort === 'newest') return String(b.added || '').localeCompare(String(a.added || ''));
      // Featured: playable first, then beta, then coming-soon; New floats up
      var rank = { playable: 0, beta: 1, 'coming-soon': 2 };
      var ra = rank[a.status] !== undefined ? rank[a.status] : 2;
      var rb = rank[b.status] !== undefined ? rank[b.status] : 2;
      if (ra !== rb) return ra - rb;
      if (a.isNew !== b.isNew) return a.isNew ? -1 : 1;
      return 0;
    });

    return list;
  }

  /* ========================================================================
     RENDER: ADAPTIVE GAME SHELF
     ======================================================================== */
  function buildStatusRibbon(game) {
    if (game.status === 'coming-soon') return '<span class="status-ribbon is-coming">Coming soon</span>';
    if (game.status === 'beta') return '<span class="status-ribbon is-beta">Beta</span>';
    if (game.isNew) return '<span class="status-ribbon is-new">New</span>';
    return '<span class="status-ribbon is-playable">Playable</span>';
  }

  function buildPlayableCard(game, isFeatured) {
    var fav = isFav(game.id);
    var classes = 'game-card';
    if (isFeatured) classes += ' is-featured';
    if (state.justPlayedId && state.justPlayedId === game.id) classes += ' just-played';

    return (
      '<article class="' + classes + '" role="listitem" tabindex="0" data-game-id="' + escapeHtml(game.id) + '" style="--card-accent:' + escapeHtml(game.accent || '#1c724e') + '">' +
        '<div class="card-media">' +
          '<div class="card-badges">' +
            buildStatusRibbon(game) +
            '<button class="fav-btn" type="button" data-fav-id="' + escapeHtml(game.id) + '" aria-pressed="' + fav + '" aria-label="Favorite ' + escapeHtml(game.title) + '">' +
              (fav ? '♥' : '♡') +
            '</button>' +
          '</div>' +
          (game.art || '') +
        '</div>' +
        '<div class="card-body">' +
          '<div class="card-title-row">' +
            '<h3 class="card-title">' + escapeHtml(game.title) + '</h3>' +
          '</div>' +
          '<p class="card-tagline">' + escapeHtml(game.tagline) + '</p>' +
          '<div class="card-meta">' +
            '<span class="meta-pill">' + escapeHtml(formatPlayers(game.players)) + '</span>' +
            '<span class="meta-pill">' + escapeHtml(formatMinutes(game.minutes)) + '</span>' +
            '<span class="meta-pill">' + escapeHtml(formatDifficulty(game.difficulty)) + '</span>' +
          '</div>' +
          '<div class="card-actions">' +
            '<a class="btn-primary" href="' + escapeHtml(game.href) + '" data-launch-id="' + escapeHtml(game.id) + '">Play</a>' +
            '<button class="btn-secondary" type="button" data-detail-id="' + escapeHtml(game.id) + '">Details</button>' +
          '</div>' +
        '</div>' +
      '</article>'
    );
  }

  function buildComingSoonCard(game) {
    return (
      '<div class="coming-card" role="listitem" tabindex="0" data-coming-id="' + escapeHtml(game.id) + '" data-game-id="' + escapeHtml(game.id) + '" aria-label="' + escapeHtml(game.title) + ' — coming soon, click to peek">' +
        '<div class="coming-inner">' +
          '<div class="coming-face coming-back">' +
            '<span class="status-ribbon is-coming">On the next table</span>' +
            '<div class="coming-medallion" aria-hidden="true">?</div>' +
            '<h3>' + escapeHtml(game.title) + '</h3>' +
            '<p>' + escapeHtml(game.tagline) + '</p>' +
            '<span class="coming-peek-pill">Tap to peek ↻</span>' +
          '</div>' +
          '<div class="coming-face coming-front">' +
            '<div class="card-media" style="--card-accent:' + escapeHtml(game.accent || '#3b2416') + '">' +
              '<div class="card-badges">' + buildStatusRibbon(game) + '</div>' +
              (game.art || '') +
            '</div>' +
            '<div class="card-body">' +
              '<h3 class="card-title">' + escapeHtml(game.title) + '</h3>' +
              '<p class="card-tagline">' + escapeHtml(game.tagline) + '</p>' +
              '<div class="coming-front-actions">' +
                '<button class="btn-secondary" type="button" data-detail-id="' + escapeHtml(game.id) + '">Preview</button>' +
                '<button class="pill-btn" type="button" data-unflip-id="' + escapeHtml(game.id) + '">Flip back</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function renderShelf() {
    var filtered = getFilteredGames();
    var playableCount = allGames.filter(function (g) { return g.status !== 'coming-soon'; }).length;

    dom.shelfCountNote.textContent =
      allGames.length === 1
        ? '1 table ready · Add more anytime in games.js'
        : filtered.length + ' of ' + allGames.length + ' tables shown (' + playableCount + ' playable)';

    // Hide search bar only when there is literally 1 game total and no active filter
    if (allGames.length <= 1 && !state.query) {
      dom.shelfControls.classList.add('hidden');
    } else {
      dom.shelfControls.classList.remove('hidden');
    }

    if (!filtered.length) {
      dom.gameGrid.innerHTML = '';
      dom.emptyState.classList.remove('hidden');
      dom.loadMoreWrap.classList.add('hidden');
      announce('No games match the current filter.');
      return;
    }

    dom.emptyState.classList.add('hidden');

    // Determine adaptive count mode
    var mode = 'many';
    if (filtered.length === 1) mode = 'single';
    else if (filtered.length <= 6) mode = 'few';
    dom.gameGrid.setAttribute('data-count-mode', mode);

    var slice = filtered.slice(0, state.visibleLimit);
    var html = slice
      .map(function (g, idx) {
        if (g.status === 'coming-soon') return buildComingSoonCard(g);
        var featured = mode === 'few' && idx === 0;
        return buildPlayableCard(g, featured);
      })
      .join('');

    // When only 1 game exists in total, pair it with a warm companion tile
    if (mode === 'single' && allGames.length === 1) {
      html +=
        '<aside class="companion-tile" aria-label="Upcoming tables">' +
          '<span class="status-ribbon is-coming">Table 2</span>' +
          '<h3>The next table is being set.</h3>' +
          '<p>Drop a new sibling game folder inside <code>Github/</code> and add one object to <code>Parent/games.js</code>—this shelf adapts automatically.</p>' +
          '<a class="btn-secondary" href="./README.md">Read the 30-second guide</a>' +
        '</aside>';
    }

    dom.gameGrid.innerHTML = html;

    if (filtered.length > state.visibleLimit) {
      dom.loadMoreWrap.classList.remove('hidden');
      dom.btnLoadMore.textContent = 'Show more tables (' + (filtered.length - state.visibleLimit) + ' left)';
    } else {
      dom.loadMoreWrap.classList.add('hidden');
    }

    announce('Showing ' + slice.length + ' of ' + filtered.length + ' games.');
  }

  /* ========================================================================
     GAME DETAIL DRAWER (#game-<id> deep-link + focus trap & restore)
     ======================================================================== */
  function updateDetailFavButton(id) {
    var fav = isFav(id);
    dom.detailFavBtn.setAttribute('aria-pressed', String(fav));
    dom.detailFavBtn.textContent = fav ? '♥ Favorited' : '♡ Favorite';
  }

  function openDetail(id, skipHash) {
    var game = getGameById(id);
    if (!game) return;

    state.lastFocusedEl = document.activeElement;
    state.activeGameId = id;

    dom.detailStatus.className = 'status-ribbon';
    if (game.status === 'coming-soon') {
      dom.detailStatus.classList.add('is-coming');
      dom.detailStatus.textContent = 'Coming soon';
    } else if (game.status === 'beta') {
      dom.detailStatus.classList.add('is-beta');
      dom.detailStatus.textContent = 'Beta';
    } else if (game.isNew) {
      dom.detailStatus.classList.add('is-new');
      dom.detailStatus.textContent = 'New';
    } else {
      dom.detailStatus.classList.add('is-playable');
      dom.detailStatus.textContent = 'Playable';
    }

    dom.detailArt.innerHTML = game.art || '';
    dom.detailTitle.textContent = game.title;
    dom.detailDesc.textContent = game.description || game.tagline;

    var chips = [
      formatPlayers(game.players),
      game.humanVsAI || '',
      formatMinutes(game.minutes),
      formatDifficulty(game.difficulty),
    ].concat(game.tags || []);

    dom.detailChips.innerHTML = chips
      .filter(Boolean)
      .map(function (c) { return '<span class="meta-pill">' + escapeHtml(c) + '</span>'; })
      .join('');

    // Personal stats if available
    var stats = lsGetJSON('pookie:stats:' + game.id, null);
    if (stats && (stats.played || stats.wins || stats.best !== undefined)) {
      dom.detailStats.classList.remove('hidden');
      dom.detailStats.innerHTML =
        '<div class="stat-cell"><strong>' + escapeHtml(stats.played || 0) + '</strong><span>Played</span></div>' +
        '<div class="stat-cell"><strong>' + escapeHtml(stats.wins || 0) + '</strong><span>Wins</span></div>' +
        '<div class="stat-cell"><strong>' + escapeHtml(stats.best !== undefined ? stats.best : '—') + '</strong><span>Best</span></div>';
    } else {
      dom.detailStats.classList.add('hidden');
    }

    // How to Play mini-demos
    if (game.howToPlay && game.howToPlay.length) {
      dom.detailHow.classList.remove('hidden');
      dom.detailSteps.innerHTML = game.howToPlay
        .map(function (step, i) {
          return (
            '<div class="step-card">' +
              '<div class="step-head"><span class="step-num">' + (i + 1) + '</span><span>' + escapeHtml(step.title) + '</span></div>' +
              '<p>' + escapeHtml(step.text) + '</p>' +
              (step.art ? '<div class="step-art">' + step.art + '</div>' : '') +
            '</div>'
          );
        })
        .join('');
    } else {
      dom.detailHow.classList.add('hidden');
    }

    updateDetailFavButton(id);

    if (game.rulesHref) {
      dom.detailRulesLink.href = game.rulesHref;
      dom.detailRulesLink.classList.remove('hidden');
    } else {
      dom.detailRulesLink.classList.add('hidden');
    }

    if (game.status === 'coming-soon' || !game.href) {
      dom.detailPlayBtn.textContent = 'Coming Soon';
      dom.detailPlayBtn.removeAttribute('href');
      dom.detailPlayBtn.setAttribute('aria-disabled', 'true');
      dom.detailPlayBtn.style.opacity = '0.55';
      dom.detailPlayBtn.style.pointerEvents = 'none';
    } else {
      dom.detailPlayBtn.textContent = 'Play ' + game.title;
      dom.detailPlayBtn.href = game.href;
      dom.detailPlayBtn.removeAttribute('aria-disabled');
      dom.detailPlayBtn.style.opacity = '';
      dom.detailPlayBtn.style.pointerEvents = '';
    }

    dom.detailBackdrop.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    dom.btnCloseDetail.focus();

    if (!skipHash) {
      try {
        window.history.replaceState(null, '', '#game-' + encodeURIComponent(id));
      } catch (_) {
        window.location.hash = 'game-' + encodeURIComponent(id);
      }
    }
    playSound('click');
  }

  function closeDetail() {
    if (dom.detailBackdrop.classList.contains('hidden')) return;
    dom.detailBackdrop.classList.add('hidden');
    document.body.style.overflow = '';
    state.activeGameId = null;

    if (window.location.hash.indexOf('#game-') === 0) {
      try {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch (_) {
        window.location.hash = '';
      }
    }
    if (state.lastFocusedEl && typeof state.lastFocusedEl.focus === 'function') {
      state.lastFocusedEl.focus();
    }
  }

  /* ========================================================================
     SURPRISE ME, BELL & EASTER EGGS
     ======================================================================== */
  function runSurpriseMe() {
    var playable = allGames.filter(function (g) { return g.status !== 'coming-soon' && g.href; });
    if (!playable.length) {
      dom.surpriseNote.textContent = BRAND_COPY.surpriseNone;
      return;
    }

    if (playable.length === 1) {
      var only = playable[0];
      var msg = BRAND_COPY.surpriseSingle[Math.floor(Math.random() * BRAND_COPY.surpriseSingle.length)];
      dom.surpriseNote.textContent = msg;
      playSound('bell');
      var card = dom.gameGrid.querySelector('[data-game-id="' + only.id + '"]');
      if (card) {
        card.scrollIntoView({ behavior: isReducedMotion() ? 'auto' : 'smooth', block: 'center' });
        card.classList.add('is-shuffling');
        window.setTimeout(function () { card.classList.remove('is-shuffling'); }, 900);
      }
      return;
    }

    // Multi-game playful shuffle
    var steps = 8;
    var step = 0;
    var lastCard = null;
    var chosen = playable[Math.floor(Math.random() * playable.length)];
    dom.surpriseNote.textContent = 'Shuffling the shelf...';

    var timer = window.setInterval(function () {
      if (lastCard) lastCard.classList.remove('is-shuffling');
      var pick = step === steps - 1 ? chosen : playable[step % playable.length];
      var el = dom.gameGrid.querySelector('[data-game-id="' + pick.id + '"]');
      if (el) {
        el.classList.add('is-shuffling');
        lastCard = el;
      }
      playSound('hover');
      step++;
      if (step >= steps) {
        window.clearInterval(timer);
        dom.surpriseNote.textContent = 'Tonight’s pick: ' + chosen.title + '!';
        playSound('bell');
        window.setTimeout(function () {
          if (lastCard) lastCard.classList.remove('is-shuffling');
          openDetail(chosen.id);
        }, 420);
      }
    }, 95);
  }

  function spawnConfetti() {
    if (isReducedMotion() || !dom.confetti) return;
    var symbols = ['♠', '♥', '♦', '♣', '★', '●'];
    var colors = ['#e3be62', '#c7283b', '#1c724e', '#2864b8', '#fbf5e8'];
    for (var i = 0; i < 36; i++) {
      var span = document.createElement('span');
      span.className = 'confetti-piece';
      span.textContent = symbols[i % symbols.length];
      span.style.left = Math.random() * 100 + 'vw';
      span.style.color = colors[i % colors.length];
      span.style.animationDelay = (Math.random() * 0.45).toFixed(2) + 's';
      dom.confetti.appendChild(span);
      window.setTimeout((function (node) { return function () { node.remove(); }; })(span), 2300);
    }
    playSound('bell');
  }

  /* ========================================================================
     MODALS (PROFILE & SETTINGS)
     ======================================================================== */
  function openProfileModal() {
    state.lastFocusedEl = document.activeElement;
    dom.inputPlayerName.value = (state.profile && state.profile.name) || 'Guest';
    var activeColor = (state.profile && state.profile.color) || PAWN_COLORS[0].hex;

    dom.pawnSwatches.innerHTML = PAWN_COLORS.map(function (c) {
      return (
        '<button type="button" class="swatch-btn" role="radio" aria-label="' + c.label + '" ' +
          'aria-checked="' + (c.hex === activeColor) + '" data-color="' + c.hex + '" style="background:' + c.hex + '"></button>'
      );
    }).join('');

    dom.profileModal.classList.remove('hidden');
    dom.inputPlayerName.focus();
  }

  function closeProfileModal() {
    dom.profileModal.classList.add('hidden');
    if (state.lastFocusedEl && state.lastFocusedEl.focus) state.lastFocusedEl.focus();
  }

  function openSettingsModal() {
    state.lastFocusedEl = document.activeElement;
    applyMotionSetting();
    dom.settingsModal.classList.remove('hidden');
    dom.optReduceMotion.focus();
  }

  function closeSettingsModal() {
    dom.settingsModal.classList.add('hidden');
    if (state.lastFocusedEl && state.lastFocusedEl.focus) state.lastFocusedEl.focus();
  }

  /* ========================================================================
     SKIPPABLE INTRO (< 1.2s)
     ======================================================================== */
  function initIntro() {
    if (!dom.intro) return;
    if (isReducedMotion() || state.justPlayedId || window.location.hash.indexOf('#game-') === 0) {
      dom.intro.classList.add('is-done');
      return;
    }

    var dismissed = false;
    function dismiss() {
      if (dismissed) return;
      dismissed = true;
      dom.intro.classList.add('is-done');
    }

    dom.intro.addEventListener('click', dismiss, { once: true });
    window.addEventListener('keydown', dismiss, { once: true });
    window.setTimeout(dismiss, 980);
  }

  /* ========================================================================
     EVENT WIRING
     ======================================================================== */
  function bindEvents() {
    // Wordmark 5-click Easter egg
    dom.wordmarkBtn.addEventListener('click', function () {
      state.logoClicks++;
      window.clearTimeout(state.logoClickTimer);
      state.logoClickTimer = window.setTimeout(function () { state.logoClicks = 0; }, 1200);
      if (state.logoClicks >= 5) {
        state.logoClicks = 0;
        spawnConfetti();
        dom.surpriseNote.textContent = 'Secret house blend unlocked! ★';
      }
    });

    // Header buttons
    dom.btnTheme.addEventListener('click', function () {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      lsSet('pookie:theme', state.theme);
      applyTheme();
      playSound('click');
      emitSettingsChanged();
    });

    dom.btnSound.addEventListener('click', function () {
      state.sound = state.sound === 'on' ? 'off' : 'on';
      lsSet('pookie:hubSound', state.sound);
      applySoundUI();
      if (state.sound === 'on') playSound('bell');
      emitSettingsChanged();
    });

    dom.btnProfile.addEventListener('click', openProfileModal);
    dom.btnCloseProfile.addEventListener('click', closeProfileModal);
    dom.profileModal.addEventListener('click', function (e) {
      if (e.target === dom.profileModal) closeProfileModal();
    });

    dom.pawnSwatches.addEventListener('click', function (e) {
      var btn = e.target.closest('.swatch-btn');
      if (!btn) return;
      dom.pawnSwatches.querySelectorAll('.swatch-btn').forEach(function (b) {
        b.setAttribute('aria-checked', String(b === btn));
      });
    });

    dom.btnSaveProfile.addEventListener('click', function () {
      var name = dom.inputPlayerName.value.trim() || 'Guest';
      var chosen = dom.pawnSwatches.querySelector('[aria-checked="true"]');
      var color = chosen ? chosen.getAttribute('data-color') : '#1c724e';
      state.profile = { name: name, color: color };
      lsSetJSON('pookie:profile', state.profile);
      applyProfileUI();
      playSound('click');
      closeProfileModal();
    });

    dom.btnSettings.addEventListener('click', openSettingsModal);
    dom.btnCloseSettings.addEventListener('click', closeSettingsModal);
    dom.btnDoneSettings.addEventListener('click', closeSettingsModal);
    dom.settingsModal.addEventListener('click', function (e) {
      if (e.target === dom.settingsModal) closeSettingsModal();
    });

    dom.optReduceMotion.addEventListener('change', function () {
      state.reduceMotion = dom.optReduceMotion.checked ? 'on' : 'off';
      lsSet('pookie:reduceMotion', state.reduceMotion);
      applyMotionSetting();
      emitSettingsChanged();
    });

    dom.opt3dQuality.addEventListener('change', function () {
      state.quality3d = dom.opt3dQuality.value;
      lsSet('pookie:quality3d', state.quality3d);
      emitSettingsChanged();
    });

    // Hero interactions
    dom.btnSurprise.addEventListener('click', runSurpriseMe);

    dom.btnBell.addEventListener('click', function () {
      dom.btnBell.classList.remove('ringing');
      void dom.btnBell.offsetWidth;
      dom.btnBell.classList.add('ringing');
      playSound('bell');
      dom.bellLabel.textContent = BRAND_COPY.bellLines[state.bellIndex % BRAND_COPY.bellLines.length];
      state.bellIndex++;
    });

    // Shelf search, filters, tags, load more
    dom.searchInput.addEventListener('input', function () {
      state.query = dom.searchInput.value;
      state.visibleLimit = PAGE_BATCH;
      renderShelf();
    });

    dom.filterPlayers.addEventListener('change', function () {
      state.players = dom.filterPlayers.value;
      state.visibleLimit = PAGE_BATCH;
      renderShelf();
    });

    dom.sortSelect.addEventListener('change', function () {
      state.sort = dom.sortSelect.value;
      renderShelf();
    });

    dom.tagChips.addEventListener('click', function (e) {
      var chip = e.target.closest('.tag-chip');
      if (!chip) return;
      state.tag = chip.getAttribute('data-tag');
      state.visibleLimit = PAGE_BATCH;
      renderTagChips();
      renderShelf();
      playSound('click');
    });

    dom.btnLoadMore.addEventListener('click', function () {
      state.visibleLimit += PAGE_BATCH;
      renderShelf();
    });

    dom.btnClearFilters.addEventListener('click', function () {
      state.query = '';
      state.tag = 'all';
      state.players = 'all';
      dom.searchInput.value = '';
      dom.filterPlayers.value = 'all';
      renderTagChips();
      renderShelf();
    });

    // Grid delegation (Play, Details, Favorite, Coming-Soon Flip, Cursor Glow)
    dom.gameGrid.addEventListener('click', function (e) {
      var favBtn = e.target.closest('[data-fav-id]');
      if (favBtn) {
        e.stopPropagation();
        toggleFav(favBtn.getAttribute('data-fav-id'));
        return;
      }

      var launchLink = e.target.closest('[data-launch-id]');
      if (launchLink) {
        e.preventDefault();
        launchGame(getGameById(launchLink.getAttribute('data-launch-id')));
        return;
      }

      var detailBtn = e.target.closest('[data-detail-id]');
      if (detailBtn) {
        e.stopPropagation();
        openDetail(detailBtn.getAttribute('data-detail-id'));
        return;
      }

      var unflipBtn = e.target.closest('[data-unflip-id]');
      if (unflipBtn) {
        e.stopPropagation();
        var cardToUnflip = unflipBtn.closest('.coming-card');
        if (cardToUnflip) cardToUnflip.classList.remove('is-flipped');
        playSound('flip');
        return;
      }

      var comingCard = e.target.closest('.coming-card');
      if (comingCard) {
        comingCard.classList.toggle('is-flipped');
        playSound('flip');
        return;
      }

      var gameCard = e.target.closest('.game-card');
      if (gameCard) {
        openDetail(gameCard.getAttribute('data-game-id'));
      }
    });

    // Cursor-aware glow & Phase 2 3D hero hover hook
    dom.gameGrid.addEventListener('pointermove', function (e) {
      if (isReducedMotion()) return;
      var card = e.target.closest('.game-card');
      if (!card) return;
      var rect = card.getBoundingClientRect();
      card.style.setProperty('--mx', (e.clientX - rect.left) + 'px');
      card.style.setProperty('--my', (e.clientY - rect.top) + 'px');
    });

    dom.gameGrid.addEventListener('pointerover', function (e) {
      var card = e.target.closest('[data-game-id]');
      if (card && typeof window.Pookie._onHoverGame === 'function') {
        window.Pookie._onHoverGame(getGameById(card.getAttribute('data-game-id')));
      }
    });

    // Recent row launch delegation
    dom.recentRow.addEventListener('click', function (e) {
      var link = e.target.closest('[data-launch-id]');
      if (link) {
        e.preventDefault();
        launchGame(getGameById(link.getAttribute('data-launch-id')));
      }
    });

    // Drawer events
    dom.btnCloseDetail.addEventListener('click', closeDetail);
    dom.detailBackdrop.addEventListener('click', function (e) {
      if (e.target === dom.detailBackdrop) closeDetail();
    });
    dom.detailFavBtn.addEventListener('click', function () {
      if (state.activeGameId) toggleFav(state.activeGameId);
    });
    dom.detailPlayBtn.addEventListener('click', function (e) {
      if (!state.activeGameId) return;
      var game = getGameById(state.activeGameId);
      if (game && game.href && game.status !== 'coming-soon') {
        e.preventDefault();
        launchGame(game);
      }
    });

    // Keyboard shortcuts: / to search, Escape to close, Arrows between cards, Konami code
    var konami = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
    var kPos = 0;

    window.addEventListener('keydown', function (e) {
      // Konami tracker
      if (e.key.toLowerCase() === konami[kPos].toLowerCase()) {
        kPos++;
        if (kPos === konami.length) {
          kPos = 0;
          spawnConfetti();
        }
      } else {
        kPos = 0;
      }

      if (e.key === 'Escape') {
        closeDetail();
        closeProfileModal();
        closeSettingsModal();
        return;
      }

      // Focus trap inside open detail drawer
      if (e.key === 'Tab' && !dom.detailBackdrop.classList.contains('hidden')) {
        var focusables = dom.detailDrawer.querySelectorAll('a[href], button:not([disabled]), [tabindex="0"]');
        if (focusables.length) {
          var first = focusables[0];
          var last = focusables[focusables.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
        return;
      }

      // "/" focuses search when not typing in an input
      var tag = document.activeElement && document.activeElement.tagName;
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        e.preventDefault();
        dom.searchInput.focus();
        return;
      }

      // Arrow navigation & Enter on focused grid cards
      var activeCard = document.activeElement && document.activeElement.closest('#game-grid > [data-game-id]');
      if (activeCard) {
        if (e.key === 'Enter' || e.key === ' ') {
          if (document.activeElement === activeCard) {
            e.preventDefault();
            if (activeCard.classList.contains('coming-card')) {
              activeCard.classList.toggle('is-flipped');
              playSound('flip');
            } else {
              openDetail(activeCard.getAttribute('data-game-id'));
            }
          }
        } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          var cards = Array.prototype.slice.call(dom.gameGrid.querySelectorAll('[data-game-id]'));
          var idx = cards.indexOf(activeCard);
          var nextIdx = e.key === 'ArrowRight' ? idx + 1 : idx - 1;
          if (cards[nextIdx]) {
            e.preventDefault();
            cards[nextIdx].focus();
          }
        }
      }
    });

    // Hash deep-link listener
    window.addEventListener('hashchange', handleHash);
  }

  function handleHash() {
    var h = window.location.hash || '';
    if (h.indexOf('#game-') === 0) {
      var id = decodeURIComponent(h.slice(6));
      if (getGameById(id)) openDetail(id, true);
    } else if (state.activeGameId) {
      closeDetail();
    }
  }

  /* ========================================================================
     PUBLIC NAMESPACE (window.Pookie — used by Phase 2 hero3d.js)
     ======================================================================== */
  window.Pookie = {
    BRAND_COPY: BRAND_COPY,
    getGames: function () { return allGames.slice(); },
    getSettings: function () {
      return {
        theme: state.theme,
        sound: state.sound,
        reduceMotion: state.reduceMotion,
        quality3d: state.quality3d,
      };
    },
    getTheme: function () { return state.theme; },
    playSound: playSound,
    openDetail: openDetail,
    launchGame: launchGame,
    onHoverGame: function (cb) { window.Pookie._onHoverGame = cb; },
    _onHoverGame: null,
  };

  /* ========================================================================
     BOOT
     ======================================================================== */
  function init() {
    dom.brandTagline.textContent = BRAND_COPY.tagline;
    dom.heroKicker.textContent = BRAND_COPY.heroKicker;
    dom.heroHeading.textContent = BRAND_COPY.heroTitle;
    dom.heroSub.textContent = BRAND_COPY.heroSub;
    dom.footerRule.textContent =
      BRAND_COPY.houseRules[Math.floor(Math.random() * BRAND_COPY.houseRules.length)];

    applyTheme();
    applySoundUI();
    applyMotionSetting();
    applyProfileUI();

    renderRecent();
    renderTagChips();
    renderShelf();
    bindEvents();
    initIntro();
    handleHash();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
