import { Emitter } from '../core/emitter';
import { ChessClock, type TimeControl } from '../core/clock';
import { Game, other, type Color, type GameResult, type MoveInput } from '../core/game';
import { PROTOCOL, valid, type Left, type Link, type Presence, type Problem, type SyncState, type Wire } from './protocol';

export interface Setup { code: string; host: boolean; control: TimeControl | null; color: Color | 'random' }
/** What is written to this device after every move, so a refresh can carry on. */
/** `identity` is this player's private key for the room; `opponent` is the other player's verified id. */
export interface Saved { code: string; host: boolean; identity: string | null; opponent: string | null; pick: Color | 'random'; control: TimeControl | null; sync: SyncState | null; at: number }

export type LinkState = 'waiting' | 'connected' | 'reconnecting' | 'left' | 'full' | 'relay' | 'nat' | 'silent';
export interface NetMatch { game: Game; clock: ChessClock | null; mine: Color; number: number }

interface SessionEvents {
  /** A game begins, or continues after a refresh. */
  start: NetMatch;
  state: LinkState;
  /** The opponent offered a draw, or an offer lapsed. */
  draw: 'offered' | 'sent' | 'none' | 'declined';
  rematch: 'offered' | 'sent' | 'none';
  emote: number;
  presence: Presence | null;
}

const SILENCE = 9000, BEAT = 2000, NOBODY = 45000, FLAG_GRACE = 2500;

/** Two players, one game after another. Knows nothing about WebRTC, screens or animation. */
export class Session extends Emitter<SessionEvents> {
  match: NetMatch | null = null;
  state: LinkState = 'waiting';
  hostColor: Color = 'w';
  drawOffer: 'none' | 'mine' | 'theirs' = 'none';
  private peer: string | null = null;
  private heard = 0;
  private beat = 0;
  private since: number;
  private wants = { mine: false, theirs: false };
  private flaggedAt = 0;
  private stored = 0;
  private closed = false;
  private greeted = new Set<string>();

  constructor(readonly saved: Saved, private link: Link, private store: (s: Saved | null) => void, private now: () => number = () => performance.now()) {
    super();
    this.since = now();
    link.onpeer = (p) => this.hello(p);
    link.ongone = (p) => { if (p === this.peer) { this.peer = null; if (this.state !== 'left') this.setState('reconnecting'); } };
    link.onmessage = (m, p) => { if (valid(m)) this.receive(m, p); };
    link.onproblem = (k) => this.problem(k);
    if (saved.sync) this.adopt(saved.sync, true);
  }

  get host(): boolean { return this.saved.host; }
  get wantsRematch(): Readonly<{ mine: boolean; theirs: boolean }> { return this.wants; }
  get connected(): boolean { return this.state === 'connected'; }
  /** Milliseconds spent in the current connection state. */
  get stateFor(): number { return this.now() - this.since; }

  // ---- what the player does ------------------------------------------------

  play(m: MoveInput): boolean {
    const x = this.match;
    if (!x || x.game.turn !== x.mine || !this.connected) return false;
    const rec = x.game.move(m);
    if (!rec) return false;
    this.endOffer();
    this.send({ t: 'move', game: x.number, n: rec.ply, from: rec.from, to: rec.to, ...(rec.promotion ? { promotion: rec.promotion } : {}), fen: x.game.fen, left: x.clock ? x.clock.remaining(x.mine) : null });
    this.save();
    return true;
  }
  resign(): void { this.finish('resign', (m) => ({ winner: other(m), reason: 'resign' })); }
  /** Our own clock ran out. Only the owner of a clock may say so at once. */
  private flag(): void { this.finish('flag', (m, g) => ({ winner: g.bareKing(other(m)) ? null : other(m), reason: 'time' })); }
  /** The opponent has been gone for a while. */
  claim(): void { this.finish('claim', (m) => ({ winner: m, reason: 'abandoned' })); }
  private finish(t: 'resign' | 'flag' | 'claim', result: (me: Color, g: Game) => GameResult): void {
    const x = this.match;
    if (!x || x.game.result) return;
    this.send({ t, game: x.number });
    x.game.end(result(x.mine, x.game));
    this.save();
  }

  offerDraw(): void {
    const x = this.match;
    if (!x || x.game.result || this.drawOffer === 'mine') return;
    if (this.drawOffer === 'theirs') return this.answerDraw(true);
    this.drawOffer = 'mine';
    this.send({ t: 'draw', game: x.number, n: x.game.ply, kind: 'offer' });
    this.emit('draw', 'sent');
  }
  answerDraw(yes: boolean): void {
    const x = this.match;
    if (!x || this.drawOffer !== 'theirs') return;
    this.drawOffer = 'none';
    this.send({ t: 'draw', game: x.number, n: x.game.ply, kind: yes ? 'accept' : 'decline' });
    if (yes) { x.game.end({ winner: null, reason: 'agreement' }); this.save(); } else this.emit('draw', 'none');
  }
  rematch(): void {
    if (!this.match?.game.result || this.wants.mine) return;
    this.wants.mine = true;
    this.send({ t: 'rematch', game: this.match.number });
    if (!this.tryRematch()) this.emit('rematch', 'sent');
  }
  emote(i: number): void { this.send({ t: 'emote', i }); }
  presence(p: Presence | null): void { if (this.connected) this.send({ t: 'at', p }); }

  /** Leaves for good and forgets the game. */
  leave(): void { this.send({ t: 'bye' }); this.store(null); this.closed = true; this.match?.clock?.stop(); this.link.close(); }
  /** Stops, but keeps the save so the game can be rejoined. */
  close(goodbye = false): void { if (this.closed) return; if (goodbye) this.send({ t: 'bye' }); this.save(); this.closed = true; this.match?.clock?.stop(); this.link.close(); }

  /** Call a few times a second. */
  tick(): void {
    const t = this.now(), x = this.match;
    if (this.peer && t - this.beat > BEAT) { this.beat = t; this.send({ t: 'beat' }); }
    if (this.connected && t - this.heard > SILENCE) this.setState('reconnecting');
    if (this.state === 'waiting' && !this.host && this.stateFor > NOBODY) this.setState('silent');
    if (!x?.clock || x.game.result || !this.connected) return;
    if (x.clock.remaining(x.mine) <= 0) this.flag();
    // Their clock is theirs to call, but a peer that never admits it does not get to play on.
    else if (x.clock.remaining(other(x.mine)) > 0) this.flaggedAt = 0;
    else if (!this.flaggedAt) this.flaggedAt = t;
    else if (t - this.flaggedAt > FLAG_GRACE) x.game.end({ winner: x.game.bareKing(x.mine) ? null : x.mine, reason: 'time' });
    if (t - this.stored > 1000) this.save();
  }

  // ---- connection ----------------------------------------------------------

  private setState(s: LinkState): void {
    if (this.state === s) return;
    this.state = s;
    this.since = this.now();
    // Clocks wait while the two sides cannot reach each other.
    const x = this.match;
    if (x?.clock && !x.game.result) { if (s === 'connected') { if (x.game.ply) x.clock.resume(x.game.turn); } else x.clock.pause(); }
    this.emit('state', s);
  }
  private problem(k: Problem): void {
    if (this.connected || (this.state === 'reconnecting' && k !== 'nat')) return;
    this.setState(k);
  }
  private send(m: Wire, to = this.peer): void { if (to) this.link.send(m, to); }

  private hello(peer: string): void {
    const x = this.match;
    this.greeted.add(peer);
    this.send({ t: 'hello', v: PROTOCOL, host: this.host, game: x?.number ?? 0, n: x?.game.ply ?? 0, fen: x?.game.fen ?? '', over: !!x?.game.result, left: x?.clock ? x.clock.remaining(x.mine) : null }, peer);
  }

  private receive(m: Wire, peer: string): void {
    if (m.t === 'full') { if (!this.peer || peer === this.peer) { this.peer = null; if (!this.match) this.saved.opponent = null; this.setState('full'); } return; }
    if (m.t === 'hello') return this.meet(m, peer);
    if (peer !== this.peer) return; // strangers get no say
    this.heard = this.now();
    if (this.state !== 'connected' && m.t !== 'bye') this.setState('connected');
    const x = this.match;
    switch (m.t) {
      case 'start':
        if (!this.host && m.game > (x?.number ?? 0)) this.begin(m.game, m.hostColor, m.control);
        return;
      case 'sync': return this.onSync(m);
      case 'want': if (x) this.sync(); return;
      case 'move': return this.onMove(m);
      case 'emote': return this.emit('emote', m.i);
      case 'at': return this.emit('presence', m.p);
      case 'bye': this.peer = null; this.emit('presence', null); return this.setState('left');
      case 'beat': return;
    }
    if (!x || m.game !== x.number) return;
    const them = other(x.mine);
    if (m.t === 'rematch') { this.wants.theirs = true; if (!this.tryRematch()) this.emit('rematch', 'offered'); return; }
    if (x.game.result) return;
    if (m.t === 'resign') x.game.end({ winner: x.mine, reason: 'resign' });
    else if (m.t === 'flag') x.game.end({ winner: x.game.bareKing(x.mine) ? null : x.mine, reason: 'time' });
    else if (m.t === 'claim') x.game.end({ winner: them, reason: 'abandoned' });
    else if (m.t === 'draw') {
      if (m.kind === 'offer') { if (this.drawOffer === 'mine') { this.drawOffer = 'theirs'; this.answerDraw(true); } else { this.drawOffer = 'theirs'; this.emit('draw', 'offered'); } }
      else if (this.drawOffer === 'mine') { this.drawOffer = 'none'; if (m.kind === 'accept') x.game.end({ winner: null, reason: 'agreement' }); else this.emit('draw', 'declined'); }
    }
    this.save();
  }

  private meet(m: Extract<Wire, { t: 'hello' }>, peer: string): void {
    const { saved } = this;
    const user = this.link.user(peer);
    // Two hosts or two guests cannot play. Neither can anyone who is not the player this seat belongs to.
    if ((saved.opponent && saved.opponent !== user) || m.host === this.host) { this.send({ t: 'full' }, peer); return; }
    saved.opponent = user;
    if (!this.greeted.has(peer)) this.hello(peer);
    this.peer = peer;
    this.heard = this.now();
    const x = this.match;
    if (!x) { if (this.host) { if (m.game) this.send({ t: 'want', game: m.game }); else this.startGame(1, saved.pick === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : saved.pick); } }
    else {
      if (x.clock && m.left !== null && m.game === x.number) x.clock.set(other(x.mine), Math.min(m.left, x.clock.control.initial * 4));
      // Whoever knows more shares it. When both know the same number of moves but disagree, the host's record stands.
      const newer = x.number > m.game || (x.number === m.game && (x.game.ply > m.n || (x.game.ply === m.n && !!x.game.result && !m.over)));
      if (newer || (this.host && x.number === m.game && x.game.ply === m.n && x.game.fen !== m.fen)) this.sync();
    }
    if (this.wants.mine && this.match) this.send({ t: 'rematch', game: this.match.number });
    this.setState('connected');
    this.save();
  }

  // ---- games ---------------------------------------------------------------

  private startGame(game: number, hostColor: Color): void {
    this.send({ t: 'start', game, hostColor, control: this.saved.control });
    this.begin(game, hostColor, this.saved.control);
  }
  private begin(number: number, hostColor: Color, control: TimeControl | null): void { this.setUp(new Game(), number, hostColor, control); this.save(); }

  private setUp(game: Game, number: number, hostColor: Color, control: TimeControl | null): void {
    this.match?.clock?.stop();
    this.hostColor = hostColor;
    this.saved.control = control;
    this.drawOffer = 'none';
    this.wants = { mine: false, theirs: false };
    this.flaggedAt = 0;
    this.match = { game, clock: control ? new ChessClock(control, this.now) : null, mine: this.host ? hostColor : other(hostColor), number };
    const { clock } = this.match;
    if (clock) { game.on('move', (rec) => clock.moved(rec.color, !!rec.captured)); game.on('over', () => clock.stop()); }
    this.emit('start', this.match);
  }

  private tryRematch(): boolean {
    if (!this.wants.mine || !this.wants.theirs) return false;
    if (this.host) this.startGame(this.match!.number + 1, other(this.hostColor));
    return true;
  }

  private onMove(m: Extract<Wire, { t: 'move' }>): void {
    const x = this.match;
    if (!x || m.game !== x.number || m.n <= x.game.ply) return; // an echo of something already played
    if (m.n > x.game.ply + 1) return this.send({ t: 'want', game: x.number }); // one went missing
    if (x.game.turn === x.mine || x.game.result) return; // out of turn
    const rec = x.game.move({ from: m.from, to: m.to, promotion: m.promotion } as MoveInput);
    if (!rec || x.game.fen !== m.fen) { if (this.host) this.sync(); else this.send({ t: 'want', game: x.number }); return; }
    // Trust their stopwatch, within reason: it may not show more than ours does plus some network delay.
    if (x.clock && m.left !== null) x.clock.set(rec.color, Math.max(0, Math.min(m.left, x.clock.remaining(rec.color) + 3000)));
    this.endOffer();
    this.save();
  }

  private endOffer(): void { if (this.drawOffer !== 'none') { this.drawOffer = 'none'; this.emit('draw', 'none'); } }

  private snapshot(): SyncState | null {
    const x = this.match;
    if (!x) return null;
    const left: Left | null = x.clock ? { w: x.clock.remaining('w'), b: x.clock.remaining('b') } : null;
    return { game: x.number, hostColor: this.hostColor, control: x.clock?.control ?? null, moves: x.game.moves(), fen: x.game.fen, left, result: x.game.result };
  }
  private sync(): void { const s = this.snapshot(); if (s) this.send({ t: 'sync', ...s }); }

  private onSync(m: { t: 'sync' } & SyncState): void {
    const x = this.match;
    if (x && m.game < x.number) return;
    // The host only accepts history that continues its own. The guest accepts the host's record.
    if (this.host && x && m.game === x.number && !x.game.moves().every((a, i) => a.from === m.moves[i]?.from && a.to === m.moves[i]?.to && a.promotion === m.moves[i]?.promotion)) return this.sync();
    this.adopt(m, false);
    this.save();
  }

  /** Rebuilds a game by replaying its moves. Refuses the whole thing if any move is illegal. */
  private adopt(s: SyncState, fromDisk: boolean): boolean {
    const x = this.match, same = x && x.number === s.game && this.hostColor === s.hostColor;
    const game = same ? x.game : new Game();
    if (!game.replay(s.moves, s.result)) return false;
    if (!same) this.setUp(game, s.game, s.hostColor, s.control);
    const m = this.match!;
    if (m.clock && s.left) {
      const mine = same && !fromDisk ? m.clock.remaining(m.mine) : null;
      m.clock.set('w', s.left.w); m.clock.set('b', s.left.b);
      if (mine !== null) m.clock.set(m.mine, mine);
      if (this.connected && !game.result && game.ply) m.clock.resume(game.turn);
    }
    if (game.result) m.clock?.stop();
    if (same && game.result) this.emit('start', m);
    return true;
  }

  private save(): void { if (this.closed) return; this.stored = this.now(); this.saved.sync = this.snapshot(); this.saved.at = Date.now(); this.store(this.saved); }
}
