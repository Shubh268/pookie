// Three-level segmented Nitro + Perfect Nitro sweeping zone mechanic.
// Level 1: small, long boost. Level 2: medium boost. Level 3: huge, short boost.
// Perfect Nitro: when active/full, a marker sweeps across a target zone; tapping inside triggers super boost!

export const NITRO_LEVELS = {
  1: { speedMult: 1.16, accelMult: 1.35, drainPerSec: 16, label: 'NITRO LV.1' },
  2: { speedMult: 1.28, accelMult: 1.65, drainPerSec: 27, label: 'NITRO LV.2' },
  3: { speedMult: 1.42, accelMult: 2.10, drainPerSec: 42, label: 'SHOCKWAVE LV.3' },
  4: { speedMult: 1.48, accelMult: 2.35, drainPerSec: 24, label: 'PERFECT NITRO!' },
};

export function initNitroState(racer, perkMods) {
  const cap = racer.car.stats.nitroCap * (perkMods.nitroCapMult || 1);
  const startFrac = Math.max(racer.car.mods?.startNitro || 0, perkMods.startNitro || 0.35);
  racer.nitroCap = cap;
  racer.nitro = cap * Math.min(1, startFrac);
  racer.nitroActive = false;
  racer.nitroLevel = 0; // 0=off, 1,2,3, 4=perfect
  racer.perfectWindowOpen = false;
  racer.perfectMarker = 0; // 0..1 sweeping position
  racer.perfectZoneStart = 0.52;
  racer.perfectZoneWidth = Math.min(0.38, 0.16 * (perkMods.perfectWindowMult || 1));
  racer.perfectFlashTimer = 0;
  racer.badTapPenaltyTimer = 0;
}

export function addNitro(racer, amount, perkMods, source = 'generic') {
  if (amount <= 0) return;
  let mult = 1;
  if (source === 'drift') mult *= (racer.car.mods?.driftNitroMult || 1) * (perkMods.driftNitroMult || 1);
  if (source === 'barrel') mult *= (racer.car.mods?.stuntNitroMult || 1) * (perkMods.barrelNitroMult || 1) * (perkMods.stuntNitroMult || 1);
  if (source === 'stunt') mult *= (racer.car.mods?.stuntNitroMult || 1) * (perkMods.stuntNitroMult || 1);
  if (source === 'air') mult *= (perkMods.airNitroMult || 1);
  if (source === 'knockdown') mult *= (racer.car.mods?.knockdownBonus || 1);

  racer.nitro = Math.min(racer.nitroCap, racer.nitro + amount * mult);
}

export function handleNitroTap(racer, perkMods, events) {
  if (racer.wreckTimer > 0 || racer.eliminated) return;

  // If Perfect Nitro marker is sweeping, check if player hit the sweet spot!
  if (racer.perfectWindowOpen) {
    const inZone = racer.perfectMarker >= racer.perfectZoneStart &&
                   racer.perfectMarker <= (racer.perfectZoneStart + racer.perfectZoneWidth);
    racer.perfectWindowOpen = false;
    if (inZone) {
      racer.nitroActive = true;
      racer.nitroLevel = 4; // Perfect Nitro!
      racer.perfectFlashTimer = 0.7;
      racer.badTapPenaltyTimer = 0;
      if (events) events.push({ type: 'perfect_nitro', racer });
      return;
    } else {
      // Mistimed tap -> weaker boost & short penalty
      racer.nitroActive = true;
      racer.nitroLevel = 1;
      racer.badTapPenaltyTimer = 1.2;
      if (events) events.push({ type: 'bad_nitro', racer });
      return;
    }
  }

  // Starting nitro from off
  if (!racer.nitroActive) {
    if (racer.nitro < 8) return;
    racer.nitroActive = true;
    racer.nitroLevel = 1;
    // Open the Perfect Nitro sweeping marker if bar is >= 65% full (or full)
    if (racer.nitro >= racer.nitroCap * 0.65) {
      racer.perfectWindowOpen = true;
      racer.perfectMarker = 0;
      racer.perfectZoneWidth = Math.min(0.38, 0.16 * (perkMods.perfectWindowMult || 1));
    }
    if (events) events.push({ type: 'nitro_start', level: 1, racer });
    return;
  }

  // Already active -> escalate level 1 -> 2 -> 3
  if (racer.nitroLevel < 3) {
    racer.nitroLevel += 1;
    if (events) events.push({ type: 'nitro_start', level: racer.nitroLevel, racer });
  }
}

export function updateNitro(racer, perkMods, dt) {
  if (racer.perfectFlashTimer > 0) racer.perfectFlashTimer = Math.max(0, racer.perfectFlashTimer - dt);
  if (racer.badTapPenaltyTimer > 0) racer.badTapPenaltyTimer = Math.max(0, racer.badTapPenaltyTimer - dt);

  // Passive sweep when bar is full even before tapping so player sees Perfect Nitro opportunity
  if (!racer.nitroActive && racer.nitro >= racer.nitroCap * 0.99) {
    racer.perfectWindowOpen = true;
    racer.perfectMarker = (racer.perfectMarker + dt * 0.95) % 1.0;
  } else if (racer.perfectWindowOpen && racer.nitroActive) {
    racer.perfectMarker += dt * 1.15;
    if (racer.perfectMarker >= 1.0) {
      racer.perfectWindowOpen = false;
      racer.perfectMarker = 0;
    }
  } else if (!racer.nitroActive) {
    racer.perfectWindowOpen = false;
    racer.perfectMarker = 0;
  }

  if (!racer.nitroActive) return { speedMult: 1, accelMult: 1 };

  const cfg = NITRO_LEVELS[racer.nitroLevel] || NITRO_LEVELS[1];
  let drain = cfg.drainPerSec * (racer.car.mods?.nitroDrainMult || 1) * (perkMods.nitroDrainMult || 1);
  if (racer.nitroLevel === 3 && racer.car.mods?.lv3DrainMult) {
    drain *= racer.car.mods.lv3DrainMult;
  }

  racer.nitro -= drain * dt;
  if (racer.nitro <= 0) {
    racer.nitro = 0;
    racer.nitroActive = false;
    racer.nitroLevel = 0;
    racer.perfectWindowOpen = false;
    return { speedMult: 1, accelMult: 1 };
  }

  const powerMult = (racer.car.mods?.nitroPowerMult || 1) * (perkMods.nitroPowerMult || 1) *
    (racer.nitroLevel === 4 ? (perkMods.perfectPowerMult || 1) : 1) *
    (racer.badTapPenaltyTimer > 0 ? 0.90 : 1.0);

  return {
    speedMult: 1 + (cfg.speedMult - 1) * powerMult,
    accelMult: 1 + (cfg.accelMult - 1) * powerMult,
  };
}
