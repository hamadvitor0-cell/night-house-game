import { BaseUI } from './BaseUI.js';

const VALID_DIFFICULTIES = new Set(['easy', 'normal', 'hard']);

export class MainMenu extends BaseUI {
  constructor(options = {}) {
    super('main-menu', options);
    this.newGameButton = this.find('new-game-btn');
    this.continueButton = this.find('continue-btn');
    this.settingsButton = this.find('settings-btn');
    this.creditsButton = this.find('credits-btn');
    this.creditsScreen = this.find('credits-screen');
    this.creditsBackButton = this.find('credits-back-btn');
    this.difficultyButtons = [...(this.element?.querySelectorAll('[data-difficulty]') ?? [])];
    this.difficulty = options.difficulty ?? this.difficultyButtons.find((button) => button.classList.contains('selected'))?.dataset.difficulty ?? 'normal';

    this.listen(this.newGameButton, 'click', () => this.emit('newgame', { difficulty: this.difficulty }));
    this.listen(this.continueButton, 'click', () => this.emit('continue', { difficulty: this.difficulty }));
    this.listen(this.settingsButton, 'click', () => this.emit('settings'));
    this.listen(this.creditsButton, 'click', () => {
      this.emit('credits');
      this.showCredits();
    });
    this.listen(this.creditsBackButton, 'click', () => {
      this.hideCredits();
      this.emit('creditsback');
    });
    this.listen(this.creditsScreen, 'keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.hideCredits();
        this.emit('creditsback');
      } else if (event.key === 'Tab') {
        event.preventDefault();
        this.creditsBackButton?.focus();
      }
    });

    for (const button of this.difficultyButtons) {
      this.listen(button, 'click', () => this.setDifficulty(button.dataset.difficulty, true));
      this.listen(button, 'keydown', (event) => this._navigateDifficulty(event, button));
    }

    this.setDifficulty(this.difficulty);
    if ('hasSave' in options) this.setContinueEnabled(options.hasSave);
  }

  setContinueEnabled(enabled) {
    if (!this.continueButton) return;
    this.continueButton.disabled = !enabled;
    this.continueButton.setAttribute('aria-disabled', String(!enabled));
    this.continueButton.title = enabled ? 'Retomar a última gravação' : 'Nenhuma gravação encontrada';
  }

  setContinue(enabled) {
    this.setContinueEnabled(enabled);
  }

  setDifficulty(difficulty = 'normal', announce = false) {
    const next = VALID_DIFFICULTIES.has(difficulty) ? difficulty : 'normal';
    this.difficulty = next;
    for (const button of this.difficultyButtons) {
      const selected = button.dataset.difficulty === next;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    if (announce) this.emit('difficultychange', { difficulty: next });
  }

  getDifficulty() {
    return this.difficulty;
  }

  _navigateDifficulty(event, current) {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const index = this.difficultyButtons.indexOf(current);
    const direction = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
    const target = this.difficultyButtons[(index + direction + this.difficultyButtons.length) % this.difficultyButtons.length];
    this.setDifficulty(target.dataset.difficulty, true);
    target.focus();
  }

  showCredits() {
    if (!this.creditsScreen) return;
    this.hide();
    this.creditsScreen.classList.remove('is-hidden');
    this.creditsScreen.classList.add('is-active');
    this.creditsScreen.setAttribute('aria-hidden', 'false');
    if ('inert' in this.creditsScreen) this.creditsScreen.inert = false;
    requestAnimationFrame(() => this.creditsBackButton?.focus());
  }

  hideCredits({ showMenu = true } = {}) {
    if (this.creditsScreen) {
      this.creditsScreen.classList.add('is-hidden');
      this.creditsScreen.classList.remove('is-active');
      this.creditsScreen.setAttribute('aria-hidden', 'true');
      if ('inert' in this.creditsScreen) this.creditsScreen.inert = true;
    }
    if (showMenu) this.show();
  }

  show(options) {
    if (this.creditsScreen && !this.creditsScreen.classList.contains('is-hidden')) {
      this.creditsScreen.classList.add('is-hidden');
      this.creditsScreen.classList.remove('is-active');
      this.creditsScreen.setAttribute('aria-hidden', 'true');
      if ('inert' in this.creditsScreen) this.creditsScreen.inert = true;
    }
    super.show(options);
  }
}

export default MainMenu;
