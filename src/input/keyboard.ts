import { squareToPoint, stepSquare } from '../core/board-math';
import type { Color, Square } from '../core/game';
import type { InputSink, InputType } from './types';

export interface KeyboardHooks {
  /** False while a menu or dialog has the keyboard. */
  enabled(): boolean;
  side(): Color;
  isHolding(): boolean;
  /** Return true to swallow the key, as fights do. */
  intercept(): boolean;
  active(): void;
}

const ARROWS: Record<string, [number, number]> = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

/** Arrow keys move a cursor square; Enter or Space picks up and puts down; Escape cancels. */
export class KeyboardInput {
  cursor: Square | null = null;

  constructor(private hooks: KeyboardHooks, private sink: InputSink) { addEventListener('keydown', this.key); }

  dispose(): void { removeEventListener('keydown', this.key); }

  private send(type: InputType): void {
    const square = this.cursor;
    this.sink({ type, source: 'keyboard', square, point: square ? squareToPoint(square) : null, time: performance.now() });
  }

  private key = (e: KeyboardEvent): void => {
    if (!this.hooks.enabled() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.hooks.intercept()) { e.preventDefault(); return; }
    const arrow = ARROWS[e.key];
    // Enter on a focused button belongs to that button.
    const onButton = e.target instanceof HTMLElement && e.target.closest('button, a, input, select') !== null;
    if (arrow) {
      this.hooks.active();
      if (onButton) (e.target as HTMLElement).blur();
      this.cursor = this.cursor ? stepSquare(this.cursor, arrow[0], arrow[1], this.hooks.side()) : this.hooks.side() === 'w' ? 'e2' : 'e7';
      this.send(this.hooks.isHolding() ? 'move' : 'hover');
      e.preventDefault();
    } else if ((e.key === 'Enter' || e.key === ' ') && this.cursor && !onButton) {
      this.hooks.active();
      if (!e.repeat) this.send(this.hooks.isHolding() ? 'release' : 'grab');
      e.preventDefault();
    } else if (e.key === 'Escape') this.send('cancel');
  };
}
