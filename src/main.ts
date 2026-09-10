import './ui/styles.css';
import { Game } from './game/Game';

const canvas = document.getElementById('scene') as HTMLCanvasElement | null;
const ui = document.getElementById('ui');

if (!canvas || !ui) {
  throw new Error('Apex Lap: missing #scene or #ui in the document');
}

const game = new Game(canvas, ui);
game.boot();

// Vite HMR: tear the old game down so we do not leak a WebGL context.
if (import.meta.hot) {
  import.meta.hot.dispose(() => game.dispose());
}
