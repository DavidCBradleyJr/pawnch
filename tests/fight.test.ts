import { describe, expect, it } from 'vitest';
import { combination, FightPicker, PARTS, planLength } from '../src/anim/picker';
import { ENTRANCES, EXCHANGES, FINISHERS } from '../src/anim/moves';
import { Score } from '../src/anim/score';
import { ChessClock, CAPTURE_GRACE } from '../src/core/clock';
import type { PieceSymbol } from '../src/core/game';

const TYPES: PieceSymbol[] = ['p', 'n', 'b', 'r', 'q', 'k'];

describe('fight picker', () => {
  it('never plays the same combination twice in a row, over 5000 captures', () => {
    const p = new FightPicker(), recent: string[] = [];
    for (let i = 0; i < 5000; i++) {
      const c = combination(p.pick(TYPES[i % 7 ? 0 : i % 6], 'p', 'full'));
      expect(c).not.toBe(recent.at(-1));
      recent.push(c);
    }
  });
  it('changes every part between two fights by the same piece', () => {
    const p = new FightPicker();
    for (const t of TYPES) {
      let a = p.pick(t, 'p', 'full');
      for (let i = 0; i < 100; i++) {
        const b = p.pick(t, 'p', 'full');
        for (const k of ['entrance', 'exchange', 'finisher', 'camera'] as const) expect(b[k]).not.toBe(a[k]);
        a = b;
      }
    }
  });
  it('paces fights: long the first time, short after, longest for a queen', () => {
    const p = new FightPicker();
    const first = planLength(p.pick('n', 'b', 'full')), again = planLength(p.pick('n', 'b', 'full')), queen = planLength(p.pick('n', 'q', 'full'));
    expect(first).toBeGreaterThanOrEqual(3); expect(first).toBeLessThanOrEqual(4);
    expect(again).toBeGreaterThan(1.2); expect(again).toBeLessThan(1.7);
    expect(queen).toBeGreaterThan(first);
    expect(planLength(p.pick('b', 'n', 'fast'))).toBeLessThan(1.3);
    expect(planLength(new FightPicker().pick('n', 'b', 'full'))).toBe(first); // a new game starts fresh
  });
  it('has choreography for every part it can pick', () => {
    for (const t of TYPES) {
      for (const n of PARTS[t].entrance) expect(ENTRANCES[n], n).toBeTypeOf('function');
      for (const n of PARTS[t].exchange) expect(EXCHANGES[n], n).toBeTypeOf('function');
      for (const n of PARTS[t].finisher) expect(FINISHERS[n], n).toBeTypeOf('function');
    }
  });
});

describe('timeline', () => {
  it('fires every cue once and in order, however uneven the frames', () => {
    const s = new Score(), seen: number[] = [];
    for (const t of [0.5, 0.1, 0.9, 0.3]) s.cue(t, () => seen.push(t));
    s.end = 1;
    s.advance(0.6); s.advance(0.01); s.advance(2);
    expect(seen).toEqual([0.1, 0.3, 0.5, 0.9]);
  });
  it('interpolates between keys and holds the last', () => {
    const s = new Score().key('x', 0, [0]).key('x', 1, [10], 'linear');
    expect(s.sample('x', 0.5)).toEqual([5]); expect(s.sample('x', 4)).toEqual([10]);
    expect(s.sample('none', 0)).toBeNull();
  });
});

describe('clock after a capture', () => {
  it('gives the next player three seconds before their time runs', () => {
    let t = 0;
    const c = new ChessClock({ initial: 60000, increment: 0 }, () => t);
    c.start('w'); t = 1000; c.moved('w', true);
    t += CAPTURE_GRACE; expect(c.remaining('b')).toBe(60000);
    t += 500; expect(c.remaining('b')).toBe(59500); expect(c.remaining('w')).toBe(59000);
    c.moved('b', false); t += 500; expect(c.remaining('w')).toBe(58500);
  });
});
