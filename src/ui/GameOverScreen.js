import { BaseUI, formatDuration } from './BaseUI.js';

export class GameOverScreen extends BaseUI {
  constructor(options = {}) {
    super('game-over-screen', options);
    this.retryButton = this.find('game-over-retry-btn');
    this.menuButton = this.find('game-over-menu-btn');
    this.message = this.element?.querySelector('p') ?? null;
    this.defaultMessage = this.message?.textContent ?? 'O silêncio chegou tarde demais.';
    this.element?.setAttribute('role', 'dialog');
    this.element?.setAttribute('aria-modal', 'true');
    this.element?.setAttribute('aria-label', 'Fim de jogo');

    this.listen(this.retryButton, 'click', () => this.emit('retry'));
    this.listen(this.menuButton, 'click', () => this.emit('menu'));
  }

  show(details = {}) {
    const data = typeof details === 'string' ? { message: details } : details;
    if (this.message) {
      const fragments = [data.message ?? this.defaultMessage];
      if (Number.isFinite(data.time)) fragments.push(`Você resistiu por ${formatDuration(data.time)}.`);
      this.message.textContent = fragments.join(' ');
    }
    this.element?.style.setProperty('--capture-strength', String(data.intensity ?? 1));
    super.show();
  }

  hide(options) {
    super.hide(options);
    if (this.message) this.message.textContent = this.defaultMessage;
  }
}

export default GameOverScreen;
