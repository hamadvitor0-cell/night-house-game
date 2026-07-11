import { GAME_CONFIG } from '../config.js';

function customEvent(type, detail) {
  if (typeof CustomEvent === 'function') return new CustomEvent(type, { detail });
  const event = new Event(type);
  Object.defineProperty(event, 'detail', { value: detail });
  return event;
}

const LABELS = Object.freeze({ easy: 'Fácil', normal: 'Normal', hard: 'Difícil' });

export class DifficultyManager extends EventTarget {
  constructor(level = 'normal', config = GAME_CONFIG) {
    super();
    if (level && typeof level === 'object') {
      config = level.config ?? GAME_CONFIG;
      level = level.level ?? level.difficulty ?? 'normal';
    }
    this.gameConfig = config;
    this.level = this._normalize(level);
  }

  get available() {
    return Object.keys(this.gameConfig.difficulty ?? {});
  }

  setDifficulty(level) {
    const normalized = this._normalize(level);
    if (normalized === this.level) return this.getConfig();
    this.level = normalized;
    const config = this.getConfig();
    this.dispatchEvent(customEvent('change', config));
    return config;
  }

  setLevel(level) {
    return this.setDifficulty(level);
  }

  getMultiplier(name, level = this.level) {
    const modifiers = this.gameConfig.difficulty?.[this._normalize(level)] ?? {};
    return Number(modifiers[name]) || 1;
  }

  getKillerConfig(level = this.level) {
    const base = this.gameConfig.killer ?? {};
    const modifiers = this.gameConfig.difficulty?.[this._normalize(level)] ?? {};
    return {
      ...base,
      patrolSpeed: (base.patrolSpeed ?? 1.35) * (modifiers.speed ?? 1),
      chaseSpeed: (base.chaseSpeed ?? 3.75) * (modifiers.speed ?? 1),
      visionDistance: (base.visionDistance ?? 12.5) * (modifiers.vision ?? 1),
      hearingRange: (base.hearingRange ?? 11) * (modifiers.hearing ?? 1),
      searchSeconds: (base.searchSeconds ?? 13) * (modifiers.search ?? 1),
    };
  }

  getPlayerConfig(level = this.level) {
    const base = this.gameConfig.player ?? {};
    return {
      ...base,
      batterySeconds: (base.batterySeconds ?? 360) * this.getMultiplier('battery', level),
    };
  }

  /**
   * Configuração pronta para consumo. Os campos do assassino também ficam
   * no topo para integração com controladores mais simples.
   */
  getConfig(level = this.level) {
    const normalized = this._normalize(level);
    const modifiers = { ...(this.gameConfig.difficulty?.[normalized] ?? {}) };
    const killer = this.getKillerConfig(normalized);
    const player = this.getPlayerConfig(normalized);
    return {
      level: normalized,
      name: LABELS[normalized] ?? normalized,
      modifiers,
      player,
      killer,
      batterySeconds: player.batterySeconds,
      ...killer,
    };
  }

  applyTo(target = {}, level = this.level) {
    const adjusted = this.getConfig(level);
    if ('patrolSpeed' in target || 'chaseSpeed' in target || 'visionDistance' in target || 'hearingRange' in target) {
      Object.assign(target, adjusted.killer);
    }
    if ('batterySeconds' in target) target.batterySeconds = adjusted.player.batterySeconds;
    return target;
  }

  serialize() {
    return { level: this.level };
  }

  restore(data) {
    return this.setDifficulty(typeof data === 'string' ? data : data?.level ?? 'normal');
  }

  _normalize(level) {
    const requested = String(level ?? 'normal').toLowerCase();
    return this.gameConfig.difficulty?.[requested] ? requested : 'normal';
  }
}

export default DifficultyManager;
