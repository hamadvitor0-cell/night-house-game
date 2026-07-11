const AudioContextClass = globalThis.AudioContext ?? globalThis.webkitAudioContext;
const clamp01 = (value) => Math.min(1, Math.max(0, Number(value) || 0));

const SURFACES = {
  wood: { frequency: 118, filter: 760, noise: 0.12 },
  carpet: { frequency: 82, filter: 310, noise: 0.055 },
  tile: { frequency: 176, filter: 1450, noise: 0.08 },
  concrete: { frequency: 105, filter: 900, noise: 0.09 },
  stairs: { frequency: 132, filter: 680, noise: 0.14 },
};

export class AudioManager {
  constructor(options = {}) {
    this.context = null;
    this.masterBus = null;
    this.sfxBus = null;
    this.musicBus = null;
    this.available = Boolean(AudioContextClass);
    this.initialized = false;
    this.disposed = false;
    this.volumes = {
      master: clamp01(options.masterVolume ?? options.master ?? 0.7),
      sfx: clamp01(options.sfxVolume ?? options.sfx ?? 0.8),
      music: clamp01(options.musicVolume ?? options.music ?? 0.45),
    };
    this.ambient = null;
    this.chase = null;
    this._noiseBuffers = new Map();
    this._ambientTimer = null;
    this._cleanupTimers = new Set();
    this._lastHeartbeatAt = -Infinity;
  }

  get isAvailable() {
    return this.available;
  }

  async initialize() {
    if (this.disposed || !this.available) return false;
    if (this.context) {
      await this.resume();
      return true;
    }

    try {
      this.context = new AudioContextClass();
      const compressor = this.context.createDynamicsCompressor();
      compressor.threshold.value = -13;
      compressor.knee.value = 18;
      compressor.ratio.value = 5;
      compressor.attack.value = 0.006;
      compressor.release.value = 0.24;

      this.masterBus = this.context.createGain();
      this.sfxBus = this.context.createGain();
      this.musicBus = this.context.createGain();
      this.sfxBus.connect(this.masterBus);
      this.musicBus.connect(this.masterBus);
      this.masterBus.connect(compressor);
      compressor.connect(this.context.destination);
      this.compressor = compressor;
      this.initialized = true;
      this.setVolumes(this.volumes);

      if (this.context.state === 'suspended') await this.context.resume();
      return this.context.state !== 'closed';
    } catch (error) {
      console.warn('Web Audio não pôde ser iniciado. O jogo continuará sem áudio.', error);
      this.available = false;
      this.initialized = false;
      this.context = null;
      return false;
    }
  }

  async init() {
    return this.initialize();
  }

  setVolumes(masterOrSettings, sfx, music) {
    let values;
    if (typeof masterOrSettings === 'object' && masterOrSettings !== null) {
      values = {
        master: masterOrSettings.master ?? masterOrSettings.masterVolume ?? this.volumes.master,
        sfx: masterOrSettings.sfx ?? masterOrSettings.sfxVolume ?? this.volumes.sfx,
        music: masterOrSettings.music ?? masterOrSettings.musicVolume ?? this.volumes.music,
      };
    } else {
      values = {
        master: masterOrSettings ?? this.volumes.master,
        sfx: sfx ?? this.volumes.sfx,
        music: music ?? this.volumes.music,
      };
    }

    this.volumes.master = clamp01(values.master);
    this.volumes.sfx = clamp01(values.sfx);
    this.volumes.music = clamp01(values.music);
    this._smoothGain(this.masterBus?.gain, this.volumes.master);
    this._smoothGain(this.sfxBus?.gain, this.volumes.sfx);
    this._smoothGain(this.musicBus?.gain, this.volumes.music);
  }

  _smoothGain(parameter, value, duration = 0.035) {
    if (!parameter || !this.context) return;
    const now = this.context.currentTime;
    parameter.cancelScheduledValues(now);
    parameter.setValueAtTime(parameter.value, now);
    parameter.linearRampToValueAtTime(value, now + duration);
  }

  _ready() {
    return Boolean(
      !this.disposed
      && this.context
      && this.context.state !== 'closed'
      && this.masterBus
      && this.sfxBus
      && this.musicBus,
    );
  }

  _tone(options = {}) {
    if (!this._ready()) return null;
    const context = this.context;
    const start = Math.max(context.currentTime, options.when ?? context.currentTime);
    const duration = Math.max(0.025, options.duration ?? 0.16);
    const attack = Math.min(duration * 0.45, Math.max(0.002, options.attack ?? 0.008));
    const releaseStart = Math.max(start + attack, start + duration - (options.release ?? duration * 0.72));
    const peak = Math.max(0.0001, options.gain ?? 0.1);
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = options.type ?? 'sine';
    oscillator.frequency.setValueAtTime(Math.max(1, options.frequency ?? 120), start);
    if (options.endFrequency) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, options.endFrequency), start + duration);
    }
    if (options.detune) oscillator.detune.value = options.detune;
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(peak, start + attack);
    envelope.gain.setValueAtTime(peak, releaseStart);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(envelope);
    envelope.connect(options.bus ?? this.sfxBus);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.025);
    oscillator.addEventListener('ended', () => {
      oscillator.disconnect();
      envelope.disconnect();
    }, { once: true });
    return oscillator;
  }

  _noise(options = {}) {
    if (!this._ready()) return null;
    const context = this.context;
    const start = Math.max(context.currentTime, options.when ?? context.currentTime);
    const duration = Math.max(0.025, options.duration ?? 0.14);
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    source.buffer = this._getNoiseBuffer(Math.max(0.35, duration + 0.05));
    filter.type = options.filterType ?? 'lowpass';
    filter.frequency.value = Math.max(20, options.frequency ?? 900);
    filter.Q.value = options.q ?? 0.65;
    const peak = Math.max(0.0001, options.gain ?? 0.08);
    const attack = Math.min(duration * 0.4, Math.max(0.001, options.attack ?? 0.004));
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(peak, start + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(options.bus ?? this.sfxBus);
    source.start(start);
    source.stop(start + duration + 0.02);
    source.addEventListener('ended', () => {
      source.disconnect();
      filter.disconnect();
      envelope.disconnect();
    }, { once: true });
    return source;
  }

  _getNoiseBuffer(seconds = 1) {
    const key = Math.ceil(seconds);
    if (this._noiseBuffers.has(key)) return this._noiseBuffers.get(key);
    const length = Math.max(1, Math.floor(this.context.sampleRate * key));
    const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
    const data = buffer.getChannelData(0);
    let previous = 0;
    for (let index = 0; index < length; index += 1) {
      const white = Math.random() * 2 - 1;
      previous = previous * 0.18 + white * 0.82;
      data[index] = previous;
    }
    this._noiseBuffers.set(key, buffer);
    return buffer;
  }

  startAmbient() {
    if (!this._ready() || this.ambient) return Boolean(this.ambient);
    const context = this.context;
    const now = context.currentTime;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.075, now + 1.8);
    gain.connect(this.musicBus);

    const wind = context.createBufferSource();
    const windFilter = context.createBiquadFilter();
    wind.buffer = this._getNoiseBuffer(4);
    wind.loop = true;
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 520;
    windFilter.Q.value = 0.35;
    wind.connect(windFilter);
    windFilter.connect(gain);

    const drone = context.createOscillator();
    const droneGain = context.createGain();
    drone.type = 'sine';
    drone.frequency.value = 42;
    droneGain.gain.value = 0.14;
    drone.connect(droneGain);
    droneGain.connect(gain);

    const overtone = context.createOscillator();
    const overtoneGain = context.createGain();
    overtone.type = 'triangle';
    overtone.frequency.value = 63.2;
    overtone.detune.value = -7;
    overtoneGain.gain.value = 0.035;
    overtone.connect(overtoneGain);
    overtoneGain.connect(gain);

    const lfo = context.createOscillator();
    const lfoGain = context.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = 0.083;
    lfoGain.gain.value = 85;
    lfo.connect(lfoGain);
    lfoGain.connect(windFilter.frequency);

    wind.start(now);
    drone.start(now);
    overtone.start(now);
    lfo.start(now);
    this.ambient = {
      gain,
      nodes: [wind, drone, overtone, lfo],
      auxiliaries: [windFilter, droneGain, overtoneGain, lfoGain],
    };
    this._scheduleAmbientCreak();
    return true;
  }

  _scheduleAmbientCreak() {
    if (!this.ambient || this.disposed) return;
    clearTimeout(this._ambientTimer);
    this._ambientTimer = setTimeout(() => {
      if (this.ambient && this.context?.state === 'running') this.playDoor('creak', 0.35);
      this._scheduleAmbientCreak();
    }, 7000 + Math.random() * 9000);
  }

  stopAmbient(fadeSeconds = 0.8) {
    if (!this.ambient || !this.context) return;
    clearTimeout(this._ambientTimer);
    this._ambientTimer = null;
    const ambient = this.ambient;
    this.ambient = null;
    const now = this.context.currentTime;
    const fade = Math.max(0.03, Number(fadeSeconds) || 0.03);
    ambient.gain.gain.cancelScheduledValues(now);
    ambient.gain.gain.setValueAtTime(Math.max(0.0001, ambient.gain.gain.value), now);
    ambient.gain.gain.exponentialRampToValueAtTime(0.0001, now + fade);
    this._cleanupAfter(ambient, fade * 1000 + 80);
  }

  _cleanupAfter(group, delay) {
    const timer = setTimeout(() => {
      this._cleanupTimers.delete(timer);
      for (const node of group.nodes ?? []) {
        try { node.stop(); } catch { /* Node already stopped. */ }
        node.disconnect?.();
      }
      for (const node of group.auxiliaries ?? []) node.disconnect?.();
      group.gain?.disconnect?.();
    }, delay);
    this._cleanupTimers.add(timer);
  }

  playFootstep(surface = 'wood', running = false) {
    let gait = running ? 'run' : 'walk';
    if (typeof surface === 'object') {
      gait = surface.type ?? (surface.running ? 'run' : 'walk');
      running = Boolean(surface.running || gait === 'run');
      surface = surface.surface ?? 'wood';
    }
    if (!this._ready()) return false;
    const profile = SURFACES[surface] ?? SURFACES.wood;
    const now = this.context.currentTime;
    const quiet = gait === 'crouch';
    const force = running ? 1.35 : quiet ? 0.58 : 1;
    this._tone({
      frequency: profile.frequency * force,
      endFrequency: profile.frequency * 0.48,
      duration: running ? 0.105 : 0.13,
      gain: running ? 0.105 : quiet ? 0.032 : 0.07,
      type: 'sine',
      when: now,
    });
    this._noise({
      duration: running ? 0.085 : 0.11,
      gain: profile.noise * force,
      frequency: profile.filter,
      when: now,
    });
    if (surface === 'stairs' || (surface === 'wood' && Math.random() < 0.16)) {
      this._tone({ frequency: 410, endFrequency: 250, duration: 0.17, gain: 0.018, type: 'triangle', when: now + 0.035 });
    }
    return true;
  }

  playFlashlight(enabled = true) {
    if (!this._ready()) return false;
    const now = this.context.currentTime;
    this._tone({
      frequency: enabled ? 760 : 520,
      endFrequency: enabled ? 1080 : 360,
      duration: 0.045,
      gain: 0.024,
      type: 'square',
      when: now,
    });
    return true;
  }

  playDoor(action = 'open', strength = 1) {
    if (!this._ready()) return false;
    const now = this.context.currentTime;
    const close = action === 'close' || action === false;
    const creak = action === 'creak';
    const amount = Math.max(0.15, Math.min(1.5, Number(strength) || 1));
    this._noise({ duration: creak ? 0.55 : 0.24, gain: 0.085 * amount, frequency: close ? 620 : 980, when: now });
    this._tone({
      frequency: close ? 93 : 214,
      endFrequency: close ? 48 : 112,
      duration: close ? 0.22 : (creak ? 0.62 : 0.38),
      gain: 0.065 * amount,
      type: creak ? 'sawtooth' : 'triangle',
      when: now,
    });
    if (close) this._tone({ frequency: 58, endFrequency: 38, duration: 0.13, gain: 0.12 * amount, when: now + 0.08 });
    return true;
  }

  playPickup() {
    if (!this._ready()) return false;
    const now = this.context.currentTime;
    [523.25, 659.25, 783.99].forEach((frequency, index) => {
      this._tone({ frequency, endFrequency: frequency * 1.015, duration: 0.14, gain: 0.038, type: 'sine', when: now + index * 0.055 });
    });
    return true;
  }

  playDenied() {
    if (!this._ready()) return false;
    const now = this.context.currentTime;
    this._tone({ frequency: 116, endFrequency: 82, duration: 0.19, gain: 0.075, type: 'square', when: now });
    this._tone({ frequency: 104, endFrequency: 72, duration: 0.19, gain: 0.055, type: 'square', when: now + 0.13 });
    return true;
  }

  playGenerator(active = true) {
    if (!this._ready()) return false;
    const now = this.context.currentTime;
    if (!active) {
      this._tone({ frequency: 82, endFrequency: 24, duration: 0.75, gain: 0.1, type: 'sawtooth', when: now });
      return true;
    }
    this._noise({ duration: 0.42, gain: 0.14, frequency: 1150, when: now });
    [37, 46, 55, 61].forEach((frequency, index) => {
      this._tone({ frequency, endFrequency: frequency * 1.12, duration: 0.44, gain: 0.09, type: 'sawtooth', when: now + index * 0.16 });
    });
    this._tone({ frequency: 58, endFrequency: 61, duration: 1.3, gain: 0.055, type: 'square', when: now + 0.45 });
    return true;
  }

  setChase(active) {
    if (!this._ready()) return false;
    if (!active) {
      if (!this.chase) return true;
      const chase = this.chase;
      this.chase = null;
      const now = this.context.currentTime;
      chase.gain.gain.cancelScheduledValues(now);
      chase.gain.gain.setValueAtTime(Math.max(0.0001, chase.gain.gain.value), now);
      chase.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
      this._cleanupAfter(chase, 580);
      return true;
    }
    if (this.chase) return true;

    const context = this.context;
    const now = context.currentTime;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.14, now + 0.32);
    gain.connect(this.musicBus);

    const bass = context.createOscillator();
    const bassGain = context.createGain();
    bass.type = 'sawtooth';
    bass.frequency.value = 43;
    bassGain.gain.value = 0.26;
    bass.connect(bassGain);
    bassGain.connect(gain);

    const dissonance = context.createOscillator();
    const dissonanceGain = context.createGain();
    dissonance.type = 'triangle';
    dissonance.frequency.value = 67;
    dissonance.detune.value = 19;
    dissonanceGain.gain.value = 0.13;
    dissonance.connect(dissonanceGain);
    dissonanceGain.connect(gain);

    const pulse = context.createOscillator();
    const pulseGain = context.createGain();
    pulse.type = 'square';
    pulse.frequency.value = 2.35;
    pulseGain.gain.value = 0.055;
    pulse.connect(pulseGain);
    pulseGain.connect(gain.gain);

    bass.start(now);
    dissonance.start(now);
    pulse.start(now);
    this.chase = {
      gain,
      nodes: [bass, dissonance, pulse],
      auxiliaries: [bassGain, dissonanceGain, pulseGain],
    };
    return true;
  }

  playHeartbeat(intensity = 0.5) {
    if (!this._ready()) return false;
    const amount = clamp01(intensity);
    const now = this.context.currentTime;
    const minimumGap = 0.22 + (1 - amount) * 0.38;
    if (now - this._lastHeartbeatAt < minimumGap) return false;
    this._lastHeartbeatAt = now;
    const gain = 0.055 + amount * 0.105;
    this._tone({ frequency: 68 + amount * 10, endFrequency: 42, duration: 0.16, gain, when: now });
    this._tone({ frequency: 62 + amount * 8, endFrequency: 38, duration: 0.14, gain: gain * 0.72, when: now + 0.19 });
    this._noise({ duration: 0.11, gain: gain * 0.28, frequency: 185, when: now });
    return true;
  }

  playCapture() {
    if (!this._ready()) return false;
    this.setChase(false);
    const now = this.context.currentTime;
    this._noise({ duration: 0.85, gain: 0.38, frequency: 4200, q: 1.4, when: now });
    this._noise({ duration: 1.15, gain: 0.26, frequency: 320, filterType: 'highpass', when: now + 0.03 });
    this._tone({ frequency: 740, endFrequency: 38, duration: 1.05, gain: 0.2, type: 'sawtooth', when: now });
    this._tone({ frequency: 52, endFrequency: 25, duration: 1.2, gain: 0.24, type: 'square', when: now + 0.06 });
    return true;
  }

  playVictory() {
    if (!this._ready()) return false;
    this.setChase(false);
    const now = this.context.currentTime;
    const notes = [196, 246.94, 293.66, 392];
    notes.forEach((frequency, index) => {
      this._tone({
        frequency,
        endFrequency: frequency * 1.006,
        duration: 1.4 - index * 0.08,
        gain: 0.055,
        type: index === 0 ? 'sine' : 'triangle',
        when: now + index * 0.16,
        bus: this.musicBus,
        attack: 0.12,
        release: 0.9,
      });
    });
    return true;
  }

  async suspend() {
    if (!this.context || this.context.state !== 'running') return false;
    try {
      await this.context.suspend();
      return true;
    } catch (error) {
      console.warn('Não foi possível suspender o áudio.', error);
      return false;
    }
  }

  async resume() {
    if (!this.context) return this.initialize();
    if (this.context.state === 'closed') return false;
    if (this.context.state === 'running') return true;
    try {
      await this.context.resume();
      return this.context.state === 'running';
    } catch (error) {
      console.warn('O navegador bloqueou a retomada do áudio.', error);
      return false;
    }
  }

  async dispose() {
    if (this.disposed) return;
    const activeGroups = [this.ambient, this.chase].filter(Boolean);
    this.ambient = null;
    this.chase = null;
    this.disposed = true;
    clearTimeout(this._ambientTimer);
    for (const timer of this._cleanupTimers) clearTimeout(timer);
    this._cleanupTimers.clear();
    this._noiseBuffers.clear();
    for (const group of activeGroups) {
      for (const node of group.nodes ?? []) {
        try { node.stop(); } catch { /* Node already stopped. */ }
        node.disconnect?.();
      }
      for (const node of group.auxiliaries ?? []) node.disconnect?.();
      group.gain?.disconnect?.();
    }
    this.masterBus?.disconnect();
    this.sfxBus?.disconnect();
    this.musicBus?.disconnect();
    this.compressor?.disconnect();
    if (this.context && this.context.state !== 'closed') {
      try { await this.context.close(); } catch { /* Context may already be closing. */ }
    }
    this.context = null;
    this.initialized = false;
  }
}

export default AudioManager;
