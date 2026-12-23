// Stunt Economy: whole-turn barrel rolls & flat spins, air time, clean/sloppy/wreck landings,
// near misses, prop smashes, knockdowns, and combo multiplier.
import { addNitro } from './nitro.js';

export function initStuntState(racer) {
  racer.stunt = {
    airborne: false,
    airTime: 0,
    type: null,           // 'barrel' | 'flatspin' | 'air'
    targetTurns: 0,       // integer 1, 2, or 3 (snapped to whole rotations!)
    completedTurns: 0,
    rollAngle: 0,         // radians
    spinAngle: 0,         // radians
    landRollRem: 0,       // post-touchdown ease remainder (< 45 deg)
    landSpinRem: 0,
    landEaseTimer: 0,
    rollDir: 1,
    spinDir: 1,
    badAngleRisk: 0,      // 0..1 risk of sloppy/wreck landing
    wobbleTimer: 0,
    landingBoostTimer: 0,
    combo: 0,
    comboTimer: 0,
    cleanLandings: 0,
    totalBarrelRolls: 0,
    totalFlatSpins: 0,
    totalAirTime: 0,
    totalKnockdowns: 0,
    totalNearMisses: 0,
    totalSmashes: 0,
    totalWrecks: 0,
  };
}

export function launchFromRamp(racer, ramp, trackGravity, perkMods, events, startY = 0) {
  const st = racer.stunt;
  const speedRatio = Math.max(0.5, racer.speed / 70);
  const effGravity = trackGravity * (racer.car.mods?.gravityMult || 1) * (perkMods.gravityMult || 1);
  const g = 28 * effGravity;
  let launchVy = (14.5 + racer.speed * 0.165) * (ramp.power || 1.15);
  // 1.5: Clamp AI ramp apex so rivals never appear as high floating sky objects (never clamp player)
  if (!racer.isPlayer) {
    const maxAiApex = effGravity < 0.7 ? 16.0 : 12.0;
    const maxAiVy = Math.sqrt(2 * g * maxAiApex);
    if (launchVy > maxAiVy) launchVy = maxAiVy;
  }

  racer.vy = launchVy;
  // Preserve ramp deck height on launch so car never snaps downward into the ramp mesh
  racer.y = Math.max(racer.y, startY, 0.45);
  st.airborne = true;
  st.airTime = 0;
  st.rollAngle = 0;
  st.spinAngle = 0;
  st.landRollRem = 0;
  st.landSpinRem = 0;
  st.landEaseTimer = 0;
  st.completedTurns = 0;
  st.badAngleRisk = 0;

  // Exact flight time from startY so whole rotations finish cleanly right before touchdown
  const disc = launchVy * launchVy + 2 * g * racer.y;
  const estFlight = Math.max(0.75, (launchVy + Math.sqrt(Math.max(0, disc))) / g);
  st.estFlight = estFlight;

  const lateralOffsetFromRampCenter = racer.d - ramp.d;
  const halfCarHit = Math.abs(lateralOffsetFromRampCenter) > ramp.width * 0.34;

  if (ramp.type === 'curved' || (ramp.type === 'standard' && halfCarHit)) {
    st.type = 'barrel';
    st.rollDir = lateralOffsetFromRampCenter >= 0 ? -1 : 1;
    // Choose 1, 2, or 3 whole rolls based on entry speed & flight time
    const rawTurns = Math.round(estFlight * speedRatio * 0.95);
    st.targetTurns = Math.max(1, Math.min(3, rawTurns));
    // Clipping the very outer lip on a curved ramp adds risk (especially for reckless AI!)
    if (Math.abs(lateralOffsetFromRampCenter) > ramp.width * 0.46) {
      st.badAngleRisk = racer.isPlayer ? 0.25 : 0.72;
    }
  } else if (ramp.type === 'flatspin' || racer.drifting) {
    st.type = 'flatspin';
    st.spinDir = racer.driftDir || (racer.steerInput >= 0 ? 1 : -1);
    const rawTurns = Math.round(estFlight * speedRatio * 1.05);
    st.targetTurns = Math.max(1, Math.min(3, rawTurns));
  } else {
    st.type = 'air';
    st.targetTurns = 0;
  }

  if (events) {
    events.push({ type: 'ramp_launch', racer, stuntType: st.type, turns: st.targetTurns });
  }
}

export function updateAirStunt(racer, steerInput, perkMods, dt, events) {
  const st = racer.stunt;
  if (!st.airborne) {
    if (st.landEaseTimer > 0) {
      st.landEaseTimer = Math.max(0, st.landEaseTimer - dt);
      const k = st.landEaseTimer / 0.30;
      st.landRollRem *= k > 0 ? Math.min(1, 1 - dt * 11) : 0;
      st.landSpinRem *= k > 0 ? Math.min(1, 1 - dt * 11) : 0;
      if (st.landEaseTimer <= 0) { st.landRollRem = 0; st.landSpinRem = 0; }
    }
    if (st.wobbleTimer > 0) st.wobbleTimer = Math.max(0, st.wobbleTimer - dt);
    if (st.landingBoostTimer > 0) st.landingBoostTimer = Math.max(0, st.landingBoostTimer - dt);
    if (st.comboTimer > 0) {
      st.comboTimer -= dt;
      if (st.comboTimer <= 0) st.combo = 0;
    }
    return;
  }

  st.airTime += dt;
  st.totalAirTime += dt;

  // Continuous air-time nitro reward
  addNitro(racer, 11 * dt, perkMods, 'air');

  const progress = Math.min(1, st.airTime / Math.max(0.55, st.estFlight || 1.2));

  if (st.type === 'barrel' && st.targetTurns > 0) {
    // Smooth eased progression that snaps cleanly to exact whole rotations (2*PI * targetTurns)
    const eased = progress < 0.92 ? (progress / 0.92) : 1.0;
    const targetRad = st.targetTurns * Math.PI * 2 * st.rollDir;
    // If high badAngleRisk (e.g. bad AI clip), deliberately under-rotate for a dramatic wipeout
    const flaw = st.badAngleRisk > 0.55 ? 0.36 * Math.PI * st.rollDir : 0;
    st.rollAngle = targetRad * eased - flaw * eased;

    const wholeNow = Math.floor(Math.abs(st.rollAngle) / (Math.PI * 2) + 0.08);
    if (wholeNow > st.completedTurns && wholeNow <= st.targetTurns) {
      st.completedTurns = wholeNow;
      st.totalBarrelRolls += 1;
      bumpCombo(racer, perkMods);
      const gain = 18 + wholeNow * 6;
      addNitro(racer, gain, perkMods, 'barrel');
      if (events) {
        const prefix = wholeNow === 1 ? 'BARREL ROLL' : wholeNow === 2 ? 'DOUBLE BARREL ROLL' : 'TRIPLE BARREL ROLL';
        events.push({ type: 'stunt_popup', racer, label: `${prefix} +${Math.round(gain)}% NITRO`, kind: 'barrel', turns: wholeNow });
      }
    }
  } else if (st.type === 'flatspin' && st.targetTurns > 0) {
    const eased = progress < 0.92 ? (progress / 0.92) : 1.0;
    st.spinAngle = st.targetTurns * Math.PI * 2 * st.spinDir * eased;

    const wholeNow = Math.floor(Math.abs(st.spinAngle) / (Math.PI * 2) + 0.08);
    if (wholeNow > st.completedTurns && wholeNow <= st.targetTurns) {
      st.completedTurns = wholeNow;
      st.totalFlatSpins += 1;
      bumpCombo(racer, perkMods);
      const gain = 16 + wholeNow * 5;
      addNitro(racer, gain, perkMods, 'stunt');
      if (perkMods.flatSpinRefund > 0 && wholeNow === 1) {
        addNitro(racer, perkMods.flatSpinRefund, perkMods, 'generic');
      }
      if (events) {
        const deg = wholeNow * 360;
        events.push({ type: 'stunt_popup', racer, label: `${deg}° FLAT SPIN +${Math.round(gain)}% NITRO`, kind: 'flatspin', turns: wholeNow });
      }
    }
  } else {
    // Standard air: subtle visual bank with air steering
    st.rollAngle += (steerInput * 0.28 - st.rollAngle) * Math.min(1, dt * 6);
  }
}

export function resolveLanding(racer, perkMods, events) {
  const st = racer.stunt;
  const airTime = st.airTime;
  const TWO_PI = Math.PI * 2;
  // Subtract nearest multiple of 360 deg so render orientation NEVER unwinds full turns!
  const rawRollRem = st.rollAngle - Math.round(st.rollAngle / TWO_PI) * TWO_PI;
  const rawSpinRem = st.spinAngle - Math.round(st.spinAngle / TWO_PI) * TWO_PI;
  const rollErr = Math.abs(rawRollRem);
  const spinErr = Math.abs(rawSpinRem);
  const misalign = Math.max(rollErr, spinErr * 0.6);

  st.airborne = false;
  st.rollAngle = 0;
  st.spinAngle = 0;
  // Ease any small remainder (< 45 deg) smoothly over 0.30s without a single-frame snap
  const maxEase = Math.PI * 0.24;
  st.landRollRem = Math.max(-maxEase, Math.min(maxEase, rawRollRem));
  st.landSpinRem = Math.max(-maxEase, Math.min(maxEase, rawSpinRem));
  st.landEaseTimer = (Math.abs(st.landRollRem) > 0.005 || Math.abs(st.landSpinRem) > 0.005) ? 0.30 : 0;

  if (airTime < 0.35) {
    st.airTime = 0;
    return 'minor';
  }

  // Recovery stat makes landings more forgiving
  const recov = (racer.car.mods?.landingRecovery || 1);
  const badThreshold = 0.88 * recov;
  const sloppyThreshold = 0.38 * recov;

  // Upside-down or severe bad angle -> WRECK
  if (misalign > badThreshold || st.badAngleRisk > 0.62) {
    triggerWreck(racer, perkMods, events, 'BAD LANDING WRECK');
    st.airTime = 0;
    return 'wreck';
  }

  // Sloppy landing -> wobble
  if (misalign > sloppyThreshold) {
    st.wobbleTimer = 0.65;
    racer.speed *= 0.93;
    if (events) {
      events.push({ type: 'landing_sloppy', racer, grade: 'SLOPPY' });
      if (racer.isPlayer) events.push({ type: 'stunt_popup', racer, label: 'SLOPPY LANDING', kind: 'sloppy' });
    }
    st.airTime = 0;
    return 'sloppy';
  }

  // Clean landing -> PERFECT vs GOOD visual grade (scoring & rewards unchanged!)
  const grade = misalign < 0.14 ? 'PERFECT' : 'GOOD';
  st.cleanLandings += 1;
  st.landingBoostTimer = 0.85;
  racer.speed += 7.5;
  addNitro(racer, 8, perkMods, 'stunt');
  if (airTime > 1.1) {
    bumpCombo(racer, perkMods);
    if (events) {
      events.push({ type: 'stunt_popup', racer, label: `${grade} LANDING • BIG AIR ${airTime.toFixed(1)}s`, kind: grade === 'PERFECT' ? 'perfect' : 'clean' });
    }
  } else if (airTime > 0.55 && racer.isPlayer && events) {
    events.push({ type: 'stunt_popup', racer, label: `${grade} LANDING`, kind: grade === 'PERFECT' ? 'perfect' : 'clean' });
  }
  if (perkMods.cleanLandHeal > 0 && st.cleanLandings % 3 === 0 && racer.isPlayer) {
    events.push({ type: 'heal_integrity', amount: perkMods.cleanLandHeal, reason: 'Smooth Operator' });
  }
  if (events) events.push({ type: 'landing_clean', racer, airTime, grade });
  st.airTime = 0;
  return 'clean';
}

export function triggerWreck(racer, perkMods, events, reason = 'WRECKED') {
  if (racer.wreckTimer > 0 || racer.invulnTimer > 0) return;
  racer.stunt.totalWrecks += 1;
  racer.stunt.combo = 0;
  racer.stunt.comboTimer = 0;
  Object.assign(racer.stunt, { airborne: false, airTime: 0, rollAngle: 0 });
  racer.wreckTimer = 1.45;
  racer.invulnTimer = 3.0; // 4.4: 3s respawn ghost with flicker
  racer.nitroActive = false;
  racer.nitroLevel = 0;
  racer.drifting = false;
  racer.speed = Math.max(18, racer.speed * 0.45);
  racer.vy = 4.5;
  if (events) {
    events.push({ type: 'wreck', racer, reason });
  }
}

export function awardNearMiss(racer, perkMods, events) {
  racer.stunt.totalNearMisses += 1;
  bumpCombo(racer, perkMods);
  const gain = 10 + (perkMods.nearMissBonus || 0);
  addNitro(racer, gain, perkMods, 'stunt');
  if (events) {
    events.push({ type: 'stunt_popup', racer, label: `NEAR MISS +${Math.round(gain)}% NITRO`, kind: 'nearmiss' });
  }
}

export function awardPropSmash(racer, perkMods, events) {
  racer.stunt.totalSmashes += 1;
  bumpCombo(racer, perkMods);
  addNitro(racer, 7, perkMods, 'stunt');
  if (events) {
    events.push({ type: 'prop_smash', racer });
  }
}

export function awardKnockdown(attacker, victim, perkMods, events) {
  // 4.7 Boss Overdrive Shield absorbs first takedown hit (30s recharge; +25% Nitro to attacker)
  if (victim.isBoss && victim.bossShieldActive) {
    victim.bossShieldActive = false;
    victim.bossShieldCooldown = 30.0;
    victim.invulnTimer = 1.2;
    addNitro(attacker, 25, perkMods, 'knockdown');
    if (events) {
      events.push({ type: 'boss_shield_break', attacker, victim });
    }
    return;
  }
  attacker.stunt.totalKnockdowns += 1;
  bumpCombo(attacker, perkMods);
  addNitro(attacker, 35, perkMods, 'knockdown');
  triggerWreck(victim, perkMods, events, `KNOCKED DOWN BY ${attacker.name}`);
  if (events) {
    events.push({ type: 'knockdown', attacker, victim });
  }
}

export function bumpCombo(racer, perkMods) {
  racer.stunt.combo += 1;
  racer.stunt.bestCombo = Math.max(racer.stunt.bestCombo || 0, racer.stunt.combo);
  const dur = 4.5 * (perkMods.comboDurationMult || 1);
  racer.stunt.comboMax = dur;
  racer.stunt.comboTimer = dur;
}
