import { TrackModel } from '../track/TrackModel';
import { formatTime, clamp } from '../core/math';
import type { LapTimer } from '../game/Timing';
import type { Vehicle } from '../physics/Vehicle';
import type { Settings } from '../game/Settings';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html !== undefined) n.innerHTML = html;
  return n;
};

const TRACE_SAMPLES = 150;

export class HUD {
  readonly root = el('div', 'hud');

  private current = el('div', 'current', '0:00.000');
  private delta = el('div', 'delta', '');
  private best = el('b', undefined, '--:--.---');
  private last = el('b', undefined, '--:--.---');
  private invalid = el('div', 'invalid', '');
  private sectorRows: HTMLElement[] = [];
  private speed = el('div', 'speed', '0');
  private gear = el('div', 'gear', '1');
  private rev = el('div', 'fill');
  private revbar = el('div', 'revbar');
  private thr = el('i');
  private brk = el('i');
  private traceCanvas = el('canvas', 'trace');
  private pips: Record<string, HTMLElement> = {};
  private mapCanvas = el('canvas');
  private cornerName = el('div', 'cornername');
  private toast = el('div', 'toast');
  private toastUntil = 0;

  private traceHistory: { t: number; b: number }[] = [];
  private mapPath: { x: number; y: number }[] = [];
  private mapSize = 132;
  private lastCornerText = '';

  constructor(private track: TrackModel) {
    // --- timing ---------------------------------------------------------
    const timing = el('div', 'timing');
    const row = el('div', 'row');
    row.append(spanWith('BEST ', this.best), spanWith('LAST ', this.last));
    timing.append(this.current, this.delta, row, this.invalid);

    // --- sectors ---------------------------------------------------------
    const sectors = el('div', 'sectors');
    for (let i = 0; i < track.data.sectors.length + 1; i++) {
      const s = el('div', 'sector');
      const label = el('span', 'label', `S${i + 1}`);
      const value = el('span', 'value', '--.---');
      s.append(label, value);
      sectors.append(s);
      this.sectorRows.push(s);
    }

    // --- telemetry --------------------------------------------------------
    const tele = el('div', 'telemetry');
    const speedbox = el('div', 'speedbox');
    const spWrap = el('div');
    spWrap.append(this.speed, el('div', 'unit', 'KM/H'));
    speedbox.append(spWrap, this.gear);
    this.revbar.append(this.rev);

    const inputs = el('div', 'inputs');
    const tBar = el('div', 'bar t'); tBar.append(this.thr);
    const bBar = el('div', 'bar b'); bBar.append(this.brk);
    this.traceCanvas.width = 300; this.traceCanvas.height = 84;
    this.traceCanvas.style.width = '150px'; this.traceCanvas.style.height = '42px';
    inputs.append(this.traceCanvas, bBar, tBar);

    const pips = el('div', 'assistpips');
    for (const k of ['TC', 'ABS', 'AUTO']) {
      const p = el('span', undefined, k);
      this.pips[k] = p;
      pips.append(p);
    }
    tele.append(pips, this.revbar, inputs, speedbox);

    // --- minimap ----------------------------------------------------------
    const map = el('div', 'minimap');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.mapCanvas.width = this.mapSize * dpr;
    this.mapCanvas.height = this.mapSize * dpr;
    this.mapCanvas.style.width = `${this.mapSize}px`;
    this.mapCanvas.style.height = `${this.mapSize}px`;
    map.append(this.mapCanvas, el('div', 'name', track.data.name.toUpperCase()));

    this.root.append(timing, sectors, tele, map, this.cornerName, this.toast);
    this.buildMapPath();
  }

  private buildMapPath(): void {
    const n = this.track.n;
    const stride = Math.max(1, Math.round(n / 320));
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < n; i += stride) {
      minX = Math.min(minX, this.track.x[i]); maxX = Math.max(maxX, this.track.x[i]);
      minZ = Math.min(minZ, this.track.z[i]); maxZ = Math.max(maxZ, this.track.z[i]);
    }
    const pad = 10;
    const scale = Math.min((this.mapSize - pad * 2) / (maxX - minX), (this.mapSize - pad * 2) / (maxZ - minZ));
    const ox = (this.mapSize - (maxX - minX) * scale) / 2;
    const oz = (this.mapSize - (maxZ - minZ) * scale) / 2;
    this.mapProject = (x: number, z: number) => ({
      x: ox + (x - minX) * scale,
      y: oz + (z - minZ) * scale,
    });
    for (let i = 0; i < n; i += stride) {
      this.mapPath.push(this.mapProject(this.track.x[i], this.track.z[i]));
    }
  }

  private mapProject: (x: number, z: number) => { x: number; y: number } = () => ({ x: 0, y: 0 });

  setVisible(v: boolean): void {
    this.root.classList.toggle('hidden', !v);
  }

  update(
    dt: number, car: Vehicle, timer: LapTimer, settings: Settings,
    inputs: { throttle: number; brake: number },
    ghostPos: { x: number; z: number } | null
  ): void {
    // --- timing -----------------------------------------------------------
    this.current.textContent = formatTime(timer.lapTime);
    this.best.textContent = isFinite(timer.bestLap) ? formatTime(timer.bestLap) : '--:--.---';
    this.last.textContent = isFinite(timer.lastLap) ? formatTime(timer.lastLap) : '--:--.---';
    if (isFinite(timer.delta)) {
      this.delta.textContent = (timer.delta >= 0 ? '+' : '') + (timer.delta / 1000).toFixed(3);
      this.delta.className = `delta ${timer.delta >= 0 ? 'up' : 'down'}`;
    } else {
      this.delta.textContent = '';
      this.delta.className = 'delta';
    }
    this.invalid.textContent = timer.invalid ? 'LAP INVALID' : '';

    for (let i = 0; i < this.sectorRows.length; i++) {
      const value = this.sectorRows[i].querySelector('.value') as HTMLElement;
      const t = timer.currentSectors[i];
      const row = this.sectorRows[i];
      row.className = 'sector';
      if (t !== undefined) {
        value.textContent = (t / 1000).toFixed(3);
        const best = timer.bestSectors[i];
        row.classList.add(best === undefined || t <= best ? 'purple' : t <= (timer.sessionBestSectors[i] ?? Infinity) ? 'green' : 'yellow');
      } else if (i === timer.sector) {
        value.textContent = ((timer.lapTime - (timer.currentSectors.slice(0, i).reduce((a, b) => a + (b ?? 0), 0))) / 1000).toFixed(1);
      } else {
        value.textContent = '--.---';
      }
    }

    // --- telemetry ----------------------------------------------------------
    this.speed.textContent = String(Math.round(car.speedKph));
    this.gear.textContent = String(car.gear);
    const revPct = clamp((car.rpm - 3000) / (car.cfg.limiterRpm - 3000), 0, 1) * 100;
    this.rev.style.width = `${revPct}%`;
    this.revbar.classList.toggle('limiter', car.rpm > car.cfg.limiterRpm - 250);
    this.thr.style.height = `${inputs.throttle * 100}%`;
    this.brk.style.height = `${inputs.brake * 100}%`;

    this.pips.TC.classList.toggle('on', settings.tc !== 'off' && car.tcActive > 0.05);
    this.pips.ABS.classList.toggle('on', settings.abs && car.absActive > 0.05);
    this.pips.AUTO.classList.toggle('on', settings.autoGearbox);

    this.traceHistory.push({ t: inputs.throttle, b: inputs.brake });
    if (this.traceHistory.length > TRACE_SAMPLES) this.traceHistory.shift();
    this.drawTrace();
    this.drawMap(car, ghostPos);

    // --- corner name --------------------------------------------------------
    const name = this.track.cornerNameAt(car.distance);
    if (name !== this.lastCornerText) {
      this.lastCornerText = name ?? '';
      this.cornerName.textContent = name ?? '';
    }
    this.cornerName.classList.toggle('show', !!name && car.speedKph > 20);

    // --- toast ---------------------------------------------------------------
    this.toastUntil -= dt;
    if (this.toastUntil <= 0) this.toast.classList.remove('show');
  }

  showToast(text: string, kind: 'purple' | 'green' | 'yellow', seconds = 2.2): void {
    this.toast.textContent = text;
    this.toast.className = `toast show ${kind}`;
    this.toastUntil = seconds;
  }

  private drawTrace(): void {
    const c = this.traceCanvas.getContext('2d');
    if (!c) return;
    const w = this.traceCanvas.width, h = this.traceCanvas.height;
    c.clearRect(0, 0, w, h);
    const n = this.traceHistory.length;
    if (n < 2) return;
    const dx = w / (TRACE_SAMPLES - 1);
    for (const [key, colour] of [['b', '#ff4d43'], ['t', '#35d06a']] as ['t' | 'b', string][]) {
      c.beginPath();
      for (let i = 0; i < n; i++) {
        const v = this.traceHistory[i][key];
        const x = i * dx, y = h - 3 - v * (h - 6);
        if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
      c.strokeStyle = colour;
      c.lineWidth = 2.4;
      c.stroke();
    }
  }

  private drawMap(car: Vehicle, ghostPos: { x: number; z: number } | null): void {
    const c = this.mapCanvas.getContext('2d');
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, this.mapSize, this.mapSize);

    c.beginPath();
    for (let i = 0; i < this.mapPath.length; i++) {
      const p = this.mapPath[i];
      if (i === 0) c.moveTo(p.x, p.y); else c.lineTo(p.x, p.y);
    }
    c.closePath();
    c.strokeStyle = 'rgba(230,236,244,0.36)';
    c.lineWidth = 2.4;
    c.lineJoin = 'round';
    c.stroke();

    // Start/finish tick.
    const s0 = this.mapProject(this.track.x[0], this.track.z[0]);
    c.fillStyle = '#e7ecf3';
    c.fillRect(s0.x - 2, s0.y - 2, 4, 4);

    if (ghostPos) {
      const g = this.mapProject(ghostPos.x, ghostPos.z);
      c.beginPath();
      c.arc(g.x, g.y, 3, 0, Math.PI * 2);
      c.fillStyle = 'rgba(160,180,210,0.75)';
      c.fill();
    }

    const p = this.mapProject(car.x, car.z);
    c.beginPath();
    c.arc(p.x, p.y, 4, 0, Math.PI * 2);
    c.fillStyle = '#ffb020';
    c.fill();
  }
}

function spanWith(label: string, value: HTMLElement): HTMLElement {
  const s = document.createElement('span');
  s.append(document.createTextNode(label), value);
  return s;
}
