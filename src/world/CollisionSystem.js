import * as THREE from 'three';

const EPSILON = 1e-5;
let nextColliderId = 1;

function asVector3(value, fallback = 0) {
  if (value?.isVector3) return value.clone();
  if (Array.isArray(value)) return new THREE.Vector3(value[0] ?? fallback, value[1] ?? fallback, value[2] ?? fallback);
  if (value && typeof value === 'object') return new THREE.Vector3(value.x ?? fallback, value.y ?? fallback, value.z ?? fallback);
  return new THREE.Vector3(fallback, fallback, fallback);
}

function expandIgnore(ignore) {
  if (!ignore) return new Set();
  if (ignore instanceof Set) return ignore;
  return new Set(Array.isArray(ignore) ? ignore : [ignore]);
}

/** Colisões AABB leves com separação vertical entre os dois andares. */
export class CollisionSystem {
  constructor(options = {}) {
    this.colliders = new Map();
    this.dynamicColliders = new Set();
    this.maxSubstep = options.maxSubstep ?? 0.24;
    this.debug = Boolean(options.debug);
  }

  /** Registra uma caixa, um mesh ou um par centro/tamanho. */
  addStaticBox(boxOrCenter, sizeOrOptions = {}, maybeOptions = {}) {
    if (boxOrCenter?.isObject3D) return this.addObject(boxOrCenter, { ...sizeOrOptions, dynamic: false });

    let box;
    let options;
    if (boxOrCenter?.isBox3) {
      box = boxOrCenter.clone();
      options = sizeOrOptions ?? {};
    } else if (boxOrCenter?.min && boxOrCenter?.max && !boxOrCenter.isVector3) {
      box = new THREE.Box3(asVector3(boxOrCenter.min), asVector3(boxOrCenter.max));
      options = sizeOrOptions ?? {};
    } else {
      const center = asVector3(boxOrCenter);
      const size = asVector3(sizeOrOptions, 1);
      box = new THREE.Box3().setFromCenterAndSize(center, size);
      options = maybeOptions ?? {};
    }
    return this._registerCollider(box, null, { ...options, dynamic: false });
  }

  /** Registra o bounding box de um Object3D. */
  addObject(object, options = {}) {
    if (!object?.isObject3D) throw new TypeError('CollisionSystem.addObject requer um THREE.Object3D.');
    object.updateWorldMatrix?.(true, true);
    const box = options.box?.isBox3 ? options.box.clone() : new THREE.Box3().setFromObject(object);
    return this._registerCollider(box, object, options);
  }

  _registerCollider(box, object, options = {}) {
    if (box.isEmpty()) throw new Error('Não é possível registrar um collider vazio.');
    const padding = Number(options.padding ?? 0);
    if (padding) box.expandByScalar(padding);
    const collider = {
      id: options.id ?? `collider-${nextColliderId++}`,
      box,
      object,
      owner: options.owner ?? object,
      enabled: options.enabled !== false,
      dynamic: Boolean(options.dynamic),
      occludes: options.occludes !== false,
      blocksMovement: options.blocksMovement !== false,
      floor: options.floor ?? null,
      tags: new Set(options.tags ?? []),
      padding,
    };
    this.colliders.set(collider.id, collider);
    if (collider.dynamic) this.dynamicColliders.add(collider);
    return collider;
  }

  remove(target) {
    const collider = this._resolve(target);
    if (!collider) return false;
    this.dynamicColliders.delete(collider);
    return this.colliders.delete(collider.id);
  }

  clear() {
    this.colliders.clear();
    this.dynamicColliders.clear();
  }

  setEnabled(target, enabled) {
    const collider = this._resolve(target);
    if (!collider) return false;
    collider.enabled = Boolean(enabled);
    return true;
  }

  _resolve(target) {
    if (!target) return null;
    if (typeof target === 'string') return this.colliders.get(target) ?? null;
    if (target.box && target.id && this.colliders.get(target.id) === target) return target;
    for (const collider of this.colliders.values()) {
      if (collider.object === target || collider.owner === target) return collider;
    }
    return null;
  }

  updateDynamic(target = null) {
    const entries = target ? [this._resolve(target)].filter(Boolean) : [...this.dynamicColliders];
    for (const collider of entries) {
      if (!collider.object) continue;
      collider.object.updateWorldMatrix?.(true, true);
      collider.box.setFromObject(collider.object);
      if (collider.padding) collider.box.expandByScalar(collider.padding);
    }
  }

  _parseOccupancy(radiusOrOptions, height, options) {
    if (radiusOrOptions && typeof radiusOrOptions === 'object') {
      return {
        radius: radiusOrOptions.radius ?? 0.34,
        height: radiusOrOptions.height ?? 1.72,
        options: radiusOrOptions,
      };
    }
    return { radius: radiusOrOptions ?? 0.34, height: height ?? 1.72, options: options ?? {} };
  }

  /** Testa uma cápsula vertical aproximada por círculo + intervalo de altura. */
  canOccupy(position, radiusOrOptions = 0.34, height = 1.72, options = {}) {
    const parsed = this._parseOccupancy(radiusOrOptions, height, options);
    const radius = parsed.radius;
    const actorHeight = parsed.height;
    const opts = parsed.options;
    const ignore = expandIgnore(opts.ignore);
    const footY = position.y + (opts.footClearance ?? 0.035);
    const headY = position.y + actorHeight - (opts.headClearance ?? 0.025);

    for (const collider of this.colliders.values()) {
      if (!collider.enabled || !collider.blocksMovement || ignore.has(collider) || ignore.has(collider.id) || ignore.has(collider.object) || ignore.has(collider.owner)) continue;
      const box = collider.box;
      if (headY <= box.min.y + EPSILON || footY >= box.max.y - EPSILON) continue;
      const closestX = THREE.MathUtils.clamp(position.x, box.min.x, box.max.x);
      const closestZ = THREE.MathUtils.clamp(position.z, box.min.z, box.max.z);
      const dx = position.x - closestX;
      const dz = position.z - closestZ;
      if (dx * dx + dz * dz < radius * radius - EPSILON) return false;
    }
    return true;
  }

  /** Move em pequenos passos e desliza por paredes nos eixos X/Z. */
  moveWithCollisions(position, displacement, radiusOrOptions = 0.34, height = 1.72, options = {}) {
    const parsed = this._parseOccupancy(radiusOrOptions, height, options);
    const opts = parsed.options;
    const result = position.clone();
    const horizontalDistance = Math.hypot(displacement.x, displacement.z);
    const steps = Math.max(1, Math.ceil(horizontalDistance / (opts.maxSubstep ?? this.maxSubstep)));
    const step = displacement.clone().multiplyScalar(1 / steps);

    for (let index = 0; index < steps; index += 1) {
      const full = result.clone().add(step);
      if (this.canOccupy(full, parsed.radius, parsed.height, opts)) {
        result.copy(full);
        continue;
      }
      const xOnly = result.clone();
      xOnly.x += step.x;
      if (this.canOccupy(xOnly, parsed.radius, parsed.height, opts)) result.x = xOnly.x;
      const zOnly = result.clone();
      zOnly.z += step.z;
      if (this.canOccupy(zOnly, parsed.radius, parsed.height, opts)) result.z = zOnly.z;
      if (step.y && this.canOccupy(result.clone().setY(result.y + step.y), parsed.radius, parsed.height, opts)) result.y += step.y;
    }

    if (opts.mutate) position.copy(result);
    return result;
  }

  move(...args) {
    return this.moveWithCollisions(...args);
  }

  /** Retorna true quando nenhuma caixa opaca cruza o segmento. */
  lineOfSight(from, to, options = {}) {
    const ignore = expandIgnore(options.ignore);
    const direction = to.clone().sub(from);
    const distance = direction.length();
    if (distance <= EPSILON) return true;
    direction.multiplyScalar(1 / distance);
    const ray = new THREE.Ray(from, direction);
    const hit = new THREE.Vector3();

    for (const collider of this.colliders.values()) {
      if (!collider.enabled || !collider.occludes || ignore.has(collider) || ignore.has(collider.id) || ignore.has(collider.object) || ignore.has(collider.owner)) continue;
      if (!ray.intersectBox(collider.box, hit)) continue;
      const hitDistance = hit.distanceTo(from);
      if (hitDistance > (options.originClearance ?? 0.06) && hitDistance < distance - (options.targetClearance ?? 0.06)) return false;
    }
    return true;
  }

  getColliders() {
    return [...this.colliders.values()];
  }
}

export default CollisionSystem;
