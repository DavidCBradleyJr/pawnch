import { Director } from './anim/director';
import { Game, other, type Color, type MoveInput, type MoveRecord, type Square } from './core/game';
import { ChessClock, type TimeControl } from './core/clock';
import { effectiveFights, SettingsStore, type Settings } from './core/settings';
import { HandMode } from './hand/hand-mode';
import { Audio } from './audio/audio';
import { canRecord, ClipRecorder, type Shape } from './clip/recorder';
import { DebugPanel, clipDialog, menuDialog } from './ui/extras';
import { Interaction } from './input/interaction';
import { KeyboardInput } from './input/keyboard';
import { PointerInput } from './input/pointer';
import type { InputEvent } from './input/types';
import { BoardView } from './render/board-view';
import { COLORBLIND, STANDARD } from './render/palette';
import { Stage, type QualityLevel } from './render/stage';
import { Dialogs } from './ui/dialogs';
import { h } from './ui/dom';
import { Hud, material, type HudAction } from './ui/hud';
import { Online } from './ui/online';
import type { Presence } from './net/protocol';
import { Npc } from './npc/npc';
import type { Level } from './npc/choose';
import { endText, home, promotionDialog, settingsDialog } from './ui/screens';

export interface Player { name: string; note?: string }

/** One game in progress. `mine` lists the colours this device controls. */
export interface Match {
  kind: 'local' | 'npc' | 'net';
  game: Game;
  mine: Color[];
  players: Record<Color, Player>;
  clock: ChessClock | null;
}

/** Connects the modules. Each one stays unaware of the others. */
export class App {
  readonly settings = new SettingsStore();
  readonly stage: Stage;
  readonly view: BoardView;
  readonly director: Director;
  readonly interaction: Interaction;
  readonly dialogs: Dialogs;
  readonly hud: Hud;
  readonly keyboard: KeyboardInput;
  readonly hand: HandMode;
  readonly online: Online;
  readonly audio: Audio;
  private recorder: ClipRecorder;
  private debug: DebugPanel;
  match: Match | null = null;
  private npc: Npc | null = null;
  /** Starts the same kind of game again. */
  again: () => void = () => home(this);
  private toasts = h('div', { class: 'toasts', role: 'alert' });
  private prompt = h('div', { class: 'prompt', 'aria-hidden': 'true' }, 'Swipe to finish');
  private last = performance.now();

  constructor(canvas: HTMLCanvasElement, ui: HTMLElement) {
    const palette = this.settings.values.colorblind ? COLORBLIND : STANDARD;
    this.stage = new Stage(canvas, palette);
    this.view = new BoardView(this.stage, palette);
    this.director = new Director(this.stage, this.view, () => this.fights);
    this.audio = new Audio(() => this.settings.values);
    this.director.sound = (c, g) => this.audio.play(c, g);
    this.recorder = new ClipRecorder(this);
    this.debug = new DebugPanel(this, ui);
    this.dialogs = new Dialogs(ui);
    this.hud = new Hud(ui, (a) => this.action(a));
    ui.append(this.toasts, this.prompt);

    this.interaction = new Interaction({
      // Nothing can be picked up while a fight covers the board. A tap skips the fight.
      legal: () => (this.myTurn && !this.view.fighting ? this.match!.game.legal : []),
      confirmMoves: () => this.settings.values.confirmMoves,
    });
    this.interaction.on('commit', (m) => this.play(m));
    this.interaction.on('promotion', () => promotionDialog(this));
    this.interaction.on('confirm', () => this.askConfirm());

    this.interaction.on('grab', () => this.audio.play('lift'));
    this.interaction.on('return', () => this.audio.play('return'));
    this.view.on('land', ({ type }) => this.audio.play('place', { p: 0.7, n: 0.85, b: 0.85, r: 1, q: 1, k: 1 }[type]));

    const sink = (e: InputEvent) => this.feed(e);
    this.keyboard = new KeyboardInput({
      enabled: () => !!this.match && !this.dialogs.open,
      side: () => this.stage.side,
      isHolding: () => !!this.interaction.held,
      intercept: () => this.skipFight(),
      active: () => this.hand.standDown(),
    }, sink);
    this.hand = new HandMode(this, ui);
    this.online = new Online(this, ui);
    new PointerInput(canvas, {
      boardPoint: (x, y) => this.stage.boardPoint(x, y),
      pickPiece: (x, y, f) => this.view.pick(x, y, f),
      orbit: (dx, dy) => this.stage.orbit(dx, dy),
      zoom: (f) => this.stage.zoom(f),
    }, {
      interesting: (sq) => this.interesting(sq),
      isHolding: () => !!this.interaction.held,
      intercept: (phase, e) => this.fightGesture(phase, e.clientX, e.clientY),
      active: () => { this.keyboard.cursor = null; this.hand.standDown(); },
    }, sink);

    this.view.on('settled', (rec) => { this.refresh(); if (rec.check && !rec.checkmate) this.audio.play('check'); });
    addEventListener('keydown', (e) => { if (e.key === '`') this.settings.set('debug', !this.settings.values.debug); });
    this.settings.on('change', (k) => this.applySetting(k));
    addEventListener('resize', () => this.layout());
    document.addEventListener('visibilitychange', () => { this.last = performance.now(); });
    for (const k of ['view', 'quality'] as const) this.applySetting(k);
    this.showBoard(new Game());
  }

  /** The one way in for every kind of input. */
  feed(e: InputEvent): void {
    // A pinch is a hand's tap: it skips a fight.
    if (e.source === 'hand' && e.type === 'grab' && this.skipFight()) return;
    if (e.type !== 'grab') this.pointer = { at: e.point, time: performance.now() };
    if (!this.recorder.active) this.interaction.handle(e);
  }

  start(): void {
    void this.view.factory.load().then(() => { if (!this.view.fighting) this.restoreBoard(true); }, () => this.toast('A custom piece model could not be loaded.', true));
    this.layout();
    home(this);
    void this.online.resumeFromAddress();
    this.stage.renderer.setAnimationLoop(() => this.frame());
  }

  // ---- match -------------------------------------------------------------

  get myTurn(): boolean {
    const m = this.match;
    return !!m && !m.game.result && m.mine.includes(m.game.turn) && (m.kind !== 'net' || this.online.connected);
  }

  /** The player chose the webcam for the next game. */
  wantHand = false;

  begin(match: Match, side: Color): void {
    this.endMatch();
    this.match = match;
    this.dialogs.closeAll();
    this.director.reset();
    this.stage.setSide(side);
    this.showBoard(match.game);
    this.offs = [
      match.game.on('move', (rec) => this.onMove(rec)),
      match.game.on('reset', () => { if (this.recorder.active) return; this.showBoard(match.game); this.interaction.refresh(); }),
      match.game.on('over', () => this.onOver()),
    ];
    this.hud.show(true);
    this.audio.play('start');
    this.layout();
    this.refresh();
    if (match.game.result) this.onOver();
    else if (this.wantHand) void this.hand.enable();
    this.wantHand = false;
  }
  private offs: (() => void)[] = [];

  startLocal(fen?: string, control?: TimeControl): void {
    this.again = () => this.startLocal(fen, control);
    this.begin({ kind: 'local', game: new Game(fen), mine: ['w', 'b'], players: { w: { name: 'White' }, b: { name: 'Black' } }, clock: control ? new ChessClock(control) : null }, 'w');
  }

  startNpc(level: Level, pick: Color | 'random'): void {
    const mine: Color = pick === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : pick;
    const game = new Game();
    const label = level[0].toUpperCase() + level.slice(1);
    const players = { [mine]: { name: 'You' }, [other(mine)]: { name: 'Computer', note: label } } as Record<Color, Player>;
    this.begin({ kind: 'npc', game, mine: [mine], players, clock: null }, mine);
    this.again = () => this.startNpc(level, pick);
    this.npc = new Npc(game, other(mine), level, (m) => {
      this.toast(`The chess engine stopped: ${m}. Start a new game to try again.`, true, 8000);
    });
    game.on('move', () => this.npc?.wake());
    this.npc.wake();
  }

  private undo(): void {
    this.interaction.abandon();
    if (this.npc?.undo()) { this.view.hint = null; this.npc.wake(); }
  }

  private async hint(): Promise<void> {
    const npc = this.npc, ply = this.match?.game.ply;
    if (!npc || !this.myTurn) return;
    try {
      const m = await npc.hint();
      if (this.npc === npc && this.match?.game.ply === ply) this.view.hint = m;
    } catch { this.toast('No hint this time. The chess engine did not answer.', true); }
  }

  endMatch(): void {
    if (!this.match) return;
    for (const off of this.offs.splice(0)) off();
    this.interaction.abandon();
    if (this.match.kind !== 'net') this.match.clock?.stop();
    this.npc?.dispose();
    this.npc = null;
    this.match = null;
    this.view.finish();
    this.view.hint = null;
    this.view.remote = null;
  }

  quitToMenu(): void {
    this.wantHand = false;
    this.hand.disable();
    this.online.leave();
    this.endMatch();
    this.hud.show(false);
    this.dialogs.closeAll();
    this.layout();
    home(this);
  }

  private play(m: MoveInput): void {
    if (this.match?.kind === 'net') this.online.session?.play(m);
    else this.match?.game.move(m);
  }

  private onMove(rec: MoveRecord): void {
    const m = this.match!;
    if (m.kind !== 'net') m.clock?.moved(rec.color, !!rec.captured);
    this.view.hint = null;
    if (!this.recorder.active) this.view.applyMove(rec);
    this.interaction.refresh();
    this.refresh();
  }

  private onOver(): void {
    if (this.match?.kind !== 'net') this.match?.clock?.stop();
    this.interaction.abandon();
    this.refresh();
    const result = this.match!.game.result!;
    const match = this.match;
    const show = () => { if (this.match === match) { this.dialogs.show({ kind: 'over', body: endText(this, result) }); this.online.rematchButton(); } };
    const { winner, reason } = result;
    setTimeout(() => this.audio.play(reason === 'checkmate' ? 'mate' : winner ? 'fall' : 'draw'), this.view.busy ? 1600 : 0);
    if (this.view.busy) { const off = this.view.on('settled', () => { off(); setTimeout(show, 700); }); } else setTimeout(show, 700);
  }

  /** Redraws the real position after something else used the board. */
  restoreBoard(rebuild = false): void {
    const g = this.match?.game ?? new Game();
    if (rebuild) this.view.sync([], false);
    this.view.sync(g.board(), false);
    const last = g.last;
    if (last?.checkmate) { const k = this.view.at(g.kingSquare(g.turn)); if (k) k.fallen = true; }
    this.interaction.refresh();
    this.refresh();
  }

  get canClip(): boolean { return canRecord() && !!this.director.last && !this.view.fighting && !this.recorder.active; }
  film(shape: Shape, onprogress: (u: number) => void): Promise<File> { return this.recorder.record(this.director.last!, this.director.before, shape, onprogress); }

  pgn(): string {
    const m = this.match!, name = (c: Color) => m.players[c].name + (m.players[c].note ? ` (${m.players[c].note})` : '');
    return m.game.pgn({ Event: m.kind === 'npc' ? 'Pawnch game against the computer' : 'Pawnch game', Date: new Date().toISOString().slice(0, 10).replaceAll('-', '.'), White: name('w'), Black: name('b') });
  }

  private showBoard(g: Game): void { this.view.sync(g.board()); this.refresh(); }

  /** Brings the decorations and HUD in line with the game. Cheap enough to call often. */
  refresh(): void {
    const m = this.match;
    if (!m) { this.view.status = { last: null, checked: null, responders: [] }; return; }
    const g = m.game, checked = g.inCheck && !this.view.fighting;
    this.view.status = {
      last: g.last ?? null,
      checked: checked ? g.kingSquare(g.turn) : null,
      responders: checked && this.myTurn ? [...new Set(g.legal.map((l) => l.from))] : [],
    };
    const mat = material(g.history);
    const corner = (c: Color) => ({ ...m.players[c], clock: m.clock ? m.clock.remaining(c) : null, active: !g.result && g.turn === c, ...mat[c] });
    this.hud.update({ side: this.stage.side, white: corner('w'), black: corner('b'), status: this.statusText(), moves: g.history, buttons: this.actions(), pressed: this.pressed() });
  }

  private statusText(): string {
    const m = this.match!, g = m.game;
    if (m.kind === 'net' && !g.result && !this.online.connected) return 'Waiting for connection';
    if (g.result) return g.result.winner ? `${g.result.winner === 'w' ? 'White' : 'Black'} wins` : 'Draw';
    const who = m.kind === 'npc' && !this.myTurn ? 'Computer is thinking' : m.kind === 'local' ? (g.turn === 'w' ? 'White to move' : 'Black to move') : this.myTurn ? 'Your move' : `${m.players[g.turn].name} to move`;
    return g.inCheck ? `Check. ${who}` : who;
  }

  private actions(): Set<HudAction> {
    const s = new Set<HudAction>(['hand', 'view', 'settings', 'menu']);
    const m = this.match;
    if (!m) return s;
    if (this.canClip) s.add('clip');
    if (!m.game.result) s.add('resign');
    if (m.kind === 'net' && this.online.connected) { s.add('emote'); if (!m.game.result) s.add('draw'); }
    if (m.kind === 'npc' && m.game.ply > (m.mine[0] === 'w' ? 0 : 1)) s.add('undo');
    if (m.kind === 'npc' && this.myTurn) s.add('hint');
    return s;
  }
  private pressed(): Set<HudAction> {
    const s = new Set<HudAction>();
    if (this.settings.values.view === 'top') s.add('view');
    if (this.hand.enabled) s.add('hand');
    return s;
  }

  /** Hand mode went on or off: switch between the free and the steep, locked camera. */
  handChanged(): void { this.updateCamera(); this.refresh(); }

  action(a: HudAction): void {
    const s = this.settings;
    switch (a) {
      case 'hand': return this.hand.toggle();
      case 'view': return s.set('view', s.values.view === 'top' ? 'arena' : 'top');
      case 'settings': return settingsDialog(this);
      case 'menu': return menuDialog(this);
      case 'clip': return clipDialog(this);
      case 'resign': return this.askResign();
      case 'draw': return this.online.session?.offerDraw();
      case 'emote': return this.online.emotes();
      case 'undo': return this.undo();
      case 'hint': return void this.hint();
    }
  }

  // ---- questions ---------------------------------------------------------

  ask(kind: string, title: string, text: string, choices: [string, () => void, string?][]): void {
    this.dialogs.show({ kind, title, dismissible: false, body: [h('p', {}, text), h('div', { class: 'actions' }, choices.map(([label, fn, cls]) =>
      h('button', { type: 'button', class: `btn ${cls ?? ''}`, onclick: () => { this.dialogs.close(kind); fn(); } }, label)))] });
  }

  private askConfirm(): void {
    const { from, to } = this.interaction.pending!;
    this.ask('confirm', `Play ${from} to ${to}?`, '', [['Play it', () => this.interaction.confirm(), 'primary'], ['Take it back', () => this.interaction.abandon()]]);
  }
  private askResign(): void {
    this.ask('resign', 'Resign this game?', 'Your opponent gets the win.', [
      ['Resign', () => this.resign(), 'primary'], ['Keep playing', () => undefined]]);
  }
  askLeave(): void {
    if (!this.match || this.match.game.result) return this.quitToMenu();
    this.ask('leave', 'Leave this game?', this.match.kind === 'net' ? 'You can come back to it from the menu or with the same link.' : 'This game will not be saved.', [
      ['Leave', () => this.quitToMenu(), 'primary'], ['Stay', () => undefined]]);
  }
  protected resign(): void {
    const m = this.match;
    if (!m) return;
    if (m.kind === 'net') return this.online.session?.resign();
    const loser = m.mine.length === 1 ? m.mine[0] : m.game.turn;
    m.game.end({ winner: other(loser), reason: 'resign' });
  }

  /** What this player's hand or pointer is doing, for the opponent to see. */
  pointing(): Presence | null {
    const i = this.interaction, h = i.held, round = (n: number) => Math.round(n * 100) / 100;
    const hand = this.hand.active ? this.hand.input.view : null, shown = hand && hand.visible && !hand.lost;
    const at = h && !h.selected ? h.pos : shown ? hand.aim : performance.now() - this.pointer.time < 4000 ? this.pointer.at : null;
    if (!at) return null;
    return { x: round(at.x), z: round(at.z), ...(h && !h.selected ? { from: h.from } : {}), ...(shown ? { hand: hand.shape.flatMap((p) => [round(p.x), round(p.y)]), pinch: round(hand.pinch) } : {}) };
  }
  private pointer: { at: { x: number; z: number } | null; time: number } = { at: null, time: 0 };

  toast(text: string, bad = false, ms = 3600): void {
    const t = h('div', { class: bad ? 'toast bad' : 'toast' }, text);
    this.toasts.append(t);
    if (this.toasts.children.length > 3) this.toasts.firstElementChild!.remove();
    setTimeout(() => t.remove(), ms);
  }

  // ---- input helpers -----------------------------------------------------

  private interesting(sq: Square): boolean {
    const i = this.interaction;
    if (i.held?.selected && i.held.moves.some((m) => m.to === sq)) return true;
    return this.myTurn && !this.view.fighting && this.match!.game.legalFrom(sq).length > 0;
  }

  /** While a fight plays, a tap skips it and a swipe can land the final blow. */
  private fightGesture(phase: 'down' | 'move' | 'up', x: number, y: number): boolean {
    if (!this.view.fighting) { this.gesture = null; return false; }
    if (phase === 'down') this.gesture = { x, y, far: false };
    const g = this.gesture;
    if (!g) return true;
    const dx = x - g.x, dy = y - g.y;
    if (Math.hypot(dx, dy) > 14) g.far = true;
    if (Math.hypot(dx, dy) > 45 && this.director.swipe(dx, dy)) { g.x = x; g.y = y; }
    if (phase === 'up') { this.gesture = null; if (!g.far) this.skipFight(); }
    return true;
  }
  private gesture: { x: number; y: number; far: boolean } | null = null;

  /** A quick flick of the tracked hand counts as a swipe. */
  private handSwipe(): void {
    const v = this.hand.input.view, was = this.lastAim, flip = this.stage.side === 'w' ? 1 : -1;
    this.lastAim = { ...v.aim };
    if (this.director.swipeOpen && this.hand.active && !v.lost && v.speed > 12) this.director.swipe((v.aim.x - was.x) * flip, (v.aim.z - was.z) * flip);
  }
  private lastAim = { x: 0, z: 0 };

  private skipFight(): boolean {
    if (!this.view.fighting) return false;
    this.view.skipFight();
    return true;
  }

  // ---- settings and frame ------------------------------------------------

  private applySetting(k: keyof Settings): void {
    const v = this.settings.values;
    if (k === 'colorblind') this.view.setPalette(v.colorblind ? COLORBLIND : STANDARD);
    if (k === 'view') this.updateCamera();
    if (k === 'grabStyle' || k === 'calibration' || k === 'showCamera') this.hand.applySettings();
    if (/^(sfx|ambience)/.test(k)) this.audio.apply();
    if (k === 'quality') {
      const phone = matchMedia('(pointer: coarse)').matches;
      const fixed = { low: 0, medium: 1, high: 2 }[v.quality as string] as QualityLevel | undefined;
      this.stage.setQuality(fixed ?? (phone ? 1 : 2), fixed !== undefined);
    }
    this.refresh();
  }
  get fights() { return effectiveFights(this.settings.values); }

  private updateCamera(): void {
    const top = this.settings.values.view === 'top';
    this.stage.setMode(top ? 'top' : this.hand.enabled ? 'hand' : 'arena');
    this.view.setFlat(top);
  }

  layout(): void { this.stage.insets = this.hud.insets(); this.stage.resize(); }

  private frame(): void {
    const now = performance.now(), ms = now - this.last;
    this.last = now;
    const dt = Math.min(ms / 1000, 0.1), t = now / 1000;
    const phone = matchMedia('(pointer: coarse)').matches;
    if (!this.recorder.active) this.stage.adapt(ms, phone ? 30 : 52);
    // Tracking always runs slower than drawing, and gives way first when the device struggles.
    this.hand.tracker.minGap = this.stage.fps < (phone ? 28 : 45) ? 62 : phone ? 48 : 30;
    if (this.recorder.active) { this.recorder.frame(dt, t); return; }
    this.tick(dt, t);
    this.stage.render();
  }

  private tick(dt: number, t: number): void {
    const m = this.match;
    if (m?.clock && !m.game.result) this.tickClock(m, m.clock);
    this.online.update(dt, t);
    if (this.npc) this.view.remote = this.npc.update(dt, this.view.busy);
    this.view.extraShadows.length = 0;
    this.hand.update(dt, performance.now());
    this.handSwipe();
    this.stage.orbitLocked = this.hand.active;
    this.view.keyboardCursor = this.keyboard.cursor;
    this.view.update(dt, t, this.interaction);
    this.director.update(dt);
    this.debug.update(dt);
    this.prompt.hidden = !(this.director.swipeOpen && this.director.roomy);
    if (!m) this.stage.orbit(-dt * 12, 0);
    this.stage.update(dt, t);
  }

  private tickClock(m: Match, clock: ChessClock): void {
    for (const c of ['w', 'b'] as const) {
      const left = clock.remaining(c);
      this.hud.setClock(c, left);
      if (left <= 0 && m.kind !== 'net') m.game.end({ winner: m.game.bareKing(other(c)) ? null : other(c), reason: 'time' });
    }
  }
}
