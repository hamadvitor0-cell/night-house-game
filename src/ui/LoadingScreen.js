import { BaseUI } from './BaseUI.js';

export class LoadingScreen extends BaseUI {
  constructor(options = {}) {
    super('loading-screen', options);
    this.progressBar = this.find('loading-progress');
    this.label = this.element?.querySelector(':scope > span') ?? null;
    this.progress = 0;
    this.setProgress(0);
  }

  setProgress(value = 0) {
    const numeric = Number(value);
    this.progress = Math.min(1, Math.max(0, Number.isFinite(numeric) ? (numeric > 1 ? numeric / 100 : numeric) : 0));
    this.progressBar?.style.setProperty('--loading-progress', this.progress.toFixed(4));
    if (this.progressBar) this.progressBar.style.width = `${Math.round(this.progress * 100)}%`;
    this.element?.setAttribute('aria-label', `Carregando: ${Math.round(this.progress * 100)}%`);
  }

  setLabel(label = 'REBOBINANDO FITA') {
    if (this.label) this.label.textContent = label;
  }

  show(progress = this.progress) {
    if (typeof progress === 'object') {
      if ('label' in progress) this.setLabel(progress.label);
      this.setProgress(progress.progress ?? this.progress);
    } else {
      this.setProgress(progress);
    }
    super.show({ focus: false });
  }
}

export default LoadingScreen;
