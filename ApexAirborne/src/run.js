// Roguelike Run State Machine (zero saves for run progress — every session starts fresh).
// Supports Standard Gauntlet (10 maps), Quick Run (5 maps), and Free Race (any map/mode/laps/weather).
import { createRng, randomSeedString } from './rng.js';
import { MAPS } from './maps.js';
import { PERKS, PIT_CONSUMABLES, computePerkMods, rollPerkChoices } from './perks.js';

export const RACE_MODES = ['classic', 'knockdown', 'elimination', 'gatedrift'];
export const RACE_MODE_LABELS = {
  classic: 'CLASSIC RACE',
  knockdown: 'KNOCKDOWN',
  elimination: 'ELIMINATION',
  gatedrift: 'GATE DRIFT',
};

// 2.3 Optional Run Mutators (5 total, +10% to +25% Scrap bonus each)
export const RUN_MUTATORS = [
  { id: 'fragile', name: 'Fragile Chassis', bonus: 0.20, desc: 'Max Integrity capped at 65% (+20% Scrap)' },
  { id: 'night',   name: 'Night Only',      bonus: 0.15, desc: 'Every stage runs in Night lighting (+15% Scrap)' },
  { id: 'drought', name: 'Nitro Drought',   bonus: 0.20, desc: '-35% passive & drift Nitro gain (+20% Scrap)' },
  { id: 'mirror',  name: 'Mirror Tracks',   bonus: 0.15, desc: 'Mirrored track geometry & lines (+15% Scrap)' },
  { id: 'lowgrav', name: 'Low Gravity',     bonus: 0.10, desc: '0.65× gravity on every map (+10% Scrap)' },
];

export function computeMutatorScrapMult(mutatorIds = []) {
  let bonus = 0;
  for (const id of mutatorIds) {
    const m = RUN_MUTATORS.find((x) => x.id === id);
    if (m) bonus += m.bonus;
  }
  return +(1 + bonus).toFixed(2);
}

// 4.6 Seeded per-race weather modifiers (small grip delta + matching visuals)
export const WEATHER_MODIFIERS = {
  clear:     { id: 'clear',     label: 'Clear',     icon: '☀', gripMult: 1.00, fxWeather: 'none', fogScale: 1.0 },
  night:     { id: 'night',     label: 'Night',     icon: '🌙', gripMult: 0.98, fxWeather: 'none', fogScale: 0.90, dark: true },
  rain:      { id: 'rain',      label: 'Rain',      icon: '🌧', gripMult: 0.92, fxWeather: 'rain', fogScale: 0.78 },
  fog:       { id: 'fog',       label: 'Fog',       icon: '🌫', gripMult: 0.96, fxWeather: 'none', fogScale: 0.42 },
  sandstorm: { id: 'sandstorm', label: 'Sandstorm', icon: '🌪', gripMult: 0.90, fxWeather: 'sand', fogScale: 0.55 },
  snow:      { id: 'snow',      label: 'Snow',      icon: '❄', gripMult: 0.86, fxWeather: 'snow', fogScale: 0.72 },
};
const WEATHER_POOL = ['clear', 'clear', 'night', 'rain', 'fog', 'sandstorm', 'snow'];

export function getWeatherModifier(id) {
  return WEATHER_MODIFIERS[id] || WEATHER_MODIFIERS.clear;
}

export function createRunState({
  mode = 'standard',
  carId,
  rivalCount = 9,
  difficulty = 'pro',
  seed,
  freeMapId = null,
  trackId = null,
  freeRaceMode = 'classic',
  freeLaps = null,
  freeWeather = 'default',
  livery = null,
  mutators = [],
  starterPerkId = null,
}) {
  const cleanSeed = (seed && seed.trim()) ? seed.trim().toUpperCase() : randomSeedString();
  const rng = createRng(cleanSeed);
  const activeMutators = mode === 'free' ? [] : [...new Set(mutators || [])];
  const mutatorScrapMult = computeMutatorScrapMult(activeMutators);

  let schedule = [];
  if (mode === 'free') {
    const map = MAPS.find((m) => m.id === freeMapId) || MAPS[0];
    const lapsOverride = map.closed === false ? 1 : freeLaps ? Math.max(1, Math.min(5, Number(freeLaps))) : map.laps;
    const modKey = (freeWeather && WEATHER_MODIFIERS[freeWeather]) ? freeWeather : 'clear';
    schedule = [{
      map,
      raceMode: RACE_MODES.includes(freeRaceMode) ? freeRaceMode : 'classic',
      raceNumber: 1,
      isFinale: false,
      lapsOverride,
      weatherVariant: freeWeather || 'default',
      weatherModifier: modKey,
    }];
  } else {
    const shuffled = rng.shuffle(MAPS);
    const count = mode === 'quick' ? 5 : 10;
    const chosenMaps = shuffled.slice(0, count);
    schedule = chosenMaps.map((map, idx) => {
      const isFinale = idx === count - 1;
      let raceMode = 'classic';
      if (!isFinale && idx > 0) {
        const pool = rivalCount >= 2 ? ['classic', 'knockdown', 'elimination', 'gatedrift'] : ['classic', 'gatedrift'];
        raceMode = pool[idx % pool.length];
      }
      const modKey = activeMutators.includes('night')
        ? 'night'
        : WEATHER_POOL[Math.floor(rng.next() * WEATHER_POOL.length)];
      return {
        map,
        raceMode,
        raceNumber: idx + 1,
        isFinale,
        bossName: isFinale ? 'APEX OVERLORD' : null,
        bossRule: isFinale ? 'Overdrive Shield (absorbs 1st KO, +4% final-lap speed, +75 Scrap KO)' : null,
        lapsOverride: null,
        weatherVariant: activeMutators.includes('night') ? 'night' : modKey,
        weatherModifier: modKey,
      };
    });
    const picked = MAPS.find((m) => m.id === trackId);
    if (picked) schedule.forEach((st) => { st.map = picked; });
  }

  const maxIntegrity = activeMutators.includes('fragile') ? 65 : 100;
  const perks = starterPerkId && mode !== 'free' ? [starterPerkId] : [];

  return {
    mode, // 'standard' | 'quick' | 'free'
    seed: cleanSeed,
    rng,
    carId,
    livery: livery || { colorId: 'stock', stripe: 'twin' },
    mutators: activeMutators,
    mutatorScrapMult,
    rivalCount: mode === 'free' ? Math.max(0, Math.min(9, rivalCount)) : Math.max(1, Math.min(9, rivalCount)),
    difficulty,
    schedule,
    raceIndex: 0,
    maxIntegrity,
    integrity: maxIntegrity,
    scrap: 0,
    perks,
    perkChoices: [],
    pitConsumables: [],
    activeConsumables: [],
    pitEvent: null,
    activeSponsor: null,
    rerollCost: 25,
    nemesisId: null,
    nemesisName: null,
    history: [],
    totals: {
      barrelRolls: 0,
      flatSpins: 0,
      knockdowns: 0,
      nearMisses: 0,
      smashes: 0,
      wrecks: 0,
      airTime: 0,
      distanceKm: 0,
      bestCombo: 0,
      totalScrapEarned: 0,
    },
    over: false,
    victory: false,
  };
}

export function getRunPerkMods(run) {
  const mods = run.mode === 'free' ? computePerkMods([]) : computePerkMods(run.perks);
  if (run.mutators?.includes('drought')) {
    mods.driftNitroMult *= 0.65;
    mods.airNitroMult *= 0.65;
  }
  if (run.mutators?.includes('lowgrav')) {
    mods.gravityMult *= 0.65;
  }
  if (run.activeConsumables?.includes('nitro-start')) {
    mods.startNitro = 1.0;
  }
  if (run.activeConsumables?.includes('shield')) {
    mods.freeRespawns += 1;
  }
  return mods;
}

export function getCurrentStage(run) {
  return run.schedule[run.raceIndex] || null;
}

export function calculateScrapReward(run, position) {
  if (run.mode === 'free') return 0;
  const mods = getRunPerkMods(run);
  const rivalFactor = 0.65 + (run.rivalCount / 9) * 0.55;
  const diffMult = run.difficulty === 'legend' ? 1.25 : run.difficulty === 'rookie' ? 0.9 : 1.0;
  const base = position === 1 ? 85 : position === 2 ? 60 : position === 3 ? 42 : 22;
  return Math.round((base * rivalFactor * diffMult * (run.mutatorScrapMult || 1)) * (mods.scrapMult || 1));
}

export function completeRace(run, result) {
  const stage = getCurrentStage(run);
  const mods = getRunPerkMods(run);
  let scrapEarned = calculateScrapReward(run, result.position);

  // 5.4 Evaluate active Sponsor Challenge
  if (run.activeSponsor && run.mode !== 'free') {
    const sp = run.activeSponsor;
    const ok = (sp.goal === 'top3' && result.position <= 3) ||
               (sp.goal === 'barrel2' && (result.stunts.totalBarrelRolls || 0) >= 2) ||
               (sp.goal === 'ko1' && (result.stunts.totalKnockdowns || 0) >= 1);
    if (ok) scrapEarned += sp.reward;
    run.activeSponsor = null;
  }

  // 5.1/5.2/5.5 Post-race heals
  if (run.mode !== 'free' && run.integrity > 0) {
    const patchBonus = (run.activeConsumables?.includes('repair-patch') && (result.stunts.totalWrecks || 0) === 0) ? 10 : 0;
    const healAmt = (mods.postRaceHeal || 0) + patchBonus;
    if (healAmt > 0) run.integrity = Math.min(run.maxIntegrity, run.integrity + healAmt);
  }
  run.activeConsumables = [];

  run.scrap += scrapEarned;
  run.totals.totalScrapEarned += scrapEarned;
  run.history.push({
    mapName: stage.map.name,
    raceMode: stage.raceMode,
    position: result.position,
    totalRacers: result.totalRacers,
    scrapEarned,
    knockdowns: result.stunts.totalKnockdowns,
  });

  run.totals.barrelRolls += result.stunts.totalBarrelRolls;
  run.totals.flatSpins += result.stunts.totalFlatSpins;
  run.totals.knockdowns += result.stunts.totalKnockdowns;
  run.totals.nearMisses += result.stunts.totalNearMisses;
  run.totals.smashes += result.stunts.totalSmashes;
  run.totals.wrecks += result.stunts.totalWrecks;
  run.totals.airTime += result.stunts.totalAirTime;
  run.totals.distanceKm += (result.distanceM || 0) / 1000;
  run.totals.bestCombo = Math.max(run.totals.bestCombo, result.stunts.bestCombo || result.stunts.combo || 0);

  if (run.integrity <= 0) {
    run.over = true;
    run.victory = false;
    return 'gameover';
  }

  if (run.raceIndex >= run.schedule.length - 1) {
    run.over = true;
    run.victory = true;
    return 'victory';
  }

  if (run.mode === 'free') {
    run.over = true;
    run.victory = true;
    return 'victory';
  }

  run.rerollCost = Math.max(10, 25 - (mods.rerollDiscount || 0));
  run.perkChoices = rollPerkChoices(run.rng, run.perks, 3);
  // 5.2 Seed up to 2 one-race consumables in the Pit Stop shop
  run.pitConsumables = run.rng.shuffle([...PIT_CONSUMABLES]).slice(0, 2).map((c) => ({ ...c, bought: false }));
  // 5.4 Seeded between-race event (1 in 3 chance)
  run.pitEvent = rollPitEvent(run);
  return 'pitstop';
}

function rollPitEvent(run) {
  if (run.rng.next() >= 1 / 3) return null;
  const kind = Math.floor(run.rng.next() * 3);
  if (kind === 0) {
    return { type: 'mechanic', title: '🔧 Risky Mechanic Repair', desc: 'Pay 20 Scrap: 65% chance to restore +45% Integrity, 35% chance to lose -10% Integrity.', cost: 20, resolved: false, outcome: '' };
  }
  if (kind === 1) {
    const rarePool = PERKS.filter((p) => (p.rarity === 'rare' || p.rarity === 'epic') && !run.perks.includes(p.id));
    const perk = rarePool.length ? rarePool[Math.floor(run.rng.next() * rarePool.length)] : PERKS[0];
    return { type: 'blackmarket', title: '🕶 Black-Market Perk', desc: `Buy extra perk "${perk.name}" (${perk.tag}) immediately for 90 Scrap (2x price).`, perkId: perk.id, perkName: perk.name, cost: 90, resolved: false, outcome: '' };
  }
  const goals = [
    { goal: 'top3', label: 'Finish Top 3 next race' },
    { goal: 'barrel2', label: 'Land 2 Barrel Rolls next race' },
    { goal: 'ko1', label: 'Score 1 Takedown next race' },
  ];
  const g = goals[Math.floor(run.rng.next() * goals.length)];
  return { type: 'sponsor', title: '🏆 Sponsor Challenge', desc: `${g.label} for +65 Bonus Scrap.`, goal: g.goal, reward: 65, cost: 0, resolved: false, outcome: '' };
}

export function buyPitConsumable(run, consumableId) {
  const item = (run.pitConsumables || []).find((c) => c.id === consumableId && !c.bought);
  if (!item || run.scrap < item.cost) return false;
  run.scrap -= item.cost;
  item.bought = true;
  if (item.id === 'reroll-token') {
    run.perkChoices = rollPerkChoices(run.rng, run.perks, 3);
  } else if (item.id === 'repair-patch') {
    run.integrity = Math.min(run.maxIntegrity, run.integrity + 25);
    run.activeConsumables.push('repair-patch');
  } else {
    run.activeConsumables.push(item.id);
  }
  return true;
}

export function resolvePitEvent(run, accept) {
  const ev = run.pitEvent;
  if (!ev || ev.resolved) return false;
  if (!accept) {
    ev.resolved = true;
    ev.outcome = 'Declined.';
    return true;
  }
  if (run.scrap < (ev.cost || 0)) return false;
  run.scrap -= (ev.cost || 0);
  ev.resolved = true;
  if (ev.type === 'mechanic') {
    if (run.rng.next() < 0.65) {
      run.integrity = Math.min(run.maxIntegrity, run.integrity + 45);
      ev.outcome = 'Success! +45% Integrity restored.';
    } else {
      run.integrity = Math.max(5, run.integrity - 10);
      ev.outcome = 'Botched weld! -10% Integrity.';
    }
  } else if (ev.type === 'blackmarket') {
    run.perks.push(ev.perkId);
    ev.outcome = `Installed ${ev.perkName}!`;
  } else if (ev.type === 'sponsor') {
    run.activeSponsor = { goal: ev.goal, reward: ev.reward, desc: ev.desc };
    ev.outcome = 'Challenge accepted for next race!';
  }
  return true;
}

export function applyPitRepair(run, cost = 35, amount = 30) {
  const mods = getRunPerkMods(run);
  const effCost = Math.max(15, cost - (mods.repairDiscount || 0));
  if (run.scrap < effCost || run.integrity >= run.maxIntegrity) return false;
  run.scrap -= effCost;
  run.integrity = Math.min(run.maxIntegrity, run.integrity + amount);
  return true;
}

export function applyPitReroll(run) {
  if (run.scrap < run.rerollCost) return false;
  run.scrap -= run.rerollCost;
  run.rerollCost += 15;
  run.perkChoices = rollPerkChoices(run.rng, run.perks, 3);
  return true;
}

export function pickPitPerk(run, perkId) {
  if (perkId) {
    const prevMaxAdd = getRunPerkMods(run).maxIntegrityAdd || 0;
    run.perks.push(perkId);
    const nextMaxAdd = getRunPerkMods(run).maxIntegrityAdd || 0;
    if (nextMaxAdd > prevMaxAdd) {
      const diff = nextMaxAdd - prevMaxAdd;
      run.maxIntegrity += diff;
      run.integrity = Math.min(run.maxIntegrity, run.integrity + diff);
    }
  }
  run.raceIndex += 1;
  run.perkChoices = [];
  run.pitEvent = null;
}

export function formatRunCode(run) {
  const wins = run.history.filter((h) => h.position === 1).length;
  const perkPart = run.perks.length ? run.perks.join('.') : 'NONE';
  return `APEX|${run.seed}|${run.mode.toUpperCase()}|${run.carId}|R${run.history.length}/${run.schedule.length}|W${wins}|${perkPart}`;
}

export function parseRunCode(code) {
  if (!code || typeof code !== 'string') return null;
  const parts = code.trim().split('|');
  if (parts.length < 7 || parts[0] !== 'APEX') return null;
  const [, seed, modeRaw, carId, racePart, winPart, perkPart] = parts;
  const [completed, total] = (racePart || 'R0/0').replace(/^R/, '').split('/').map(Number);
  const wins = parseInt((winPart || 'W0').replace(/^W/, ''), 10) || 0;
  const perks = (!perkPart || perkPart === 'NONE') ? [] : perkPart.split('.').filter(Boolean);
  return { seed, mode: modeRaw.toLowerCase(), carId, completed, total, wins, perks };
}
