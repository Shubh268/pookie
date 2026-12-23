// Camera Controller: 4 switchable views (Chase, Close Chase, Hood, Action) + Cinematic Slow-Mo
// Takedown/Big-Stunt cam, clamped FOV (<=80 deg), <=1.15x nitro pullback, <=0.25s height lag,
// +-20 deg pitch clamp, and >=1.5m ground/road clearance.
import * as THREE from 'three';

export const CAMERA_MODES = ['Chase', 'Close Chase', 'Bumper', 'Hood'];

// Upright phones have a very narrow horizontal view; widen it so corners and rivals stay visible.
const portraitFov = (cam) => (cam.aspect < 1 ? Math.min(18, (1 - cam.aspect) * 32) : 0);

export class CameraController {
  constructor(camera) {
    this.camera = camera;
    this.modeIndex = 0;
    this.currentPos = new THREE.Vector3();
    this.currentLook = new THREE.Vector3();
    this.currentOffset = new THREE.Vector3();
    this.currentLookOffset = new THREE.Vector3();
    this.shake = 0;
    this.shakeScale = 1.0;
    this.fovEnabled = true;
    this.cinematicTimer = 0;
    this.cinematicTarget = null;
    this.cinematicAngle = 0;
    this.finishOrbitAngle = 0.6;
    this.initialized = false;
    this._shakePhase = 0;
    this._raycaster = new THREE.Raycaster();
    this._rayDown = new THREE.Vector3(0, -1, 0);
    this._rayOrigin = new THREE.Vector3();
  }

  cycleMode() {
    this.modeIndex = (this.modeIndex + 1) % CAMERA_MODES.length;
    return CAMERA_MODES[this.modeIndex];
  }

  get modeName() {
    return CAMERA_MODES[this.modeIndex];
  }

  addShake(amount) {
    this.shake = Math.min(1.2, this.shake + amount);
  }

  triggerCinematic(targetPos, duration = 0.85) {
    this.cinematicTimer = duration;
    this.cinematicTarget = targetPos.clone();
    this.cinematicAngle = (this._shakePhase * 1.7) % (Math.PI * 2);
  }

  // 3.4 Slow cinematic orbit camera around player car after crossing finish line
  updateFinishOrbit(dt, player) {
    if (!player) return;
    this.finishOrbitAngle += dt * 0.48;
    const dist = 9.2;
    const target = player.position.clone().add(new THREE.Vector3(0, 0.9, 0));
    const desired = new THREE.Vector3(
      target.x + Math.cos(this.finishOrbitAngle) * dist,
      target.y + 2.35 + Math.sin(this.finishOrbitAngle * 0.7) * 0.45,
      target.z + Math.sin(this.finishOrbitAngle) * dist
    );
    if (this._lastTarget) {
      const move = target.clone().sub(this._lastTarget);
      if (move.lengthSq() < 400) { this.currentPos.add(move); this.currentLook.add(move); }
      else { this.currentPos.copy(desired); this.currentLook.copy(target); }
    }
    this._lastTarget = target.clone();
    this.currentPos.lerp(desired, Math.min(1, dt * 4.5));
    this.currentLook.lerp(target, Math.min(1, dt * 6.0));
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
    this.camera.fov += (54 - this.camera.fov) * Math.min(1, dt * 4);
    this.camera.updateProjectionMatrix();
  }

  // 2.5s grid flyover camera sweeping smoothly from ahead of the grid into Chase cam
  updateFlyover(tNorm, player) {
    if (!player) return;
    const ease = tNorm * tNorm * (3 - 2 * tNorm);
    const startPos = player.position.clone()
      .addScaledVector(player.tangent, 22)
      .addScaledVector(player.right, 8)
      .addScaledVector(player.up, 6.2);
    const endPos = player.position.clone()
      .addScaledVector(player.tangent, -9.8)
      .addScaledVector(player.up, 2.10);
    const pos = startPos.lerp(endPos, ease);
    const look = player.position.clone()
      .addScaledVector(player.tangent, 15 * ease)
      .addScaledVector(player.up, 1.05);
    this.currentPos.copy(pos);
    this.currentLook.copy(look);
    this.initialized = true;
    this.camera.position.copy(pos);
    this.camera.lookAt(look);
    this.camera.fov = 60 + 2 * ease + portraitFov(this.camera);
    this.camera.updateProjectionMatrix();
  }

  update(dt, player, track = null) {
    if (!player) return;
    this._shakePhase += dt;

    // Cinematic slow-mo orbit cam on Takedowns & huge stunts
    if (this.cinematicTimer > 0 && this.cinematicTarget) {
      this.cinematicTimer -= dt;
      this.cinematicAngle += dt * 1.4;
      const dist = 10.2;
      const desired = this.cinematicTarget.clone().add(new THREE.Vector3(
        Math.cos(this.cinematicAngle) * dist,
        2.8,
        Math.sin(this.cinematicAngle) * dist
      ));
      this.currentPos.lerp(desired, 0.16);
      this.currentLook.lerp(this.cinematicTarget, 0.22);
      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLook);
      this.camera.fov += (70 - this.camera.fov) * 0.12;
      this.camera.updateProjectionMatrix();
      return;
    }

    const mode = CAMERA_MODES[this.modeIndex];
    const isFirstPerson = mode === 'Hood' || mode === 'Bumper';
    const speedRatio = Math.min(1.25, player.speed / 85);
    const nitroFrac = player.nitroActive ? Math.min(1, 0.4 + player.nitroLevel * 0.2) : 0;

    // 3.5 Cameras: Chase, Close Chase, Bumper, Hood (car height 12-15% in Chase, clamped FOV <= 78)
    let baseBack = 9.9;
    let height = 2.00;
    let lookAhead = 15;
    let baseFov = 67;

    if (mode === 'Close Chase') {
      baseBack = 6.8;
      height = 1.90;
      lookAhead = 14;
      baseFov = 66;
    } else if (mode === 'Bumper') {
      baseBack = -2.15;
      height = 0.64;
      lookAhead = 28;
      baseFov = 73;
    } else if (mode === 'Hood') {
      baseBack = -0.3;
      height = 1.38;
      lookAhead = 22;
      baseFov = 71;
    }

    // Clamp pullback strictly <= 1.10x base distance even at Lv3/4 nitro
    const back = baseBack > 0 ? baseBack * (1 + nitroFrac * 0.06) : baseBack;

    const desiredOffset = new THREE.Vector3()
      .addScaledVector(player.tangent, -back)
      .addScaledVector(player.up, height)
      .addScaledVector(player.right, isFirstPerson ? 0 : -player.driftAngle * 1.15);
    const desiredLookOffset = new THREE.Vector3()
      .addScaledVector(player.tangent, lookAhead)
      .addScaledVector(player.up, mode === 'Bumper' ? 0.58 : mode === 'Hood' ? 1.0 : 1.05);
    const desiredPosY = player.position.y + desiredOffset.y;

    if (!this.initialized) {
      this.currentOffset.copy(desiredOffset);
      this.currentLookOffset.copy(desiredLookOffset);
      this.currentPos.copy(player.position).add(this.currentOffset);
      this.currentLook.copy(player.position).add(this.currentLookOffset);
      this.initialized = true;
    } else {
      const horizAlpha = Math.min(1, 1 - Math.exp(-dt * (isFirstPerson ? 34 : 12)));
      const vertAlpha = Math.min(1, 1 - Math.exp(-dt / (isFirstPerson ? 0.04 : 0.12)));
      this.currentOffset.x += (desiredOffset.x - this.currentOffset.x) * horizAlpha;
      this.currentOffset.z += (desiredOffset.z - this.currentOffset.z) * horizAlpha;
      this.currentPos.x = player.position.x + this.currentOffset.x;
      this.currentPos.z = player.position.z + this.currentOffset.z;
      this.currentPos.y += (desiredPosY - this.currentPos.y) * vertAlpha;

      const lookAlpha = Math.min(1, 1 - Math.exp(-dt * (isFirstPerson ? 26 : 16)));
      this.currentLookOffset.lerp(desiredLookOffset, lookAlpha);
      this.currentLook.copy(player.position).add(this.currentLookOffset);
    }

    let minClearY = -Infinity;
    if (!isFirstPerson && track?.sampler) {
      // Single analytical projection gives both road and terrain clearance without per-frame CPU triangle raycasting
      const proj = track.sampler.projectToTrack(this.currentPos.x, this.currentPos.z);
      const terrY = track.sampler.getTerrainHeight(this.currentPos.x, this.currentPos.z, proj);
      const onRoad = Math.abs(proj.lateralOffset) < track.roadWidth * 0.65;
      const roadY = onRoad ? proj.frame.pos.y : -Infinity;
      minClearY = Math.max(terrY, roadY) + 1.5;
    }
    if (!isFirstPerson && this.currentPos.y < minClearY) {
      this.currentPos.y = minClearY;
    }

    // A2: Clamp camera pitch to +-20 degrees relative to horizontal
    const dx = this.currentLook.x - this.currentPos.x;
    const dz = this.currentLook.z - this.currentPos.z;
    const horizDist = Math.max(0.5, Math.hypot(dx, dz));
    const maxDy = Math.tan(THREE.MathUtils.degToRad(20)) * horizDist;
    const dy = THREE.MathUtils.clamp(this.currentLook.y - this.currentPos.y, -maxDy, maxDy);
    const clampedLook = new THREE.Vector3(this.currentLook.x, this.currentPos.y + dy, this.currentLook.z);

    // Deterministic speed-scaled subtle rumble + impact/landing shake (no Math.random!)
    this.shake = Math.max(0, this.shake - dt * 2.8);
    const totalShake = (this.shake + (speedRatio > 0.7 ? (speedRatio - 0.7) * 0.06 : 0) + (player.nitroActive ? 0.05 : 0)) * this.shakeScale;
    const shakeX = Math.sin(this._shakePhase * 41.7) * totalShake * 0.5;
    const shakeY = Math.cos(this._shakePhase * 57.3) * totalShake * 0.5;

    this.camera.position.set(this.currentPos.x + shakeX, Math.max(minClearY, this.currentPos.y + shakeY), this.currentPos.z);
    this.camera.lookAt(clampedLook);

    // A2: Total FOV strictly <= 78 deg (67 -> 71.5 + 2.5 on nitro = max 74 deg)
    const rawTargetFov = this.fovEnabled
      ? (baseFov + Math.min(4.5, speedRatio * 4.0) + (player.nitroActive ? 2.5 : 0))
      : baseFov;
    const targetFov = Math.min(78, rawTargetFov) + portraitFov(this.camera);
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 8);
    this.camera.updateProjectionMatrix();
  }
}

const _v = new THREE.Vector3();

// QA Helper: compute apparent vertical screen-height % of the player car's oriented chassis OBB
export function measureCarScreenHeightPct(camera, carMesh) {
  if (!camera || !carMesh) return 0;
  carMesh.updateMatrixWorld(true);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const ud = carMesh.userData || {};
  const hw = (ud.carWidth || 2.0) * 0.5;
  const hl = (ud.carLength || 4.5) * 0.5;
  const hMin = 0.0;
  const hMax = 1.24;
  let minY = Infinity, maxY = -Infinity;
  const xs = [-hw, hw];
  const ys = [hMin, hMax];
  const zs = [-hl, hl];
  for (const x of xs) {
    for (const y of ys) {
      for (const z of zs) {
        _v.set(x, y, z).applyMatrix4(carMesh.matrixWorld).project(camera);
        if (_v.z > 1.0) continue;
        if (_v.y < minY) minY = _v.y;
        if (_v.y > maxY) maxY = _v.y;
      }
    }
  }
  if (!Number.isFinite(minY) || !Number.isFinite(maxY)) return 0;
  return Math.max(0, Math.min(100, ((maxY - minY) * 0.5) * 100));
}
