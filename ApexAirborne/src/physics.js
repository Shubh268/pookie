// Custom Arcade Vehicle Physics (fixed 60 Hz timestep, bicycle-style handling in track-spline coordinates).
// Features speed-dependent grip, grin-inducing drift + exit boost, soft walls, ramp launches,
// traffic smashing/near-miss, rival knockdowns, and per-map gravity/grip modifiers.
import * as THREE from 'three';
import { initNitroState, updateNitro, handleNitroTap, addNitro } from './nitro.js';
import { initStuntState, launchFromRamp, updateAirStunt, resolveLanding, awardNearMiss, awardPropSmash, awardKnockdown, triggerWreck } from './stunts.js';

export function createRacerState({ id, name, car, isPlayer, color, aiProfile, startS, startD, startTotalDist = 0, perkMods }) {
  const racer = {
    id,
    name,
    car,
    isPlayer,
    color,
    aiProfile: aiProfile || null,
    s: startS,            // longitudinal distance along spline (meters)
    d: startD,            // lateral offset from road center (meters)
    y: 0,                 // height above road surface (meters)
    vy: 0,
    speed: 0,             // forward m/s
    latVel: 0,            // lateral m/s
    heading: 0,           // yaw offset relative to track tangent (radians)
    yawRate: 0,
    steerInput: 0,
    drifting: false,
    driftDir: 0,
    driftAngle: 0,        // visual & physics slide angle (radians)
    driftTime: 0,
    driftExitBoost: 0,
    pitchVisual: 0,
    rollVisual: 0,
    wheelSpin: 0,
    halfW: car.visual?.body === 'hatch' ? 0.92 : (car.visual?.body === 'stealth' || car.visual?.body === 'hyper') ? 1.03 : 0.98,
    halfL: car.visual?.body === 'hatch' ? 1.92 : car.visual?.body === 'drag' ? 2.50 : 2.24,
    lap: 1,
    totalDist: startTotalDist,
    finished: false,
    finishTime: 0,
    eliminated: false,
    wreckTimer: 0,
    invulnTimer: 0,
    isBoss: !!(aiProfile && aiProfile.isBoss),
    bossShieldActive: !!(aiProfile && aiProfile.isBoss),
    bossShieldCooldown: 0,
    bossShieldPermBroken: false,
    aiPaceMult: 1,
    aiTargetD: startD,
    aiTimer: 0,
    lastRampId: -1,
    rampCooldown: 0,
    wallHitCooldown: 0,
    position: new THREE.Vector3(),
    tangent: new THREE.Vector3(0, 0, -1),
    right: new THREE.Vector3(1, 0, 0),
    up: new THREE.Vector3(0, 1, 0),
    quaternion: new THREE.Quaternion(),
  };

  initNitroState(racer, isPlayer ? perkMods : {});
  initStuntState(racer);
  return racer;
}

// Settle all cars on the starting grid for >= 30 ticks before first countdown frame
export function settleGrid(racers, track, ticks = 30) {
  for (let t = 0; t < ticks; t++) {
    for (const r of racers) {
      r.speed = 0;
      r.latVel = 0;
      r.vy = 0;
      r.y = 0;
      r.heading = 0;
      r.yawRate = 0;
      r.steerInput = 0;
      r.driftAngle = 0;
      r.pitchVisual = 0;
      r.rollVisual = 0;
      r.stunt.airborne = false;
      r.stunt.rollAngle = 0;
      r.stunt.spinAngle = 0;
      r.stunt.landRollRem = 0;
      r.stunt.landSpinRem = 0;
      r.stunt.landEaseTimer = 0;
      syncWorldTransform(r, track);
    }
  }
}

export function stepRacerPhysics(racer, input, track, perkMods, dt, events, opts = {}) {
  const mods = racer.isPlayer ? perkMods : (opts.rivalMods || {});
  const stats = racer.car.stats;
  const cMods = racer.car.mods || {};

  // Pre-GO lock: zero movement, zero collisions, zero stunt/wreck detection; only visual engine-rev shake
  if (opts.raceLocked) {
    racer.speed = 0;
    racer.latVel = 0;
    racer.vy = 0;
    racer.y = 0;
    racer.heading = 0;
    racer.yawRate = 0;
    racer.driftAngle = 0;
    racer.pitchVisual = input.throttle > 0 ? Math.sin(performance.now() * 0.06) * 0.006 : 0;
    racer.rollVisual = input.throttle > 0 ? Math.cos(performance.now() * 0.075) * 0.005 : 0;
    syncWorldTransform(racer, track);
    return;
  }

  if (racer.invulnTimer > 0) racer.invulnTimer = Math.max(0, racer.invulnTimer - dt);
  if (racer.rampCooldown > 0) racer.rampCooldown = Math.max(0, racer.rampCooldown - dt);
  if (racer.wallHitCooldown > 0) racer.wallHitCooldown = Math.max(0, racer.wallHitCooldown - dt);
  if (racer.isBoss && !racer.bossShieldActive && !racer.bossShieldPermBroken && racer.bossShieldCooldown > 0) {
    racer.bossShieldCooldown = Math.max(0, racer.bossShieldCooldown - dt);
    if (racer.bossShieldCooldown <= 0) racer.bossShieldActive = true;
  }

  // Controlled wreck animation: max 1 full rotation (2*PI) then forgiving auto-right on road
  if (racer.wreckTimer > 0) {
    racer.wreckTimer -= dt;
    racer.speed = Math.max(12, racer.speed * (1 - dt * 1.4));
    const prevWreckS = racer.s;
    const stepWreck = racer.speed * dt;
    const isClosed = track.closed !== false;
    racer.s = isClosed
      ? wrapS(racer.s + stepWreck, track.length)
      : Math.max(0, Math.min(track.length - 0.1, racer.s + stepWreck));
    racer.totalDist += stepWreck;
    if (isClosed) {
      if (prevWreckS > track.length * 0.75 && racer.s < track.length * 0.25 && racer.totalDist > track.length * (racer.lap - 0.6)) {
        racer.lap += 1;
        if (events) events.push({ type: 'lap_complete', racer, lap: racer.lap });
      }
    } else if (racer.s >= track.length - 14 && racer.lap === 1) {
      racer.lap = 2;
      if (events) events.push({ type: 'lap_complete', racer, lap: racer.lap });
    }
    racer.d += (0 - racer.d) * Math.min(1, dt * 3.5);
    racer.y = Math.max(0, racer.y + racer.vy * dt);
    racer.vy -= 26 * dt;
    if (racer.y <= 0) { racer.y = 0; racer.vy = 0; }
    racer.driftAngle *= 0.85;
    racer.heading *= 0.85;
    if (Math.abs(racer.stunt.rollAngle) < Math.PI * 2) {
      racer.stunt.rollAngle = Math.min(Math.PI * 2, racer.stunt.rollAngle + dt * 5.2);
    }
    if (racer.wreckTimer <= 0) {
      racer.stunt.rollAngle = 0;
      racer.stunt.spinAngle = 0;
      racer.y = 0;
      racer.speed = Math.max(racer.speed, stats.topSpeed * 0.55);
    }
    syncWorldTransform(racer, track);
    return;
  }

  if (racer.eliminated) {
    racer.speed *= (1 - dt * 2.5);
    syncWorldTransform(racer, track);
    return;
  }

  // Nitro tap handling
  if (input.nitroTap) {
    handleNitroTap(racer, mods, events);
  }
  const nitroState = updateNitro(racer, mods, dt);

  // Surface grip & hazard checks (ice patches, sandstorm, puddles + 4.6 seeded weather grip modifier)
  if (!racer.stunt.airborne) {
    for (const r of track.map.ramps) {
      if (!r.gap) continue;
      const into = racer.s - r.t * track.length;
      if (into > 14 && into < 36) {
        triggerWreck(racer, mods, events, 'FELL IN THE GORGE');
        racer.s += 38 - into;
        break;
      }
    }
  }
  let surfaceGrip = track.map.grip * (track.weatherGripMult || 1.0);
  let hazardDrag = 1.0;
  for (const hz of track.hazards) {
    const ds = Math.abs(wrapDelta(hz.s, racer.s, track.length));
    if (ds < hz.length * 0.5 && Math.abs(racer.d - hz.d) < hz.width * 0.5) {
      if (hz.kind === 'ice') surfaceGrip *= 0.55 * (cMods.offroadGrip || 1);
      if (hz.kind === 'sandstorm') hazardDrag = 0.92;
      if (hz.kind === 'crane' && racer.y < 2.2) {
        const swingD = Math.sin(track.elapsed * 1.8 + hz.phase) * (track.roadWidth * 0.35);
        if (Math.abs(racer.d - swingD) < 2.6 && ds < 3.5) {
          triggerWreck(racer, mods, events, 'CRANE IMPACT');
        }
      }
      if (hz.kind === 'lava' && racer.y < 0.8) {
        racer.speed *= 0.96;
      }
    }
  }
  surfaceGrip = Math.min(1.25, surfaceGrip * (cMods.offroadGrip ? Math.max(1, cMods.offroadGrip * 0.85) : 1));

  // Effective top speed & acceleration
  const exitBoostMult = racer.driftExitBoost > 0 ? 1.12 : 1.0;
  const landingMult = racer.stunt.landingBoostTimer > 0 ? 1.14 : 1.0;
  const aiPace = racer.isPlayer ? 1.0 : (racer.aiPaceMult || 1.0);
  const bossFinalMult = (racer.isBoss && racer.lap >= (opts.totalLaps || 2)) ? 1.04 : 1.0;
  const maxSpeed = stats.topSpeed * (mods.topSpeedMult || 1) * nitroState.speedMult * exitBoostMult * landingMult * hazardDrag * aiPace * bossFinalMult;
  const accelBase = stats.accel * (mods.accelMult || 1) * nitroState.accelMult * (racer.speed < 28 ? (cMods.launchBoost || 1) : 1);

  if (racer.driftExitBoost > 0) racer.driftExitBoost = Math.max(0, racer.driftExitBoost - dt);

  // Longitudinal speed update (preserve forward momentum while airborne — no mid-air tire braking)
  if (racer.finished) {
    racer.speed += (maxSpeed * 0.55 - racer.speed) * dt * 1.8;
  } else if (racer.stunt.airborne) {
    if (input.throttle > 0) {
      const accelCurve = Math.max(0.22, 1 - (racer.speed / (maxSpeed * 1.06)) * 0.72);
      racer.speed += accelBase * accelCurve * input.throttle * dt;
    } else {
      racer.speed = Math.max(0, racer.speed - 1.2 * dt);
    }
  } else if (input.brake > 0) {
    racer.speed = Math.max(0, racer.speed - 48 * input.brake * dt);
  } else if (input.throttle > 0) {
    const accelCurve = Math.max(0.22, 1 - (racer.speed / (maxSpeed * 1.06)) * 0.72);
    racer.speed += accelBase * accelCurve * input.throttle * dt;
  } else if (input.brake > 0) {
    racer.speed = Math.max(0, racer.speed - 48 * input.brake * dt);
  } else {
    racer.speed = Math.max(0, racer.speed - 10 * dt);
  }
  // Soft cap so nitro/landing bursts bleed off naturally instead of hard-clamping
  if (racer.speed > maxSpeed) {
    racer.speed -= (racer.speed - maxSpeed) * Math.min(1, dt * 2.6);
  }

  // Smooth steering input
  racer.steerInput += (input.steer - racer.steerInput) * Math.min(1, dt * 14);

  // Drift state machine (grounded only)
  const wasDrifting = racer.drifting;
  if (!racer.stunt.airborne && input.drift && racer.speed > 28) {
    if (!racer.drifting && Math.abs(racer.steerInput) > 0.12) {
      racer.drifting = true;
      racer.driftDir = Math.sign(racer.steerInput);
      racer.driftTime = 0;
    } else if (racer.drifting) {
      racer.driftTime += dt;
      // Allow steering to modulate slide angle cleanly
      const targetAngle = racer.driftDir * (0.34 + 0.24 * Math.abs(racer.steerInput)) * stats.drift;
      racer.driftAngle += (targetAngle - racer.driftAngle) * Math.min(1, dt * 6.5);
      // Charge nitro continuously while drifting!
      const driftCharge = (15 + Math.min(14, racer.speed * 0.14)) * dt;
      addNitro(racer, driftCharge, mods, 'drift');
      // Slight speed bleed during deep drift, mitigated by high drift stat
      racer.speed *= (1 - dt * (0.08 / Math.max(0.7, stats.drift)));
    }
  } else {
    racer.drifting = false;
    if (wasDrifting && racer.driftTime > 0.45) {
      // Snap-out exit boost!
      racer.driftExitBoost = 0.65 * (mods.driftExitBoostMult || 1);
      racer.speed += 5.5 * (mods.driftExitBoostMult || 1);
      if (events && racer.isPlayer) {
        events.push({ type: 'drift_exit', racer, driftTime: racer.driftTime });
      }
    }
    racer.driftTime = 0;
    racer.driftAngle += (0 - racer.driftAngle) * Math.min(1, dt * 9);
  }

  // Lateral movement (speed-dependent grip + curve centrifugal push + air control)
  const curv = track.getCurvatureAt(racer.s);
  const handling = stats.handling * (mods.handlingMult || 1) * (cMods.cornerGrip || 1) * (cMods.downforce || 1);
  const speedGripFactor = Math.max(0.55, 1.15 - (racer.speed / 135) * 0.45);
  const wobble = racer.stunt.wobbleTimer > 0 ? Math.sin(racer.stunt.wobbleTimer * 26) * 6 : 0;

  let latSpeed = 0;
  if (racer.stunt.airborne) {
    const airCtrl = stats.airControl * (cMods.airControlMult || 1) * (mods.airControlMult || 1);
    latSpeed = racer.steerInput * 11.5 * airCtrl;
  } else {
    const driftBonus = racer.drifting ? (1.28 * (cMods.driftControl || 1)) : 1.0;
    const steerLat = racer.steerInput * 25.5 * handling * speedGripFactor * driftBonus * surfaceGrip;
    // Centrifugal force pulls car outward on tight turns (encouraging drifting!)
    const centrifugal = -curv * racer.speed * racer.speed * (0.048 / Math.max(0.65, surfaceGrip * (cMods.downforce || 1)));
    latSpeed = steerLat + centrifugal + wobble;
    if (racer.isPlayer && input.assist) {
      // Gentle steering assist keeps player cleanly inside the road without fighting them
      const edge = track.roadWidth * 0.42;
      if (Math.abs(racer.d) > edge * 0.78) {
        latSpeed += -Math.sign(racer.d) * 5.5;
      }
    }
  }

  racer.latVel += (latSpeed - racer.latVel) * Math.min(1, dt * (racer.drifting ? 5.5 : 10.5));

  // Clamp grounded yaw perturbation (<= 3 rad/s) and decay smoothly back to road tangent
  racer.yawRate = Math.max(-3.0, Math.min(3.0, racer.yawRate * Math.max(0, 1 - dt * 8)));
  racer.heading = Math.max(-0.45, Math.min(0.45, racer.heading + racer.yawRate * dt));
  racer.heading *= Math.max(0, 1 - dt * 6.5);

  // Substep movement so per-step travel <= 0.5m at 300+ km/h (swept barrier test, zero tunneling!)
  const totalStepDist = Math.hypot(racer.speed, racer.latVel) * dt;
  const subSteps = Math.max(1, Math.ceil(totalStepDist / 0.45));
  const subDt = dt / subSteps;
  const padW = (racer.halfW || 0.98) + 0.14;
  const closed = track.closed !== false;
  let wallHitThisTick = false;

  const prevS = racer.s;
  let dsTotal = 0;
  for (let st = 0; st < subSteps; st++) {
    const stepDs = racer.speed * subDt;
    racer.s = closed ? wrapS(racer.s + stepDs, track.length) : Math.max(0, Math.min(track.length - 0.1, racer.s + stepDs));
    dsTotal += stepDs;
    racer.d += racer.latVel * subDt;

    const bounds = track.sampler?.getRoadBoundsAt ? track.sampler.getRoadBoundsAt(racer.s) : { minD: -track.roadWidth * 0.5, maxD: track.roadWidth * 0.5 };
    const loD = bounds.minD + padW;
    const hiD = bounds.maxD - padW;

    // Swept barrier wall collision: ZERO slowdown while airborne; smooth Asphalt-style wall slide on ground!
    if (racer.d < loD || racer.d > hiD) {
      const wallSign = racer.d > hiD ? 1 : -1;
      racer.d = wallSign > 0 ? hiD : loD;
      const intoWall = racer.latVel * wallSign;
      // Above the ~0.9m guardrail in mid-air: keep inside corridor with ZERO speed loss or wall scrape!
      if (racer.stunt.airborne || racer.y > 1.25) {
        if (intoWall > 0) racer.latVel = 0;
      } else if (intoWall > 4.5 && !wallHitThisTick && racer.wallHitCooldown <= 0) {
        wallHitThisTick = true;
        racer.wallHitCooldown = 0.45;
        const impactAngle = Math.atan2(intoWall, Math.max(1.0, racer.speed));
        const angleFrac = Math.min(1, impactAngle / (Math.PI * 0.5));
        const scrub = 0.025 + 0.56 * Math.pow(angleFrac, 1.45);
        racer.speed = Math.max(0, racer.speed * (1 - scrub));
        racer.latVel = -wallSign * Math.min(1.1, intoWall * 0.08);
        racer.heading *= 0.55;
        racer.yawRate = 0;
        const f = track.sampleAt(racer.s);
        const contactPt = f.pos.clone().addScaledVector(f.right, wallSign > 0 ? bounds.maxD - 0.12 : bounds.minD + 0.12).addScaledVector(f.up, 0.55);
        const contactNorm = f.right.clone().multiplyScalar(-wallSign);
        const impulse = Math.min(2.5, (intoWall * (racer.car.stats.weight || 1)) / 22);
        if (track.lastContacts) {
          track.lastContacts.push({ point: contactPt, normal: contactNorm, ttl: 0.45 });
        }
        if (events) {
          events.push({ type: 'wall_scrape', racer, point: contactPt, normal: contactNorm, impulse, normalSpeed: intoWall });
        }
      } else if (intoWall > 0) {
        racer.speed *= Math.max(0, 1 - subDt * 0.18);
        racer.latVel = 0;
      }
    }
  }
  racer.totalDist += dsTotal;
  if (closed) {
    // totalDist guard stops a car shunted back over the line from being credited the same lap twice
    if (prevS > track.length * 0.85 && racer.s < track.length * 0.15 && racer.totalDist > track.length * (racer.lap - 0.5)) {
      racer.lap += 1;
      if (events) events.push({ type: 'lap_complete', racer, lap: racer.lap });
    }
  } else if (racer.s >= track.length - 14 && racer.lap === 1) {
    racer.lap = 2;
    if (events) events.push({ type: 'lap_complete', racer, lap: racer.lap });
  }

  // Ramp detection (when grounded)
  if (!racer.stunt.airborne && racer.rampCooldown <= 0 && racer.speed > 26) {
    for (let i = 0; i < track.ramps.length; i++) {
      const rmp = track.ramps[i];
      const distS = wrapDelta(rmp.s, racer.s, track.length);
      if (Math.abs(distS) < 5.2 && Math.abs(racer.d - rmp.d) < rmp.width * 0.56) {
        racer.lastRampId = i;
        racer.rampCooldown = 1.0;
        const startY = track.sampler ? track.sampler.getRampElevation(racer.s, racer.d) : 0;
        launchFromRamp(racer, rmp, track.map.gravity, mods, events, startY);
        break;
      }
    }
  }

  // Vertical / airborne flight physics
  if (racer.stunt.airborne) {
    const effG = 28 * track.map.gravity * (cMods.gravityMult || 1) * (mods.gravityMult || 1);
    racer.y += racer.vy * dt;
    racer.vy -= effG * dt;
    updateAirStunt(racer, racer.steerInput, mods, dt, events);
    if (racer.y <= 0) {
      racer.y = 0;
      racer.vy = 0;
      racer.pitchVisual *= 0.15;
      resolveLanding(racer, mods, events);
    }
  } else {
    updateAirStunt(racer, racer.steerInput, mods, dt, events);
  }

  // Visual weight transfer (pitch on accel/nitro, roll on turn)
  const targetPitch = racer.stunt.airborne
    ? Math.max(-0.35, Math.min(0.42, racer.vy * 0.018))
    : (racer.nitroActive ? 0.045 : 0) - (input.brake * 0.04);
  const targetRoll = racer.stunt.airborne ? 0 : (-racer.steerInput * 0.075 - racer.driftAngle * 0.12);
  racer.pitchVisual += (targetPitch - racer.pitchVisual) * Math.min(1, dt * 8);
  racer.rollVisual += (targetRoll - racer.rollVisual) * Math.min(1, dt * 9);
  if (!racer.stunt.airborne) racer.rollVisual = Math.max(-0.08, Math.min(0.08, racer.rollVisual));
  racer.wheelSpin += racer.speed * dt * 1.4;

  // Pickups (Nitro crystals)
  const pickupR = 2.9;
  for (const pk of track.pickups) {
    if (pk.respawn > 0) continue;
    const dS = Math.abs(wrapDelta(pk.s, racer.s, track.length));
    const dD = Math.abs(pk.d - racer.d);
    if (dS < pickupR && dD < pickupR && racer.y < 3.5) {
      pk.respawn = 8.0;
      addNitro(racer, pk.large ? 38 : 22, mods, 'generic');
      if (events && racer.isPlayer) {
        events.push({ type: 'pickup', racer, large: pk.large });
      }
    }
  }

  // Smashable roadside/track props
  for (const prop of track.smashables) {
    if (prop.smashed) continue;
    const dS = Math.abs(wrapDelta(prop.s, racer.s, track.length));
    if (dS < 2.6 && Math.abs(prop.d - racer.d) < 2.2 && racer.y < 2.4) {
      prop.smashed = true;
      prop.respawn = 12;
      awardPropSmash(racer, mods, events);
    }
  }

  // Traffic collision & near-miss detection
  for (const tf of track.traffic) {
    if (tf.smashedTimer > 0) continue;
    const dS = Math.abs(wrapDelta(tf.s, racer.s, track.length));
    const dD = Math.abs(tf.d - racer.d);
    if (dS < 3.6 && dD < 2.0 && racer.y < 2.2) {
      // Smash traffic! During nitro or heavy car, plow right through for combo points!
      tf.smashedTimer = 7.0;
      if (racer.nitroActive || stats.weight >= 1.2 || racer.speed > 65) {
        awardPropSmash(racer, mods, events);
        racer.speed *= 0.94;
        if (events) events.push({ type: 'traffic_smash', racer, traffic: tf });
      } else {
        racer.speed *= 0.74;
        if (events) events.push({ type: 'traffic_hit', racer, traffic: tf });
      }
    } else if (racer.isPlayer && dS < 4.5 && dD >= 2.0 && dD < 4.6 && racer.speed > 45 && !tf.nearMissed) {
      tf.nearMissed = true;
      tf.nearMissReset = 3.0;
      awardNearMiss(racer, mods, events);
    }
  }

  syncWorldTransform(racer, track, dt);
}

// Resolve car-to-car oriented-box impulse collisions & Knockdowns
export function resolveRacerCollisions(racers, track, perkMods, events, opts = {}) {
  if (opts.raceLocked) return;
  const softLaunch = (opts.launchGrace || 0) > 0;
  const maxD = track.roadWidth * 0.5 - 1.15;

  for (let i = 0; i < racers.length; i++) {
    const a = racers[i];
    if (a.wreckTimer > 0 || a.eliminated || a.finished) continue;
    for (let j = i + 1; j < racers.length; j++) {
      const b = racers[j];
      if (b.wreckTimer > 0 || b.eliminated || b.finished) continue;

      const dS = wrapDelta(b.s, a.s, track.length); // + means b is ahead of a
      const dD = b.d - a.d;                         // + means b is to the right of a
      const dY = Math.abs(b.y - a.y);
      const sumL = (a.halfL || 2.24) + (b.halfL || 2.24);
      const sumW = (a.halfW || 0.98) + (b.halfW || 0.98);

      if (Math.abs(dS) < sumL && Math.abs(dD) < sumW && dY < 1.9) {
        const penS = sumL - Math.abs(dS);
        const penD = sumW - Math.abs(dD);
        const mA = a.car.stats.weight || 1.0;
        const mB = b.car.stats.weight || 1.0;
        const invA = 1 / mA;
        const invB = 1 / mB;
        const invSum = invA + invB;
        const isSideHit = penD <= penS;

        // Capped positional depenetration (<= 0.35m per tick, never pushes off road!)
        if (isSideHit) {
          const signD = dD >= 0 ? 1 : -1;
          const corr = Math.min(softLaunch ? 0.16 : 0.32, penD * 0.65);
          a.d = Math.max(-maxD, Math.min(maxD, a.d - signD * corr * (invA / invSum)));
          b.d = Math.max(-maxD, Math.min(maxD, b.d + signD * corr * (invB / invSum)));
        } else {
          const signS = dS >= 0 ? 1 : -1;
          const corr = Math.min(softLaunch ? 0.18 : 0.35, penS * 0.65);
          a.s = wrapS(a.s - signS * corr * (invA / invSum), track.length);
          b.s = wrapS(b.s + signS * corr * (invB / invSum), track.length);
        }

        // During 1.5s launch grace period: soft separation only (no impulse, no knockdowns!)
        if (softLaunch) continue;

        const restitution = 0.28;
        let impulseMag = 0;
        let relNormalSpeed = 0;
        let normWorld;
        const midF = track.sampleAt(a.s);
        const contactPt = midF.pos.clone()
          .addScaledVector(midF.right, (a.d + b.d) * 0.5)
          .addScaledVector(midF.up, Math.max(0.55, (a.y + b.y) * 0.5 + 0.55));

        if (isSideHit) {
          const signD = dD >= 0 ? 1 : -1;
          const relLat = (b.latVel - a.latVel) * signD;
          relNormalSpeed = Math.max(0, -relLat);
          const j = Math.min(18, ((1 + restitution) * Math.max(2.2, relNormalSpeed)) / invSum);
          a.latVel -= signD * j * invA;
          b.latVel += signD * j * invB;
          // Side rub scrubs a bit of forward speed + mild clamped yaw nudge
          a.speed *= 0.975;
          b.speed *= 0.975;
          const yawKick = 0.24 * Math.min(1, relNormalSpeed / 4.0);
          a.yawRate = Math.max(-1.2, Math.min(1.2, a.yawRate - signD * yawKick * invA));
          b.yawRate = Math.max(-1.2, Math.min(1.2, b.yawRate + signD * yawKick * invB));
          impulseMag = j / 12;
          normWorld = midF.right.clone().multiplyScalar(signD);
        } else {
          // Rear/front shunt transfers momentum cleanly by class mass!
          const signS = dS >= 0 ? 1 : -1;
          const relFwd = (b.speed - a.speed) * signS;
          relNormalSpeed = Math.max(0, -relFwd);
          const j = Math.min(26, ((1 + restitution) * Math.max(1.5, relNormalSpeed)) / invSum);
          a.speed = Math.max(0, a.speed - signS * j * invA * 0.85);
          b.speed = Math.max(0, b.speed + signS * j * invB * 0.85);
          impulseMag = j / 14;
          normWorld = midF.tangent.clone().multiplyScalar(signS);
        }

        if (track.lastContacts) {
          track.lastContacts.push({ point: contactPt, normal: normWorld, ttl: 0.45 });
        }

        // Evaluate Knockdown (relative impulse + nitro + class mass + perks)
        const ramA = (mA * (a.car.mods?.ramForce || 1) * (a.isPlayer ? (perkMods.ramForceMult || 1) : 1))
          * (a.nitroActive ? 1.85 : 1.0) + a.speed * 0.012;
        const ramB = (mB * (b.car.mods?.ramForce || 1) * (b.isPlayer ? (perkMods.ramForceMult || 1) : 1))
          * (b.nitroActive ? 1.85 : 1.0) + b.speed * 0.012;

        if (ramA > ramB * 1.28 && (a.nitroActive || (a.speed > 58 && impulseMag > 0.65)) && b.invulnTimer <= 0) {
          awardKnockdown(a, b, a.isPlayer ? perkMods : {}, events);
        } else if (ramB > ramA * 1.28 && (b.nitroActive || (b.speed > 58 && impulseMag > 0.65)) && a.invulnTimer <= 0) {
          awardKnockdown(b, a, b.isPlayer ? perkMods : {}, events);
        } else if (events) {
          events.push({ type: 'car_bump', a, b, point: contactPt, normal: normWorld, impulse: impulseMag, normalSpeed: relNormalSpeed });
        }
      }
    }
  }
}

const _mat = new THREE.Matrix4();
const _qExtra = new THREE.Quaternion();
const _euler = new THREE.Euler();

export function syncWorldTransform(racer, track) {
  const frame = track.sampleAt(racer.s);
  racer.tangent.copy(frame.tangent);
  racer.right.copy(frame.right);
  racer.up.copy(frame.up);

  // Wheels sit at y=0 in car-local space, so rideHeight = 0.02m puts tires flush on asphalt!
  const rampH = (!racer.stunt.airborne && track.sampler) ? track.sampler.getRampElevation(racer.s, racer.d) : 0;
  racer.position.copy(frame.pos)
    .addScaledVector(frame.right, racer.d)
    .addScaledVector(frame.up, racer.y + rampH + 0.02);

  // Build basis orientation matching road tangent & normal
  _mat.makeBasis(frame.right, frame.up, frame.tangent.clone().negate());
  racer.quaternion.setFromRotationMatrix(_mat);

  // Grounded: lock pitch/roll tightly to road normal (+ mild visual lean + smooth 0.3s landing remainder ease); airborne: allow stunts
  const landSpin = racer.stunt.airborne ? 0 : (racer.stunt.landSpinRem || 0);
  const landRoll = racer.stunt.airborne ? 0 : (racer.stunt.landRollRem || 0);
  const yaw = -racer.driftAngle + racer.stunt.spinAngle + landSpin - racer.steerInput * 0.08 + (racer.heading || 0);
  const pitch = racer.stunt.airborne ? racer.pitchVisual : Math.max(-0.06, Math.min(0.06, racer.pitchVisual));
  const roll = racer.stunt.airborne ? (racer.rollVisual + racer.stunt.rollAngle) : (Math.max(-0.08, Math.min(0.08, racer.rollVisual)) + landRoll + (racer.wreckTimer > 0 ? racer.stunt.rollAngle : 0));
  _euler.set(pitch, yaw, roll, 'YXZ');
  _qExtra.setFromEuler(_euler);
  racer.quaternion.multiply(_qExtra);
}

export function wrapS(s, length) {
  let out = s % length;
  if (out < 0) out += length;
  return out;
}

export function wrapDelta(targetS, currentS, length) {
  let d = targetS - currentS;
  if (d < -length * 0.5) d += length;
  if (d > length * 0.5) d -= length;
  return d;
}
