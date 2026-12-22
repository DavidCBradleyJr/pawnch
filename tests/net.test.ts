import { beforeEach, describe, expect, it } from 'vitest';
import { CAPTURE_GRACE } from '../src/core/clock';
import type { Color, MoveInput } from '../src/core/game';
import { newCode, readCode, valid, type Link, type Wire } from '../src/net/protocol';
import { Session, type Saved } from '../src/net/session';

/** A room in memory. `spoil` can drop, repeat or change messages on the way. */
class Hub {
  links = new Map<string, { link: Link; user: string }>();
  log: Wire[] = [];
  spoil: (m: Wire, from: string) => Wire[] = (m) => [m];
  queue: (() => void)[] = [];
  private n = 0;
  join(user: string): { link: Link; id: string } {
    const id = `peer${++this.n}`, hub = this;
    const link: Link = {
      send(m, to) { for (const x of hub.spoil(structuredClone(m), user)) { hub.log.push(x); hub.queue.push(() => { if (hub.links.has(id)) hub.links.get(to)?.link.onmessage(x, id); }); } },
      user: (p) => hub.links.get(p)?.user ?? p, onpeer: () => undefined, ongone: () => undefined, onmessage: () => undefined, onproblem: () => undefined,
      close() { hub.drop(id); },
    };
    const others = [...this.links.keys()];
    this.links.set(id, { link, user });
    this.queue.push(() => { for (const o of others) { this.links.get(o)?.link.onpeer(id); link.onpeer(o); } });
    return { link, id };
  }
  drop(id: string): void { if (!this.links.delete(id)) return; for (const l of this.links.values()) this.queue.push(() => l.link.ongone(id)); }
  run(): void { let n = 0; while (this.queue.length) { if (n++ > 5000) throw new Error('messages never settle'); this.queue.shift()!(); } }
}

let hub: Hub, time: number;
const disk = new Map<string, string>();
const seat = (host: boolean, over: Partial<Saved> = {}): Saved => ({ code: 'ABCDEF', host, identity: null, opponent: null, pick: 'w', control: null, sync: null, at: 0, ...over });
function sit(name: string, saved: Saved) {
  const { link, id } = hub.join(name);
  const s = new Session(saved, link, (x) => { if (x) disk.set(name, JSON.stringify(x)); else disk.delete(name); }, () => time);
  return Object.assign(s, { id });
}
type Seat = ReturnType<typeof sit>;
/** Closing a tab: no goodbye, and only the save survives. */
const refresh = (name: string, s: Seat): Seat => { hub.drop(s.id); hub.run(); const again = sit(name, JSON.parse(disk.get(name)!) as Saved); hub.run(); return again; };
const m = (t: string): MoveInput => ({ from: t.slice(0, 2), to: t.slice(2, 4), ...(t[4] ? { promotion: t[4] } : {}) }) as MoveInput;
const play = (a: Seat, b: Seat, moves: string) => { for (const t of moves.split(' ')) { const s = a.match!.game.turn === a.match!.mine ? a : b; expect(s.play(m(t)), t).toBe(true); hub.run(); } };
const same = (a: Seat, b: Seat) => { expect(a.match!.game.fen).toBe(b.match!.game.fen); expect(a.match!.game.moves()).toEqual(b.match!.game.moves()); expect(a.match!.game.result).toEqual(b.match!.game.result); };
function pair(over: Partial<Saved> = {}): [Seat, Seat] { const a = sit('ann', seat(true, over)), b = sit('bob', seat(false)); hub.run(); return [a, b]; }

beforeEach(() => { hub = new Hub(); time = 1000; disk.clear(); });

describe('joining', () => {
  it('starts a game with opposite colours, as the host chose', () => {
    for (const pick of ['w', 'b'] as Color[]) {
      hub = new Hub();
      const [a, b] = pair({ pick });
      expect(a.match!.mine).toBe(pick); expect(b.match!.mine).not.toBe(pick);
      expect([a.state, b.state]).toEqual(['connected', 'connected']);
    }
  });
  it('tells a third player the room is full and ignores them', () => {
    const [a, b] = pair(), c = sit('eve', seat(false));
    hub.run();
    expect(c.state).toBe('full'); expect(c.match).toBeNull();
    c.play(m('e2e4')); hub.links.get(c.id)!.link.send({ t: 'resign', game: 1 }, a.id); hub.links.get(c.id)!.link.send({ t: 'move', game: 1, n: 1, from: 'e2', to: 'e4', fen: 'x', left: null }, b.id);
    hub.run();
    expect(b.match!.game.ply).toBe(0); expect(a.match!.game.result).toBeNull();
    play(a, b, 'e2e4 e7e5'); same(a, b);
  });
  it('keeps the seat for the same person while they are away', () => {
    const [a, b] = pair(); play(a, b, 'e2e4');
    hub.drop(b.id); hub.run();
    const c = sit('eve', seat(false)); hub.run();
    expect(c.state).toBe('full'); expect(a.state).toBe('reconnecting');
  });
  it('reads codes however they are typed', () => {
    const c = newCode();
    expect(readCode(c)).toBe(c); expect(readCode(` ${c.slice(0, 3).toLowerCase()}-${c.slice(3)} `)).toBe(c);
    expect(readCode(`https://x.io/game/#room=${c}`)).toBe(c); expect(readCode('ABC')).toBeNull(); expect(readCode('ABCDE0')).toBeNull();
  });
});

describe('moves', () => {
  it('finishes a game with matching positions', () => {
    const [a, b] = pair(); play(a, b, 'e2e4 e7e5 f1c4 b8c6 d1h5 g8f6 h5f7'); same(a, b);
    expect(b.match!.game.result).toEqual({ winner: 'w', reason: 'checkmate' });
  });
  it('sends numbered moves and never a board', () => {
    const [a, b] = pair(); play(a, b, 'e2e4 e7e5');
    expect(hub.log.filter((x) => x.t === 'move').map((x) => x.n)).toEqual([1, 2]);
    expect(hub.log.some((x) => x.t === 'sync')).toBe(false);
  });
  it('ignores repeated, out-of-turn and illegal moves', () => {
    const [a, b] = pair(); hub.spoil = (x) => (x.t === 'move' ? [x, x, x] : [x]);
    play(a, b, 'e2e4 e7e5 g1f3'); same(a, b); expect(a.match!.game.ply).toBe(3);
    hub.spoil = (x) => [x];
    const raw = hub.links.get(a.id)!.link;
    raw.send({ t: 'move', game: 1, n: 4, from: 'd2', to: 'd4', fen: '', left: null }, b.id); // it is black's turn
    hub.run(); expect(b.match!.game.ply).toBe(3);
    play(a, b, 'b8c6');
    raw.send({ t: 'move', game: 1, n: 5, from: 'a1', to: 'a8', fen: '', left: null }, b.id); // illegal
    hub.run(); same(a, b); expect(b.match!.game.ply).toBe(4);
    expect(a.play(m('a1a8'))).toBe(false); expect(b.play(m('d7d5'))).toBe(false);
  });
  it('recovers when a move is lost', () => {
    const [a, b] = pair(); play(a, b, 'e2e4 e7e5');
    hub.spoil = (x) => (x.t === 'move' ? [] : [x]); a.play(m('g1f3')); hub.run(); expect(b.match!.game.ply).toBe(2);
    hub.spoil = (x) => [x];
    hub.links.get(b.id)!.link.send({ t: 'want', game: 1 }, a.id); hub.run(); same(a, b);
  });
  it('resyncs from move history when positions differ', () => {
    const [a, b] = pair(); play(a, b, 'e2e4 e7e5');
    hub.spoil = (x) => [x.t === 'move' ? { ...x, to: 'h3', from: 'g1' } : x]; // arrives as another legal move
    a.play(m('g1f3')); hub.spoil = (x) => [x]; hub.run();
    same(a, b); expect(b.match!.game.last!.san).toBe('Nf3'); play(a, b, 'b8c6 f1b5'); same(a, b);
  });
  it('drops malformed messages', () => {
    for (const x of [null, 5, {}, { t: 'move' }, { t: 'move', game: 1, n: 1, from: 'z9', to: 'e4', fen: '', left: null }, { t: 'sync', game: 1, hostColor: 'w', control: null, moves: [3], left: null }, { t: 'at', p: { x: 1, z: 1, hand: [1, 2] } }, { t: 'at', p: { x: Infinity, z: 0 } }]) expect(valid(x)).toBe(false);
  });
});

describe('leaving and coming back', () => {
  it('either player can refresh mid-game and finish with matching positions', () => {
    let [a, b] = pair(); play(a, b, 'e2e4 e7e5 f1c4');
    b = refresh('bob', b); expect(b.match!.game.ply).toBe(3); same(a, b); expect(a.state).toBe('connected'); play(a, b, 'b8c6');
    a = refresh('ann', a); same(a, b); play(a, b, 'd1h5 g8f6 h5f7'); same(a, b);
    expect(a.match!.game.result!.reason).toBe('checkmate');
  });
  it('a player whose save is behind, or gone, gets the full history', () => {
    let [a, b] = pair(); play(a, b, 'e2e4 e7e5'); const old = disk.get('bob')!; play(a, b, 'g1f3 b8c6');
    disk.set('bob', old); b = refresh('bob', b); same(a, b);
    disk.set('ann', JSON.stringify(seat(true))); a = refresh('ann', a); same(a, b); expect(a.match!.mine).toBe('w');
  });
  it('learns on return that the opponent resigned or claimed the game', () => {
    let [a, b] = pair(); play(a, b, 'e2e4 e7e5'); hub.drop(b.id); hub.run(); a.claim();
    b = sit('bob', JSON.parse(disk.get('bob')!) as Saved); hub.run(); same(a, b); expect(b.match!.game.result).toEqual({ winner: 'w', reason: 'abandoned' });
  });
  it('refuses to move while disconnected', () => {
    const [a, b] = pair(); hub.drop(b.id); hub.run(); expect(a.play(m('e2e4'))).toBe(false);
  });
  it('notices silence and recovers', () => {
    const [a, b] = pair(); time += 10000; a.tick(); expect(a.state).toBe('reconnecting');
    b.tick(); hub.run(); expect(a.state).toBe('connected');
  });
  it('forgets the game after leaving for good', () => {
    const [a, b] = pair(); b.leave(); hub.run(); expect(disk.has('bob')).toBe(false); expect(a.state === 'left' || a.state === 'reconnecting').toBe(true);
  });
});

describe('clocks', () => {
  const control = { initial: 60000, increment: 2000 };
  it('agree after every move, with three seconds of grace after a capture', () => {
    const [a, b] = pair({ control }); play(a, b, 'e2e4'); time += 1000; play(a, b, 'd7d5'); time += 5000; play(a, b, 'e4d5');
    const left = (s: Seat, c: Color) => s.match!.clock!.remaining(c);
    for (const c of ['w', 'b'] as const) expect(left(a, c)).toBe(left(b, c));
    const before = left(b, 'b'); time += CAPTURE_GRACE; expect(left(a, 'b')).toBe(before); time += 700; expect(left(a, 'b')).toBe(before - 700); expect(left(b, 'b')).toBe(before - 700);
  });
  it('hold still during a disconnect and survive a refresh', () => {
    let [a, b] = pair({ control }); play(a, b, 'e2e4 e7e5'); time += 4000; a.tick(); b.tick(); hub.run();
    const w = a.match!.clock!.remaining('w');
    hub.drop(b.id); hub.run(); time += 30000; expect(a.match!.clock!.remaining('w')).toBe(w);
    b = sit('bob', JSON.parse(disk.get('bob')!) as Saved); hub.run();
    expect(b.match!.clock!.remaining('w')).toBe(w); time += 1000; expect(a.match!.clock!.remaining('w')).toBe(w - 1000);
  });
  it('running out loses, on both sides', () => {
    const [a, b] = pair({ control }); play(a, b, 'e2e4'); time += 61000;
    // Keep the link alive, then let black admit the flag.
    (a as unknown as { heard: number }).heard = (b as unknown as { heard: number }).heard = time;
    b.tick(); hub.run(); same(a, b); expect(a.match!.game.result).toEqual({ winner: 'w', reason: 'time' });
  });
});

describe('talking', () => {
  it('resign, draw and rematch with colours swapped', () => {
    const [a, b] = pair({ pick: 'w' }); play(a, b, 'e2e4 e7e5');
    a.offerDraw(); hub.run(); expect(b.drawOffer).toBe('theirs'); b.answerDraw(false); hub.run(); expect(a.drawOffer).toBe('none');
    a.offerDraw(); hub.run(); play(a, b, 'g1f3 b8c6'); expect(b.drawOffer).toBe('none'); // a move is an answer too
    b.offerDraw(); hub.run(); a.answerDraw(true); hub.run(); same(a, b); expect(a.match!.game.result).toEqual({ winner: null, reason: 'agreement' });
    b.rematch(); hub.run(); expect(b.match!.number).toBe(1); a.rematch(); hub.run();
    expect([a.match!.number, b.match!.number, a.match!.mine, b.match!.mine]).toEqual([2, 2, 'b', 'w']);
    play(a, b, 'd2d4'); b.resign(); hub.run(); same(a, b); expect(a.match!.game.result).toEqual({ winner: 'b', reason: 'resign' });
  });
});
