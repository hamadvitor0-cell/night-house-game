import { BaseUI, formatDuration } from './BaseUI.js';

const DIFFICULTY_LABELS = {
  easy: 'Fácil',
  normal: 'Normal',
  hard: 'Difícil',
};

export { formatDuration as formatTime };

export class VictoryScreen extends BaseUI {
  constructor(options = {}) {
    super('victory-screen', options);
    this.summary = this.find('victory-summary');
    this.bestTime = this.find('best-time');
    this.retryButton = this.find('victory-retry-btn');
    this.menuButton = this.find('victory-menu-btn');
    this.element?.setAttribute('role', 'dialog');
    this.element?.setAttribute('aria-modal', 'true');
    this.element?.setAttribute('aria-label', 'Vitória');

    this.listen(this.retryButton, 'click', () => this.emit('retry'));
    this.listen(this.menuButton, 'click', () => this.emit('menu'));
  }

  show(details = {}) {
    const data = typeof details === 'number' ? { time: details } : details;
    const time = formatDuration(data.time ?? data.seconds ?? 0);
    const found = Number(data.optionalFound ?? data.found ?? 0) || 0;
    const total = Number(data.optionalTotal ?? data.totalOptional ?? 3) || 0;
    const difficulty = DIFFICULTY_LABELS[data.difficulty] ?? data.difficultyLabel ?? '';
    const optionalText = total > 0
      ? `${found}/${total} arquivos opcionais recuperados`
      : `${found} arquivos opcionais recuperados`;
    if (this.summary) {
      const generatedSummary = [
        `TEMPO DE FUGA ${time}`,
        optionalText.toUpperCase(),
        difficulty ? `DIFICULDADE ${difficulty.toUpperCase()}` : '',
      ].filter(Boolean).join('  •  ');
      this.summary.textContent = data.summary ?? generatedSummary;
    }

    if (this.bestTime) {
      const record = data.bestTime ?? data.record;
      this.bestTime.textContent = Number.isFinite(record)
        ? `${data.isNewBest ? 'NOVO RECORDE' : 'MELHOR TEMPO'} — ${formatDuration(record)}`
        : '';
      this.bestTime.classList.toggle('is-new-record', Boolean(data.isNewBest));
    }
    super.show();
  }
}

export default VictoryScreen;
