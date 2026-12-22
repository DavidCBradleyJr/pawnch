import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';
import { Emitter } from './emitter';

export type { Color, PieceSymbol, Square };
export type Promotion = 'q' | 'r' | 'b' | 'n';

export interface MoveInput {
  from: Square;
  to: Square;
  promotion?: Promotion;
}

export type MoveKind = 'quiet' | 'capture' | 'castle' | 'enpassant' | 'promotion';

export interface LegalMove {
  from: Square;
  to: Square;
  kind: MoveKind;
  capture: boolean;
  promotion: boolean;
}

/** Everything a display needs to know about one finished move. */
export interface MoveRecord extends MoveInput {
  /** Half-move number, starting at 1. */
  ply: number;
  san: string;
  color: Color;
  piece: PieceSymbol;
  captured?: PieceSymbol;
  /** Where the captured piece stood. Differs from `to` for en passant. */
  capturedSquare?: Square;
  enPassant: boolean;
  castle?: { from: Square; to: Square };
  check: boolean;
  checkmate: boolean;
  before: string;
  after: string;
}

export type EndReason =
  | 'checkmate' | 'stalemate' | 'insufficient' | 'repetition' | 'fifty'
  | 'resign' | 'agreement' | 'time' | 'abandoned';

export interface GameResult {
  winner: Color | null;
  reason: EndReason;
}

interface GameEvents {
  move: MoveRecord;
  /** The position changed in a way that is not one new move. */
  reset: void;
  over: GameResult;
}

export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

/**
 * Wraps chess.js, which is the only source of truth. Nothing here waits for
 * animation, input or network, and nothing outside this class moves a piece.
 */
export class Game extends Emitter<GameEvents> {
  private chess: Chess;
  private records: MoveRecord[] = [];
  private external: GameResult | null = null;
  private legalCache: LegalMove[] | null = null;
  readonly startFen: string;

  constructor(fen?: string) {
    super();
    this.chess = new Chess(fen);
    this.startFen = this.chess.fen();
  }

  get fen(): string { return this.chess.fen(); }
  get turn(): Color { return this.chess.turn(); }
  get ply(): number { return this.records.length; }
  get history(): readonly MoveRecord[] { return this.records; }
  get inCheck(): boolean { return this.chess.inCheck(); }
  get last(): MoveRecord | undefined { return this.records.at(-1); }

  board() { return this.chess.board().flat().filter((p) => p !== null); }
  pieceAt(square: Square) { return this.chess.get(square); }
  kingSquare(color: Color): Square { return this.chess.findPiece({ type: 'k', color })[0]; }

  get legal(): readonly LegalMove[] {
    if (this.result) return [];
    if (this.legalCache) return this.legalCache;
    const byKey = new Map<string, LegalMove>();
    for (const m of this.chess.moves({ verbose: true })) {
      // Four promotion choices share one destination square.
      byKey.set(m.from + m.to, { from: m.from, to: m.to, kind: kindOf(m), capture: m.isCapture() || m.isEnPassant(), promotion: m.isPromotion() });
    }
    return (this.legalCache = [...byKey.values()]);
  }

  legalFrom(square: Square): LegalMove[] { return this.legal.filter((m) => m.from === square); }

  get result(): GameResult | null {
    if (this.external) return this.external;
    const c = this.chess;
    if (c.isCheckmate()) return { winner: other(c.turn()), reason: 'checkmate' };
    if (c.isStalemate()) return { winner: null, reason: 'stalemate' };
    if (c.isInsufficientMaterial()) return { winner: null, reason: 'insufficient' };
    if (c.isThreefoldRepetition()) return { winner: null, reason: 'repetition' };
    if (c.isDrawByFiftyMoves()) return { winner: null, reason: 'fifty' };
    return null;
  }

  /** Plays a move if chess.js accepts it. Returns null, changing nothing, otherwise. */
  move(input: MoveInput): MoveRecord | null {
    if (this.result) return null;
    let m: Move;
    try {
      m = this.chess.move({ from: input.from, to: input.to, promotion: input.promotion });
    } catch {
      return null;
    }
    this.legalCache = null;
    const rec = toRecord(m, this.records.length + 1, this.chess);
    this.records.push(rec);
    this.emit('move', rec);
    const result = this.result;
    if (result) this.emit('over', result);
    return rec;
  }

  undo(plies = 1): number {
    let n = 0;
    this.external = null;
    while (n < plies && this.chess.undo()) { this.records.pop(); n++; }
    if (n) { this.legalCache = null; this.emit('reset', undefined); }
    return n;
  }

  /** Ends the game for a reason the board cannot show: resignation, time, agreement. */
  end(result: GameResult): void {
    if (this.result) return;
    this.external = result;
    this.legalCache = null;
    this.emit('over', result);
  }

  /** Replaces the game with a replay of `moves`. Returns false and changes nothing if any is illegal. */
  replay(moves: readonly MoveInput[], result: GameResult | null = null): boolean {
    const chess = new Chess(this.startFen);
    const records: MoveRecord[] = [];
    try {
      for (const m of moves) {
        records.push(toRecord(chess.move({ from: m.from, to: m.to, promotion: m.promotion }), records.length + 1, chess));
      }
    } catch {
      return false;
    }
    this.chess = chess;
    this.records = records;
    this.legalCache = null;
    this.external = null;
    this.external = this.result ? null : result;
    this.emit('reset', undefined);
    return true;
  }

  moves(): MoveInput[] { return this.records.map(({ from, to, promotion }) => ({ from, to, promotion })); }

  /** True when `color` has nothing left but the king, so cannot win on time. */
  bareKing(color: Color): boolean { return this.board().every((p) => p.color !== color || p.type === 'k'); }

  pgn(headers: Record<string, string> = {}): string {
    const copy = new Chess(this.startFen);
    for (const r of this.records) copy.move({ from: r.from, to: r.to, promotion: r.promotion });
    const res = this.result;
    const score = !res ? '*' : res.winner === 'w' ? '1-0' : res.winner === 'b' ? '0-1' : '1/2-1/2';
    for (const [k, v] of Object.entries({ Event: 'Pawnch game', ...headers, Result: score })) copy.setHeader(k, v);
    const text = copy.pgn({ maxWidth: 80 });
    // chess.js only writes a result token for endings it can see on the board.
    return text.trimEnd().endsWith(score) ? text : `${text.trimEnd()} ${score}`;
  }
}

function kindOf(m: Move): MoveKind {
  if (m.isPromotion()) return 'promotion';
  if (m.isEnPassant()) return 'enpassant';
  if (m.isKingsideCastle() || m.isQueensideCastle()) return 'castle';
  return m.isCapture() ? 'capture' : 'quiet';
}

function toRecord(m: Move, ply: number, after: Chess): MoveRecord {
  const rank = m.from[1];
  const castle = m.isKingsideCastle()
    ? { from: `h${rank}` as Square, to: `f${rank}` as Square }
    : m.isQueensideCastle() ? { from: `a${rank}` as Square, to: `d${rank}` as Square } : undefined;
  return {
    ply, from: m.from, to: m.to, promotion: m.promotion as Promotion | undefined,
    san: m.san, color: m.color, piece: m.piece, captured: m.captured,
    capturedSquare: m.captured ? (m.isEnPassant() ? (`${m.to[0]}${rank}` as Square) : m.to) : undefined,
    enPassant: m.isEnPassant(), castle, check: after.inCheck(), checkmate: after.isCheckmate(),
    before: m.before, after: m.after,
  };
}
