import { TRACK_INDEX, type TrackSummary } from '../track/loader';
import { LIVERIES } from '../render/palette';
import { formatTime } from '../core/math';
import { loadRecord, clearRecord } from '../game/Records';
import type { Settings } from '../game/Settings';
import type { TcLevel } from '../physics/Vehicle';
import type { CameraMode } from '../game/Cameras';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html !== undefined) n.innerHTML = html;
  return n;
};

/** Draws a circuit outline into a small canvas for the track cards. */
function outlineCanvas(t: TrackSummary, w = 124, h = 54): HTMLCanvasElement {
  const c = el('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = w * dpr; c.height = h * dpr;
  c.style.width = `${w}px`; c.style.height = `${h}px`;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const pts = t.outline;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    minX = Math.min(minX, pts[i]); maxX = Math.max(maxX, pts[i]);
    minZ = Math.min(minZ, pts[i + 1]); maxZ = Math.max(maxZ, pts[i + 1]);
  }
  const pad = 6;
  const sc = Math.min((w - pad * 2) / (maxX - minX || 1), (h - pad * 2) / (maxZ - minZ || 1));
  const ox = (w - (maxX - minX) * sc) / 2, oz = (h - (maxZ - minZ) * sc) / 2;
  ctx.beginPath();
  for (let i = 0; i < pts.length; i += 2) {
    const x = ox + (pts[i] - minX) * sc, y = oz + (pts[i + 1] - minZ) * sc;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.strokeStyle = 'rgba(231,236,243,0.55)';
  ctx.lineWidth = 1.6;
  ctx.lineJoin = 'round';
  ctx.stroke();
  return c;
}

function segmented<T extends string | number | boolean>(
  options: { label: string; value: T }[], current: T, onPick: (v: T) => void
): HTMLElement {
  const wrap = el('div', 'seg');
  const buttons: HTMLButtonElement[] = [];
  options.forEach((o) => {
    const b = el('button', undefined, o.label);
    b.onclick = () => {
      onPick(o.value);
      buttons.forEach((x, i) => x.classList.toggle('on', options[i].value === o.value));
    };
    b.classList.toggle('on', o.value === current);
    buttons.push(b);
    wrap.append(b);
  });
  return wrap;
}

function settingRow(label: string, hint: string, control: HTMLElement): HTMLElement {
  const row = el('div', 'row');
  const left = el('div');
  left.append(el('div', 'lbl', label), el('div', 'hint', hint));
  row.append(left, control);
  return row;
}

export interface MenuCallbacks {
  onStart(trackId: string): void;
  onResume(): void;
  onRestart(): void;
  onQuitToMenu(): void;
  onSettingsChange(): void;
  onClearRecord(trackId: string): void;
}

export class Menu {
  readonly root = el('div', 'overlay hidden');
  private card = el('div', 'card');
  private selected: string;
  visible = false;

  constructor(private settings: Settings, private cb: MenuCallbacks) {
    this.selected = TRACK_INDEX[0].id;
    this.root.append(this.card);
  }

  get selectedTrack(): string { return this.selected; }

  private buildSettings(): HTMLElement {
    const wrap = el('div');
    wrap.append(el('h2', undefined, 'Assists'));
    wrap.append(settingRow('Traction control', 'Full keeps corner exit clean at full throttle', segmented<TcLevel>(
      [{ label: 'Full', value: 'full' }, { label: 'Medium', value: 'medium' }, { label: 'Off', value: 'off' }],
      this.settings.tc, (v) => { this.settings.tc = v; this.cb.onSettingsChange(); }
    )));
    wrap.append(settingRow('ABS', 'Stops the fronts locking under heavy braking', segmented<boolean>(
      [{ label: 'On', value: true }, { label: 'Off', value: false }],
      this.settings.abs, (v) => { this.settings.abs = v; this.cb.onSettingsChange(); }
    )));
    wrap.append(settingRow('Gearbox', 'Manual uses Shift and Ctrl, or the pad bumpers', segmented<boolean>(
      [{ label: 'Auto', value: true }, { label: 'Manual', value: false }],
      this.settings.autoGearbox, (v) => { this.settings.autoGearbox = v; this.cb.onSettingsChange(); }
    )));

    const biasWrap = el('div');
    const bias = el('input');
    bias.type = 'range'; bias.min = '45'; bias.max = '72'; bias.step = '1';
    bias.value = String(Math.round(this.settings.brakeBias * 100));
    const biasLabel = el('span', 'hint', `${Math.round(this.settings.brakeBias * 100)}% front`);
    biasLabel.style.marginLeft = '8px';
    bias.oninput = () => {
      this.settings.brakeBias = Number(bias.value) / 100;
      biasLabel.textContent = `${bias.value}% front`;
      this.cb.onSettingsChange();
    };
    biasWrap.append(bias, biasLabel);
    wrap.append(settingRow('Brake bias', 'More front resists locking the rears on entry', biasWrap));

    wrap.append(el('h2', undefined, 'Racing line'));
    wrap.append(settingRow('Show line', 'Green throttle, yellow lift, red brake, blue apex', segmented<boolean>(
      [{ label: 'On', value: true }, { label: 'Off', value: false }],
      this.settings.showLine, (v) => { this.settings.showLine = v; this.cb.onSettingsChange(); }
    )));
    const op = el('input');
    op.type = 'range'; op.min = '10'; op.max = '100'; op.step = '5';
    op.value = String(Math.round(this.settings.lineOpacity * 100));
    op.oninput = () => { this.settings.lineOpacity = Number(op.value) / 100; this.cb.onSettingsChange(); };
    wrap.append(settingRow('Line brightness', 'How strongly the line reads on the surface', op));

    wrap.append(el('h2', undefined, 'Display'));
    wrap.append(settingRow('Camera', 'C cycles while driving', segmented<CameraMode>(
      [{ label: 'Chase', value: 'chase' }, { label: 'Cockpit', value: 'cockpit' }, { label: 'Trackside', value: 'tv' }],
      this.settings.camera, (v) => { this.settings.camera = v; this.cb.onSettingsChange(); }
    )));
    wrap.append(settingRow('Ghost car', 'Race the translucent replay of your best lap', segmented<boolean>(
      [{ label: 'On', value: true }, { label: 'Off', value: false }],
      this.settings.ghost, (v) => { this.settings.ghost = v; this.cb.onSettingsChange(); }
    )));
    wrap.append(settingRow('Shadows', 'Turn off if the frame rate struggles', segmented<boolean>(
      [{ label: 'On', value: true }, { label: 'Off', value: false }],
      this.settings.shadows, (v) => { this.settings.shadows = v; this.cb.onSettingsChange(); }
    )));
    wrap.append(settingRow('Sound', 'Synthesised engine note and tyre scrub', segmented<boolean>(
      [{ label: 'On', value: true }, { label: 'Off', value: false }],
      this.settings.sound, (v) => { this.settings.sound = v; this.cb.onSettingsChange(); }
    )));

    wrap.append(el('h2', undefined, 'Livery'));
    const liv = el('div', 'liveries');
    const swatches: HTMLButtonElement[] = [];
    LIVERIES.forEach((l, i) => {
      const b = el('button', 'livery');
      b.style.background = `#${l.primary.toString(16).padStart(6, '0')}`;
      b.title = l.name;
      b.classList.toggle('on', i === this.settings.livery);
      b.onclick = () => {
        this.settings.livery = i;
        swatches.forEach((s, k) => s.classList.toggle('on', k === i));
        this.cb.onSettingsChange();
      };
      swatches.push(b);
      liv.append(b);
    });
    wrap.append(liv);
    return wrap;
  }

  private buildControls(): HTMLElement {
    const wrap = el('div');
    wrap.append(el('h2', undefined, 'Controls'));
    const keys = el('div', 'keys');
    const rows: [string, string][] = [
      ['Steer', 'A D / ← →  ·  left stick'],
      ['Throttle', 'W / ↑  ·  right trigger'],
      ['Brake', 'S / ↓  ·  left trigger'],
      ['Handbrake', 'Space  ·  A'],
      ['Shift up / down', 'Shift / Ctrl  ·  RB / LB'],
      ['Restart lap', 'R  ·  X'],
      ['Camera', 'C  ·  Back'],
      ['Racing line', 'L  ·  Y'],
      ['Hide HUD', 'H'],
      ['Pause', 'Esc  ·  Start'],
    ];
    for (const [k, v] of rows) {
      const d = el('div');
      d.append(el('span', undefined, k), el('kbd', undefined, v));
      keys.append(d);
    }
    wrap.append(keys);
    return wrap;
  }

  showMain(): void {
    this.card.innerHTML = '';
    this.card.append(el('h1', undefined, 'Apex <em>Lap</em>'));
    this.card.append(el('p', 'sub', 'One car, one track, one goal: the fastest lap you can set.'));

    this.card.append(el('h2', undefined, 'Circuit'));
    const grid = el('div', 'tracks');
    const cards: HTMLButtonElement[] = [];
    TRACK_INDEX.forEach((t) => {
      const b = el('button', 'trackcard');
      const rec = loadRecord(t.id);
      b.append(el('div', 'tname', t.name));
      b.append(outlineCanvas(t));
      b.append(el('div', 'tmeta', `${(t.length / 1000).toFixed(3)} km · ${t.corners} corners`));
      b.append(el('div', 'tbest', rec ? `Best ${formatTime(rec.time)}` : `Target ${formatTime(t.targetLap * 1000)}`));
      b.classList.toggle('active', t.id === this.selected);
      b.onclick = () => {
        this.selected = t.id;
        cards.forEach((c, i) => c.classList.toggle('active', TRACK_INDEX[i].id === this.selected));
      };
      b.ondblclick = () => this.cb.onStart(this.selected);
      cards.push(b);
      grid.append(b);
    });
    this.card.append(grid);

    const details = el('details');
    details.append(el('summary', undefined, 'Settings and controls'));
    (details.querySelector('summary') as HTMLElement).style.cssText =
      'cursor:pointer;color:var(--dim);font-size:12px;letter-spacing:1.4px;text-transform:uppercase;margin-top:18px';
    details.append(this.buildSettings(), this.buildControls());
    this.card.append(details);

    const actions = el('div', 'actions');
    const drive = el('button', 'btn primary', 'Drive');
    drive.onclick = () => this.cb.onStart(this.selected);
    actions.append(drive);
    this.card.append(actions);
    this.open();
  }

  showPause(trackName: string, best: number): void {
    this.card.innerHTML = '';
    this.card.append(el('h1', undefined, 'Paused'));
    this.card.append(el('p', 'sub', `${trackName} · best ${isFinite(best) ? formatTime(best) : 'not set'}`));
    this.card.append(this.buildSettings());
    this.card.append(this.buildControls());

    const actions = el('div', 'actions');
    const resume = el('button', 'btn primary', 'Resume');
    resume.onclick = () => this.cb.onResume();
    const restart = el('button', 'btn', 'Restart lap');
    restart.onclick = () => { this.cb.onResume(); this.cb.onRestart(); };
    const quit = el('button', 'btn', 'Change circuit');
    quit.onclick = () => this.cb.onQuitToMenu();
    const wipe = el('button', 'btn danger', 'Clear best lap');
    wipe.onclick = () => {
      clearRecord(this.selected);
      this.cb.onClearRecord(this.selected);
      wipe.textContent = 'Cleared';
    };
    actions.append(resume, restart, quit, wipe);
    this.card.append(actions);
    this.open();
  }

  setSelected(id: string): void { this.selected = id; }

  open(): void { this.visible = true; this.root.classList.remove('hidden'); }
  close(): void { this.visible = false; this.root.classList.add('hidden'); }
}
