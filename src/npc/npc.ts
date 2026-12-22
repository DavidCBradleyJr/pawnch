import { squareToPoint, smooth } from '../core/board-math';
import { other, type Color, type Game, type MoveInput } from '../core/game';
import type { RemoteHold } from '../render/board-view';
import { chooseHuman, fromUci, HUMAN, STRONG, thinkingTime, toUci, type Level } from './choose';
import { Engine, workerIo } from './engine';

const LIFT = 0.28, CARRY = 0.42, SETTLE = 0.16;

/** The computer opponent. Thinks at once, then waits for the stage to be clear before it reaches for a piece. */
export class Npc {
  private engine: Engine | null = null;
  private turn = 0;
  private plan: { move: MoveInput; readyAt: number } | null = null;
  private carry: { move: MoveInput; t: number } | null = null;

  constructor(readonly game: Game, readonly color: Color, readonly level: Level, private onfail: (message: string) => void) {}

  /** Call after every change to the game. */
  wake(): void {
    const id = ++this.turn;
    this.plan = this.carry = null;
    if (this.game.result || this.game.turn !== this.color) return;
    const last = this.game.last, start = performance.now();
    const recapture = !!last?.captured && this.game.legal.some((m) => m.to === last.to && m.capture);
    const readyAt = start + thinkingTime(this.game.legal.length, recapture, this.game.ply);
    void this.think().then((move) => { if (id === this.turn) this.plan = { move, readyAt }; }, (e: Error) => { if (id === this.turn && e.message !== 'closed') this.onfail(e.message); });
  }

  private get uci(): Engine { return (this.engine ??= new Engine(workerIo(new URL('engine/stockfish-19-lite-single.js', document.baseURI).href))); }
  private position() { return { startFen: this.game.startFen, moves: this.game.moves().map(toUci) }; }

  private async think(): Promise<MoveInput> {
    const fen = this.game.fen, at = this.position();
    if (this.level === 'easy' || this.level === 'medium') {
      const p = HUMAN[this.level];
      return fromUci(chooseHuman(fen, await this.uci.analyse({ ...at, multipv: p.multipv, depth: p.depth, movetime: p.movetime, shallowDepth: p.shallowDepth }), p));
    }
    return fromUci((await this.uci.analyse({ ...at, ...STRONG[this.level] })).best);
  }

  async hint(): Promise<MoveInput> { return fromUci((await this.uci.analyse({ ...this.position(), movetime: 900 })).best); }

  /** Lifts, carries and sets down the chosen piece. Returns what the board should show in hand. */
  update(dt: number, stageBusy: boolean): RemoteHold | null {
    if (this.plan && !stageBusy && performance.now() >= this.plan.readyAt) { this.carry = { move: this.plan.move, t: 0 }; this.plan = null; }
    if (!this.carry) return null;
    const c = this.carry, a = squareToPoint(c.move.from), b = squareToPoint(c.move.to);
    c.t += dt;
    if (c.t >= LIFT + CARRY + SETTLE) { this.carry = null; this.game.move(c.move); return null; }
    const u = smooth((c.t - LIFT) / CARRY);
    return { from: c.move.from, x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u };
  }

  /** Takes back the player's last move and any reply to it. */
  undo(): boolean {
    const mine = this.game.turn === other(this.color);
    if (this.game.ply < (mine ? 2 : 1)) return false;
    this.game.undo(mine ? 2 : 1);
    return true;
  }

  dispose(): void { this.turn++; this.plan = this.carry = null; this.engine?.close(); this.engine = null; }
}
