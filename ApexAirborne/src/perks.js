// 21 Roguelike Perk Cards with rarities, icons, synergies, and risk/reward curses.
export const PERKS = [
  {
    id: 'perfect-window',
    name: 'Chrono Trigger',
    icon: '⏱',
    rarity: 'common',
    desc: 'Perfect Nitro sweet-spot window is 60% wider.',
    apply: (m) => { m.perfectWindowMult *= 1.6; },
  },
  {
    id: 'barrel-surge',
    name: 'Corkscrew Core',
    icon: '🌀',
    rarity: 'common',
    desc: 'Barrel rolls grant +50% bonus Nitro.',
    apply: (m) => { m.barrelNitroMult *= 1.5; },
  },
  {
    id: 'flatspin-refund',
    name: 'Gyro Refund',
    icon: '🔄',
    rarity: 'rare',
    desc: 'Completing a Flat Spin refunds 33% Nitro (one full segment).',
    apply: (m) => { m.flatSpinRefund += 33; },
  },
  {
    id: 'drift-dynamo',
    name: 'Drift Dynamo',
    icon: '⚡',
    rarity: 'common',
    desc: 'Drifting charges Nitro 45% faster.',
    apply: (m) => { m.driftNitroMult *= 1.45; },
  },
  {
    id: 'vampiric-bumper',
    name: 'Vampiric Bumper',
    icon: '🛡',
    rarity: 'rare',
    desc: 'Every Rival Knockdown restores +15 Integrity.',
    apply: (m) => { m.takedownHeal += 15; },
  },
  {
    id: 'phoenix-frame',
    name: 'Phoenix Frame',
    icon: '🔥',
    rarity: 'epic',
    desc: 'One free wreck per race (no Integrity loss, instant boost respawn).',
    apply: (m) => { m.freeRespawns += 1; },
  },
  {
    id: 'showoff-aura',
    name: 'Showoff Aura',
    icon: '✨',
    rarity: 'rare',
    desc: 'Rivals copy your stunts 2x more often — and wipe out more!',
    apply: (m) => { m.rivalCopyMult *= 2.0; m.rivalMistakeAdd += 0.14; },
  },
  {
    id: 'drag-curse',
    name: 'Curse: Rocket Sled',
    icon: '🚀',
    rarity: 'cursed',
    desc: '+18% Top Speed & +20% Nitro thrust, but -22% Steering sharpness.',
    apply: (m) => { m.topSpeedMult *= 1.18; m.nitroPowerMult *= 1.2; m.handlingMult *= 0.78; },
  },
  {
    id: 'tank-curse',
    name: 'Curse: Heavy Reserve',
    icon: '⛽',
    rarity: 'cursed',
    desc: '+60% Nitro Tank capacity, but passive/drift regen is 25% slower.',
    apply: (m) => { m.nitroCapMult *= 1.6; m.driftNitroMult *= 0.75; },
  },
  {
    id: 'glass-cannon',
    name: 'Curse: Glass Cannon',
    icon: '💀',
    rarity: 'cursed',
    desc: '+30% Stunt Nitro & +40% Scrap earned, but Wrecks cost +12 extra Integrity.',
    apply: (m) => { m.stuntNitroMult *= 1.3; m.scrapMult *= 1.4; m.wreckPenaltyAdd += 12; },
  },
  {
    id: 'sky-harvester',
    name: 'Sky Harvester',
    icon: '☁',
    rarity: 'common',
    desc: 'Air time generates +60% more Nitro per second.',
    apply: (m) => { m.airNitroMult *= 1.6; },
  },
  {
    id: 'battering-ram',
    name: 'Battering Ram',
    icon: '💥',
    rarity: 'rare',
    desc: '+45% Ram Force & take 40% less Integrity damage from rival hits.',
    apply: (m) => { m.ramForceMult *= 1.45; m.hitDamageMult *= 0.6; },
  },
  {
    id: 'razor-pass',
    name: 'Razor Pass',
    icon: '⚔',
    rarity: 'common',
    desc: 'Near-misses with traffic award +18% Nitro and +1 Combo.',
    apply: (m) => { m.nearMissBonus += 18; },
  },
  {
    id: 'combo-capacitor',
    name: 'Combo Capacitor',
    icon: '🔋',
    rarity: 'rare',
    desc: 'Stunt combo timer lasts 70% longer and boosts Nitro gains.',
    apply: (m) => { m.comboDurationMult *= 1.7; m.stuntNitroMult *= 1.15; },
  },
  {
    id: 'full-tank-start',
    name: 'Hot Grid',
    icon: '🏁',
    rarity: 'common',
    desc: 'Start every race with 100% Nitro ready for an instant Perfect Launch.',
    apply: (m) => { m.startNitro = 1.0; },
  },
  {
    id: 'lean-burn',
    name: 'Lean Burn Injectors',
    icon: '🧪',
    rarity: 'rare',
    desc: 'All Nitro levels drain 22% slower.',
    apply: (m) => { m.nitroDrainMult *= 0.78; },
  },
  {
    id: 'smooth-operator',
    name: 'Smooth Operator',
    icon: '🎯',
    rarity: 'rare',
    desc: 'Every 3 Clean Landings in a race restores +6 Integrity.',
    apply: (m) => { m.cleanLandHeal += 6; },
  },
  {
    id: 'feather-wings',
    name: 'Aero Winglets',
    icon: '🪽',
    rarity: 'rare',
    desc: '-14% gravity in flight & +35% air control for effortless rolls.',
    apply: (m) => { m.gravityMult *= 0.86; m.airControlMult *= 1.35; },
  },
  {
    id: 'perfect-overdrive',
    name: 'Overdrive Pulse',
    icon: '⚡',
    rarity: 'epic',
    desc: 'Perfect Nitro grants +25% extra speed and shocks nearby rivals.',
    apply: (m) => { m.perfectPowerMult *= 1.25; m.perfectShockwave = true; },
  },
  {
    id: 'sponsor-deal',
    name: 'Sponsor Deal',
    icon: '🏆',
    rarity: 'common',
    desc: 'Earn +35% more Scrap from podium finishes.',
    apply: (m) => { m.scrapMult *= 1.35; },
  },
  {
    id: 'apex-snap',
    name: 'Apex Snap-Out',
    icon: '🏎',
    rarity: 'common',
    tag: 'Speed',
    desc: 'Exiting a drift grants a 60% stronger exit speed burst.',
    apply: (m) => { m.driftExitBoostMult *= 1.6; },
  },
  // 5.5: 9 new perks (total = 30 perks across all 5 tags)
  {
    id: 'slipstream-jet',
    name: 'Slipstream Jet',
    icon: '💨',
    rarity: 'common',
    tag: 'Speed',
    desc: '+6% Top Speed & +8% Acceleration across all gears.',
    apply: (m) => { m.topSpeedMult *= 1.06; m.accelMult *= 1.08; },
  },
  {
    id: 'drift-surge',
    name: 'Apex Surge',
    icon: '⚡',
    rarity: 'rare',
    tag: 'Speed',
    desc: '+15% Nitro Power & +30% stronger Drift Exit Boost.',
    apply: (m) => { m.nitroPowerMult *= 1.15; m.driftExitBoostMult *= 1.3; },
  },
  {
    id: 'air-magnet',
    name: 'Thermal Updraft',
    icon: '🌬',
    rarity: 'common',
    tag: 'Stunt',
    desc: '-10% gravity in flight & +25% Air-Time Nitro gain.',
    apply: (m) => { m.gravityMult *= 0.90; m.airNitroMult *= 1.25; },
  },
  {
    id: 'corkscrew-chain',
    name: 'Stunt Chain',
    icon: '🔗',
    rarity: 'rare',
    tag: 'Stunt',
    desc: '+25% Stunt Nitro & +35% longer Combo Timer.',
    apply: (m) => { m.stuntNitroMult *= 1.25; m.comboDurationMult *= 1.35; },
  },
  {
    id: 'steel-chassis',
    name: 'Steel Chassis',
    icon: '🛡',
    rarity: 'common',
    tag: 'Defense',
    desc: 'Take 25% less Integrity damage from hits and wrecks.',
    apply: (m) => { m.hitDamageMult *= 0.75; },
  },
  {
    id: 'regen-cells',
    name: 'Nano Repair Cells',
    icon: '💚',
    rarity: 'rare',
    tag: 'Defense',
    desc: 'Automatically restore +8 Integrity after every race.',
    apply: (m) => { m.postRaceHeal += 8; },
  },
  {
    id: 'ram-spike',
    name: 'Spiked Bumper',
    icon: '🔱',
    rarity: 'common',
    tag: 'Combat',
    desc: '+30% Ram Force & +12% Near-Miss Nitro bonus.',
    apply: (m) => { m.ramForceMult *= 1.3; m.nearMissBonus += 12; },
  },
  {
    id: 'bounty-hunter',
    name: 'Bounty Hunter',
    icon: '💰',
    rarity: 'rare',
    tag: 'Economy',
    desc: 'Earn +20 Bonus Scrap for every Rival Takedown.',
    apply: (m) => { m.takedownScrapBonus += 20; },
  },
  {
    id: 'scrap-magnet',
    name: 'Salvage Rig',
    icon: '🧲',
    rarity: 'common',
    tag: 'Economy',
    desc: '+20% Scrap from race finishes & Pit Repair costs 10 less Scrap.',
    apply: (m) => { m.scrapMult *= 1.20; m.repairDiscount += 10; },
  },
];

export const PERK_TAGS = {
  'perfect-window': 'Speed',
  'barrel-surge': 'Stunt',
  'flatspin-refund': 'Stunt',
  'drift-dynamo': 'Speed',
  'vampiric-bumper': 'Defense',
  'phoenix-frame': 'Defense',
  'showoff-aura': 'Stunt',
  'drag-curse': 'Speed',
  'tank-curse': 'Speed',
  'glass-cannon': 'Economy',
  'sky-harvester': 'Stunt',
  'battering-ram': 'Combat',
  'razor-pass': 'Combat',
  'combo-capacitor': 'Stunt',
  'full-tank-start': 'Speed',
  'lean-burn': 'Speed',
  'smooth-operator': 'Defense',
  'feather-wings': 'Stunt',
  'perfect-overdrive': 'Combat',
  'sponsor-deal': 'Economy',
  'apex-snap': 'Speed',
};
PERKS.forEach((p) => { if (!p.tag) p.tag = PERK_TAGS[p.id] || 'Speed'; });

// 5.1 Tag Set Bonuses (active at >= 3 perks of the same tag)
export const TAG_SET_BONUSES = {
  Speed:   { threshold: 3, name: 'Velocity Resonance', desc: '+6% Top Speed & +8% Nitro Power', apply: (m) => { m.topSpeedMult *= 1.06; m.nitroPowerMult *= 1.08; } },
  Stunt:   { threshold: 3, name: 'Airborne Mastery',   desc: '+20% Stunt/Air Nitro & +25% Combo Duration', apply: (m) => { m.stuntNitroMult *= 1.20; m.airNitroMult *= 1.20; m.comboDurationMult *= 1.25; } },
  Combat:  { threshold: 3, name: 'Apex Enforcer',      desc: '+25% Ram Force & -15% Hit Damage', apply: (m) => { m.ramForceMult *= 1.25; m.hitDamageMult *= 0.85; } },
  Economy: { threshold: 3, name: 'High Roller',        desc: '+25% Scrap Earned & -10 Pit Reroll Cost', apply: (m) => { m.scrapMult *= 1.25; m.rerollDiscount += 10; } },
  Defense: { threshold: 3, name: 'Titanium Core',      desc: '+10 Max Integrity & +5 Post-Race Heal', apply: (m) => { m.maxIntegrityAdd += 10; m.postRaceHeal += 5; } },
};

// 5.2 Pit Stop One-Race Consumables (up to 2 offered per Pit Stop)
export const PIT_CONSUMABLES = [
  { id: 'shield',       name: 'Impact Shield', icon: '🛡', cost: 30, desc: 'Absorbs your 1st wreck next race with 0 Integrity loss.' },
  { id: 'nitro-start',  name: 'Nitro Start',   icon: '⚡', cost: 25, desc: 'Start the next race with 100% Nitro tank.' },
  { id: 'reroll-token', name: 'Reroll Token',  icon: '🎲', cost: 20, desc: 'Immediately rerolls Pit Stop perks for free.' },
  { id: 'repair-patch', name: 'Repair Patch',  icon: '🩹', cost: 35, desc: 'Restores +25% Integrity now & +10% on clean finish.' },
];

export function getTagCounts(perkIds = []) {
  const counts = { Speed: 0, Stunt: 0, Combat: 0, Economy: 0, Defense: 0 };
  for (const id of perkIds) {
    const p = PERKS.find((x) => x.id === id);
    if (p && p.tag && counts[p.tag] !== undefined) counts[p.tag] += 1;
  }
  return counts;
}

export function getActiveTagBonuses(perkIds = []) {
  const counts = getTagCounts(perkIds);
  const active = [];
  for (const [tag, cfg] of Object.entries(TAG_SET_BONUSES)) {
    if ((counts[tag] || 0) >= cfg.threshold) active.push({ tag, count: counts[tag], ...cfg });
  }
  return active;
}

export function computePerkMods(perkIds) {
  const mods = {
    topSpeedMult: 1,
    accelMult: 1,
    handlingMult: 1,
    nitroCapMult: 1,
    nitroPowerMult: 1,
    nitroDrainMult: 1,
    perfectWindowMult: 1,
    perfectPowerMult: 1,
    perfectShockwave: false,
    barrelNitroMult: 1,
    flatSpinRefund: 0,
    driftNitroMult: 1,
    driftExitBoostMult: 1,
    stuntNitroMult: 1,
    airNitroMult: 1,
    takedownHeal: 0,
    cleanLandHeal: 0,
    freeRespawns: 0,
    rivalCopyMult: 1,
    rivalMistakeAdd: 0,
    scrapMult: 1,
    wreckPenaltyAdd: 0,
    ramForceMult: 1,
    hitDamageMult: 1,
    nearMissBonus: 0,
    comboDurationMult: 1,
    startNitro: 0.35,
    gravityMult: 1,
    airControlMult: 1,
    postRaceHeal: 0,
    takedownScrapBonus: 0,
    repairDiscount: 0,
    rerollDiscount: 0,
    maxIntegrityAdd: 0,
    cursedCount: 0,
  };
  for (const id of perkIds) {
    const perk = PERKS.find((p) => p.id === id);
    if (perk) {
      perk.apply(mods);
      // 5.3 Cursed perks pay +25% extra Scrap each
      if (perk.rarity === 'cursed') {
        mods.cursedCount += 1;
        mods.scrapMult *= 1.25;
      }
    }
  }
  // 5.1 Apply 3-of-a-tag set bonuses
  const counts = getTagCounts(perkIds);
  for (const [tag, cfg] of Object.entries(TAG_SET_BONUSES)) {
    if ((counts[tag] || 0) >= cfg.threshold) cfg.apply(mods);
  }
  return mods;
}

export function rollPerkChoices(rng, ownedIds, count = 3) {
  const available = PERKS.filter((p) => !ownedIds.includes(p.id) || p.rarity === 'common');
  const pool = available.length >= count ? available : [...PERKS];
  const weights = { common: 45, rare: 32, epic: 13, cursed: 16 };
  const picked = [];
  const used = new Set();
  for (let i = 0; i < count; i++) {
    const candidates = pool.filter((p) => !used.has(p.id));
    if (!candidates.length) break;
    const total = candidates.reduce((s, p) => s + (weights[p.rarity] || 20), 0);
    let r = rng.next() * total;
    let chosen = candidates[candidates.length - 1];
    for (const c of candidates) {
      r -= weights[c.rarity] || 20;
      if (r <= 0) { chosen = c; break; }
    }
    picked.push(chosen);
    used.add(chosen.id);
  }
  return picked;
}
