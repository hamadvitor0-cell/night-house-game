import * as THREE from 'three';
import { GAME_CONFIG } from '../config.js';

function makeEvent(type, detail) {
  const event = new Event(type);
  Object.defineProperty(event, 'detail', { value: detail, enumerable: true });
  return event;
}

function resolveInteractive(object) {
  let current = object;
  while (current) {
    if (current.userData?.interactive) return current.userData.interactive;
    current = current.parent;
  }
  return null;
}

/** Raycast central e atalhos de interação/inventário do jogador. */
export class PlayerInteraction extends EventTarget {
  constructor(cameraOrOptions, maybeOptions = {}) {
    super();
    const camera = cameraOrOptions?.isCamera ? cameraOrOptions : cameraOrOptions?.camera;
    const options = cameraOrOptions?.isCamera ? maybeOptions : (cameraOrOptions ?? maybeOptions ?? {});
    if (!camera) throw new TypeError('PlayerInteraction requer uma câmera.');
    this.camera = camera;
    this.input = options.input ?? null;
    this.player = options.player ?? null;
    this.house = options.house ?? null;
    this.inventory = options.inventory ?? this.player?.inventory ?? null;
    this.objectiveManager = options.objectiveManager ?? options.objectives ?? null;
    this.noiseSystem = options.noiseSystem ?? this.player?.noiseSystem ?? null;
    this.audioManager = options.audioManager ?? this.player?.audioManager ?? null;
    this.onInteraction = options.onInteraction ?? null;
    this.onPrompt = options.onPrompt ?? null;
    this.onObjectives = options.onObjectives ?? null;
    this.maxDistance = options.distance ?? GAME_CONFIG.player.interactionDistance;
    this.enabled = options.enabled !== false;
    this.raycaster = new THREE.Raycaster();
    this.raycaster.near = 0.03;
    this.raycaster.far = this.maxDistance;
    this.screenCenter = new THREE.Vector2(0, 0);
    this.currentTarget = null;
    this.currentHit = null;
    this.currentPrompt = '';
    this._lastPrompt = null;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) this._setTarget(null, null);
  }

  setSources({ house, inventory, objectiveManager } = {}) {
    if (house) this.house = house;
    if (inventory) this.inventory = inventory;
    if (objectiveManager) this.objectiveManager = objectiveManager;
  }

  _candidateRoots() {
    const interactives = this.house?.interactives ?? [];
    const occluders = this.house?.occluders ?? [];
    return [...new Set([...interactives, ...occluders])];
  }

  findTarget() {
    if (!this.enabled || this.player?.hidden) return this.player?.currentHideSpot ?? null;
    this.camera.updateMatrixWorld(true);
    this.raycaster.far = this.maxDistance;
    this.raycaster.setFromCamera(this.screenCenter, this.camera);
    const roots = this._candidateRoots();
    if (!roots.length) return null;
    const hits = this.raycaster.intersectObjects(roots, true);
    for (const hit of hits) {
      if (hit.distance > this.maxDistance) break;
      const interactive = resolveInteractive(hit.object);
      if (!interactive) return null; // uma parede ou móvel apareceu antes do alvo
      if (!interactive.enabled) return null;
      const ownRange = interactive.interactionDistance ?? this.maxDistance;
      if (hit.distance <= Math.min(this.maxDistance, ownRange)) {
        this.currentHit = hit;
        return interactive;
      }
    }
    this.currentHit = null;
    return null;
  }

  _context(extra = {}) {
    return {
      player: this.player,
      source: this.player,
      camera: this.camera,
      inventory: this.inventory,
      objectiveManager: this.objectiveManager,
      objectives: this.objectiveManager,
      noiseSystem: this.noiseSystem,
      audioManager: this.audioManager,
      house: this.house,
      hit: this.currentHit,
      hasItem: (itemId) => this.inventory?.hasItem?.(itemId) ?? this.inventory?.has?.(itemId) ?? false,
      ...extra,
    };
  }

  _setTarget(target, hit = this.currentHit) {
    this.currentTarget = target;
    this.currentHit = hit;
    this.currentPrompt = target?.getPrompt?.(this._context()) ?? '';
    if (this.currentPrompt !== this._lastPrompt) {
      this._lastPrompt = this.currentPrompt;
      this.onPrompt?.(this.currentPrompt, target);
      this.dispatchEvent(makeEvent('prompt', { prompt: this.currentPrompt, target }));
    }
  }

  getPrompt() {
    return this.currentPrompt;
  }

  interact(target = this.currentTarget) {
    if (!this.enabled || !target?.interact) return null;
    const result = target.interact(this._context());
    this.onInteraction?.(result, target);
    this.dispatchEvent(makeEvent('interaction', { result, target }));
    this._setTarget(target);
    return result;
  }

  _inventoryAction(action, data = {}) {
    const result = { success: true, type: 'inventory', action, ...data };
    this.onInteraction?.(result, null);
    this.dispatchEvent(makeEvent('interaction', { result, target: null }));
    return result;
  }

  _processHotkeys() {
    if (!this.input) return;
    if (this.input.consume('KeyF')) {
      const enabled = this.player?.toggleFlashlight?.();
      this._inventoryAction('flashlight', { enabled });
    }
    if (this.input.consume('Tab')) {
      this.onObjectives?.();
      this.dispatchEvent(makeEvent('objectives', {}));
    }
    for (let index = 0; index < 4; index += 1) {
      if (!this.input.consume(`Digit${index + 1}`)) continue;
      if (typeof this.inventory?.selectSlot === 'function') this.inventory.selectSlot(index);
      else if (typeof this.inventory?.select === 'function') this.inventory.select(index);
      this._inventoryAction('selectSlot', { index });
    }
    if (this.input.consume('KeyQ')) {
      let dropped = null;
      if (typeof this.inventory?.dropSelected === 'function') dropped = this.inventory.dropSelected(this.player?.feetPosition);
      else if (typeof this.inventory?.drop === 'function') dropped = this.inventory.drop(this.inventory.selectedIndex, this.player?.feetPosition);
      this._inventoryAction('dropItem', { item: dropped });
    }
    if (this.input.consume('KeyE')) {
      if (this.player?.hidden && this.player.currentHideSpot) this.interact(this.player.currentHideSpot);
      else this.interact();
    }
  }

  update() {
    if (!this.enabled) return null;
    const target = this.findTarget();
    this._setTarget(target, this.currentHit);
    this._processHotkeys();
    return target;
  }

  reset() {
    this.currentHit = null;
    this._setTarget(null, null);
  }
}

export default PlayerInteraction;
