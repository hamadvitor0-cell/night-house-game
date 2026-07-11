import * as THREE from 'three';
import { GAME_CONFIG } from '../config.js';

function customEvent(type, detail) {
  if (typeof CustomEvent === 'function') return new CustomEvent(type, { detail });
  const event = new Event(type);
  Object.defineProperty(event, 'detail', { value: detail });
  return event;
}

function positionOf(killer) {
  if (killer?.position?.isVector3) return killer.position;
  const value = killer?.position ?? killer;
  return new THREE.Vector3(value?.x ?? 0, value?.y ?? 0, value?.z ?? 0);
}

export class KillerHearing extends EventTarget {
  constructor(options = {}, noiseSystem, config = {}) {
    super();
    if (options?.isObject3D) options = { killer: options, noiseSystem, ...config };
    this.killer = options.killer;
    this.noiseSystem = options.noiseSystem ?? noiseSystem;
    const difficulty = options.difficulty?.killer ?? options.difficulty ?? options.config ?? config;
    this.range = difficulty.hearingRange ?? options.hearingRange ?? GAME_CONFIG.killer.hearingRange;
    this.pollInterval = options.pollInterval ?? 0.12;
    this.lastHeard = null;
    this.lastHeardTimestamp = -Infinity;
    this._elapsed = this.pollInterval;
    this._consumed = new Set();
  }

  update(delta = this.pollInterval) {
    this._elapsed += Math.max(0, Number(delta) || 0);
    if (this._elapsed < this.pollInterval) return null;
    this._elapsed %= this.pollInterval;
    return this.listen();
  }

  listen() {
    const noise = this.getMostImportant();
    if (!noise) return null;
    const key = noise.id ?? `${noise.timestamp}:${noise.type}:${noise.position.x}:${noise.position.z}`;
    if (this._consumed.has(key)) return null;

    this._consumed.add(key);
    if (this._consumed.size > 128) {
      const oldest = this._consumed.values().next().value;
      this._consumed.delete(oldest);
    }
    this.lastHeard = { ...noise, position: noise.position.clone() };
    this.lastHeardTimestamp = Math.max(this.lastHeardTimestamp, noise.timestamp ?? -Infinity);
    this.dispatchEvent(customEvent('heard', this.lastHeard));
    return this.lastHeard;
  }

  getMostImportant(position = positionOf(this.killer)) {
    if (!this.noiseSystem?.getMostImportant) return null;
    // Um pequeno recuo evita perder dois ruídos criados no mesmo frame.
    return this.noiseSystem.getMostImportant(position, this.range, this.lastHeardTimestamp - 0.001);
  }

  setDifficulty(config = {}) {
    const adjusted = config.killer ?? config;
    if (Number.isFinite(adjusted.hearingRange)) this.range = adjusted.hearingRange;
    return this;
  }

  reset() {
    this.lastHeard = null;
    this.lastHeardTimestamp = -Infinity;
    this._elapsed = this.pollInterval;
    this._consumed.clear();
  }
}

export default KillerHearing;
