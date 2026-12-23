// 9 AI Rivals: 7 exact names & personalities from Bluff in Bluff order, plus 2 new ones (Zara & Nyx).
import { CARS } from './cars.js';
import { createRng } from './rng.js';

// 4.5 Rival personalities: expose aggression, stuntChance, wreckChance + tag (no new AI logic)
export const RIVAL_ROSTER = [
  { id: 'mastermind',  name: 'K A L K I', role: 'Mastermind',  tag: 'Aggressive', color: '#2dd4bf', aggression: 0.85, nitroSkill: 0.95, stuntConfidence: 0.90, stuntChance: 0.90, driftSkill: 0.94, mistakeRate: 0.06, wreckChance: 0.06 },
  { id: 'oracle',      name: 'Rhea',      role: 'Oracle',      tag: 'Clean',      color: '#fb923c', aggression: 0.65, nitroSkill: 0.92, stuntConfidence: 0.86, stuntChance: 0.86, driftSkill: 0.92, mistakeRate: 0.08, wreckChance: 0.08 },
  { id: 'phantom',     name: 'Orion',     role: 'Phantom',     tag: 'Showoff',    color: '#38bdf8', aggression: 0.72, nitroSkill: 0.88, stuntConfidence: 0.92, stuntChance: 0.92, driftSkill: 0.88, mistakeRate: 0.10, wreckChance: 0.10 },
  { id: 'strategist',  name: 'Nova',      role: 'Strategist',  tag: 'Defensive',  color: '#60a5fa', aggression: 0.55, nitroSkill: 0.84, stuntConfidence: 0.75, stuntChance: 0.75, driftSkill: 0.86, mistakeRate: 0.11, wreckChance: 0.11 },
  { id: 'gambler',     name: 'Kai',       role: 'Gambler',     tag: 'Gambler',    color: '#f472b6', aggression: 0.82, nitroSkill: 0.78, stuntConfidence: 0.96, stuntChance: 0.96, driftSkill: 0.80, mistakeRate: 0.22, wreckChance: 0.22 },
  { id: 'safe',        name: 'Luna',      role: 'Safe',        tag: 'Clean',      color: '#fbbf24', aggression: 0.30, nitroSkill: 0.72, stuntConfidence: 0.55, stuntChance: 0.55, driftSkill: 0.82, mistakeRate: 0.05, wreckChance: 0.05 },
  { id: 'manipulator', name: 'Vex',       role: 'Manipulator', tag: 'Aggressive', color: '#a78bfa', aggression: 0.94, nitroSkill: 0.82, stuntConfidence: 0.80, stuntChance: 0.80, driftSkill: 0.84, mistakeRate: 0.14, wreckChance: 0.14 },
  // 2 new rivals matching Bluff's style
  { id: 'vanguard',    name: 'Zara',      role: 'Daredevil',   tag: 'Showoff',    color: '#f43f5e', aggression: 0.78, nitroSkill: 0.86, stuntConfidence: 0.98, stuntChance: 0.98, driftSkill: 0.85, mistakeRate: 0.19, wreckChance: 0.19 },
  { id: 'reaper',      name: 'Nyx',       role: 'Shadow',      tag: 'Defensive',  color: '#34d399', aggression: 0.88, nitroSkill: 0.90, stuntConfidence: 0.84, stuntChance: 0.84, driftSkill: 0.90, mistakeRate: 0.12, wreckChance: 0.12 },
];

// 4.7 Final-race Boss Rival & bespoke hypercar
export const BOSS_CAR = {
  id: 'boss-sovereign',
  name: 'Sovereign Omega',
  tier: 'BOSS',
  tagline: 'Overdrive Shield Prototype',
  perk: 'Regenerating Overdrive Shield & +4% final-lap speed',
  color: '#0f172a',
  accent: '#f59e0b',
  sound: 'turbine',
  stats: { topSpeed: 100, accel: 45, handling: 1.08, drift: 1.08, nitroCap: 120, airControl: 1.12, weight: 1.18 },
  visual: { body: 'hyper', spoiler: 'wing', length: 4.55, width: 2.08, height: 1.06 },
  mods: { ramForce: 1.15, downforce: 1.08 },
};

export const BOSS_RIVAL = {
  id: 'boss-overlord',
  name: 'APEX OVERLORD',
  role: 'Finale Boss',
  tag: 'Boss',
  isBoss: true,
  bossRule: 'Overdrive Shield',
  color: '#f59e0b',
  aggression: 0.90,
  nitroSkill: 0.96,
  stuntConfidence: 0.92,
  stuntChance: 0.92,
  driftSkill: 0.95,
  mistakeRate: 0.05,
  wreckChance: 0.05,
  car: BOSS_CAR,
};

export const DIFFICULTY_PRESETS = {
  rookie: { label: 'Rookie', speedScale: 0.86, rubberMax: 0.07, mistakeMult: 1.35, scrapMult: 0.9 },
  pro:    { label: 'Pro',    speedScale: 0.96, rubberMax: 0.09, mistakeMult: 1.00, scrapMult: 1.0 },
  legend: { label: 'Legend', speedScale: 1.04, rubberMax: 0.11, mistakeMult: 0.75, scrapMult: 1.25 },
};

export function createRivalLineup(count, rng, playerCarId, includeBoss = false) {
  const clamped = Math.max(0, Math.min(9, count));
  const pool = CARS.filter((c) => c.id !== playerCarId);
  const shuffledCars = rng.shuffle(pool);
  const lineup = [];
  for (let i = 0; i < clamped; i++) {
    if (includeBoss && i === 0) {
      lineup.push({ ...BOSS_RIVAL, car: BOSS_CAR });
      continue;
    }
    const profile = RIVAL_ROSTER[i];
    lineup.push({
      ...profile,
      car: shuffledCars[i % shuffledCars.length],
    });
  }
  return lineup;
}

// Compute AI control inputs each fixed physics tick (100% seeded RNG, zero Math.random!)
export function updateRivalAI(racer, track, allRacers, player, playerLastStunt, difficultyKey, perkMods, dt, rng = null) {
  const diff = DIFFICULTY_PRESETS[difficultyKey] || DIFFICULTY_PRESETS.pro;
  const ai = racer.aiProfile;
  const rand = rng || racer._aiRng || (racer._aiRng = createRng(`AI|${racer.id || racer.name}`));
  const input = { throttle: 1, brake: 0, steer: 0, drift: false, nitroTap: false };

  if (racer.wreckTimer > 0 || racer.eliminated || racer.finished) {
    input.throttle = 0;
    return input;
  }

  racer.aiTimer = (racer.aiTimer || 0) - dt;
  const halfW = track.roadWidth * 0.44;

  // Target lane: seek ramps, avoid traffic, draft/block player, or copy player's stunt!
  if (racer.aiTimer <= 0) {
    racer.aiTimer = 0.25 + rand.next() * 0.35;
    let targetD = (rand.next() - 0.5) * halfW * 1.1;

    // Look ahead for upcoming ramp
    const lookAhead = 75;
    const nearRamp = track.ramps.find((rmp) => {
      const ds = wrapDelta(rmp.s, racer.s, track.length);
      return ds > 6 && ds < lookAhead;
    });

    const copyBoost = (playerLastStunt && playerLastStunt.age < 6.5) ? (0.35 * (perkMods.rivalCopyMult || 1)) : 0;
    const wantRamp = Math.min(0.98, ai.stuntConfidence + copyBoost);

    if (nearRamp && rand.next() < wantRamp) {
      // Aim for the ramp; mistakeRate can make them clip the edge at a bad angle!
      const err = (rand.next() < (ai.mistakeRate * diff.mistakeMult + (perkMods.rivalMistakeAdd || 0)))
        ? (rand.next() < 0.5 ? -1 : 1) * (nearRamp.width * 0.52)
        : (rand.next() - 0.5) * (nearRamp.width * 0.35);
      targetD = nearRamp.d + err;
      racer.aiCopyingStunt = copyBoost > 0;
    } else if (player && racer !== player && !player.wreckTimer && racer.totalDist > 160) {
      const dsPlayer = wrapDelta(player.s, racer.s, track.length);
      // Draft behind player or aggressively bump/block when close (after initial launch pack spreads)
      if (Math.abs(dsPlayer) < 16 && ai.aggression > 0.55) {
        targetD = player.d + (Math.abs(dsPlayer) < 6 ? 0 : Math.sign(racer.d - player.d) * 1.2);
      } else if (dsPlayer > 14 && dsPlayer < 45) {
        // Slipstream
        targetD = player.d;
      }
    }

    // Avoid upcoming swinging crane (harbor-docks) and lava pool (magma-rim) hazards
    if (track.hazards && track.hazards.length > 0) {
      for (const hz of track.hazards) {
        if (hz.kind !== 'crane' && hz.kind !== 'lava') continue;
        const dsHz = wrapDelta(hz.s, racer.s, track.length);
        if (dsHz > 4 && dsHz < 72) {
          if (hz.kind === 'crane') {
            const eta = dsHz / Math.max(20, racer.speed);
            const swingD = Math.sin((track.elapsed + eta) * 1.8 + hz.phase) * (track.roadWidth * 0.35);
            targetD = swingD >= 0 ? -halfW * 0.72 : halfW * 0.72;
          } else {
            targetD = hz.d >= 0 ? -halfW * 0.68 : halfW * 0.68;
          }
          break;
        }
      }
    }

    racer.aiTargetD = Math.max(-halfW, Math.min(halfW, targetD));
  }

  // Steer smoothly toward target lateral offset + curve anticipation
  const errD = (racer.aiTargetD ?? 0) - racer.d;
  const curv = track.getCurvatureAt(racer.s + 22);
  let steer = errD * 0.22 + curv * 16;
  steer = Math.max(-1, Math.min(1, steer));
  input.steer = steer;

  // Drift on tight corners
  if (Math.abs(curv) > 0.018 && racer.speed > 42 && rand.next() < ai.driftSkill) {
    input.drift = true;
  }

  // Nitro usage: boost on straights, before ramps, or when behind
  if (racer.nitro >= 34 && !racer.nitroActive && Math.abs(curv) < 0.016) {
    if (rand.next() < ai.nitroSkill * dt * 2.2) {
      input.nitroTap = true;
    }
  } else if (racer.nitroActive && racer.nitroLevel < 3 && racer.nitro > 60 && rand.next() < ai.nitroSkill * dt * 1.1) {
    input.nitroTap = true;
  }

  // Read curvature-based target-speed profile from track so rivals brake/drift cleanly for hairpins
  const speedFac = track.getTargetSpeedFactor ? Math.min(track.getTargetSpeedFactor(racer.s + 28), track.getTargetSpeedFactor(racer.s + 55)) : 1.0;
  const maxCornerSpd = racer.car.stats.topSpeed * speedFac * 1.12;
  if (racer.speed > maxCornerSpd && speedFac < 0.72) {
    input.throttle = 0.45;
    input.brake = 0.35;
    input.drift = true;
  }

  // Class-balanced pace + fair pack rubber-banding so wrecks don't cause 50%+ finish-time blowouts
  const refTopSpeed = (player?.car?.stats?.topSpeed) || 88;
  const classNorm = Math.max(0.90, Math.min(1.14, refTopSpeed / Math.max(60, racer.car.stats.topSpeed)));
  let pace = diff.speedScale * classNorm;

  // Reference distance: blend player and pack leader so all-AI races also stay competitive
  let refDist = player ? player.totalDist : racer.totalDist;
  if (allRacers && allRacers.length > 1) {
    let leadDist = refDist;
    for (const o of allRacers) {
      if (!o.eliminated && o.totalDist > leadDist) leadDist = o.totalDist;
    }
    refDist = racer === player ? leadDist : Math.max(refDist, leadDist - 35);
  }
  const gap = racer.totalDist - refDist;
  if (gap < -20) {
    pace += Math.min(diff.rubberMax + 0.20, (-gap - 20) * 0.0028);
  } else if (gap > 40) {
    pace -= Math.min(diff.rubberMax + 0.06, (gap - 40) * 0.0016);
  }
  racer.aiPaceMult = pace;

  return input;
}

function wrapDelta(targetS, currentS, length) {
  let d = targetS - currentS;
  if (d < -length * 0.5) d += length;
  if (d > length * 0.5) d -= length;
  return d;
}
