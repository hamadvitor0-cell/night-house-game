import * as THREE from 'three';
import { DEFAULT_SETTINGS, GAME_CONFIG } from '../config.js';
import { PlayerController } from './PlayerController.js';

function makeEvent(type, detail) {
  const event = new Event(type);
  Object.defineProperty(event, 'detail', { value: detail, enumerable: true });
  return event;
}

/** Estado do jogador, câmera FPS, lanterna e transições de esconderijo. */
export class Player extends EventTarget {
  constructor(cameraOrOptions = null, maybeOptions = {}) {
    super();
    const camera = cameraOrOptions?.isCamera ? cameraOrOptions : (cameraOrOptions?.camera ?? new THREE.PerspectiveCamera(70, 1, 0.05, 80));
    const options = cameraOrOptions?.isCamera ? maybeOptions : (cameraOrOptions ?? maybeOptions ?? {});
    this.camera = camera;
    this.house = options.house ?? null;
    this.collisionSystem = options.collisionSystem ?? this.house?.collisionSystem ?? null;
    this.noiseSystem = options.noiseSystem ?? null;
    this.audioManager = options.audioManager ?? null;
    this.input = options.input ?? null;
    this.settings = { ...DEFAULT_SETTINGS, ...(options.settings ?? {}) };
    this.enabled = options.enabled !== false;

    this.feetPosition = (options.position ?? this.house?.getPlayerSpawn?.() ?? new THREE.Vector3(-7.2, GAME_CONFIG.floorHeight, 11.2)).clone();
    this.position = this.feetPosition;
    this.velocity = new THREE.Vector3();
    this.isRunning = false;
    this.isCrouching = false;
    this.hidden = false;
    this.currentHideSpot = null;
    this.hiddenViewPosition = null;
    this.hiddenYawBase = 0;
    this._preHidePosition = null;
    this.lightLevel = 0.12;
    this.isInDarkness = true;

    const batteryMultiplier = Number(options.batteryMultiplier ?? 1);
    this.maxBattery = GAME_CONFIG.player.batterySeconds * Math.max(0.1, batteryMultiplier);
    this.battery = Number(options.battery ?? this.maxBattery);
    this.flashlightOn = false;
    this._createFlashlight(options.flashlight);

    this.controller = options.controller ?? new PlayerController(this, {
      input: this.input,
      collisionSystem: this.collisionSystem,
      house: this.house,
      noiseSystem: this.noiseSystem,
      audioManager: this.audioManager,
      settings: this.settings,
      enabled: this.enabled,
      yaw: options.yaw,
      pitch: options.pitch,
    });
    this.controller._syncCamera();
  }

  _createFlashlight(overrides = {}) {
    this.flashlight = new THREE.SpotLight(
      overrides.color ?? 0xd8e4df,
      overrides.intensity ?? GAME_CONFIG.player.flashlightIntensity,
      overrides.distance ?? 17,
      overrides.angle ?? Math.PI / 7,
      overrides.penumbra ?? 0.62,
      1.25,
    );
    this.flashlight.name = 'player-flashlight';
    this.flashlight.castShadow = Boolean(overrides.castShadow ?? this.settings.shadows);
    this.flashlight.shadow.mapSize.set(512, 512);
    this.flashlight.shadow.bias = -0.00035;
    this.flashlight.position.set(0.12, -0.08, -0.05);
    this.flashlightTarget = new THREE.Object3D();
    this.flashlightTarget.position.set(0, -0.05, -8);
    this.camera.add(this.flashlight, this.flashlightTarget);
    this.flashlight.target = this.flashlightTarget;
    this.flashlight.visible = false;
  }

  get batteryRatio() {
    return this.maxBattery > 0 ? THREE.MathUtils.clamp(this.battery / this.maxBattery, 0, 1) : 0;
  }

  setSettings(settings = {}) {
    const previousMax = Math.max(1, Number(this.maxBattery) || GAME_CONFIG.player.batterySeconds);
    const previousRatio = THREE.MathUtils.clamp((Number(this.battery) || 0) / previousMax, 0, 1);
    const wasFull = !Number.isFinite(this.battery) || this.battery >= previousMax - 0.001;
    Object.assign(this.settings, settings);
    const batterySeconds = Number(settings.batterySeconds);
    if (Number.isFinite(batterySeconds) && batterySeconds > 0) {
      this.maxBattery = batterySeconds;
      this.battery = wasFull ? this.maxBattery : previousRatio * this.maxBattery;
    }
    if (this.flashlight) this.flashlight.castShadow = this.settings.shadows !== false;
    this.controller?.setSettings(this.settings);
  }

  getEyePosition(target = new THREE.Vector3()) {
    return target.copy(this.camera.position);
  }

  serialize() {
    return {
      position: this.feetPosition.toArray(),
      battery: this.battery,
      maxBattery: this.maxBattery,
      flashlightOn: this.flashlightOn,
      hiddenSpotId: this.currentHideSpot?.objectId ?? this.currentHideSpot?.interactionId ?? null,
      yaw: this.controller?.yaw ?? this.camera.rotation.y,
      pitch: this.controller?.pitch ?? this.camera.rotation.x,
    };
  }

  restore(data = {}) {
    if (!data || typeof data !== 'object') return false;
    if (Array.isArray(data.position)) this.feetPosition.fromArray(data.position);
    else if (data.position?.isVector3) this.feetPosition.copy(data.position);
    else if (data.position && typeof data.position === 'object') {
      this.feetPosition.set(data.position.x ?? 0, data.position.y ?? 0, data.position.z ?? 0);
    }
    if (Number.isFinite(data.maxBattery) && data.maxBattery > 0) this.maxBattery = data.maxBattery;
    if (Number.isFinite(data.battery)) this.battery = THREE.MathUtils.clamp(data.battery, 0, this.maxBattery);
    this.controller?.reset({ yaw: Number(data.yaw) || 0, pitch: Number(data.pitch) || 0 });
    if (data.hiddenSpotId) {
      const hideSpot = this.house?.hideSpots?.find((spot) => spot.objectId === data.hiddenSpotId || spot.interactionId === data.hiddenSpotId);
      if (hideSpot) this.enterHideSpot(hideSpot);
    }
    this.setFlashlight(Boolean(data.flashlightOn), { silent: true });
    return true;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    this.controller?.setEnabled(this.enabled);
  }

  setPosition(position) {
    this.feetPosition.copy(position);
    this.controller?._syncCamera();
  }

  setFlashlight(enabled, { silent = false } = {}) {
    const next = Boolean(enabled && this.battery > 0);
    if (this.flashlightOn === next) return this.flashlightOn;
    this.flashlightOn = next;
    this.flashlight.visible = next;
    if (!silent) {
      if (typeof this.audioManager?.playFlashlight === 'function') this.audioManager.playFlashlight(next);
      else if (typeof this.audioManager?.playSfx === 'function') this.audioManager.playSfx('flashlight', { position: this.camera.position });
      this.dispatchEvent(makeEvent('flashlight', { enabled: next, battery: this.battery }));
    }
    return this.flashlightOn;
  }

  toggleFlashlight() {
    return this.setFlashlight(!this.flashlightOn);
  }

  enterHideSpot(hideSpot) {
    if (!hideSpot || this.hidden) return false;
    this._preHidePosition = this.feetPosition.clone();
    this.hidden = true;
    this.currentHideSpot = hideSpot;
    hideSpot.occupiedBy = this;
    this.hiddenViewPosition = hideSpot.viewPosition?.clone?.() ?? hideSpot.enterPosition?.clone?.() ?? this.camera.position.clone();
    this.feetPosition.copy(hideSpot.enterPosition ?? this.feetPosition);
    const direction = hideSpot.lookDirection ?? new THREE.Vector3(0, 0, 1);
    this.controller.yaw = Math.atan2(-direction.x, -direction.z);
    this.controller.pitch = 0;
    this.hiddenYawBase = this.controller.yaw;
    this.controller.resetMotion();
    this.camera.rotation.set(0, this.hiddenYawBase, 0, 'YXZ');
    this.dispatchEvent(makeEvent('hide', { hideSpot }));
    return true;
  }

  exitHideSpot() {
    if (!this.hidden) return false;
    const hideSpot = this.currentHideSpot;
    const exit = hideSpot?.exitPosition ?? this._preHidePosition;
    if (exit) this.feetPosition.copy(exit);
    if (hideSpot) hideSpot.occupiedBy = null;
    this.hidden = false;
    this.currentHideSpot = null;
    this.hiddenViewPosition = null;
    this._preHidePosition = null;
    this.controller.resetMotion();
    this.controller._syncCamera();
    this.dispatchEvent(makeEvent('unhide', { hideSpot }));
    return true;
  }

  update(delta) {
    if (!this.enabled) return;
    this.controller?.update(delta);
    this.lightLevel = this.house?.getLightLevelAt?.(this.camera.position, this.flashlightOn) ?? (this.flashlightOn ? 0.55 : 0.12);
    this.isInDarkness = this.lightLevel < 0.28;
    if (this.flashlightOn) {
      this.battery = Math.max(0, this.battery - delta);
      const ratio = this.batteryRatio;
      const lowBatteryFlutter = ratio < 0.12 ? 0.78 + Math.sin(performance.now() * 0.027) * 0.18 : 1;
      this.flashlight.intensity = GAME_CONFIG.player.flashlightIntensity * lowBatteryFlutter;
      if (this.battery <= 0) {
        this.setFlashlight(false);
        this.dispatchEvent(makeEvent('batteryempty', {}));
      }
    }
  }

  reset(spawn = null) {
    if (this.hidden) this.exitHideSpot();
    this.feetPosition.copy(spawn ?? this.house?.getPlayerSpawn?.() ?? new THREE.Vector3(-7.2, GAME_CONFIG.floorHeight, 11.2));
    this.velocity.set(0, 0, 0);
    this.isRunning = false;
    this.isCrouching = false;
    this.hidden = false;
    this.currentHideSpot = null;
    this.hiddenViewPosition = null;
    this.battery = this.maxBattery;
    this.setFlashlight(false, { silent: true });
    this.lightLevel = this.house?.getLightLevelAt?.(this.camera.position, false) ?? 0.12;
    this.isInDarkness = this.lightLevel < 0.28;
    this.controller?.reset({ pitch: 0 });
    this.dispatchEvent(makeEvent('reset', { position: this.feetPosition.clone() }));
  }

  dispose() {
    this.flashlight.removeFromParent();
    this.flashlightTarget.removeFromParent();
  }
}

export default Player;
