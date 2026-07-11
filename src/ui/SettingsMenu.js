import { BaseUI } from './BaseUI.js';

const SETTING_NAMES = [
  'masterVolume',
  'sfxVolume',
  'musicVolume',
  'sensitivity',
  'vhsIntensity',
  'quality',
  'shadows',
  'headBob',
];

const OUTPUT_IDS = {
  masterVolume: 'master-volume-output',
  sfxVolume: 'sfx-volume-output',
  musicVolume: 'music-volume-output',
  sensitivity: 'sensitivity-output',
  vhsIntensity: 'vhs-output',
};

export class SettingsMenu extends BaseUI {
  constructor(options = {}) {
    super('settings-menu', options);
    this.form = this.find('settings-form');
    this.backButton = this.find('settings-back-btn');
    this.fullscreenButton = this.find('fullscreen-btn');
    this.element?.setAttribute('role', 'dialog');
    this.element?.setAttribute('aria-modal', 'true');
    this.element?.setAttribute('aria-label', 'Configurações do jogo');
    this.outputs = Object.fromEntries(
      Object.entries(OUTPUT_IDS).map(([name, id]) => [name, this.find(id)]),
    );

    this.listen(this.form, 'submit', (event) => {
      event.preventDefault();
      this.saveAndBack();
    });
    this.listen(this.backButton, 'click', () => this.saveAndBack());
    this.listen(this.fullscreenButton, 'click', () => this.toggleFullscreen());
    this.listen(this.form, 'input', (event) => {
      if (!event.target?.name) return;
      this._updateOutput(event.target.name);
      this.emit('preview', { settings: this.getValues(), changed: event.target.name });
    });
    this.listen(this.document, 'fullscreenchange', () => this._updateFullscreenButton());
    this.listen(this.element, 'keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      this.saveAndBack();
    });

    if (options.settings) this.load(options.settings);
    this._updateAllOutputs();
    this._updateFullscreenButton();
  }

  _control(name) {
    return this.form?.elements?.namedItem(name) ?? null;
  }

  load(settings = {}) {
    for (const name of SETTING_NAMES) {
      if (!(name in settings)) continue;
      const control = this._control(name);
      if (!control) continue;
      if (control.type === 'checkbox') control.checked = Boolean(settings[name]);
      else control.value = String(settings[name]);
    }
    this._updateAllOutputs();
  }

  fill(settings = {}) {
    this.load(settings);
  }

  getValues() {
    const value = (name, fallback = 0) => {
      const parsed = Number.parseFloat(this._control(name)?.value);
      return Number.isFinite(parsed) ? parsed : fallback;
    };
    return {
      masterVolume: value('masterVolume', 0.7),
      sfxVolume: value('sfxVolume', 0.8),
      musicVolume: value('musicVolume', 0.45),
      sensitivity: value('sensitivity', 0.0022),
      vhsIntensity: value('vhsIntensity', 0.65),
      quality: this._control('quality')?.value ?? 'medium',
      shadows: Boolean(this._control('shadows')?.checked),
      headBob: Boolean(this._control('headBob')?.checked),
    };
  }

  saveAndBack() {
    const settings = this.getValues();
    this.emit('save', { settings });
    this.emit('back', { settings });
  }

  _updateAllOutputs() {
    for (const name of Object.keys(this.outputs)) this._updateOutput(name);
  }

  _updateOutput(name) {
    const control = this._control(name);
    const output = this.outputs[name];
    if (!control || !output) return;
    const value = Number.parseFloat(control.value);
    if (!Number.isFinite(value)) return;
    if (name === 'sensitivity') {
      const min = Number.parseFloat(control.min) || 0.0008;
      const max = Number.parseFloat(control.max) || 0.004;
      output.value = String(Math.round(((value - min) / Math.max(0.0001, max - min)) * 100));
    } else {
      output.value = String(Math.round(value * 100));
    }
  }

  async toggleFullscreen() {
    if (!this.document) return;
    try {
      if (this.document.fullscreenElement) await this.document.exitFullscreen?.();
      else await this.document.documentElement?.requestFullscreen?.();
      this.emit('fullscreen', { active: Boolean(this.document.fullscreenElement) });
    } catch (error) {
      this.emit('fullscreenerror', { error });
    } finally {
      this._updateFullscreenButton();
    }
  }

  _updateFullscreenButton() {
    if (!this.fullscreenButton) return;
    const active = Boolean(this.document?.fullscreenElement);
    this.fullscreenButton.textContent = active ? 'Sair da tela cheia' : 'Tela cheia';
    this.fullscreenButton.setAttribute('aria-pressed', String(active));
  }

  show(settingsOrOptions = {}) {
    const isSettings = SETTING_NAMES.some((name) => name in settingsOrOptions);
    if (isSettings) this.load(settingsOrOptions);
    super.show(isSettings ? undefined : settingsOrOptions);
  }
}

export default SettingsMenu;
