import { Emitter } from '../core/emitter';
import { dist, pointToSquare, smooth, squareToPoint, type BoardPoint } from '../core/board-math';
import type { LegalMove, MoveInput, Promotion, Square } from '../core/game';
import type { InputEvent, InputSource } from './types';

export interface InteractionRules {
  /** Legal moves for the local player right now. Empty when it is not their turn. */
  legal(): readonly LegalMove[];
  confirmMoves(): boolean;
}

export interface Held {
  from: Square;
  source: InputSource;
  moves: LegalMove[];
  /** Selected by a tap, waiting for a second tap. The piece stays on its square. */
  selected: boolean;
  /** Raw aim, and the same aim after magnetic snapping. */
  aim: BoardPoint;
  pos: BoardPoint;
  /** Square under the piece: legal, illegal, its own, or null off the board. */
  target: Square | null;
  targetSince: number;
  legal: boolean;
  /** Last legal or home square the piece rested on, for releases that wobble. */
  settled: { square: Square; at: number } | null;
}

export type Phase = 'idle' | 'held' | 'promotion' | 'confirm';

interface InteractionEvents {
  grab: { square: Square; source: InputSource };
  /** The piece goes back to its square. `illegal` means it was dropped somewhere it cannot go. */
  return: { square: Square; illegal: boolean };
  target: { square: Square | null; legal: boolean };
  promotion: { from: Square; to: Square };
  confirm: MoveInput;
  commit: MoveInput;
  phase: Phase;
}

interface Tuning {
  /** Reach of a movable piece or legal square, in squares. 0 means exact squares only. */
  reach: number;
  /** How much closer a neighbour must be before the target changes. */
  stick: number;
  /** How long a piece must rest before letting go counts, in ms. */
  settle: number;
  /** After leaving a settled square, a release within this time still lands there. */
  wobble: number;
  magnet: number;
}

const TUNING: Record<InputSource, Tuning> = {
  mouse: { reach: 0, stick: 0, settle: 0, wobble: 0, magnet: 0.45 },
  touch: { reach: 0.62, stick: 0.12, settle: 0, wobble: 0, magnet: 0.5 },
  keyboard: { reach: 0, stick: 0, settle: 0, wobble: 0, magnet: 0 },
  hand: { reach: 0.8, stick: 0.22, settle: 130, wobble: 260, magnet: 0.68 },
};

/** Picks the nearest candidate, but keeps the current one until another is clearly closer. */
export function stickyNearest(p: BoardPoint, candidates: Iterable<Square>, current: Square | null, reach: number, stick: number): Square | null {
  let best: Square | null = null, bestD = Infinity, currentD = Infinity;
  for (const sq of candidates) {
    const d = dist(p, squareToPoint(sq));
    if (sq === current) currentD = d;
    if (d < bestD) { bestD = d; best = sq; }
  }
  if (currentD <= reach + stick && currentD - bestD < stick) return current;
  return bestD <= reach ? best : null;
}

/**
 * Turns input events into moves. Knows nothing about cameras, meshes or DOM:
 * the renderer reads `held` and `hover` every frame, and the app listens for `commit`.
 */
export class Interaction extends Emitter<InteractionEvents> {
  phase: Phase = 'idle';
  hover: Square | null = null;
  source: InputSource = 'mouse';
  held: Held | null = null;
  pending: MoveInput | null = null;

  constructor(private rules: InteractionRules) { super(); }

  handle(e: InputEvent): void {
    if (this.phase === 'promotion' || this.phase === 'confirm') {
      if (e.type === 'cancel' && e.source === this.source) this.abandon();
      return;
    }
    if (this.held && this.held.source !== e.source) {
      // Another device may take over by grabbing. Its idle hovering is ignored.
      if (e.type !== 'grab') return;
      if (!this.held.selected) this.abandon();
      else this.held.source = e.source;
    }
    this.source = e.source;
    switch (e.type) {
      case 'hover': return this.onHover(e);
      case 'grab': return this.onGrab(e);
      case 'move': return this.onMove(e);
      case 'release': return this.onRelease(e);
      case 'cancel': this.hover = null; return this.abandon();
    }
  }

  choosePromotion(piece: Promotion): void {
    if (this.phase !== 'promotion' || !this.pending) return;
    this.pending = { ...this.pending, promotion: piece };
    this.confirmOrCommit(this.pending);
  }

  confirm(): void { if (this.phase === 'confirm' && this.pending) this.commit(this.pending); }

  /** Puts the piece back and forgets any unfinished choice. */
  abandon(illegal = false): void {
    const from = this.held?.from ?? this.pending?.from;
    this.held = null;
    this.pending = null;
    this.setPhase('idle');
    if (from) this.emit('return', { square: from, illegal });
  }

  /** Call when the position changed underneath, for example after undo or a resync. */
  refresh(): void {
    const from = this.held?.from ?? this.pending?.from;
    if (from && !this.rules.legal().some((m) => m.from === from)) this.abandon();
    else if (this.held) this.held.moves = this.rules.legal().filter((m) => m.from === this.held!.from);
    this.hover = null;
  }

  /** The square a grab would pick up from this aim. */
  private pick(e: InputEvent): Square | null {
    const movable = new Set(this.rules.legal().map((m) => m.from));
    if (e.square !== undefined) return e.square && movable.has(e.square) ? e.square : null;
    if (!e.point) return null;
    const t = TUNING[e.source];
    if (!t.reach) { const sq = pointToSquare(e.point); return sq && movable.has(sq) ? sq : null; }
    return stickyNearest(e.point, movable, this.hover, t.reach, t.stick);
  }

  private onHover(e: InputEvent): void {
    this.hover = this.pick(e);
    if (this.held?.selected) this.aim(e);
  }

  private onGrab(e: InputEvent): void {
    const sq = this.pick(e);
    if (this.held?.selected) {
      this.aim(e);
      const target = this.held.target;
      if (target && this.held.moves.some((m) => m.to === target)) return this.finish(target);
      const same = sq === this.held.from;
      this.abandon();
      if (same) return;
    }
    if (!sq) return;
    const home = squareToPoint(sq);
    this.hover = null;
    this.held = {
      from: sq, source: e.source, moves: this.rules.legal().filter((m) => m.from === sq), selected: false,
      aim: home, pos: home, target: sq, targetSince: e.time, legal: false, settled: { square: sq, at: e.time },
    };
    this.setPhase('held');
    this.emit('grab', { square: sq, source: e.source });
  }

  private onMove(e: InputEvent): void { if (this.held && !this.held.selected) this.aim(e); }

  private onRelease(e: InputEvent): void {
    const h = this.held;
    if (!h || h.selected) return;
    if (e.point || e.square !== undefined) this.aim(e);
    if (e.tap) {
      h.selected = true;
      h.pos = squareToPoint(h.from);
      return;
    }
    const t = TUNING[h.source];
    let to = h.target && e.time - h.targetSince >= t.settle ? h.target : null;
    // Opening the fingers nudges the aim. Trust the square the piece was resting on just before.
    if (h.settled && h.settled.square !== to && e.time - h.settled.at <= t.wobble) to = h.settled.square;
    if (to === h.from) return this.abandon();
    if (to && h.moves.some((m) => m.to === to)) return this.finish(to);
    this.abandon(h.target !== null && !h.legal && h.target !== h.from);
  }

  private aim(e: InputEvent): void {
    const h = this.held!;
    const t = TUNING[e.source];
    const legal = h.moves.map((m) => m.to);
    const point = e.point ?? (e.square ? squareToPoint(e.square) : null);
    let target: Square | null;
    if (!point) target = null;
    else if (e.square && (!e.point || legal.includes(e.square) || e.square === h.from)) target = e.square;
    else {
      const exact = pointToSquare(point);
      target = t.reach ? stickyNearest(point, [...legal, h.from], h.target, t.reach, t.stick) ?? exact : exact;
    }
    if (point) h.aim = point;
    const isLegal = target !== null && legal.includes(target);
    if (target !== h.target) {
      h.target = target;
      h.targetSince = e.time;
      h.legal = isLegal;
      this.emit('target', { square: target, legal: isLegal });
    }
    h.legal = isLegal;
    if (target && (isLegal || target === h.from) && e.time - h.targetSince >= t.settle) h.settled = { square: target, at: e.time };
    h.pos = { ...h.aim };
    if (target && (isLegal || target === h.from) && t.magnet) {
      const c = squareToPoint(target);
      const pull = smooth(1 - dist(h.aim, c) / t.magnet / 1.5) * 0.92;
      h.pos = { x: h.aim.x + (c.x - h.aim.x) * pull, z: h.aim.z + (c.z - h.aim.z) * pull };
    }
  }

  private finish(to: Square): void {
    const h = this.held!;
    const move = h.moves.find((m) => m.to === to)!;
    h.pos = squareToPoint(to);
    h.target = to;
    h.legal = true;
    this.pending = { from: h.from, to };
    if (move.promotion) {
      this.setPhase('promotion');
      this.emit('promotion', { from: h.from, to });
    } else this.confirmOrCommit(this.pending);
  }

  private confirmOrCommit(move: MoveInput): void {
    if (!this.rules.confirmMoves()) return this.commit(move);
    this.setPhase('confirm');
    this.emit('confirm', move);
  }

  private commit(move: MoveInput): void {
    this.held = null;
    this.pending = null;
    this.setPhase('idle');
    this.emit('commit', move);
  }

  private setPhase(p: Phase): void {
    if (this.phase === p) return;
    this.phase = p;
    this.emit('phase', p);
  }
}
