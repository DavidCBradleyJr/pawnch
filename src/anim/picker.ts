import type { PieceSymbol } from '../core/game';

export const PARTS: Record<PieceSymbol, { entrance: string[]; exchange: string[]; finisher: string[] }> = {
  p: { entrance: ['march', 'leap', 'dash', 'drop'], exchange: ['jabs', 'bash', 'counter'], finisher: ['lunge', 'vault', 'rising'] },
  n: { entrance: ['gallop', 'leap', 'rear'], exchange: ['trample', 'joust', 'counter'], finisher: ['charge', 'crash', 'sweep'] },
  b: { entrance: ['blink', 'float', 'drop'], exchange: ['bolts', 'push', 'duel'], finisher: ['blast', 'meteor', 'implode'] },
  r: { entrance: ['stomp', 'drop', 'dash'], exchange: ['punches', 'quake', 'shove'], finisher: ['slam', 'clap', 'bodydrop'] },
  q: { entrance: ['pirouette', 'dash', 'leap', 'blink'], exchange: ['flurry', 'whirl', 'counter'], finisher: ['combo', 'cyclone', 'execute'] },
  k: { entrance: ['stride', 'march', 'drop'], exchange: ['heavy', 'lock', 'counter'], finisher: ['cleave', 'arc', 'judgment'] },
};
export const CAMERAS = ['side', 'shoulder', 'orbit', 'hero', 'crane'] as const;
export type CameraMove = (typeof CAMERAS)[number];

export interface FightPlan {
  attacker: PieceSymbol; victim: PieceSymbol;
  entrance: string; exchange: string; finisher: string; camera: CameraMove;
  /** Running time in seconds, before hit-stop. */
  entranceTime: number; exchangeTime: number; finisherTime: number; outro: number;
  long: boolean;
}

export const combination = (p: FightPlan) => [p.attacker, p.entrance, p.exchange, p.finisher, p.camera].join('/');
export const planLength = (p: FightPlan) => p.entranceTime + p.exchangeTime + p.finisherTime + p.outro;

/** Chooses the parts of each fight. One picker lives as long as one game. */
export class FightPicker {
  private seen = new Set<string>();
  /** Per attacker and part, how recently each option was used: the last entry is the newest. */
  private used = new Map<string, string[]>();
  constructor(private rand: () => number = Math.random) {}

  pick(attacker: PieceSymbol, victim: PieceSymbol, mode: 'full' | 'fast'): FightPlan {
    const parts = PARTS[attacker], matchup = attacker + victim, fresh = !this.seen.has(matchup);
    this.seen.add(matchup);
    const long = mode === 'full' && (fresh || victim === 'q');
    const [entranceTime, exchangeTime, finisherTime, outro] =
      mode === 'fast' ? [0.25, 0, 0.45, 0.4]
      : victim === 'q' ? [0.9, 1.75, 1.1, 0.75]
      : fresh ? [0.7, 1.05, 0.85, 0.55]
      : [0.3, 0.3, 0.45, 0.35];
    return {
      attacker, victim, long, entranceTime, exchangeTime, finisherTime, outro,
      entrance: this.vary(`${attacker}.entrance`, parts.entrance), exchange: this.vary(`${attacker}.exchange`, parts.exchange),
      finisher: this.vary(`${attacker}.finisher`, parts.finisher), camera: this.vary('camera', CAMERAS) as CameraMove,
    };
  }

  /** Random, but never the option used last time, and leaning toward the one unused for longest. */
  private vary(key: string, options: readonly string[]): string {
    const past = this.used.get(key) ?? [];
    const free = options.filter((o) => o !== past.at(-1));
    const weights = free.map((o) => { const i = past.lastIndexOf(o); return i < 0 ? 3 : past.length - i; });
    let r = this.rand() * weights.reduce((a, b) => a + b, 0), i = 0;
    while (i < free.length - 1 && (r -= weights[i]) > 0) i++;
    past.push(free[i]);
    this.used.set(key, past.slice(-options.length));
    return free[i];
  }
}
