/* ==========================================================================
   RAGE — 3D BOARD-GAME CAFÉ TABLE & CENTER TRICK RENDERER (Three.js r174)
   Cleanly frames the whole walnut & felt table with clear center play zone.
   Played cards slide in from their owner, winning card glows, then all sweep.
   Zero black corners (alphaTest rounded PlaneGeometry) and zero shadow acne.
   ========================================================================== */

import * as THREE from 'three';
import { createCardBackCanvas, createCardFaceCanvas } from './cards.js';

const CARD_W = 1.32;
const CARD_H = 1.88;

const CAM_PRESETS = {
  // Frames the full oval/round walnut table neatly above the bottom hand dock
  table: { pos: new THREE.Vector3(0, 9.6, 8.8), look: new THREE.Vector3(0, -0.2, 1.35) },
  top: { pos: new THREE.Vector3(0, 12.6, 2.4), look: new THREE.Vector3(0, 0, 1.05) },
};

// Clear triangular trick formation in the center of the felt
// Seat 0 = South (You), Seat 1 = East (Right AI), Seat 2 = West (Left AI)
const TRICK_SLOTS = [
  { pos: new THREE.Vector3(0, 0.04, 1.05), rotY: 0 },
  { pos: new THREE.Vector3(1.45, 0.055, -0.78), rotY: -0.24 },
  { pos: new THREE.Vector3(-1.45, 0.055, -0.78), rotY: 0.24 },
];

// Origin & sweep destinations aligned with the 3 HUD seat panels
const SEAT_ORIGINS = [
  new THREE.Vector3(0, 0.45, 5.4),
  new THREE.Vector3(6.2, 0.5, -3.6),
  new THREE.Vector3(-6.2, 0.5, -3.6),
];

export class RageTableScene {
  constructor(container) {
    this.container = container;
    this.fourColor = false;
    this.reduceMotion = false;
    this.trumpSuit = null;
    this.cameraMode = 'table';

    this.textureCache = new Map();
    this.backTexture = null;
    this.trickEntries = []; // { seat, card, group, glowMesh }
    this.animations = [];

    this._initRenderer();
    this._initTable();
    this._bindEvents();
    this._animate();
  }

  _initRenderer() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x16100c);
    this.scene.fog = new THREE.FogExp2(0x16100c, 0.024);

    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 70);
    this.camera.position.copy(CAM_PRESETS.table.pos);
    this.camera.lookAt(CAM_PRESETS.table.look);
    this.camTargetPos = CAM_PRESETS.table.pos.clone();
    this.camTargetLook = CAM_PRESETS.table.look.clone();
    this.camCurrentLook = CAM_PRESETS.table.look.clone();

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);

    const hemi = new THREE.HemisphereLight(0xfff3db, 0x1b110b, 1.05);
    this.scene.add(hemi);

    const lamp = new THREE.SpotLight(0xffe8c2, 58, 32, Math.PI * 0.48, 0.55, 1.15);
    lamp.position.set(0, 12.5, 1.2);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(1024, 1024);
    lamp.shadow.bias = -0.0004;
    lamp.shadow.normalBias = 0.04;
    this.scene.add(lamp);

    const warmRim = new THREE.PointLight(0xd97706, 6, 20);
    warmRim.position.set(-6.0, 4.5, -4.5);
    this.scene.add(warmRim);

    const coolFill = new THREE.PointLight(0x4ade80, 3, 20);
    coolFill.position.set(6.0, 4.5, 4.5);
    this.scene.add(coolFill);

    this.cardGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
    this.cardGeo.rotateX(-Math.PI / 2);

    this.glowGeo = new THREE.PlaneGeometry(CARD_W + 0.34, CARD_H + 0.34);
    this.glowGeo.rotateX(-Math.PI / 2);
    this.glowTex = this._createGlowTexture();
  }

  _createGlowTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 356;
    const ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(128, 178, 40, 128, 178, 155);
    grad.addColorStop(0, 'rgba(255, 224, 118, 0.95)');
    grad.addColorStop(0.65, 'rgba(227, 190, 98, 0.45)');
    grad.addColorStop(1, 'rgba(227, 190, 98, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 356);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _initTable() {
    const feltCanvas = document.createElement('canvas');
    feltCanvas.width = 512;
    feltCanvas.height = 512;
    const fctx = feltCanvas.getContext('2d');
    const grad = fctx.createRadialGradient(256, 256, 24, 256, 256, 260);
    grad.addColorStop(0, '#1f744f');
    grad.addColorStop(0.7, '#124c33');
    grad.addColorStop(1, '#0a2f1f');
    fctx.fillStyle = grad;
    fctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 6000; i++) {
      fctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.022)' : 'rgba(0,0,0,0.03)';
      fctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
    }
    const feltTex = new THREE.CanvasTexture(feltCanvas);
    feltTex.colorSpace = THREE.SRGBColorSpace;

    const felt = new THREE.Mesh(
      new THREE.CylinderGeometry(5.2, 5.2, 0.24, 64),
      new THREE.MeshStandardMaterial({ map: feltTex, roughness: 0.92, metalness: 0.04 })
    );
    felt.position.y = -0.14;
    felt.receiveShadow = true;
    this.scene.add(felt);

    // Subtle brass inlay ring marking the center play arena
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.75, 2.81, 64),
      new THREE.MeshStandardMaterial({ color: 0xd9b355, roughness: 0.35, metalness: 0.72, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.015;
    this.scene.add(ring);

    // Warm dark walnut rail
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(5.42, 0.34, 20, 72),
      new THREE.MeshStandardMaterial({ color: 0x3b2416, roughness: 0.42, metalness: 0.14 })
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.03;
    rim.castShadow = true;
    rim.receiveShadow = true;
    this.scene.add(rim);

    // Dark café floor
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(50, 50),
      new THREE.MeshStandardMaterial({ color: 0x110b08, roughness: 0.95 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.8;
    this.scene.add(floor);
  }

  _getBackTexture() {
    if (!this.backTexture) {
      const c = createCardBackCanvas();
      this.backTexture = new THREE.CanvasTexture(c);
      this.backTexture.colorSpace = THREE.SRGBColorSpace;
      this.backTexture.anisotropy = 4;
    }
    return this.backTexture;
  }

  _getFaceTexture(card) {
    const isTrump = this.trumpSuit && card.suit === this.trumpSuit;
    const key = `${card.id}_${this.fourColor ? 4 : 2}_${isTrump ? 'T' : 'N'}`;
    if (!this.textureCache.has(key)) {
      const c = createCardFaceCanvas(card, { fourColor: this.fourColor, isTrump });
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      this.textureCache.set(key, tex);
    }
    return this.textureCache.get(key);
  }

  setOptions({ fourColor, reduceMotion, trumpSuit } = {}) {
    if (typeof fourColor === 'boolean') this.fourColor = fourColor;
    if (typeof reduceMotion === 'boolean') this.reduceMotion = reduceMotion;
    if (trumpSuit !== undefined) this.trumpSuit = trumpSuit;
    for (const entry of this.trickEntries) {
      entry.cardMesh.material.map = this._getFaceTexture(entry.card);
      entry.cardMesh.material.needsUpdate = true;
    }
  }

  toggleCamera() {
    this.cameraMode = this.cameraMode === 'table' ? 'top' : 'table';
    const preset = CAM_PRESETS[this.cameraMode];
    this.camTargetPos.copy(preset.pos);
    this.camTargetLook.copy(preset.look);
    return this.cameraMode;
  }

  clearTrick() {
    for (const entry of this.trickEntries) {
      this.scene.remove(entry.group);
    }
    this.trickEntries = [];
    this.animations = [];
  }

  playCardToTable(seat, card, duration = 280) {
    const slot = TRICK_SLOTS[seat];
    const group = new THREE.Group();

    // Soft drop shadow disc underneath card (no shadow acne!)
    const shadowMesh = new THREE.Mesh(
      this.cardGeo,
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false })
    );
    shadowMesh.position.set(0.05, -0.015, 0.07);
    group.add(shadowMesh);

    // Winner glow halo (hidden until winning card is highlighted)
    const glowMesh = new THREE.Mesh(
      this.glowGeo,
      new THREE.MeshBasicMaterial({ map: this.glowTex, transparent: true, opacity: 0, depthWrite: false })
    );
    glowMesh.position.y = -0.008;
    group.add(glowMesh);

    // Crisp flat card face with alphaTest so rounded corners never turn black
    const cardMesh = new THREE.Mesh(
      this.cardGeo,
      new THREE.MeshBasicMaterial({
        map: this._getFaceTexture(card),
        transparent: true,
        alphaTest: 0.35,
      })
    );
    group.add(cardMesh);

    const targetPos = slot.pos.clone();
    targetPos.y += this.trickEntries.length * 0.025;
    const targetRot = new THREE.Euler(0, slot.rotY + (Math.random() - 0.5) * 0.07, 0);

    if (this.reduceMotion) {
      group.position.copy(targetPos);
      group.rotation.copy(targetRot);
    } else {
      group.position.copy(SEAT_ORIGINS[seat]);
      group.rotation.set(0, slot.rotY, 0);
      this._tween(group, targetPos, targetRot, duration);
    }

    this.scene.add(group);
    this.trickEntries.push({ seat, card, group, cardMesh, glowMesh });
  }

  highlightTrickWinner(winnerSeat) {
    for (const entry of this.trickEntries) {
      if (entry.seat === winnerSeat) {
        entry.glowMesh.material.opacity = 0.95;
        if (!this.reduceMotion) {
          const lift = entry.group.position.clone();
          lift.y += 0.14;
          this._tween(entry.group, lift, entry.group.rotation.clone(), 200);
        }
      } else {
        entry.cardMesh.material.color.setHex(0xb8b0a4);
      }
    }
  }

  sweepTrickToWinner(winnerSeat) {
    return new Promise((resolve) => {
      const target = SEAT_ORIGINS[winnerSeat];
      const entries = this.trickEntries.slice();
      this.trickEntries = [];
      if (this.reduceMotion || entries.length === 0) {
        entries.forEach((e) => this.scene.remove(e.group));
        resolve();
        return;
      }
      let done = 0;
      entries.forEach((entry, idx) => {
        this._tween(entry.group, target, new THREE.Euler(0, 0, 0), 340 + idx * 35, () => {
          this.scene.remove(entry.group);
          done++;
          if (done === entries.length) resolve();
        });
      });
    });
  }

  _tween(obj, targetPos, targetRot, duration, onComplete = null) {
    this.animations.push({
      obj,
      startPos: obj.position.clone(),
      endPos: targetPos.clone(),
      startRot: obj.rotation.clone(),
      endRot: targetRot.clone(),
      startTime: performance.now(),
      duration: Math.max(60, duration),
      onComplete,
    });
  }

  _bindEvents() {
    this._onResize = () => {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    };
    window.addEventListener('resize', this._onResize);
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const now = performance.now();

    const lerpSpeed = this.reduceMotion ? 1 : 0.08;
    this.camera.position.lerp(this.camTargetPos, lerpSpeed);
    this.camCurrentLook.lerp(this.camTargetLook, lerpSpeed);
    this.camera.lookAt(this.camCurrentLook);

    for (let i = this.animations.length - 1; i >= 0; i--) {
      const a = this.animations[i];
      const rawT = Math.min(1, (now - a.startTime) / a.duration);
      const t = 1 - Math.pow(1 - rawT, 3);
      a.obj.position.lerpVectors(a.startPos, a.endPos, t);
      a.obj.rotation.set(
        a.startRot.x + (a.endRot.x - a.startRot.x) * t,
        a.startRot.y + (a.endRot.y - a.startRot.y) * t,
        a.startRot.z + (a.endRot.z - a.startRot.z) * t
      );
      if (rawT >= 1) {
        this.animations.splice(i, 1);
        if (a.onComplete) a.onComplete();
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}
