import * as THREE from 'three';
import { DEFAULT_SETTINGS, GAME_CONFIG } from '../config.js';

function emitNoise(system, position, intensity, type, source) {
  if (!system) return;
  const event = { position: position.clone(), intensity, duration: type === 'run' ? 0.55 : 0.4, type, source, time: performance.now?.() ?? Date.now() };
  if (typeof system.emitNoise === 'function') {
    if (system.emitNoise.length >= 2) system.emitNoise(event.position, intensity, type, event.duration, source);
    else system.emitNoise(event);
  } else if (typeof system.emit === 'function') system.emit(event);
}

/** Converte InputManager em movimento FPS, câmera e passos audíveis. */
export class PlayerController {
  constructor(playerOrCamera, options = {}) {
    this.player = playerOrCamera?.camera ? playerOrCamera : options.player;
    this.camera = this.player?.camera ?? (playerOrCamera?.isCamera ? playerOrCamera : options.camera);
    if (!this.player) {
      const feetPosition = options.position?.clone?.() ?? new THREE.Vector3();
      this.player = { camera: this.camera, feetPosition, position: feetPosition, velocity: new THREE.Vector3(), hidden: false };
    }
    if (!this.camera) throw new TypeError('PlayerController requer uma câmera.');

    this.input = options.input ?? null;
    this.collisionSystem = options.collisionSystem ?? null;
    this.house = options.house ?? null;
    this.noiseSystem = options.noiseSystem ?? null;
    this.audioManager = options.audioManager ?? null;
    this.settings = { ...DEFAULT_SETTINGS, ...(options.settings ?? {}) };
    this.enabled = options.enabled !== false;
    this.velocity = this.player.velocity ?? new THREE.Vector3();
    this.player.velocity = this.velocity;
    this.yaw = options.yaw ?? this.camera.rotation.y ?? 0;
    this.pitch = options.pitch ?? this.camera.rotation.x ?? 0;
    this.camera.rotation.order = 'YXZ';
    this.currentHeight = GAME_CONFIG.player.standingHeight;
    this.targetHeight = this.currentHeight;
    this.bobPhase = 0;
    this.bobOffset = new THREE.Vector3();
    this.stepTimer = 0;
    this.lastMoveDistance = 0;
    this.forward = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.wishDirection = new THREE.Vector3();
  }

  setSettings(settings = {}) {
    Object.assign(this.settings, settings);
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) this.resetMotion();
  }

  resetMotion() {
    this.velocity.set(0, 0, 0);
    this.stepTimer = 0;
    this.player.isRunning = false;
  }

  reset(options = {}) {
    this.resetMotion();
    this.yaw = options.yaw ?? this.yaw;
    this.pitch = options.pitch ?? 0;
    this.currentHeight = GAME_CONFIG.player.standingHeight;
    this.targetHeight = this.currentHeight;
    this.bobPhase = 0;
    this.bobOffset.set(0, 0, 0);
    this._syncCamera();
  }

  _processLook() {
    if (!this.input?.consumeMouseDelta) return;
    const delta = this.input.consumeMouseDelta();
    const sensitivity = Number(this.settings.sensitivity ?? GAME_CONFIG.player.mouseSensitivity);
    this.yaw -= delta.x * sensitivity;
    this.pitch -= delta.y * sensitivity;
    const maxPitch = Math.PI / 2 - 0.04;
    this.pitch = THREE.MathUtils.clamp(this.pitch, -maxPitch, maxPitch);
    if (this.player.hidden) {
      const baseYaw = this.player.hiddenYawBase ?? this.yaw;
      const yawDelta = THREE.MathUtils.euclideanModulo(this.yaw - baseYaw + Math.PI, Math.PI * 2) - Math.PI;
      this.yaw = baseYaw + THREE.MathUtils.clamp(yawDelta, -0.62, 0.62);
      this.pitch = THREE.MathUtils.clamp(this.pitch, -0.55, 0.48);
    }
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  _readMovement() {
    let x = 0;
    let z = 0;
    if (this.input?.isDown('KeyW')) z += 1;
    if (this.input?.isDown('KeyS')) z -= 1;
    if (this.input?.isDown('KeyD')) x += 1;
    if (this.input?.isDown('KeyA')) x -= 1;
    const length = Math.hypot(x, z);
    if (length > 0) {
      x /= length;
      z /= length;
    }
    this.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.wishDirection.copy(this.forward).multiplyScalar(z).addScaledVector(this.right, x);
    if (this.wishDirection.lengthSq() > 1) this.wishDirection.normalize();
    return length > 0;
  }

  _emitFootstep(type) {
    const intensity = type === 'run' ? GAME_CONFIG.noise.run : type === 'crouch' ? GAME_CONFIG.noise.crouch : GAME_CONFIG.noise.walk;
    emitNoise(this.noiseSystem, this.player.feetPosition, intensity, type, this.player);
    const audio = this.audioManager;
    if (typeof audio?.playFootstep === 'function') {
      const floor = this.house?.getFloorForY(this.player.feetPosition.y);
      audio.playFootstep({ type, running: type === 'run', surface: floor === 'stairs' ? 'stairs' : 'wood' });
    }
    else if (typeof audio?.playSfx === 'function') audio.playSfx(`footstep-${type}`, { position: this.player.feetPosition, volume: type === 'run' ? 1 : 0.65 });
  }

  _updateBob(delta, moving, actualDistance) {
    const headBobEnabled = this.settings.headBob !== false;
    if (moving && actualDistance > 0.0001) {
      const cadence = this.player.isRunning ? 12.4 : this.player.isCrouching ? 6.1 : 8.4;
      this.bobPhase += delta * cadence;
      const amplitude = headBobEnabled ? (this.player.isRunning ? 0.055 : this.player.isCrouching ? 0.016 : 0.033) : 0;
      this.bobOffset.x = Math.cos(this.bobPhase * 0.5) * amplitude * 0.45;
      this.bobOffset.y = Math.abs(Math.sin(this.bobPhase)) * amplitude;
      const interval = this.player.isRunning ? 0.31 : this.player.isCrouching ? 0.72 : 0.48;
      this.stepTimer -= delta;
      if (this.stepTimer <= 0) {
        this._emitFootstep(this.player.isRunning ? 'run' : this.player.isCrouching ? 'crouch' : 'walk');
        this.stepTimer = interval;
      }
    } else {
      this.stepTimer = Math.min(this.stepTimer, 0.1);
      const settle = 1 - Math.exp(-delta * 12);
      this.bobOffset.lerp(new THREE.Vector3(), settle);
    }
  }

  _syncCamera() {
    if (this.player.hidden && this.player.hiddenViewPosition) {
      const alpha = 1 - Math.exp(-12 / 60);
      this.camera.position.lerp(this.player.hiddenViewPosition, alpha);
      return;
    }
    this.camera.position.copy(this.player.feetPosition);
    this.camera.position.y += this.currentHeight;
    this.camera.position.x += this.bobOffset.x * Math.cos(this.yaw);
    this.camera.position.z -= this.bobOffset.x * Math.sin(this.yaw);
    this.camera.position.y += this.bobOffset.y;
  }

  update(delta) {
    delta = Math.min(Math.max(delta, 0), 0.1);
    if (!this.enabled) {
      this._syncCamera();
      return;
    }
    this._processLook();
    if (this.player.hidden) {
      this.resetMotion();
      this._syncCamera();
      return;
    }

    const moving = this._readMovement();
    this.player.isCrouching = Boolean(this.input?.isDown('ControlLeft', 'ControlRight', 'KeyC'));
    this.player.isRunning = Boolean(moving && !this.player.isCrouching && this.input?.isDown('ShiftLeft', 'ShiftRight'));
    this.targetHeight = this.player.isCrouching ? GAME_CONFIG.player.crouchHeight : GAME_CONFIG.player.standingHeight;
    this.currentHeight = THREE.MathUtils.damp(this.currentHeight, this.targetHeight, 12, delta);

    const speed = this.player.isCrouching ? GAME_CONFIG.player.crouchSpeed : this.player.isRunning ? GAME_CONFIG.player.runSpeed : GAME_CONFIG.player.walkSpeed;
    const targetX = moving ? this.wishDirection.x * speed : 0;
    const targetZ = moving ? this.wishDirection.z * speed : 0;
    const response = moving ? 16 : 12;
    this.velocity.x = THREE.MathUtils.damp(this.velocity.x, targetX, response, delta);
    this.velocity.z = THREE.MathUtils.damp(this.velocity.z, targetZ, response, delta);
    const displacement = new THREE.Vector3(this.velocity.x * delta, 0, this.velocity.z * delta);
    const before = this.player.feetPosition.clone();
    let next = before.clone().add(displacement);
    if (this.collisionSystem) {
      next = this.collisionSystem.moveWithCollisions(before, displacement, GAME_CONFIG.player.radius, this.currentHeight, { ignore: this.player });
    }
    const groundHeight = this.house?.getGroundHeightAt(next.x, next.z, before.y) ?? before.y;
    const verticalRate = this.house?.stairs?.contains(next.x, next.z, 0.12) ? 18 : 30;
    next.y = THREE.MathUtils.damp(before.y, groundHeight, verticalRate, delta);
    this.player.feetPosition.copy(next);
    const actualDistance = Math.hypot(next.x - before.x, next.z - before.z);
    this.lastMoveDistance = actualDistance;
    if (actualDistance < displacement.length() * 0.15) {
      this.velocity.x *= 0.35;
      this.velocity.z *= 0.35;
    }
    this._updateBob(delta, moving, actualDistance);
    this._syncCamera();
  }
}

export default PlayerController;
