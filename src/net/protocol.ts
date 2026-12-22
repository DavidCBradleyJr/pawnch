import type { Color, GameResult, MoveInput } from '../core/game';
import type { TimeControl } from '../core/clock';

export const PROTOCOL = 1;
export type Left = Record<Color, number>;
/** What someone is doing with their hand or pointer, for show only. */
export interface Presence { x: number; z: number; from?: string; hand?: number[]; pinch?: number }

export interface SyncState {
  game: number; hostColor: Color; control: TimeControl | null;
  moves: MoveInput[]; fen: string; left: Left | null; result: GameResult | null;
}

/** Every message two players exchange. Boards are never sent, only moves. */
export type Wire =
  | { t: 'hello'; v: number; host: boolean; game: number; n: number; fen: string; over: boolean; left: number | null }
  | { t: 'full' }
  | { t: 'start'; game: number; hostColor: Color; control: TimeControl | null }
  | { t: 'move'; game: number; n: number; from: string; to: string; promotion?: string; fen: string; left: number | null }
  | ({ t: 'sync' } & SyncState)
  | { t: 'want'; game: number }
  | { t: 'resign' | 'flag' | 'claim'; game: number }
  | { t: 'draw'; game: number; n: number; kind: 'offer' | 'accept' | 'decline' }
  | { t: 'rematch'; game: number }
  | { t: 'emote'; i: number }
  | { t: 'at'; p: Presence | null }
  | { t: 'beat' }
  | { t: 'bye' };

/** A connection to everyone in the room. The session decides who is the opponent. */
export interface Link {
  send(msg: Wire, peer: string): void;
  /** A stable id for the person behind a connection, which they cannot fake. */
  user(peer: string): string;
  onpeer: (peer: string) => void;
  ongone: (peer: string) => void;
  onmessage: (msg: Wire, peer: string) => void;
  onproblem: (kind: Problem) => void;
  close(): void;
}
export type Problem = 'full' | 'relay' | 'nat';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newCode(): string { return [...crypto.getRandomValues(new Uint8Array(6))].map((b) => ALPHABET[b % ALPHABET.length]).join(''); }
/** Forgiving about case, spaces and dashes. Null when it cannot be a room code. */
export function readCode(text: string): string | null {
  const tail = /room=([^&]+)/.exec(text)?.[1] ?? text, c = tail.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 6 && [...c].every((x) => ALPHABET.includes(x)) ? c : null;
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const SQ = /^[a-h][1-8]$/;
/** Peers are strangers. Anything malformed is dropped here, before it reaches the game. */
export function valid(m: unknown): m is Wire {
  if (typeof m !== 'object' || m === null) return false;
  const o = m as Record<string, unknown>, move = (x: Record<string, unknown>) => SQ.test(String(x.from)) && SQ.test(String(x.to)) && (x.promotion === undefined || /^[qrbn]$/.test(String(x.promotion)));
  const color = (c: unknown) => c === 'w' || c === 'b', control = (c: unknown) => c === null || (typeof c === 'object' && isNum((c as TimeControl).initial) && isNum((c as TimeControl).increment));
  switch (o.t) {
    case 'hello': return o.v === PROTOCOL && typeof o.host === 'boolean' && isNum(o.game) && isNum(o.n) && typeof o.fen === 'string';
    case 'start': return isNum(o.game) && color(o.hostColor) && control(o.control);
    case 'move': return isNum(o.game) && isNum(o.n) && move(o) && typeof o.fen === 'string' && (o.left === null || isNum(o.left));
    case 'sync': return isNum(o.game) && color(o.hostColor) && control(o.control) && Array.isArray(o.moves) && o.moves.length < 12000 && o.moves.every((x) => typeof x === 'object' && x && move(x as Record<string, unknown>))
      && (o.left === null || (typeof o.left === 'object' && isNum((o.left as Left).w) && isNum((o.left as Left).b)));
    case 'draw': return isNum(o.game) && isNum(o.n) && ['offer', 'accept', 'decline'].includes(String(o.kind));
    case 'want': case 'resign': case 'flag': case 'claim': case 'rematch': return isNum(o.game);
    case 'emote': return isNum(o.i);
    case 'at': {
      const p = o.p as Presence | null;
      return p === null || (typeof p === 'object' && isNum(p.x) && isNum(p.z) && Math.abs(p.x) < 9 && Math.abs(p.z) < 9 && (p.from === undefined || SQ.test(p.from)) && (p.hand === undefined || (Array.isArray(p.hand) && p.hand.length === 42 && p.hand.every((n) => isNum(n) && Math.abs(n) < 20))));
    }
    case 'full': case 'beat': case 'bye': return true;
    default: return false;
  }
}
