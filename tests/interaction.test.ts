import { beforeEach, describe, expect, it } from 'vitest';
import { squareToPoint } from '../src/core/board-math';
import { Game, type MoveInput, type Square } from '../src/core/game';
import { Interaction } from '../src/input/interaction';
import type { InputSource, InputType } from '../src/input/types';

let game: Game, ui: Interaction, commits: MoveInput[], returns: { square: Square; illegal: boolean }[], t: number, confirm: boolean;

function setup(fen?: string) {
  game = new Game(fen);
  confirm = false;
  ui = new Interaction({ legal: () => game.legal, confirmMoves: () => confirm });
  commits = []; returns = []; t = 0;
  ui.on('commit', (m) => commits.push(m));
  ui.on('return', (r) => returns.push(r));
}
beforeEach(() => setup());

const at = (sq: Square, dx = 0, dz = 0) => { const p = squareToPoint(sq); return { x: p.x + dx, z: p.z + dz }; };
const send = (type: InputType, source: InputSource, point: { x: number; z: number } | null, ms = 16, tap = false) => {
  t += ms;
  ui.handle({ type, source, point, tap, time: t });
};

describe('interaction', () => {
  it('drags a piece to a legal square', () => {
    send('grab', 'mouse', at('e2'));
    expect(ui.held?.moves.map((m) => m.to).sort()).toEqual(['e3', 'e4']);
    send('move', 'mouse', at('e4'));
    send('release', 'mouse', at('e4'));
    expect(commits).toEqual([{ from: 'e2', to: 'e4' }]);
  });

  it('taps a piece, then taps a square', () => {
    send('grab', 'touch', at('g1')); send('release', 'touch', at('g1'), 50, true);
    expect(ui.held?.selected).toBe(true);
    send('grab', 'touch', at('f3'));
    expect(commits).toEqual([{ from: 'g1', to: 'f3' }]);
  });

  it('switches selection when another own piece is tapped, and clears on the same piece', () => {
    send('grab', 'mouse', at('g1')); send('release', 'mouse', at('g1'), 50, true);
    send('grab', 'mouse', at('e2')); send('release', 'mouse', at('e2'), 50, true);
    expect(ui.held?.from).toBe('e2');
    send('grab', 'mouse', at('e2'));
    expect(ui.held).toBeNull();
  });

  it('returns illegal drops, and treats the home square as a cancel', () => {
    send('grab', 'mouse', at('e2')); send('move', 'mouse', at('e5')); send('release', 'mouse', at('e5'));
    send('grab', 'mouse', at('e2')); send('move', 'mouse', at('e4')); send('release', 'mouse', at('e2'));
    expect(commits).toEqual([]);
    expect(returns).toEqual([{ square: 'e2', illegal: true }, { square: 'e2', illegal: false }]);
  });

  it('only lets a hand target pieces that can move', () => {
    send('hover', 'hand', at('e1'));
    expect(['d2', 'e2', 'f2', null]).toContain(ui.hover);
    send('hover', 'hand', at('g1'));
    expect(ui.hover).toBe('g1');
    send('grab', 'hand', at('a8'));
    expect(ui.held).toBeNull();
  });

  it('does not flicker between neighbours', () => {
    send('hover', 'hand', at('d2'));
    const seen = new Set<string | null>();
    for (let i = 0; i < 40; i++) { send('hover', 'hand', at('d2', 0.5 + (i % 2 ? 0.07 : -0.07))); seen.add(ui.hover); }
    expect([...seen]).toEqual(['d2']);
  });

  it('needs the hand to settle before a release counts', () => {
    send('grab', 'hand', at('e2'));
    send('move', 'hand', at('e4'), 400);
    send('release', 'hand', at('e4'), 40);
    expect(commits).toEqual([]);
    send('grab', 'hand', at('e2'));
    for (let i = 0; i < 12; i++) send('move', 'hand', at('e4'));
    send('release', 'hand', at('e4'));
    expect(commits).toEqual([{ from: 'e2', to: 'e4' }]);
  });

  it('ignores the aim jerk caused by opening the fingers', () => {
    setup('4k3/8/8/8/8/8/8/R3K3 w Q - 0 1');
    send('grab', 'hand', at('a1'));
    for (let i = 0; i < 12; i++) send('move', 'hand', at('a4'));
    send('move', 'hand', at('a5')); send('release', 'hand', at('a5'), 33);
    expect(commits).toEqual([{ from: 'a1', to: 'a4' }]);
  });

  it('never commits on cancel', () => {
    send('grab', 'hand', at('e2'));
    for (let i = 0; i < 20; i++) send('move', 'hand', at('e4'));
    send('cancel', 'hand', null);
    expect(commits).toEqual([]);
    expect(returns).toEqual([{ square: 'e2', illegal: false }]);
  });

  it('asks for promotion and confirmation when needed', () => {
    setup('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
    confirm = true;
    send('grab', 'mouse', at('a7')); send('move', 'mouse', at('a8')); send('release', 'mouse', at('a8'));
    expect(ui.phase).toBe('promotion');
    ui.choosePromotion('n');
    expect(ui.phase).toBe('confirm');
    expect(commits).toEqual([]);
    ui.confirm();
    expect(commits).toEqual([{ from: 'a7', to: 'a8', promotion: 'n' }]);
  });

  it('lets another device take over by grabbing, but not by hovering', () => {
    send('grab', 'hand', at('e2'));
    send('hover', 'mouse', at('d2'));
    expect(ui.held?.from).toBe('e2');
    send('grab', 'mouse', at('d2'));
    expect(ui.held?.from).toBe('d2');
    expect(returns).toEqual([{ square: 'e2', illegal: false }]);
  });

  it('drops the hold when the position changes underneath', () => {
    send('grab', 'mouse', at('e2'));
    game.move({ from: 'd2', to: 'd4' });
    ui.refresh();
    expect(ui.held).toBeNull();
  });
});
