import { describe, expect, it } from 'vitest';
import { Game, type MoveInput } from '../src/core/game';

const play = (g: Game, line: string) => {
  for (const m of line.split(' ')) {
    const rec = g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] } as MoveInput);
    expect(rec, `${m} in ${g.fen}`).not.toBeNull();
  }
};

describe('rules', () => {
  it('castles on both sides and reports the rook', () => {
    const g = new Game('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    expect(g.legalFrom('e1').filter((m) => m.kind === 'castle').map((m) => m.to).sort()).toEqual(['c1', 'g1']);
    play(g, 'e1g1');
    expect(g.last?.castle).toEqual({ from: 'h1', to: 'f1' });
    play(g, 'e8c8');
    expect(g.last?.castle).toEqual({ from: 'a8', to: 'd8' });
    expect(g.pieceAt('d8')?.type).toBe('r');
  });

  it('refuses to castle through or out of check, or after the king moved', () => {
    expect(new Game('4k3/8/8/8/8/5r2/8/4K2R w K - 0 1').move({ from: 'e1', to: 'g1' })).toBeNull();
    expect(new Game('4kr2/8/8/8/8/8/8/4K2R w K - 0 1').move({ from: 'e1', to: 'g1' })).toBeNull();
    const g = new Game('4k3/8/8/8/8/8/8/4K2R w K - 0 1');
    play(g, 'e1e2 e8e7 e2e1 e7e8');
    expect(g.move({ from: 'e1', to: 'g1' })).toBeNull();
  });

  it('captures en passant from the right square, for one move only', () => {
    const g = new Game();
    play(g, 'e2e4 a7a6 e4e5 d7d5');
    expect(g.legalFrom('e5').find((m) => m.to === 'd6')?.kind).toBe('enpassant');
    play(g, 'e5d6');
    expect(g.last).toMatchObject({ enPassant: true, captured: 'p', capturedSquare: 'd5', to: 'd6' });
    expect(g.pieceAt('d5')).toBeUndefined();

    const late = new Game();
    play(late, 'e2e4 a7a6 e4e5 d7d5 h2h3 h7h6');
    expect(late.move({ from: 'e5', to: 'd6' })).toBeNull();
  });

  it('promotes to all four pieces, also while capturing', () => {
    for (const p of ['q', 'r', 'b', 'n'] as const) {
      const g = new Game('1n2k3/P7/8/8/8/8/8/4K3 w - - 0 1');
      expect(g.legalFrom('a7')).toHaveLength(2);
      play(g, `a7b8${p}`);
      expect(g.pieceAt('b8')).toEqual({ type: p, color: 'w' });
      expect(g.last).toMatchObject({ captured: 'n', capturedSquare: 'b8', promotion: p });
    }
    expect(new Game('4k3/P7/8/8/8/8/8/4K3 w - - 0 1').move({ from: 'a7', to: 'a8' })).toBeNull();
  });

  it('detects checkmate', () => {
    const g = new Game();
    const over: unknown[] = [];
    g.on('over', (r) => over.push(r));
    play(g, 'f2f3 e7e5 g2g4 d8h4');
    expect(g.result).toEqual({ winner: 'b', reason: 'checkmate' });
    expect(over).toHaveLength(1);
    expect(g.legal).toHaveLength(0);
    expect(g.move({ from: 'a2', to: 'a3' })).toBeNull();
  });

  it('detects stalemate', () => {
    const g = new Game('7k/8/6K1/8/8/8/8/5Q2 w - - 0 1');
    play(g, 'f1f7');
    expect(g.result).toEqual({ winner: null, reason: 'stalemate' });
  });

  it('detects insufficient material', () => {
    const g = new Game('4k3/8/8/8/8/8/3p4/4K3 w - - 0 1');
    play(g, 'e1d2');
    expect(g.result?.reason).toBe('insufficient');
    expect(new Game('4k3/8/8/8/8/8/3p4/4K1N1 w - - 0 1').result).toBeNull();
  });

  it('detects threefold repetition', () => {
    const g = new Game();
    play(g, 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1');
    expect(g.result).toBeNull();
    play(g, 'f6g8');
    expect(g.result?.reason).toBe('repetition');
  });

  it('detects the 50-move rule, and a pawn move resets it', () => {
    const g = new Game('4k3/8/8/8/8/8/4P3/R3K3 w - - 99 80');
    play(g, 'a1a2');
    expect(g.result?.reason).toBe('fifty');
    const reset = new Game('4k3/8/8/8/8/8/4P3/R3K3 w - - 99 80');
    play(reset, 'e2e3');
    expect(reset.result).toBeNull();
  });
});

describe('history', () => {
  it('undoes, replays and rejects corrupt histories without changing the game', () => {
    const g = new Game();
    play(g, 'e2e4 e7e5 g1f3');
    const moves = g.moves(), fen = g.fen;
    expect(g.undo(2)).toBe(2);
    expect(g.ply).toBe(1);
    expect(g.replay(moves)).toBe(true);
    expect(g.fen).toBe(fen);
    expect(g.replay([{ from: 'e2', to: 'e5' }])).toBe(false);
    expect(g.fen).toBe(fen);
  });

  it('keeps repetition counts through a replay', () => {
    const g = new Game();
    play(g, 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1');
    const h = new Game();
    h.replay(g.moves());
    play(h, 'f6g8');
    expect(h.result?.reason).toBe('repetition');
  });

  it('writes PGN with the result, including endings off the board', () => {
    const g = new Game();
    play(g, 'e2e4 e7e5');
    g.end({ winner: 'w', reason: 'resign' });
    const pgn = g.pgn({ White: 'A', Black: 'B' });
    expect(pgn).toContain('[Result "1-0"]');
    expect(pgn).toContain('1. e4 e5');
    expect(pgn.trimEnd().endsWith('1-0')).toBe(true);
    expect(pgn.match(/1-0/g)).toHaveLength(2);
  });
});
