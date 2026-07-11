import * as THREE from 'three';
import { GAME_CONFIG } from '../config.js';
import { InteractiveObject } from './InteractiveObject.js';

function inventoryHas(context, itemId) {
  if (!itemId) return true;
  if (typeof context.hasItem === 'function') return Boolean(context.hasItem(itemId));
  const inventory = context.inventory ?? context.player?.inventory;
  if (!inventory) return false;
  if (typeof inventory.hasItem === 'function') return Boolean(inventory.hasItem(itemId));
  if (typeof inventory.has === 'function') return Boolean(inventory.has(itemId));
  const items = inventory.items ?? inventory.slots ?? inventory;
  return Array.isArray(items) && items.some((item) => (item?.id ?? item?.itemId ?? item) === itemId);
}

function emitDoorNoise(system, position, source) {
  if (!system) return;
  const event = { position: position.clone(), intensity: GAME_CONFIG.noise.door, duration: 0.8, type: 'door', source };
  if (typeof system.emitNoise === 'function') {
    if (system.emitNoise.length >= 2) system.emitNoise(event.position, event.intensity, event.type, event.duration, source);
    else system.emitNoise(event);
  } else if (typeof system.emit === 'function') system.emit(event);
}

/** Porta articulada com estado, chave, animação e collider dinâmico. */
export class Door extends InteractiveObject {
  constructor(options = {}) {
    const id = options.id ?? 'door';
    super({ id, label: options.label ?? 'porta', tags: ['door', ...(options.tags ?? [])] });
    this.width = options.width ?? 1.7;
    this.doorId = id;
    this.height = options.height ?? 2.65;
    this.thickness = options.thickness ?? 0.14;
    this.openAngle = options.openAngle ?? Math.PI * 0.52;
    this.openDirection = Math.sign(options.openDirection ?? 1) || 1;
    this.animationSpeed = options.animationSpeed ?? 7.5;
    this.locked = Boolean(options.locked);
    this.initialLocked = this.locked;
    this.keyId = options.keyId ?? null;
    this.keyLabel = options.keyLabel ?? this.keyId ?? 'uma chave';
    this.isFrontDoor = Boolean(options.isFrontDoor || id === 'frontDoor');
    this.allowEnemy = options.allowEnemy !== false;
    this.noiseSystem = options.noiseSystem ?? null;
    this.audioManager = options.audioManager ?? null;
    this.collisionSystem = options.collisionSystem ?? null;
    this.floor = options.floor ?? 0;
    this.opened = Boolean(options.open ?? options.isOpen);
    this.targetAngle = this.opened ? this.openAngle * this.openDirection : 0;
    this.currentAngle = this.targetAngle;

    this.position.copy(options.position ?? new THREE.Vector3());
    this.rotation.y = options.rotationY ?? 0;

    const frameMaterial = options.frameMaterial ?? new THREE.MeshStandardMaterial({ color: 0x2f231d, roughness: 0.94 });
    const doorMaterial = options.material ?? new THREE.MeshStandardMaterial({ color: options.color ?? 0x4b3327, roughness: 0.88 });
    const metalMaterial = options.metalMaterial ?? new THREE.MeshStandardMaterial({ color: 0x756b58, metalness: 0.55, roughness: 0.46 });

    this.frame = new THREE.Group();
    const frameThickness = 0.18;
    const jambGeometry = new THREE.BoxGeometry(frameThickness, this.height + 0.16, this.thickness * 2.2);
    const leftJamb = new THREE.Mesh(jambGeometry, frameMaterial);
    leftJamb.position.set(-this.width / 2 - frameThickness / 2, (this.height + 0.16) / 2, 0);
    const rightJamb = leftJamb.clone();
    rightJamb.position.x *= -1;
    const header = new THREE.Mesh(new THREE.BoxGeometry(this.width + frameThickness * 2, frameThickness, this.thickness * 2.2), frameMaterial);
    header.position.y = this.height + frameThickness / 2;
    this.frame.add(leftJamb, rightJamb, header);
    this.add(this.frame);

    this.hinge = new THREE.Group();
    this.hinge.position.x = -this.width / 2;
    this.leaf = new THREE.Mesh(new THREE.BoxGeometry(this.width, this.height, this.thickness), doorMaterial);
    this.leaf.name = `${id}-leaf`;
    this.leaf.position.set(this.width / 2, this.height / 2, 0);
    this.leaf.castShadow = true;
    this.leaf.receiveShadow = true;
    this.hinge.add(this.leaf);

    const handle = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), metalMaterial);
    handle.position.set(this.width * 0.84, this.height * 0.49, this.thickness * 0.7);
    this.leaf.add(handle);
    this.add(this.hinge);
    this.hinge.rotation.y = this.currentAngle;
    this.setInteractionMesh(this.leaf, false);
    this.registerInteractionTree(this);

    this.updateMatrixWorld(true);
    this.collider = this.collisionSystem?.addObject(this.leaf, {
      id: `door:${id}`,
      dynamic: true,
      owner: this,
      floor: this.floor,
      tags: ['door'],
    }) ?? null;
  }

  get isOpen() {
    return this.opened;
  }

  get isLocked() {
    return this.locked;
  }

  getPrompt() {
    if (!this.enabled) return '';
    if (this.locked) return `E — Destrancar (${this.keyLabel})`;
    return this.opened ? 'E — Fechar porta' : 'E — Abrir porta';
  }

  unlock(keyId = null) {
    if (!this.locked) return true;
    if (this.keyId && keyId && keyId !== this.keyId) return false;
    this.locked = false;
    this.dispatchEvent({ type: 'unlock', keyId });
    return true;
  }

  setLocked(locked = true) {
    this.locked = Boolean(locked);
    if (this.locked) this.close(false);
    return this;
  }

  open(emitNoise = true, context = {}) {
    if (this.locked || this.opened) return false;
    this.opened = true;
    this.targetAngle = this.openAngle * this.openDirection;
    if (emitNoise) this._emitFeedback(context);
    this.dispatchEvent({ type: 'open', context });
    return true;
  }

  close(emitNoise = true, context = {}) {
    if (!this.opened) return false;
    this.opened = false;
    this.targetAngle = 0;
    if (emitNoise) this._emitFeedback(context);
    this.dispatchEvent({ type: 'close', context });
    return true;
  }

  toggle(context = {}) {
    return this.opened ? this.close(true, context) : this.open(true, context);
  }

  interact(context = {}) {
    const isEnemy = context.actor === 'killer' || context.source?.isKiller;
    if (isEnemy && !this.allowEnemy) return { success: false, type: 'door', target: this, message: 'A porta não cede.' };

    if (this.locked) {
      if (!inventoryHas(context, this.keyId)) {
        const result = { success: false, type: 'locked', action: 'requiresItem', requires: this.keyId, target: this, message: `A porta está trancada. Preciso de ${this.keyLabel}.` };
        this.dispatchEvent({ type: 'blocked', result, context });
        return result;
      }
      this.unlock(this.keyId);
      const result = { success: true, type: 'unlock', action: 'unlockDoor', doorId: this.doorId, itemId: this.keyId, target: this, message: 'A fechadura girou.' };
      this.dispatchEvent({ type: 'interact', result, context });
      return result;
    }

    this.toggle(context);
    const result = { success: true, type: 'door', action: this.opened ? 'openDoor' : 'closeDoor', doorId: this.doorId, opened: this.opened, target: this, message: this.opened ? 'Porta aberta.' : 'Porta fechada.' };
    this.dispatchEvent({ type: 'interact', result, context });
    return result;
  }

  _emitFeedback(context) {
    const worldPosition = this.getWorldPosition(new THREE.Vector3());
    emitDoorNoise(context.noiseSystem ?? this.noiseSystem, worldPosition, context.player ?? context.source ?? this);
    const audio = context.audioManager ?? this.audioManager;
    if (typeof audio?.playDoor === 'function') audio.playDoor(this.opened ? 'open' : 'close', worldPosition);
    else if (typeof audio?.playSfx === 'function') audio.playSfx(this.opened ? 'doorOpen' : 'doorClose', { position: worldPosition });
  }

  update(delta) {
    const previous = this.currentAngle;
    this.currentAngle = THREE.MathUtils.damp(this.currentAngle, this.targetAngle, this.animationSpeed, Math.min(delta, 0.1));
    if (Math.abs(this.currentAngle - this.targetAngle) < 0.001) this.currentAngle = this.targetAngle;
    if (Math.abs(previous - this.currentAngle) > EPSILON) {
      this.hinge.rotation.y = this.currentAngle;
      this.updateMatrixWorld(true);
      this.collisionSystem?.updateDynamic(this.collider);
    }
  }

  reset() {
    super.reset();
    this.locked = this.initialLocked;
    this.opened = false;
    this.targetAngle = 0;
    this.currentAngle = 0;
    this.hinge.rotation.y = 0;
    this.updateMatrixWorld(true);
    this.collisionSystem?.updateDynamic(this.collider);
  }
}

const EPSILON = 1e-6;
export default Door;
