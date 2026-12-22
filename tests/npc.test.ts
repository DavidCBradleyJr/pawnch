import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { afterAll, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { chooseHuman, HUMAN, STRONG, thinkingTime } from '../src/npc/choose';
import { Engine, type EngineIo } from '../src/npc/engine';

function nodeIo(): EngineIo {
  const p = spawn(process.execPath, ['node_modules/stockfish/bin/stockfish-19-lite-single.js']);
  return {
    send: (l) => p.stdin.write(`${l}\n`),
    onLine: (fn) => createInterface({ input: p.stdout }).on('line', fn),
    onError: (fn) => p.on('error', (e) => fn(e.message)),
    close: () => p.kill(),
  };
}
const engine = new Engine(nodeIo());
afterAll(() => engine.close());

const look = (fen: string, level: 'easy' | 'medium') => engine.analyse({ startFen: fen, moves: [], ...HUMAN[level] });
const spread = async (fen: string, level: 'easy' | 'medium', n = 200) => {
  const a = await look(fen, level), count = new Map<string, number>();
  for (let i = 0; i < n; i++) { const m = chooseHuman(fen, a, HUMAN[level]); count.set(m, (count.get(m) ?? 0) + 1); }
  return { a, count };
};

describe('npc', () => {
  it('always plays legal moves and varies them', async () => {
    const { count } = await spread(new Chess().fen(), 'easy');
    const legal = new Set(new Chess().moves({ verbose: true }).map((m) => m.lan));
    expect([...count.keys()].every((m) => legal.has(m))).toBe(true);
    expect(count.size).toBeGreaterThan(4);
  });

  it('medium never misses mate in one', async () => {
    for (const fen of ['6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 1']) {
      const { count } = await spread(fen, 'medium');
      for (const m of count.keys()) { const c = new Chess(fen); c.move(m); expect(c.isCheckmate(), m).toBe(true); }
    }
  });

  it('never leaves the queen to be taken for nothing', async () => {
    // The queen on d4 is attacked by a pawn; and the queen on d1 has several squares where it would be lost.
    for (const fen of ['rnbqkbnr/pp3ppp/4p3/2pp4/3QP3/2N5/PPP2PPP/R1B1KBNR w KQkq - 0 1', 'r1bqkb1r/ppp2ppp/2np1n2/4p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 1']) {
      for (const level of ['easy', 'medium'] as const) {
        const { a, count } = await spread(fen, level);
        const best = a.lines[0].score;
        for (const m of count.keys()) {
          const c = new Chess(fen); c.move(m);
          const taken = c.moves({ verbose: true }).some((r) => r.captured === 'q');
          if (taken) expect(best - a.lines.find((l) => l.move === m)!.score, `${level} ${m}`).toBeLessThan(200);
        }
      }
    }
  });

  it('makes bigger mistakes on easy than on medium', async () => {
    const fens = ['r2q1rk1/ppp2ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPP2PPP/R2Q1RK1 w - - 0 1', 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 1', 'r1bqk2r/pppp1ppp/2n2n2/2b1p1N1/2B1P3/8/PPPP1PPP/RNBQK2R b KQkq - 0 1'];
    const loss = async (level: 'easy' | 'medium') => {
      let sum = 0;
      for (const fen of fens) {
        const { a, count } = await spread(fen, level, 300);
        for (const [m, n] of count) sum += (a.lines[0].score - (a.lines.find((l) => l.move === m)?.score ?? a.lines[0].score)) * n;
      }
      return sum / 300 / fens.length;
    };
    const easy = await loss('easy'), medium = await loss('medium');
    expect(easy).toBeGreaterThan(medium * 1.2);
    expect(medium).toBeLessThan(110);
  }, 30_000);

  it('runs hard and expert with Stockfish strength settings', async () => {
    for (const level of ['hard', 'expert'] as const) {
      const a = await engine.analyse({ startFen: new Chess().fen(), moves: ['e2e4', 'e7e5'], ...STRONG[level] });
      const c = new Chess(); c.move('e4'); c.move('e5');
      expect(() => c.move(a.best)).not.toThrow();
    }
  });

  it('ranks easy below medium below hard over short matches', async () => {
    type L = 'easy' | 'medium' | 'hard';
    const game = async (white: L, black: L) => {
      const uci = new Engine(nodeIo()), c = new Chess();
      while (!c.isGameOver() && c.history().length < 50) {
        const level = c.turn() === 'w' ? white : black, at = { startFen: c.fen(), moves: [] };
        c.move(level === 'hard' ? (await uci.analyse({ ...at, ...STRONG.hard, movetime: 60 })).best : chooseHuman(c.fen(), await uci.analyse({ ...at, ...HUMAN[level], movetime: 120 }), HUMAN[level]));
      }
      const s = c.isCheckmate() ? -1600 : c.isGameOver() ? 0 : (await uci.analyse({ startFen: c.fen(), moves: [], depth: 10 })).lines[0].score;
      uci.close();
      return c.turn() === 'w' ? s : -s;
    };
    const match = async (strong: L, weak: L) => {
      const r = await Promise.all([game(strong, weak), game(weak, strong).then((x) => -x), game(strong, weak), game(weak, strong).then((x) => -x)]);
      return r.reduce((x, y) => x + y, 0) / 4;
    };
    const a = await match('medium', 'easy'), b = await match('hard', 'medium');
    console.log(`average edge in centipawns: medium over easy ${a}, hard over medium ${b}`);
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(0);
  }, 60_000);

  it('varies its response time, and answers recaptures faster', () => {
    const t = Array.from({ length: 200 }, () => thinkingTime(35, false, 20));
    expect(Math.max(...t) - Math.min(...t)).toBeGreaterThan(800);
    expect(Math.max(...t)).toBeLessThan(3200);
    const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
    expect(mean(Array.from({ length: 200 }, () => thinkingTime(35, true, 20)))).toBeLessThan(mean(t));
  });
});
