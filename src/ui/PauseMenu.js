import { BaseUI } from './BaseUI.js';

export class PauseMenu extends BaseUI {
  constructor(options = {}) {
    super('pause-menu', options);
    this.resumeButton = this.find('resume-btn');
    this.settingsButton = this.find('pause-settings-btn');
    this.restartButton = this.find('restart-btn');
    this.quitButton = this.find('quit-btn');
    this.element?.setAttribute('role', 'dialog');
    this.element?.setAttribute('aria-modal', 'true');
    this.element?.setAttribute('aria-label', 'Jogo pausado');

    this.listen(this.resumeButton, 'click', () => this.emit('resume'));
    this.listen(this.settingsButton, 'click', () => this.emit('settings', { source: 'pause' }));
    this.listen(this.restartButton, 'click', () => this.emit('restart'));
    this.listen(this.quitButton, 'click', () => this.emit('quit'));
    this.listen(this.element, 'keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      this.emit('resume');
    });
  }

  show(options = {}) {
    super.show(options);
    this.element?.classList.add('pause-entering');
    requestAnimationFrame(() => this.element?.classList.remove('pause-entering'));
  }
}

export default PauseMenu;
