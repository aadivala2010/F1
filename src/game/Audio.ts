import { clamp } from '../core/math';

/**
 * Synthesised engine note and tyre scrub. No samples, so nothing to download.
 * The context starts suspended until the first user gesture, as browsers require.
 */
export class EngineAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private oscs: OscillatorNode[] = [];
  private oscGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private scrub: AudioBufferSourceNode | null = null;
  private scrubGain: GainNode | null = null;
  enabled = true;

  start(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0.0;
    this.master.connect(ctx.destination);

    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 2400;
    this.filter.Q.value = 1.1;
    this.filter.connect(this.master);

    this.oscGain = ctx.createGain();
    this.oscGain.gain.value = 0.16;
    this.oscGain.connect(this.filter);

    // Three detuned saws an octave apart give the note some body without
    // sounding like a single square-wave bleep.
    for (const [type, detune, ratio] of [['sawtooth', -6, 1], ['sawtooth', 7, 2], ['square', 0, 0.5]] as [OscillatorType, number, number][]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.detune.value = detune;
      const g = ctx.createGain();
      g.gain.value = ratio === 1 ? 0.5 : ratio === 2 ? 0.22 : 0.3;
      o.connect(g); g.connect(this.oscGain);
      o.start();
      this.oscs.push(o);
      (o as OscillatorNode & { ratio?: number }).ratio = ratio;
    }

    // Tyre scrub: a short loop of filtered noise.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = last * 0.86 + w * 0.14;
      data[i] = last * 2.2;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    this.scrubGain = ctx.createGain();
    this.scrubGain.gain.value = 0;
    src.connect(this.scrubGain);
    this.scrubGain.connect(this.master);
    src.start();
    this.scrub = src;
  }

  update(rpm: number, throttle: number, slip: number, speed: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.oscGain || !this.filter || !this.scrubGain) return;
    const now = ctx.currentTime;
    const target = this.enabled ? 0.5 : 0;
    this.master.gain.setTargetAtTime(target, now, 0.08);

    // Engine order: a V6 fires three times per revolution.
    const base = clamp((rpm / 60) * 1.5, 45, 460);
    for (const o of this.oscs) {
      const r = (o as OscillatorNode & { ratio?: number }).ratio ?? 1;
      o.frequency.setTargetAtTime(base * r, now, 0.02);
    }
    const load = 0.35 + throttle * 0.65;
    this.oscGain.gain.setTargetAtTime(0.05 + 0.16 * load, now, 0.05);
    this.filter.frequency.setTargetAtTime(700 + clamp(rpm, 0, 14000) * 0.22 + throttle * 900, now, 0.05);

    const scrubLevel = clamp((slip - 1.05) * 0.5, 0, 1) * clamp(speed / 14, 0, 1);
    this.scrubGain.gain.setTargetAtTime(scrubLevel * 0.13, now, 0.06);
  }

  impact(severity: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.enabled) return;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(150, now);
    o.frequency.exponentialRampToValueAtTime(48, now + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.32, severity * 0.014), now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.24);
    o.connect(g); g.connect(this.master);
    o.start(now);
    o.stop(now + 0.26);
  }

  setEnabled(v: boolean): void { this.enabled = v; }

  dispose(): void {
    this.oscs.forEach((o) => { try { o.stop(); } catch { /* already stopped */ } });
    this.scrub?.stop();
    void this.ctx?.close();
    this.ctx = null;
  }
}
