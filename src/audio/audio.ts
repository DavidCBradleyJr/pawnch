import type { Settings } from '../core/settings';
import type { SoundCue } from '../anim/scene';

export type Sound = SoundCue | 'lift' | 'place' | 'return' | 'check' | 'mate' | 'draw' | 'start';
type Volumes = Pick<Settings, 'sfxVolume' | 'sfxMuted' | 'ambienceVolume' | 'ambienceMuted'>;

const vary = (x: number, by = 0.06) => x * (1 + (Math.random() * 2 - 1) * by);

/** All sound is synthesised here, so there are no files to load or license. Silent until the first tap or key. */
export class Audio {
  private ctx: AudioContext | null = null;
  private sfx!: GainNode;
  private air!: GainNode;
  private out!: DynamicsCompressorNode;
  private noise!: AudioBuffer;
  private last = new Map<Sound, number>();

  constructor(private volumes: () => Volumes) {
    const wake = () => { this.start(); if (this.ctx?.state === 'running') for (const e of ['pointerdown', 'keydown'] as const) removeEventListener(e, wake, true); };
    for (const e of ['pointerdown', 'keydown'] as const) addEventListener(e, wake, true);
    document.addEventListener('visibilitychange', () => { if (document.hidden) void this.ctx?.suspend(); else void this.ctx?.resume(); });
  }

  /** Everything the player hears, for recording into a clip. */
  tap(): { stream: MediaStream; stop: () => void } | null {
    if (!this.ctx) return null;
    const node = this.ctx.createMediaStreamDestination();
    this.out.connect(node);
    return { stream: node.stream, stop: () => this.out.disconnect(node) };
  }

  private start(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    if (typeof AudioContext === 'undefined') return;
    const c = (this.ctx = new AudioContext());
    this.out = c.createDynamicsCompressor(); this.out.connect(c.destination);
    this.sfx = c.createGain(); this.sfx.connect(this.out);
    this.air = c.createGain(); this.air.connect(this.out);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.ambience();
    this.apply();
  }

  apply(): void {
    if (!this.ctx) return;
    const v = this.volumes(), t = this.ctx.currentTime;
    this.sfx.gain.setTargetAtTime(v.sfxMuted ? 0 : v.sfxVolume ** 1.5, t, 0.03);
    this.air.gain.setTargetAtTime(v.ambienceMuted ? 0 : v.ambienceVolume ** 1.5 * 0.5, t, 0.2);
  }

  /** A low hall drone with a slow torch flutter on top. */
  private ambience(): void {
    const c = this.ctx!;
    for (const [f, g, detune] of [[55, 0.16, 0], [55, 0.16, 7], [82.4, 0.07, -4], [110, 0.03, 3]]) {
      const o = c.createOscillator(), a = c.createGain(), lfo = c.createOscillator(), depth = c.createGain();
      o.type = 'triangle'; o.frequency.value = f; o.detune.value = detune; a.gain.value = g;
      lfo.frequency.value = 0.05 + Math.random() * 0.08; depth.gain.value = g * 0.5; lfo.connect(depth).connect(a.gain);
      o.connect(a).connect(this.air); o.start(); lfo.start();
    }
    const n = c.createBufferSource(), low = c.createBiquadFilter(), a = c.createGain(), lfo = c.createOscillator(), depth = c.createGain();
    n.buffer = this.noise; n.loop = true; low.type = 'bandpass'; low.frequency.value = 420; low.Q.value = 0.6; a.gain.value = 0.05;
    lfo.type = 'triangle'; lfo.frequency.value = 0.31; depth.gain.value = 0.025; lfo.connect(depth).connect(a.gain);
    n.connect(low).connect(a).connect(this.air); n.start(); lfo.start();
  }

  private tone(freq: number, to: number, dur: number, gain: number, type: OscillatorType = 'sine', delay = 0): void {
    const c = this.ctx!, t = c.currentTime + delay, o = c.createOscillator(), a = c.createGain();
    o.type = type; o.frequency.setValueAtTime(vary(freq, 0.03), t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    a.gain.setValueAtTime(0.0001, t); a.gain.exponentialRampToValueAtTime(gain, t + 0.006); a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(a).connect(this.sfx); o.start(t); o.stop(t + dur + 0.02);
  }
  private hiss(from: number, to: number, dur: number, gain: number, q = 1, type: BiquadFilterType = 'bandpass', delay = 0, attack = 0.004): void {
    const c = this.ctx!, t = c.currentTime + delay, n = c.createBufferSource(), f = c.createBiquadFilter(), a = c.createGain();
    n.buffer = this.noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(vary(from), t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    a.gain.setValueAtTime(0.0001, t); a.gain.exponentialRampToValueAtTime(gain, t + attack); a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(f).connect(a).connect(this.sfx); n.start(t, Math.random()); n.stop(t + dur + 0.02);
  }
  private bell(freqs: number[], dur: number, gain: number, delay = 0): void { for (const f of freqs) for (const [m, g] of [[1, 1], [2.76, 0.35], [5.4, 0.14]]) this.tone(f * m, f * m * 0.995, dur / Math.sqrt(m), gain * g, 'sine', delay); }

  play(s: Sound, g = 1): void {
    const c = this.ctx;
    if (!c || c.state !== 'running' || this.volumes().sfxMuted) return;
    // A flurry of identical hits in one frame would only be loud, not rich.
    if (c.currentTime - (this.last.get(s) ?? -1) < 0.03) return;
    this.last.set(s, c.currentTime);
    switch (s) {
      case 'lift': this.tone(320, 560, 0.09, 0.16 * g, 'triangle'); this.hiss(2600, 4200, 0.06, 0.05 * g); break;
      case 'place': this.tone(190, 95, 0.13, 0.5 * g); this.hiss(1700, 700, 0.05, 0.3 * g, 0.8); break;
      case 'return': this.tone(360, 210, 0.16, 0.14 * g, 'triangle'); break;
      case 'check': this.bell([587, 880], 0.7, 0.13 * g); break;
      case 'mate': this.tone(65, 32, 1.3, 0.7 * g); for (const [i, f] of [220, 261.6, 329.6, 440].entries()) this.bell([f], 2.2, 0.12 * g, 0.12 + i * 0.13); break;
      case 'draw': this.bell([392, 493.9], 1.2, 0.1 * g); break;
      case 'start': this.bell([293.7, 440], 0.9, 0.1 * g); this.hiss(300, 900, 0.4, 0.06 * g, 0.7, 'bandpass', 0, 0.2); break;
      case 'swing': this.hiss(700, 3200, 0.17, 0.2 * g, 1.4, 'bandpass', 0, 0.07); break;
      case 'clash': this.bell([vary(1150, 0.12), vary(1720, 0.12)], 0.32, 0.12 * g); this.hiss(5200, 3000, 0.08, 0.26 * g, 0.7, 'highpass'); break;
      case 'hit': this.tone(140, 46, 0.22, 0.75 * g); this.hiss(1200, 260, 0.14, 0.5 * g, 0.6); this.bell([vary(760, 0.1)], 0.2, 0.07 * g); break;
      case 'slam': this.tone(92, 28, 0.5, 0.95 * g); this.hiss(500, 90, 0.4, 0.6 * g, 0.5, 'lowpass'); break;
      case 'magic': this.tone(240, 1100, 0.3, 0.12 * g, 'sawtooth'); this.tone(483, 1900, 0.34, 0.09 * g); this.hiss(1800, 6500, 0.3, 0.1 * g, 2.5, 'bandpass', 0, 0.12); break;
      case 'charge': this.tone(90, 330, 0.55, 0.2 * g, 'sawtooth'); this.hiss(300, 2200, 0.5, 0.13 * g, 1.2, 'bandpass', 0, 0.35); break;
      case 'step': this.tone(110, 60, 0.09, 0.4 * g); this.hiss(700, 240, 0.06, 0.2 * g, 0.7); break;
      case 'shatter': this.tone(120, 34, 0.45, 0.8 * g); this.hiss(4200, 900, 0.5, 0.5 * g, 0.5); for (let i = 0; i < 7; i++) this.tone(vary(2600, 0.5), vary(1700, 0.4), 0.12, 0.05 * g, 'triangle', 0.04 + Math.random() * 0.35); break;
      case 'special': this.tone(300, 2400, 0.18, 0.2 * g, 'sawtooth'); this.bell([988, 1319], 0.6, 0.12 * g); break;
      case 'fall': this.tone(120, 40, 0.35, 0.7 * g); this.bell([410], 0.5, 0.08 * g, 0.05); this.hiss(900, 200, 0.3, 0.35 * g, 0.6); break;
    }
  }
}
