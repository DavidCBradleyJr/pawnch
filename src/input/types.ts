import type { Square } from '../core/game';
import type { BoardPoint } from '../core/board-math';

export type InputSource = 'mouse' | 'touch' | 'keyboard' | 'hand';
export type InputType = 'hover' | 'grab' | 'move' | 'release' | 'cancel';

/** The one vocabulary every input device speaks. */
export interface InputEvent {
  type: InputType;
  source: InputSource;
  /** Aim on the board plane, or null when it points away from the board. */
  point: BoardPoint | null;
  /** Set when the device knows the exact square, for example a clicked piece or a keyboard cursor. */
  square?: Square | null;
  /** A press and release without movement: selects instead of dropping. */
  tap?: boolean;
  /** Milliseconds, from the same clock as `performance.now()`. */
  time: number;
}

export type InputSink = (e: InputEvent) => void;
