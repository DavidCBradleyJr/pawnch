import * as THREE from 'three';
import type { App } from '../app';
import { damp, lerp } from '../core/board-math';
import type { TimeControl } from '../core/clock';
import { other, type Color, type Square } from '../core/game';
import { PALM } from '../hand/hand-mode';
import type { Landmark } from '../hand/geometry';
import { Silhouette } from '../hand/silhouette';
import { newCode, readCode, type Presence } from '../net/protocol';
import { openRoom } from '../net/room';
import { Session, type LinkState, type NetMatch, type Saved } from '../net/session';
import { CARRY_HEIGHT } from '../render/board-view';
import { HEIGHT } from '../render/pieces/warriors';
import { button, h, segmented } from './dom';
import { askWebcam } from './screens';

export const EMOTES = ['👏', '😮', '😂', '🔥', '🤔', '🤝'];
const CLOCKS: [string, string, TimeControl | null][] = [
  ['none', 'No clock', null], ['3', '3 min + 2', { initial: 180000, increment: 2000 }], ['5', '5 min + 3', { initial: 300000, increment: 3000 }], ['10', '10 min + 5', { initial: 600000, increment: 5000 }],
];
const PREFIX = 'pawnch.room.', SEAT = 'pawnch.seat', WEEK = 7 * 864e5, SEND_EVERY = 1 / 15;

const keyOf = (code: string, host: boolean) => `${PREFIX}${code}.${host ? 'host' : 'guest'}`;
function read(code: string, host: boolean): Saved | null { try { return JSON.parse(localStorage.getItem(keyOf(code, host)) ?? 'null') as Saved | null; } catch { return null; } }
function write(code: string, host: boolean, s: Saved | null): void { try { if (s) localStorage.setItem(keyOf(code, host), JSON.stringify(s)); else localStorage.removeItem(keyOf(code, host)); } catch { /* private mode: play on without a save */ } }

/** The newest unfinished online game on this device. Old saves are cleared on the way. */
function unfinished(): Saved | null {
  let best: Saved | null = null;
  for (const k of Object.keys(localStorage).filter((x) => x.startsWith(PREFIX))) {
    let s: Saved | null = null;
    try { s = JSON.parse(localStorage.getItem(k)!) as Saved; } catch { /* unreadable */ }
    if (!s || Date.now() - s.at > WEEK || (s.sync?.result ?? null)) { localStorage.removeItem(k); continue; }
    if (s.sync && s.sync.moves.length && s.at > (best?.at ?? 0)) best = s;
  }
  return best;
}

/** Everything a player sees of online play: room screens, connection notices, and the opponent's hand. */
export class Online {
  session: Session | null = null;
  private notice = h('div', { class: 'notice', role: 'status', hidden: true });
  private noticeKey = '';
  private seen: Presence | null = null;
  private ghost = new Silhouette(0xb9a7ff);
  private cursor: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private at = { x: 0, z: 0, y: 1, ready: false };
  private shape: Landmark[] = [];
  private pinch = 0;
  private sendIn = 0;
  private lastSent = '';
  private code = '';
  private host = false;
  /** Goes up with every attempt, so an abandoned one cannot come back to life. */
  private attempt = 0;
  private release: (() => void) | null = null;

  constructor(private app: App, ui: HTMLElement) {
    ui.append(this.notice);
    this.cursor = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.27, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xb9a7ff, transparent: true, opacity: 0, depthWrite: false }));
    this.cursor.position.y = 0.03;
    app.stage.scene.add(this.cursor);
    app.stage.overlay.add(this.ghost.mesh);
    addEventListener('hashchange', () => { const c = readCode(location.hash.includes('room=') ? location.hash : ''); if (c && c !== this.code) this.fromLink(c); });
    addEventListener('pagehide', () => this.session?.close());
    // The browser may bring the page back from memory, with its connection long gone.
    addEventListener('pageshow', (e) => { if (e.persisted) void this.resumeFromAddress(); });
  }

  get connected(): boolean { return this.session?.connected ?? false; }
  get state(): LinkState | 'off' { return this.session?.state ?? 'off'; }

  /** Opens the room named in the address, if there is one. */
  async resumeFromAddress(): Promise<boolean> {
    const c = location.hash.includes('room=') ? readCode(location.hash) : null;
    if (!c) return false;
    await this.fromLink(c);
    return true;
  }

  private async fromLink(code: string): Promise<void> {
    // After a refresh this window keeps its seat. A host who reopens the link gets the host's seat back, unless another window has it.
    const seat = sessionStorage.getItem(SEAT);
    let host = seat === `${code}.host`;
    if (!seat?.startsWith(code) && !read(code, false) && read(code, true)) {
      const locks = await navigator.locks?.query().catch(() => null);
      host = !!locks && !locks.held?.some((l) => l.name === keyOf(code, true));
    }
    // Someone following a friend's link gets the same question as everyone else. A refresh goes straight back in.
    if (seat?.startsWith(code) || read(code, true) || read(code, false)) void this.enter(code, host);
    else askWebcam(this.app, () => { void this.enter(code, false); }, false);
  }

  // ---- screens -------------------------------------------------------------

  lobby(): void {
    let pick: Color | 'random' = 'random', control = 'none';
    const input = h('input', { class: 'field', id: 'room-code', maxlength: 60, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'ABC234' }), bad = h('p', { class: 'muted', role: 'alert' });
    const join = () => { const c = readCode(input.value); if (c) void this.enter(c, false); else { bad.textContent = 'A room code has six letters and numbers. You can also paste the whole link.'; input.focus(); } };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
    this.app.dialogs.show({
      kind: 'lobby', title: 'Play a friend', body: [
        segmented('You play', [['random', 'Random'], ['w', 'White'], ['b', 'Black']], pick, (c) => { pick = c; }),
        segmented('Clock', CLOCKS.map(([k, label]) => [k, label] as [string, string]), control, (c) => { control = c; }),
        button('Create a room', () => { void this.enter(newCode(), true, { pick, control: CLOCKS.find((c) => c[0] === control)![2] }); }, 'primary'),
        h('hr'), h('label', { for: 'room-code' }, h('b', {}, 'Or join with a code')), h('div', { class: 'join' }, input, button('Join', join)), bad,
      ],
    });
  }

  private waiting(state: LinkState | 'opening'): void {
    const { app, code } = this, leave = button('Cancel', () => this.quit(), 'ghost');
    const again = button('Try again', () => { void this.enter(code, this.host); }, 'primary');
    const show = (title: string, ...body: (Node | string)[]) => app.dialogs.show({ kind: 'room', title, dismissible: false, body });
    const p = (t: string) => h('p', {}, t);
    if (state === 'full') show('Room full', p('Two players are already in this room. Ask your friend for a new link, or create a room of your own.'), h('div', { class: 'actions' }, button('Create a room', () => { this.quit(false); this.lobby(); }, 'primary'), leave));
    else if (state === 'relay') show('Cannot reach the meeting point', p('The public servers that help two browsers find each other did not answer. Check your internet connection. A strict firewall or an ad blocker can also be the cause.'), h('div', { class: 'actions' }, again, leave));
    else if (state === 'nat') show('Networks will not connect', p('You found each other, but one of your networks blocks direct connections. A phone hotspot or a different Wi-Fi usually fixes this.'), h('div', { class: 'actions' }, again, leave));
    else if (state === 'silent') show('Nobody answered', p(`No one is waiting in room ${code}. Check the code, and ask your friend to keep the game open.`), h('div', { class: 'actions' }, again, leave));
    else if (this.host) {
      const link = `${location.origin}${location.pathname}#room=${code}`, share = button('Copy link', () => {
        void navigator.clipboard.writeText(link).then(() => { share.textContent = 'Link copied'; }, () => { field.select(); });
      }, 'primary'), field = h('input', { class: 'field plain', readonly: true, value: link, 'aria-label': 'Link to this room', onfocus: () => field.select() });
      show('Waiting for your friend', h('div', { class: 'code', 'aria-label': `Room code ${[...code].join(' ')}` }, code), p('Send them this link or read them the code. The game starts when they arrive. Keep this page open.'), field,
        h('div', { class: 'actions' }, share, 'share' in navigator ? button('Share', () => { void navigator.share({ title: 'Pawnch', text: 'Play me at chess', url: link }).catch(() => undefined); }) : '', leave));
    } else show('Connecting', p(`Looking for the other player in room ${code}.`), h('div', { class: 'actions' }, leave));
  }

  emotes(): void {
    this.app.dialogs.show({ kind: 'emotes', title: 'Send', body: [h('div', { class: 'choices six' }, EMOTES.map((e, i) => h('button', { type: 'button', onclick: () => { this.app.dialogs.close('emotes'); this.session?.emote(i); this.pop(i, this.app.stage.side); } }, e)))] });
  }
  private pop(i: number, side: Color): void {
    const e = EMOTES[i];
    if (!e) return;
    const el = h('div', { class: `pop ${side === this.app.stage.side ? 'near' : 'far'}` }, e);
    this.notice.parentElement!.append(el);
    setTimeout(() => el.remove(), 2200);
  }

  // ---- joining and leaving ---------------------------------------------------

  private async enter(code: string, host: boolean, setup?: { pick: Color | 'random'; control: TimeControl | null }): Promise<void> {
    this.stop();
    const { app } = this, id = ++this.attempt;
    this.code = code; this.host = host;
    const saved: Saved = read(code, host) ?? { code, host, identity: null, opponent: null, pick: setup?.pick ?? 'random', control: setup?.control ?? null, sync: null, at: Date.now() };
    history.replaceState(null, '', `${location.pathname}${location.search}#room=${code}`);
    sessionStorage.setItem(SEAT, `${code}.${host ? 'host' : 'guest'}`);
    void navigator.locks?.request(keyOf(code, host), { ifAvailable: true }, (l) => (l ? new Promise<void>((done) => { this.release = done; }) : undefined));
    app.endMatch();
    app.dialogs.closeAll();
    this.waiting('opening');
    let link;
    try { link = await openRoom(code, saved.identity, (k) => { saved.identity = k; }); } catch { if (id === this.attempt) this.waiting('relay'); return; }
    if (id !== this.attempt) { link.close(); return; }
    if (host) write(code, host, saved);
    const s = (this.session = new Session(saved, link, (x) => write(code, host, x)));
    s.on('start', (m) => this.start(m));
    s.on('state', (x) => this.changed(x));
    s.on('emote', (i) => this.pop(i, other(app.stage.side)));
    s.on('presence', (p) => { this.seen = p; });
    s.on('draw', (d) => {
      app.dialogs.close('draw', false);
      if (d === 'offered') app.ask('draw', 'Accept a draw?', 'Your opponent offers a draw.', [['Accept draw', () => s.answerDraw(true), 'primary'], ['Play on', () => s.answerDraw(false)]]);
      if (d === 'sent') app.toast('Draw offered.');
      if (d === 'declined') app.toast('Your opponent wants to play on.');
      app.refresh();
    });
    s.on('rematch', () => this.rematchButton());
    if (s.match) this.start(s.match);
  }

  private start(m: NetMatch): void {
    const { app } = this, them = other(m.mine), players = { [m.mine]: { name: 'You' }, [them]: { name: 'Opponent' } } as Record<Color, { name: string }>;
    this.seen = null;
    app.again = () => this.session?.rematch();
    app.begin({ kind: 'net', game: m.game, mine: [m.mine], players, clock: m.clock }, m.mine);
    this.banner();
  }

  private changed(s: LinkState): void {
    const { app } = this;
    if (!app.match) { if (s === 'connected') app.dialogs.close('room', false); else this.waiting(s); }
    if (s !== 'connected') this.seen = null;
    app.interaction.refresh();
    app.refresh();
    this.banner();
  }

  /** The rematch button lives in the end screen and follows both players' wishes. */
  rematchButton(): void {
    const b = this.app.dialogs.top?.querySelector<HTMLButtonElement>('[data-rematch]'), s = this.session;
    if (!b || !s) return;
    b.textContent = s.wantsRematch.mine ? 'Waiting for your opponent' : s.wantsRematch.theirs ? 'Accept the rematch' : 'Rematch, swap colors';
    b.disabled = s.wantsRematch.mine || !s.connected;
  }

  private banner(): void {
    const s = this.session, x = s?.match, over = !!x?.game.result;
    const long = !!s && s.stateFor > 60000, key = !x || s.connected ? '' : `${s.state}${over}${long}`;
    this.rematchButton();
    if (key === this.noticeKey) return;
    this.noticeKey = key;
    this.notice.hidden = !key;
    if (!key || !s) return;
    const gone = s.state === 'left', text = over ? 'Your opponent has left.' : gone ? 'Your opponent left. They can come back with the same link.'
      : s.state === 'full' ? 'Another window is already playing this game.' : s.state === 'nat' ? 'Your networks are blocking the connection. Try another Wi-Fi or a phone hotspot.' : `Connection lost. Reconnecting${x?.clock ? ', and the clocks are stopped' : ''}.`;
    this.notice.replaceChildren(h('p', {}, text), h('div', { class: 'actions' },
      !over && (gone || long) ? button('Claim the win', () => s.claim(), 'primary') : '', !over && !gone ? button('Try again', () => { void this.enter(this.code, this.host); }) : '', button('Menu', () => this.app.quitToMenu())));
  }

  /** Back to the menu. `home` false leaves the screen to the caller. */
  private quit(home = true): void { this.leave(); if (home) this.app.quitToMenu(); }
  /** Gives up the seat and forgets the room. */
  leave(): void {
    if (!this.code) return;
    this.attempt++;
    // A finished or unstarted game has nothing to come back to. An unfinished one stays on this device.
    const s = this.session, keep = s?.match && !s.match.game.result && s.match.game.ply > 0;
    if (s) { if (keep) s.close(true); else s.leave(); } else write(this.code, this.host, null);
    this.session = null;
    this.stop();
    this.code = '';
    sessionStorage.removeItem(SEAT);
    history.replaceState(null, '', location.pathname + location.search);
  }
  private stop(): void {
    this.session?.close();
    this.session = null;
    this.release?.(); this.release = null;
    this.seen = null; this.noticeKey = ''; this.notice.hidden = true;
  }

  /** A button for the home screen when there is a game to go back to. */
  resumeButton(): Node | '' {
    const s = unfinished();
    return s ? button(`Return to your game in room ${s.code}`, () => askWebcam(this.app, () => { void this.enter(s.code, s.host); })) : '';
  }

  // ---- every frame -----------------------------------------------------------

  update(dt: number, time: number): void {
    const s = this.session;
    if (s) { s.tick(); if (!s.connected) this.banner(); if (s.connected) this.share(dt, s); }
    this.showOpponent(dt, time);
  }

  private share(dt: number, s: Session): void {
    if ((this.sendIn -= dt) > 0) return;
    this.sendIn = SEND_EVERY;
    const p = this.app.pointing(), text = JSON.stringify(p);
    if (text === this.lastSent) return;
    this.lastSent = text;
    s.presence(p);
  }

  private showOpponent(dt: number, time: number): void {
    const { stage, view, match } = this.app, p = match?.kind === 'net' && !view.fighting ? this.seen : null, k = damp(13, dt), a = this.at;
    // Only a piece that could really move may appear in their hand.
    const from = p?.from && match!.game.turn !== match!.mine[0] && view.at(p.from as Square)?.color === match!.game.turn ? (p.from as Square) : null;
    if (match?.kind === 'net') view.remote = null;
    this.cursor.material.opacity = lerp(this.cursor.material.opacity, p && !p.hand && !from ? 0.75 : 0, k);
    this.cursor.visible = this.cursor.material.opacity > 0.02;
    if (!p) { a.ready = false; this.ghost.hide(dt); return; }
    if (!a.ready) { a.x = p.x; a.z = p.z; a.ready = true; }
    a.x += (p.x - a.x) * k; a.z += (p.z - a.z) * k;
    if (from) view.remote = { from, x: a.x, z: a.z };
    this.cursor.position.x = a.x; this.cursor.position.z = a.z;
    if (!p.hand) { this.ghost.hide(dt); return; }
    // They sit across the board, so their hand reaches in from the far side.
    const turn = stage.side === match!.mine[0] ? -1 : 1, held = from ? view.at(from) : undefined;
    if (this.shape.length !== 21) this.shape = Array.from({ length: 21 }, (_, i) => ({ x: p.hand![i * 2] * turn, y: p.hand![i * 2 + 1] * turn, z: 0 }));
    this.shape.forEach((v, i) => { v.x += (p.hand![i * 2] * turn - v.x) * k; v.y += (p.hand![i * 2 + 1] * turn - v.y) * k; });
    this.pinch += ((p.pinch ?? 0) - this.pinch) * k;
    a.y += ((stage.mode === 'top' ? 0.12 : held ? HEIGHT[held.type] - 0.06 + CARRY_HEIGHT : 1) - a.y) * k;
    const grip = new THREE.Vector3(a.x, a.y, a.z), right = new THREE.Vector3().setFromMatrixColumn(stage.camera.matrixWorld, 0).add(grip), q = stage.toScreen(grip), r = stage.toScreen(right);
    this.ghost.show({ anchor: q, unit: Math.hypot(q.x - r.x, q.y - r.y) * PALM, shape: this.shape, state: held ? 'hold' : 'track', pinch: this.pinch, dwell: 0, nudge: null, opacity: 0.24, clear: [], time }, dt);
  }
}
