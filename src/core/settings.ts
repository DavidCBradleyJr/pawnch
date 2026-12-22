import { Emitter } from './emitter';

export interface HandCalibration {
  /** Board corners in mirrored camera space: far-left, far-right, near-right, near-left. */
  corners: [number, number][];
  /** Pinch ratio with fingers together, and with fingers relaxed. */
  closed: number;
  open: number;
}

export interface Settings {
  fights: 'full' | 'fast' | 'off';
  confirmMoves: boolean;
  grabStyle: 'hold' | 'toggle' | 'hover';
  handOpacity: number;
  showCamera: boolean;
  view: 'arena' | 'top';
  colorblind: boolean;
  quality: 'auto' | 'low' | 'medium' | 'high';
  sfxVolume: number;
  sfxMuted: boolean;
  ambienceVolume: number;
  ambienceMuted: boolean;
  calibration: HandCalibration | null;
  debug: boolean;
}

const DEFAULTS: Settings = {
  fights: 'full', confirmMoves: false, grabStyle: 'hold', handOpacity: 0.35, showCamera: true,
  view: 'arena', colorblind: false, quality: 'auto',
  sfxVolume: 0.8, sfxMuted: false, ambienceVolume: 0.35, ambienceMuted: false, calibration: null, debug: false,
};
const KEY = 'pawnch.settings.v1';

export class SettingsStore extends Emitter<{ change: keyof Settings }> {
  readonly values: Settings;

  constructor() {
    super();
    let saved: Partial<Settings> = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>; } catch { /* start fresh */ }
    this.values = { ...DEFAULTS, ...saved };
  }

  set<K extends keyof Settings>(key: K, value: Settings[K]): void {
    if (this.values[key] === value) return;
    this.values[key] = value;
    try { localStorage.setItem(KEY, JSON.stringify(this.values)); } catch { /* private mode: keep in memory */ }
    this.emit('change', key);
  }
}

export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** The fight mode after the system reduced-motion preference is applied. */
export const effectiveFights = (s: Settings): Settings['fights'] => (prefersReducedMotion() ? 'off' : s.fights);
