import type { App } from '../app';
import type { GameResult, Promotion } from '../core/game';
import { prefersReducedMotion } from '../core/settings';
import { tokenUrl } from '../render/pieces/tokens';
import { button, h, segmented, slider, toggle } from './dom';

export function home(app: App): void {
  app.dialogs.show({
    kind: 'home', dismissible: false, body: [
      h('h1', {}, 'Paw', h('i', {}, 'n'), 'ch'),
      h('p', { class: 'tag' }, 'Chess where every capture is a fight. Pick up the pieces with your hand, a mouse or a finger.'),
      h('div', { class: 'stackv' },
        button('Two players, one board', () => app.startLocal(), 'primary'),
        button('Settings', () => settingsDialog(app))),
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

export function settingsDialog(app: App): void {
  const s = app.settings, v = s.values;
  app.dialogs.show({
    kind: 'settings', title: 'Settings', body: [
      segmented('Fights', [['full', 'Full'], ['fast', 'Fast'], ['off', 'Off']], v.fights, (x) => s.set('fights', x)),
      prefersReducedMotion() ? h('p', { class: 'muted' }, 'Your system asks for reduced motion, so fights stay off.') : '',
      toggle('Confirm each move', v.confirmMoves, (x) => s.set('confirmMoves', x)),
      segmented('View', [['arena', 'Arena'], ['top', 'Top-down']], v.view, (x) => s.set('view', x)),
      toggle('Colorblind-safe colors', v.colorblind, (x) => s.set('colorblind', x)),
      segmented('Graphics', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], v.quality, (x) => s.set('quality', x)),
      h('h3', {}, 'Sound'),
      toggle('Effects', !v.sfxMuted, (x) => s.set('sfxMuted', !x)),
      slider('Effects volume', v.sfxVolume, (x) => s.set('sfxVolume', x)),
      toggle('Ambience', !v.ambienceMuted, (x) => s.set('ambienceMuted', !x)),
      slider('Ambience volume', v.ambienceVolume, (x) => s.set('ambienceVolume', x)),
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
    h('div', { class: 'actions' }, button('Play again', () => app.startLocal(), 'primary'), button('Menu', () => app.quitToMenu())),
    button('Look at the board', () => app.dialogs.close('over'), 'ghost'),
  ];
}
