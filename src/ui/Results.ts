import { formatTime } from '../core/math';
import type { CompletedLap } from '../game/Timing';

/**
 * The lap summary appears beside the action and fades on its own. Restarting
 * is the loop this game lives on, so nothing here ever blocks the driver.
 */
export class ResultsCard {
  readonly root = document.createElement('div');
  private timer = 0;

  constructor() {
    this.root.className = 'resultcard';
  }

  show(lap: CompletedLap, bestSectors: number[], seconds = 7): void {
    const rows = lap.sectors.map((t, i) => {
      const best = bestSectors[i];
      const cls = best === undefined || t <= best ? 'purple' : '';
      return `<tr><td>Sector ${i + 1}</td><td class="${cls}">${(t / 1000).toFixed(3)}</td></tr>`;
    }).join('');

    const tag = !lap.valid ? '<span class="tag invalid">Lap invalid — off track</span>'
      : lap.isBest ? '<span class="tag best">New personal best</span>'
      : '<span class="tag">Lap complete</span>';

    this.root.innerHTML = `
      ${tag}
      <div class="big">${formatTime(lap.time)}</div>
      <table>${rows}
        <tr><td>Top speed</td><td>${Math.round(lap.topSpeed)} km/h</td></tr>
      </table>
      <div class="foot">R restarts from the line</div>`;
    this.root.classList.add('show');
    this.timer = seconds;
  }

  update(dt: number): void {
    if (this.timer <= 0) return;
    this.timer -= dt;
    if (this.timer <= 0) this.root.classList.remove('show');
  }

  hide(): void {
    this.timer = 0;
    this.root.classList.remove('show');
  }
}
