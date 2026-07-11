import * as THREE from 'three';

function toVector3(position) {
  if (position?.isVector3) return position.clone();
  if (Array.isArray(position)) return new THREE.Vector3(...position);
  return new THREE.Vector3(position?.x ?? 0, position?.y ?? 0, position?.z ?? 0);
}

function customEvent(type, detail) {
  if (typeof CustomEvent === 'function') return new CustomEvent(type, { detail });
  const event = new Event(type);
  Object.defineProperty(event, 'detail', { value: detail });
  return event;
}

/**
 * Barramento efêmero de sons percebidos pela IA.
 * Intensidade representa, em metros, o raio natural do ruído.
 */
export class NoiseSystem extends EventTarget {
  constructor({ maxEvents = 64, now } = {}) {
    super();
    this.maxEvents = Math.max(8, maxEvents);
    this._now = now ?? (() => (globalThis.performance?.now?.() ?? Date.now()) / 1000);
    this._events = [];
    this._nextId = 1;
  }

  get events() {
    return this._events.map((noise) => ({ ...noise, position: noise.position.clone() }));
  }

  emitNoise(position, intensity, type = 'generic', duration = 1) {
    const timestamp = this._now();
    const noise = {
      id: this._nextId++,
      position: toVector3(position),
      intensity: Math.max(0, Number(intensity) || 0),
      duration: Math.max(0.05, Number(duration) || 1),
      type: String(type || 'generic'),
      timestamp,
      expiresAt: timestamp + Math.max(0.05, Number(duration) || 1),
      age: 0,
    };

    this._events.push(noise);
    if (this._events.length > this.maxEvents) {
      this._events.splice(0, this._events.length - this.maxEvents);
    }

    const detail = { ...noise, position: noise.position.clone() };
    this.dispatchEvent(customEvent('noise', detail));
    return detail;
  }

  emit(position, intensity, type = 'generic', duration = 1) {
    return this.emitNoise(position, intensity, type, duration);
  }

  update(delta = null) {
    const now = this._now();
    if (Number.isFinite(delta) && delta > 0) {
      for (const noise of this._events) noise.age += delta;
    }
    this._events = this._events.filter((noise) => noise.expiresAt >= now && noise.age <= noise.duration);
  }

  /**
   * Retorna o ruído audível de maior prioridade. `since` usa os mesmos
   * segundos monotônicos de `timestamp`; valores em milissegundos também são aceitos.
   */
  getMostImportant(position, hearingRange = Infinity, since = -Infinity) {
    this.update();
    const listener = toVector3(position);
    const maxHearing = Math.max(0, Number(hearingRange) || 0);
    const threshold = Number.isFinite(since) && since > 1e10 ? since / 1000 : since;
    const now = this._now();
    let best = null;
    let bestScore = -Infinity;

    for (const noise of this._events) {
      if (noise.timestamp < threshold || noise.intensity <= 0) continue;
      const distance = listener.distanceTo(noise.position);
      const audibleRadius = Math.min(maxHearing, noise.intensity);
      if (distance > audibleRadius) continue;

      const attenuation = 1 - distance / Math.max(0.001, audibleRadius);
      const freshness = Math.max(0, 1 - (now - noise.timestamp) / noise.duration);
      const score = noise.intensity * (0.35 + attenuation * 0.65) * (0.75 + freshness * 0.25);
      if (score > bestScore || (score === bestScore && noise.timestamp > best?.timestamp)) {
        bestScore = score;
        best = noise;
      }
    }

    return best
      ? { ...best, position: best.position.clone(), distance: listener.distanceTo(best.position), score: bestScore }
      : null;
  }

  clear() {
    this._events.length = 0;
    this.dispatchEvent(customEvent('clear', null));
  }
}

export default NoiseSystem;
