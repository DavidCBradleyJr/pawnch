import { Chess, type Square } from 'chess.js';
import type { Promotion, MoveInput } from '../core/game';
import type { Analysis, Line, SearchOptions } from './engine';

export type Level = 'easy' | 'medium' | 'hard' | 'expert';

export interface HumanProfile {
  multipv: number;
  depth: number;
  /** Ceiling for slow phones, in ms. */
  movetime: number;
  shallowDepth: number;
  /** Centipawns of difference that halve-ish a move's chance. Higher is looser play. */
  temperature: number;
  /** Worst mistake allowed, in centipawns. */
  maxLoss: number;
  /** 0 sees everything the engine sees; 1 trusts only the shallow look. */
  blindness: number;
  /** Pull towards captures and checks. */
  temptation: number;
  /** Chance of spotting mate in one. */
  mateInOne: number;
}

export const HUMAN: Record<'easy' | 'medium', HumanProfile> = {
  easy: { multipv: 24, depth: 8, movetime: 500, shallowDepth: 2, temperature: 150, maxLoss: 480, blindness: 0.9, temptation: 55, mateInOne: 0.7 },
  medium: { multipv: 12, depth: 9, movetime: 900, shallowDepth: 3, temperature: 78, maxLoss: 320, blindness: 0.7, temptation: 26, mateInOne: 1 },
};

/** Stockfish's own limits, for the levels that are meant to be tough. */
export const STRONG: Record<'hard' | 'expert', Partial<SearchOptions>> = {
  hard: { movetime: 700, options: { UCI_LimitStrength: true, UCI_Elo: 2400 } },
  expert: { movetime: 1600, options: { UCI_LimitStrength: false, 'Skill Level': 20 } },
};

export const toUci = (m: MoveInput) => m.from + m.to + (m.promotion ?? '');
export const fromUci = (s: string): MoveInput => ({ from: s.slice(0, 2) as Square, to: s.slice(2, 4) as Square, promotion: (s[4] as Promotion | undefined) });

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** True if the opponent can simply take the queen after this move. */
function leavesQueen(fen: string, uci: string): boolean {
  const c = new Chess(fen);
  c.move(fromUci(uci));
  return c.moves({ verbose: true }).some((m) => m.captured === 'q');
}

/**
 * Picks a move the way a person might: judge mostly by how things look at a glance,
 * be drawn to captures, and sometimes miss what comes later. Big, pointless blunders are filtered out.
 */
export function chooseHuman(fen: string, a: Analysis, p: HumanProfile, random: () => number = Math.random): string {
  const board = new Chess(fen);
  const legal = new Map(board.moves({ verbose: true }).map((m) => [m.lan, m]));
  const mates = [...legal.values()].filter((m) => new Chess(m.after).isCheckmate());
  const sees = mates.length > 0 && random() < p.mateInOne;
  if (sees) return mates[Math.floor(random() * mates.length)].lan;

  const lines = a.lines.filter((l) => legal.has(l.move));
  if (!lines.length) return a.best;
  const best = Math.max(...lines.map((l) => l.score)), bestShallow = Math.max(...lines.map((l) => l.shallow));

  const sound = lines.filter((l) => {
    const loss = best - l.score;
    // A mistake is believable only if the move looked fine at first glance.
    const looksFine = bestShallow - l.shallow < 90;
    if (loss > p.maxLoss * (looksFine ? 1.5 : 1)) return false;
    return !(loss >= 200 && leavesQueen(fen, l.move));
  });
  if (!sound.length) return lines.reduce((x, y) => (y.score > x.score ? y : x)).move;

  const appeal = (l: Line) => {
    const m = legal.get(l.move)!;
    const lure = (m.captured ? 0.6 + VALUE[m.captured] / 4 : 0) + (m.san.includes('+') ? 0.6 : 0);
    return l.score + (l.shallow - l.score) * p.blindness + lure * p.temptation;
  };
  const top = Math.max(...sound.map(appeal));
  const weights = sound.map((l) => Math.exp((appeal(l) - top) / p.temperature));
  let r = random() * weights.reduce((x, y) => x + y, 0);
  for (let i = 0; i < sound.length; i++) if ((r -= weights[i]) <= 0) return sound[i].move;
  return sound[0].move;
}

/** How long a person might take, in ms. Recaptures and forced moves come quickly; busy positions take longer. */
export function thinkingTime(legalCount: number, recapture: boolean, ply: number, random: () => number = Math.random): number {
  if (legalCount === 1) return 450 + random() * 350;
  if (recapture) return 550 + random() * 600;
  const busy = Math.min(1, legalCount / 38), opening = ply < 8 ? 0.55 : 1;
  return (650 + (400 + 1500 * busy) * random() ** 1.6) * opening + 150;
}
