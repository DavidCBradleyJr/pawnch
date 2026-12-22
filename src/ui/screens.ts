import type { App } from '../app';
import type { GameResult, Promotion } from '../core/game';
import type { Level } from '../npc/choose';
import { prefersReducedMotion } from '../core/settings';
import { creditsDialog, shareRow } from './extras';
import { tokenUrl } from '../render/pieces/tokens';
import { button, h, segmented, slider, toggle } from './dom';

export function home(app: App): void {
  app.dialogs.show({
    kind: 'home', dismissible: false, body: [
      h('h1', {}, 'Paw', h('i', {}, 'n'), 'ch'),
      h('p', { class: 'tag' }, 'Chess where every capture is a fight. Pick up the pieces with your hand, a mouse or a finger.'),
      h('div', { class: 'stackv' },
        button('Fight the computer', () => askWebcam(app, () => npcDialog(app)), 'primary'),
        button('Play a friend online', () => askWebcam(app, () => app.online.lobby())),
        app.online.resumeButton(),
        button('Settings', () => settingsDialog(app)),
        button('Credits and source code', () => creditsDialog(app), 'ghost')),
    ],
  });
}

/** Asked before every game. The camera itself starts with the game, not while choosing a level or waiting for a friend. */
export function askWebcam(app: App, next: () => void, dismissible = true): void {
  if (!navigator.mediaDevices?.getUserMedia) return next();
  const pick = (webcam: boolean) => () => { app.wantHand = webcam; app.dialogs.close('webcam'); next(); };
  app.dialogs.show({
    kind: 'webcam', title: 'Play with your hand?', dismissible, body: [
      h('p', {}, 'Your webcam can follow your hand, so you pinch to pick up pieces. You can switch at any time with the Hand button.'),
      h('p', { class: 'muted' }, 'The camera is on only while you play this way. The video is read on this device and never leaves it.'),
      h('div', { class: 'actions' }, button('Use my webcam', pick(true), 'primary'), button('Mouse or touch', pick(false))),
    ],
  });
}

const LEVELS: Record<Level, string> = {
  easy: 'Sees one move ahead and grabs what it can. Good for learning.',
  medium: 'Plays sensibly, never misses a mate in one, but overlooks longer tactics.',
  hard: 'Stockfish, held back to strong club level.',
  expert: 'Stockfish with nothing held back. Expect to lose.',
};

export function npcDialog(app: App): void {
  let level = (localStorage.getItem('pawnch.level') ?? 'easy') as Level, color: 'w' | 'b' | 'random' = 'w';
  const note = h('p', { class: 'muted' }, LEVELS[level]);
  app.dialogs.show({
    kind: 'npc', title: 'Fight the computer', body: [
      segmented('Level', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard'], ['expert', 'Expert']], level, (l) => { level = l; note.textContent = LEVELS[l]; }), note,
      segmented('You play', [['w', 'White'], ['b', 'Black'], ['random', 'Random']], color, (c) => { color = c; }),
      button('Start', () => { localStorage.setItem('pawnch.level', level); app.startNpc(level, color); }, 'primary'),
    ],
  });
}

const PROMOTIONS: [Promotion, string][] = [['q', 'Queen'], ['n', 'Knight'], ['r', 'Rook'], ['b', 'Bishop']];

export function promotionDialog(app: App): void {
  const color = app.match!.game.turn;
  app.dialogs.show({
    kind: 'promotion', title: 'Promote to', onclose: () => app.interaction.abandon(),
    body: [h('div', { class: 'choices' }, PROMOTIONS.map(([p, name]) => h('button', {
      type: 'button', 'data-piece': p, autofocus: p === 'q',
      onclick: () => { app.dialogs.close('promotion', false); app.interaction.choosePromotion(p); },
    }, h('img', { src: tokenUrl(p, color), alt: '', width: 100, height: 100 }), name)))],
  });
}

const GRAB = {
  hold: 'Pinch to pick up. Open your fingers to put down.',
  toggle: 'Pinch once to pick up. Pinch again to put down.',
  hover: 'No pinching. Hold still over a piece, then over a square.',
};

export function settingsDialog(app: App): void {
  const s = app.settings, v = s.values, style = h('p', { class: 'muted' }, GRAB[v.grabStyle]);
  app.dialogs.show({
    kind: 'settings', title: 'Settings', body: [
      segmented('Fights', [['full', 'Full'], ['fast', 'Fast'], ['off', 'Off']], v.fights, (x) => s.set('fights', x)),
      prefersReducedMotion() ? h('p', { class: 'muted' }, 'Your system asks for reduced motion, so fights stay off.') : '',
      toggle('Confirm each move', v.confirmMoves, (x) => s.set('confirmMoves', x)),
      h('h3', {}, 'Hand'),
      segmented('Grab style', [['hold', 'Hold'], ['toggle', 'Toggle'], ['hover', 'Hover']], v.grabStyle, (x) => { s.set('grabStyle', x); style.textContent = GRAB[x]; }), style,
      slider('Hand opacity', v.handOpacity, (x) => s.set('handOpacity', x), 0.05, 0.9),
      toggle('Camera preview', v.showCamera, (x) => s.set('showCamera', x)),
      button(v.calibration ? 'Calibrate again' : 'Calibrate', () => { app.dialogs.close('settings'); app.hand.calibrate(); }),
      v.calibration ? button('Use standard hand settings', () => { s.set('calibration', null); app.dialogs.close('settings'); app.toast('Calibration cleared.'); }, 'ghost') : '',
      h('h3', {}, 'Display'),
      segmented('View', [['arena', 'Arena'], ['top', 'Top-down']], v.view, (x) => s.set('view', x)),
      toggle('Colorblind-safe colors', v.colorblind, (x) => s.set('colorblind', x)),
      segmented('Graphics', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], v.quality, (x) => s.set('quality', x)),
      h('h3', {}, 'Sound'),
      toggle('Effects', !v.sfxMuted, (x) => s.set('sfxMuted', !x)),
      slider('Effects volume', v.sfxVolume, (x) => s.set('sfxVolume', x)),
      toggle('Ambience', !v.ambienceMuted, (x) => s.set('ambienceMuted', !x)),
      slider('Ambience volume', v.ambienceVolume, (x) => s.set('ambienceVolume', x)),
      h('h3', {}, 'Advanced'),
      toggle('Debug panel', v.debug, (x) => s.set('debug', x), 'Frame rate, tracking, pinch and connection'),
    ],
  });
}

const REASON: Record<GameResult['reason'], string> = {
  checkmate: 'by checkmate', stalemate: 'by stalemate', insufficient: 'because neither side can mate', repetition: 'by threefold repetition',
  fifty: 'by the 50-move rule', resign: 'by resignation', agreement: 'by agreement', time: 'on time', abandoned: 'because the opponent left',
};

export function endText(app: App, r: GameResult): (Node | string)[] {
  const m = app.match!;
  const title = !r.winner ? 'Draw' : m.mine.length === 1 ? (m.mine[0] === r.winner ? 'You win' : 'You lose') : r.winner === 'w' ? 'White wins' : 'Black wins';
  return [
    h('h2', {}, title), h('p', { class: 'muted' }, REASON[r.reason].replace(/^./, (c) => c.toUpperCase())),
    h('div', { class: 'actions' }, m.kind === 'net' ? button('Rematch, swap colors', () => app.again(), 'primary', { 'data-rematch': '' }) : button('Play again', () => app.again(), 'primary'), button('Menu', () => app.quitToMenu())),
    shareRow(app),
    button('Look at the board', () => app.dialogs.close('over'), 'ghost'),
  ];
}
