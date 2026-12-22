import type { Color, MoveRecord, PieceSymbol } from '../core/game';
import { tokenUrl } from '../render/pieces/tokens';
import { h, icon } from './dom';

export interface CornerState { name: string; note?: string; clock: number | null; active: boolean; captured: PieceSymbol[]; lead: number }
export interface HudState {
  side: Color;
  white: CornerState;
  black: CornerState;
  status: string;
  moves: readonly MoveRecord[];
  buttons: Set<HudAction>;
  pressed: Set<HudAction>;
}
export type HudAction = 'menu' | 'hand' | 'view' | 'undo' | 'hint' | 'draw' | 'resign' | 'emote' | 'clip' | 'settings';

const LABELS: Record<HudAction, [string, string]> = {
  hand: ['hand', 'Hand'], view: ['view', 'View'], undo: ['undo', 'Undo'], hint: ['hint', 'Hint'], draw: ['draw', 'Draw'], resign: ['flag', 'Resign'],
  emote: ['smile', 'Emote'], clip: ['clip', 'Save clip'], settings: ['settings', 'Settings'], menu: ['menu', 'Menu'],
};
const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export function formatClock(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  if (s < 20) return `0:${s.toFixed(1).padStart(4, '0')}`;
  const t = Math.ceil(s);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

/** Captured pieces and the material lead, from move history. Promotions count too. */
export function material(moves: readonly MoveRecord[]): Record<Color, { captured: PieceSymbol[]; lead: number }> {
  const out = { w: { captured: [] as PieceSymbol[], lead: 0 }, b: { captured: [] as PieceSymbol[], lead: 0 } };
  let net = 0;
  for (const m of moves) {
    const s = m.color === 'w' ? 1 : -1;
    if (m.captured) { out[m.color].captured.push(m.captured); net += s * VALUE[m.captured]; }
    if (m.promotion) net += s * (VALUE[m.promotion] - 1);
  }
  for (const c of ['w', 'b'] as const) out[c].captured.sort((a, b) => VALUE[a] - VALUE[b]);
  out.w.lead = Math.max(0, net); out.b.lead = Math.max(0, -net);
  return out;
}

/** The in-game interface: two corner cards, the move list and one row of actions. */
export class Hud {
  readonly el: HTMLElement;
  private corners: Record<Color, ReturnType<typeof corner>>;
  private status = h('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
  private list = h('ol', { class: 'moves', 'aria-label': 'Moves' });
  private bar = h('div', { class: 'bar', role: 'toolbar', 'aria-label': 'Game actions' });
  private buttons = new Map<HudAction, HTMLButtonElement>();
  private shown = 0;
  private lastSan = '';

  constructor(root: HTMLElement, onaction: (a: HudAction) => void) {
    this.corners = { w: corner('w'), b: corner('b') };
    for (const [a, [ic, label]] of Object.entries(LABELS) as [HudAction, [string, string]][]) {
      const b = h('button', { type: 'button', 'data-action': a, onclick: () => onaction(a) }, icon(ic), h('span', {}, label));
      this.buttons.set(a, b);
      this.bar.append(b);
    }
    this.el = h('div', { class: 'hud', hidden: true }, this.corners.w.el, this.corners.b.el, h('aside', { class: 'log' }, this.status, this.list), this.bar);
    root.append(this.el);
  }

  show(on: boolean): void { this.el.hidden = !on; }

  update(s: HudState): void {
    for (const c of ['w', 'b'] as const) {
      const card = this.corners[c], v = c === 'w' ? s.white : s.black;
      card.el.classList.toggle('near', c === s.side);
      card.el.classList.toggle('active', v.active);
      card.name.textContent = v.name;
      card.note.textContent = v.note ?? '';
      this.setClock(c, v.clock);
      const key = v.captured.join('') + v.lead;
      if (card.taken.dataset.key !== key) {
        card.taken.dataset.key = key;
        const foe = c === 'w' ? 'b' : 'w';
        card.taken.replaceChildren(...v.captured.map((t) => h('img', { src: tokenUrl(t, foe), alt: t, width: 20, height: 20 })), v.lead ? h('b', {}, `+${v.lead}`) : '');
      }
    }
    if (this.status.textContent !== s.status) this.status.textContent = s.status;
    this.renderMoves(s.moves);
    for (const [a, b] of this.buttons) { b.hidden = !s.buttons.has(a); b.setAttribute('aria-pressed', String(s.pressed.has(a))); }
  }

  setClock(c: Color, ms: number | null): void {
    const el = this.corners[c].clock;
    el.hidden = ms === null;
    if (ms === null) return;
    const text = formatClock(ms);
    if (el.textContent !== text) el.textContent = text;
    el.classList.toggle('low', ms < 20000);
  }

  private renderMoves(moves: readonly MoveRecord[]): void {
    const last = moves.at(-1)?.san ?? '';
    if (moves.length === this.shown && last === this.lastSan) return;
    this.shown = moves.length; this.lastSan = last;
    const rows: HTMLElement[] = [];
    for (let i = 0; i < moves.length; i += 2) {
      rows.push(h('li', {}, h('span', { class: 'no' }, `${i / 2 + 1}.`), ...moves.slice(i, i + 2).map((m) => h('span', { class: m === moves.at(-1) ? 'san last' : 'san' }, m.san))));
    }
    this.list.replaceChildren(...rows);
    this.list.scrollTo(this.list.scrollWidth, this.list.scrollHeight);
  }

  /** How much of the screen the board should avoid. */
  insets(): { top: number; right: number; bottom: number; left: number } {
    if (this.el.hidden) return { top: 0, right: 0, bottom: 0, left: 0 };
    // A phone held sideways: names and moves sit in a column on the right, buttons along the bottom.
    if (matchMedia('(max-height: 480px) and (min-width: 600px)').matches) {
      return { top: 4, right: this.el.querySelector('.log')!.getBoundingClientRect().width + 4, bottom: innerHeight - this.el.querySelector('.bar')!.getBoundingClientRect().top + 4, left: 0 };
    }
    const wide = matchMedia('(min-width: 900px)').matches;
    if (wide) return { top: 12, right: 296, bottom: 84, left: 0 };
    const top = this.el.querySelector('.corner:not(.near)')!.getBoundingClientRect().bottom;
    const bottom = innerHeight - this.el.querySelector('.log')!.getBoundingClientRect().top;
    return { top: top + 4, right: 0, bottom: bottom + 4, left: 0 };
  }
}

function corner(c: Color) {
  const name = h('strong', {}), note = h('small', {}), clock = h('span', { class: 'clock', hidden: true }), taken = h('div', { class: 'taken' });
  return { el: h('section', { class: `corner ${c}`, 'aria-label': c === 'w' ? 'White' : 'Black' }, h('div', { class: 'who' }, name, note), clock, taken), name, note, clock, taken };
}
