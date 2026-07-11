const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const clamp01 = (value) => Math.min(1, Math.max(0, Number(value) || 0));

function resolveElement(value, fallbackSelector, root) {
  if (value?.nodeType === 1) return value;
  const selector = typeof value === 'string' ? value : fallbackSelector;
  return root?.querySelector?.(selector) ?? null;
}

export class ScreenEffects {
  constructor(options = {}) {
    this.root = options.root ?? globalThis.document;
    this.overlay = resolveElement(options.overlay, '#vhs-overlay', this.root);
    this.dateTime = resolveElement(options.dateTime, '#vhs-datetime', this.root);
    this.shell = resolveElement(options.shell, '#game-shell', this.root);
    this.intensity = clamp01(options.intensity ?? 0.65);
    this.chasing = false;
    this.enabled = options.enabled !== false;
    this.reducedMotion = options.reducedMotion
      ?? globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
      ?? false;
    this.fictionalStart = options.startDate instanceof Date
      ? options.startDate.getTime()
      : Date.UTC(1994, 9, 14, 2, 17, 43);
    this.realStart = Date.now();
    this.clockRate = Math.max(0, Number(options.clockRate) || 1);
    this._timers = new Map();
    this._clockTimer = null;

    this.setIntensity(this.intensity);
    this.setEnabled(this.enabled);
    this.setReducedMotion(this.reducedMotion);
    this.startClock();
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    this.overlay?.classList.toggle('is-disabled', !this.enabled);
  }

  setIntensity(value) {
    this.intensity = clamp01(value);
    this.overlay?.style.setProperty('--vhs-intensity', this.intensity.toFixed(3));
    this.overlay?.style.setProperty('--vhs-noise-opacity', (this.intensity * (this.chasing ? 0.42 : 0.22)).toFixed(3));
    this.overlay?.style.setProperty('--vhs-tracking-opacity', (this.intensity * 0.44).toFixed(3));
    this.overlay?.classList.toggle('is-subtle', this.intensity < 0.2);
  }

  setReducedMotion(reduced) {
    this.reducedMotion = Boolean(reduced);
    this.overlay?.classList.toggle('reduce-motion', this.reducedMotion);
  }

  applySettings(settings = {}) {
    if ('vhsIntensity' in settings) this.setIntensity(settings.vhsIntensity);
    if ('vhsEnabled' in settings) this.setEnabled(settings.vhsEnabled);
    if ('reducedMotion' in settings) this.setReducedMotion(settings.reducedMotion);
  }

  setSettings(settings = {}) {
    this.applySettings(settings);
  }

  setChase(active, amount = 1) {
    this.chasing = Boolean(active);
    this.overlay?.classList.toggle('is-chasing', this.chasing);
    this.shell?.classList.toggle('is-chasing', this.chasing);
    const chaseIntensity = this.chasing ? clamp01(amount) : 0;
    this.overlay?.style.setProperty('--chase-intensity', chaseIntensity.toFixed(3));
    this.overlay?.style.setProperty('--chase-contrast', (1 + chaseIntensity * 0.12).toFixed(3));
    this.overlay?.style.setProperty('--vhs-noise-opacity', (this.intensity * (this.chasing ? 0.42 : 0.22)).toFixed(3));
    if (this.chasing) this.pulseChase();
  }

  pulseChase(duration = 420) {
    if (!this.chasing || this.reducedMotion) return;
    this._pulseClass('is-chase-pulse', duration);
  }

  pulseCapture(duration = 1250) {
    this._pulseClass('is-capture-pulse', this.reducedMotion ? Math.min(duration, 240) : duration);
    this.shell?.classList.add('is-captured');
    this._replaceTimer('shell-capture', () => this.shell?.classList.remove('is-captured'), duration);
  }

  capturePulse(duration) {
    this.pulseCapture(duration);
  }

  pulseTracking(duration = 700) {
    if (this.reducedMotion) return;
    this._pulseClass('is-tracking-pulse', duration);
  }

  _pulseClass(className, duration) {
    if (!this.overlay) return;
    this.overlay.classList.remove(className);
    void this.overlay.offsetWidth;
    this.overlay.classList.add(className);
    this._replaceTimer(className, () => this.overlay?.classList.remove(className), duration);
  }

  _replaceTimer(key, callback, duration) {
    const previous = this._timers.get(key);
    if (previous) clearTimeout(previous);
    const timer = setTimeout(() => {
      this._timers.delete(key);
      callback();
    }, Math.max(0, Number(duration) || 0));
    this._timers.set(key, timer);
  }

  startClock() {
    if (this._clockTimer) return;
    this._updateDateTime();
    this._clockTimer = setInterval(() => this._updateDateTime(), 500);
  }

  stopClock() {
    if (!this._clockTimer) return;
    clearInterval(this._clockTimer);
    this._clockTimer = null;
  }

  _updateDateTime() {
    if (!this.dateTime) return;
    const elapsed = (Date.now() - this.realStart) * this.clockRate;
    const date = new Date(this.fictionalStart + elapsed);
    const hours = date.getUTCHours();
    const displayHour = hours % 12 || 12;
    const suffix = hours >= 12 ? 'PM' : 'AM';
    const pad = (number) => String(number).padStart(2, '0');
    const dateLine = `${MONTHS[date.getUTCMonth()]} ${pad(date.getUTCDate())} ${date.getUTCFullYear()}`;
    const timeLine = `${pad(displayHour)}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} ${suffix}`;
    this.dateTime.textContent = `${dateLine}\n${timeLine}`;
  }

  dispose() {
    this.stopClock();
    for (const timer of this._timers.values()) clearTimeout(timer);
    this._timers.clear();
    this.overlay?.classList.remove(
      'is-chasing',
      'is-chase-pulse',
      'is-capture-pulse',
      'is-tracking-pulse',
    );
    this.shell?.classList.remove('is-chasing', 'is-captured');
  }
}

export default ScreenEffects;
