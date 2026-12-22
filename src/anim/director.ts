import type { MoveRecord } from '../core/game';
import { squareToPoint } from '../core/board-math';
import type { Settings } from '../core/settings';
import type { BoardView, Performance, PieceView } from '../render/board-view';
import { Fx } from '../render/fx';
import type { Stage } from '../render/stage';
import { Fight, type FightSpec } from './fight';
import { Finale, type FinaleSpec } from './finale';
import { FightPicker } from './picker';
import type { SoundCue, Theatre } from './scene';

export type Clip = { kind: 'fight'; spec: FightSpec } | { kind: 'finale'; spec: FinaleSpec };
type Show = Fight | Finale;

/** Turns captures and checkmates into cinematics. Reads moves; never writes to the game. */
export class Director {
  readonly fx: Fx;
  /** The last cinematic, kept so it can be replayed as a clip. */
  last: Clip | null = null;
  /** The position when it began. */
  before = '';
  current: Show | null = null;
  sound: (cue: SoundCue, gain: number) => void = () => undefined;
  private picker = new FightPicker();
  private theatre: Theatre;

  constructor(private stage: Stage, private view: BoardView, private mode: () => Settings['fights']) {
    this.fx = new Fx(stage.camera);
    stage.scene.add(this.fx.group);
    this.theatre = { stage, fx: this.fx, factory: view.factory, sound: (c, g = 1) => this.sound(c, g) };
    view.startFight = (a, v, rec) => this.fight(a, v, rec);
    view.startFinale = (a, k, rec) => this.finale(a, k, rec);
  }

  /** A new game: every matchup is new again. */
  reset(): void { this.picker = new FightPicker(); this.last = null; }

  private fight(a: PieceView, v: PieceView, rec: MoveRecord): Performance | null {
    const mode = this.mode();
    const plan = this.picker.pick(a.type, v.type, mode === 'full' ? 'full' : 'fast'), { x, y, z } = a.root.position;
    const spec: FightSpec = { plan, colors: { a: a.color, v: v.color }, start: { x, y, z }, from: squareToPoint(rec.from), at: squareToPoint(v.square), to: squareToPoint(rec.to) };
    this.last = { kind: 'fight', spec };
    this.before = rec.before;
    if (mode === 'off') return null;
    a.root.visible = v.root.visible = false;
    return this.run(new Fight(this.theatre, spec));
  }

  private finale(a: PieceView, k: PieceView, rec: MoveRecord): Performance | null {
    const mode = this.mode();
    const spec: FinaleSpec = { attacker: { type: a.type, color: a.color, ...squareToPoint(a.square) }, king: { color: k.color, ...squareToPoint(k.square) } };
    this.last = { kind: 'finale', spec };
    this.before = rec.after;
    if (mode === 'off') return null;
    a.root.visible = k.root.visible = false;
    return this.run(new Finale(this.theatre, spec, mode === 'fast'));
  }

  private run(show: Show): Performance {
    this.current = show;
    this.view.hidden = (x, z) => show.hides(x, z);
    const end = () => { if (this.current === show) { this.current = null; this.view.hidden = null; } };
    return { update: (dt) => { const on = show.update(dt); if (!on) end(); return on; }, finish: () => { show.finish(); end(); } };
  }

  /** Builds a cinematic again from its description. The caller drives it. */
  replay(clip: Clip): Show {
    const show = clip.kind === 'fight' ? new Fight(this.theatre, clip.spec) : new Finale(this.theatre, clip.spec, false);
    show.held = true;
    return show;
  }

  /** A swipe during the final beat. Returns false if it came at the wrong time. */
  swipe(x: number, y: number): boolean { return this.current?.land(x, y) ?? false; }
  get swipeOpen(): boolean { return this.current?.swipeOpen ?? false; }
  /** Whether there is time to read a prompt. */
  get roomy(): boolean { const c = this.current; return !!c && c.window[1] - c.window[0] > 0.5; }

  update(dt: number): void { this.fx.density = [0.35, 0.7, 1][this.stage.level]; this.fx.update(dt); }
}
