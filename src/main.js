import './styles.css';
import { Game } from './core/Game.js';

const canvas = document.querySelector('#game-canvas');
const loadingScreen = document.querySelector('#loading-screen');

async function boot() {
  if (!canvas) throw new Error('Canvas principal não encontrado.');
  const game = new Game(canvas);
  window.__NIGHT_HOUSE__ = game;
  await game.initialize();
}

boot().catch((error) => {
  console.error('Falha crítica ao iniciar Night House:', error);
  loadingScreen?.classList.remove('is-hidden');
  if (loadingScreen) {
    loadingScreen.innerHTML = `
      <div class="fatal-error" role="alert">
        <span class="kicker">SINAL INTERROMPIDO</span>
        <h1>Não foi possível iniciar o jogo</h1>
        <p>${String(error?.message || error)}</p>
        <button class="menu-button primary" onclick="location.reload()">Tentar novamente</button>
      </div>`;
  }
});
