import * as THREE from 'three';
import { GAME_CONFIG } from '../config.js';

function customEvent(type, detail) {
  if (typeof CustomEvent === 'function') return new CustomEvent(type, { detail });
  const event = new Event(type);
  Object.defineProperty(event, 'detail', { value: detail });
  return event;
}

function vectorFrom(value, fallback = null) {
  if (value?.isVector3) return value.clone();
  if (Array.isArray(value)) return new THREE.Vector3(value[0] ?? 0, value[1] ?? 0, value[2] ?? 0);
  if (value && typeof value === 'object' && ('x' in value || 'z' in value)) return new THREE.Vector3(value.x ?? 0, value.y ?? 0, value.z ?? 0);
  return fallback?.clone?.() ?? new THREE.Vector3();
}

function boolValue(object, ...keys) {
  for (const key of keys) {
    if (typeof object?.[key] === 'function') return Boolean(object[key]());
    if (object?.[key] != null) return Boolean(object[key]);
  }
  return false;
}

/** Visão em cone com confirmação obrigatória de linha de visada. */
export class KillerVision extends EventTarget {
  constructor(options = {}, house, player, config = {}) {
    super();
    if (options?.isObject3D) options = { killer: options, house, player, ...config };
    this.killer = options.killer;
    this.house = options.house ?? house;
    this.player = options.player ?? player;
    const difficulty = options.difficulty?.killer ?? options.difficulty ?? options.config ?? config;
    this.distance = difficulty.visionDistance ?? options.visionDistance ?? GAME_CONFIG.killer.visionDistance;
    this.angle = THREE.MathUtils.degToRad(difficulty.visionAngle ?? options.visionAngle ?? GAME_CONFIG.killer.visionAngle);
    this.detection = 0;
    this.detected = false;
    this.lastVisiblePosition = null;
    this.raycaster = new THREE.Raycaster();
    this._blockersCache = null;
  }

  evaluate(player = this.player) {
    const origin = this._killerEyePosition();
    const target = this._playerTargetPosition(player);
    const offset = target.clone().sub(origin);
    const distance = offset.length();
    const direction = distance > 0.0001 ? offset.clone().divideScalar(distance) : new THREE.Vector3(0, 0, 1);
    const forward = this._killerForward();
    const angle = Math.acos(THREE.MathUtils.clamp(forward.dot(direction), -1, 1));
    const modifiers = this._modifiers(player);
    const effectiveDistance = this.distance * Math.max(0.35, Math.min(1.35, modifiers.visibility));
    const inCone = distance <= effectiveDistance && angle <= this.angle / 2;
    const lineOfSight = inCone && !modifiers.hidden && this._hasLineOfSight(origin, target, player);
    const visible = inCone && lineOfSight;
    const proximity = THREE.MathUtils.clamp(1 - distance / Math.max(0.01, effectiveDistance), 0, 1);

    return {
      visible,
      inCone,
      lineOfSight,
      origin,
      position: target,
      distance,
      angle,
      proximity,
      visibility: modifiers.visibility,
      modifiers,
    };
  }

  update(delta, player = this.player) {
    const dt = Math.min(0.2, Math.max(0, Number(delta) || 0));
    const result = this.evaluate(player);
    const wasDetected = this.detected;

    if (result.visible) {
      const rate = 0.38 + result.proximity * 1.05;
      this.detection = Math.min(1, this.detection + dt * rate * result.visibility);
      this.lastVisiblePosition = result.position.clone();
    } else {
      const decay = result.inCone ? 0.32 : 0.56;
      this.detection = Math.max(0, this.detection - dt * decay);
    }

    this.detected = this.detection >= 0.999;
    const detail = {
      ...result,
      detection: this.detection,
      detected: this.detected,
      justDetected: !wasDetected && this.detected,
      justLost: wasDetected && !this.detected,
    };
    if (detail.justDetected) this.dispatchEvent(customEvent('spotted', detail));
    if (detail.justLost) this.dispatchEvent(customEvent('lost', detail));
    return detail;
  }

  canSee(player = this.player) {
    return this.evaluate(player).visible;
  }

  setDifficulty(config = {}) {
    const adjusted = config.killer ?? config;
    if (Number.isFinite(adjusted.visionDistance)) this.distance = adjusted.visionDistance;
    if (Number.isFinite(adjusted.visionAngle)) this.angle = THREE.MathUtils.degToRad(adjusted.visionAngle);
    return this;
  }

  reset() {
    this.detection = 0;
    this.detected = false;
    this.lastVisiblePosition = null;
  }

  invalidateBlockers() {
    this._blockersCache = null;
  }

  _killerEyePosition() {
    if (typeof this.killer?.getEyePosition === 'function') return this.killer.getEyePosition(new THREE.Vector3());
    return vectorFrom(this.killer?.position).add(new THREE.Vector3(0, this.killer?.height ? this.killer.height * 0.9 : 1.8, 0));
  }

  _killerForward() {
    if (this.killer?.direction?.isVector3 && this.killer.direction.lengthSq() > 0) {
      return this.killer.direction.clone().setY(0).normalize();
    }
    if (typeof this.killer?.getWorldDirection === 'function') {
      return this.killer.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    }
    return new THREE.Vector3(0, 0, 1);
  }

  _playerTargetPosition(player) {
    if (typeof player?.getEyePosition === 'function') return vectorFrom(player.getEyePosition(new THREE.Vector3()));
    if (typeof player?.getPosition === 'function') {
      const reported = player.getPosition();
      const result = vectorFrom(reported?.position ?? reported);
      if (reported?.eyePosition) return vectorFrom(reported.eyePosition);
      return result.add(new THREE.Vector3(0, player.eyeHeight ?? 1.35, 0));
    }
    const base = player?.position ?? player?.object?.position ?? player?.camera?.position ?? player?.controller?.position;
    const target = vectorFrom(base);
    if (base !== player?.camera?.position) target.y += player?.eyeHeight ?? (boolValue(player, 'isCrouching', 'crouching') ? 0.8 : 1.35);
    return target;
  }

  _modifiers(player) {
    const hidden = boolValue(player, 'isHidden', 'hidden', 'hiding');
    const crouching = boolValue(player, 'isCrouching', 'crouching', 'crouched');
    const running = boolValue(player, 'isRunning', 'running', 'sprinting');
    const flashlight = boolValue(player, 'flashlightOn', 'isFlashlightOn', 'flashlightEnabled')
      || boolValue(player?.flashlight, 'enabled', 'visible', 'isOn');
    const darkFlag = boolValue(player, 'isInDarkness', 'inDarkness', 'dark');
    const lightLevel = Number(player?.lightLevel ?? player?.illumination);
    const dark = darkFlag || (Number.isFinite(lightLevel) && lightLevel < 0.28);

    let visibility = 1;
    if (dark) visibility *= 0.48;
    if (crouching) visibility *= 0.72;
    if (running) visibility *= 1.28;
    if (flashlight) visibility *= 1.42;
    if (hidden) visibility = 0;
    return { hidden, crouching, running, flashlight, dark, visibility };
  }

  _hasLineOfSight(from, to, player) {
    const collision = this.house?.collisionSystem ?? this.house?.collision;
    const lineOfSight = collision?.lineOfSight ?? this.house?.lineOfSight ?? this.house?.hasLineOfSight;
    if (typeof lineOfSight === 'function') {
      const owner = collision?.lineOfSight ? collision : this.house;
      const result = lineOfSight.call(owner, from, to, { ignore: [this.killer, player] });
      if (typeof result === 'boolean') return result;
      if (result && typeof result === 'object') {
        if ('clear' in result) return Boolean(result.clear);
        if ('visible' in result) return Boolean(result.visible);
        if ('blocked' in result) return !result.blocked;
      }
    }

    const blockers = this._getBlockers();
    if (!blockers.length) return true;
    const direction = to.clone().sub(from);
    const distance = direction.length();
    if (distance < 0.001) return true;
    this.raycaster.set(from, direction.normalize());
    this.raycaster.near = 0.03;
    this.raycaster.far = Math.max(0, distance - 0.08);
    const hits = this.raycaster.intersectObjects(blockers, true);
    return !hits.some((hit) => !this._belongsTo(hit.object, this.killer) && !this._belongsTo(hit.object, player));
  }

  _getBlockers() {
    if (this._blockersCache) return this._blockersCache;
    let blockers = this.house?.collisionMeshes
      ?? this.house?.collisionSystem?.meshes
      ?? this.house?.collisionSystem?.objects
      ?? this.house?.blockers;
    if (!blockers && typeof this.house?.getCollisionMeshes === 'function') blockers = this.house.getCollisionMeshes();
    if (!blockers && this.house?.group?.isObject3D) blockers = [this.house.group];
    if (!blockers && this.house?.isObject3D) blockers = [this.house];
    this._blockersCache = Array.isArray(blockers) ? blockers.filter(Boolean) : blockers ? [blockers] : [];
    return this._blockersCache;
  }

  _belongsTo(object, owner) {
    if (!owner?.isObject3D) return false;
    let cursor = object;
    while (cursor) {
      if (cursor === owner) return true;
      cursor = cursor.parent;
    }
    return false;
  }
}

export default KillerVision;
