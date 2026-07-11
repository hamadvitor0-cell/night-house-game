import { DEFAULT_SETTINGS } from '../config.js';

const KEYS = {
  settings: 'night-house:settings:v1',
  progress: 'night-house:progress:v1',
  records: 'night-house:records:v1',
};

function parseStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (error) {
    console.warn(`Não foi possível ler ${key}.`, error);
    return fallback;
  }
}

export class SaveManager {
  loadSettings() {
    return { ...DEFAULT_SETTINGS, ...parseStorage(KEYS.settings, {}) };
  }

  saveSettings(settings) {
    localStorage.setItem(KEYS.settings, JSON.stringify(settings));
  }

  hasProgress() {
    return Boolean(localStorage.getItem(KEYS.progress));
  }

  loadProgress() {
    return parseStorage(KEYS.progress, null);
  }

  saveProgress(progress) {
    localStorage.setItem(KEYS.progress, JSON.stringify({ ...progress, savedAt: Date.now() }));
  }

  clearProgress() {
    localStorage.removeItem(KEYS.progress);
  }

  loadRecords() {
    return parseStorage(KEYS.records, { bestTimes: {} });
  }

  recordVictory(difficulty, seconds) {
    const records = this.loadRecords();
    const previous = records.bestTimes[difficulty];
    if (!previous || seconds < previous) records.bestTimes[difficulty] = seconds;
    localStorage.setItem(KEYS.records, JSON.stringify(records));
    return records.bestTimes[difficulty];
  }
}
