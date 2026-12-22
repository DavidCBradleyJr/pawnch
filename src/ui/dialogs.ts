import { Emitter } from '../core/emitter';
import { button, h } from './dom';

export interface DialogOptions {
  title?: string;
  body?: (Node | string)[];
  /** Name used for styling and tests. */
  kind: string;
  /** Escape and the close button work, unless this is false. */
  dismissible?: boolean;
  onclose?: () => void;
}

/** A stack of dialogs. The top one owns the keyboard, and a tracked hand can press its buttons. */
export class Dialogs extends Emitter<{ change: void }> {
  private stack: { el: HTMLElement; opts: DialogOptions; focus: Element | null }[] = [];

  constructor(private root: HTMLElement) {
    super();
    addEventListener('keydown', (e) => {
      const top = this.stack.at(-1);
      if (!top) return;
      if (e.key === 'Escape' && top.opts.dismissible !== false) { this.close(top.opts.kind); e.preventDefault(); }
      if (e.key === 'Tab') this.trap(e, top.el);
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && document.activeElement?.closest('.choices')) this.step(top.el, e.key === 'ArrowRight' ? 1 : -1);
    });
  }

  get open(): boolean { return this.stack.length > 0; }
  isOpen(kind: string): boolean { return this.stack.some((s) => s.opts.kind === kind); }
  get top(): HTMLElement | null { return this.stack.at(-1)?.el ?? null; }

  show(opts: DialogOptions): HTMLElement {
    this.close(opts.kind, false);
    const x = opts.dismissible === false ? null : button('Close', () => this.close(opts.kind), 'ghost close');
    const card = h('div', { class: 'card', role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.title ?? opts.kind }, opts.title ? h('header', {}, h('h2', {}, opts.title), x) : null, h('div', { class: 'body' }, ...(opts.body ?? [])));
    const el = h('div', { class: `dialog ${opts.kind}`, 'data-dialog': opts.kind }, card);
    this.stack.push({ el, opts, focus: document.activeElement });
    this.root.append(el);
    (el.querySelector<HTMLElement>('[autofocus], .primary') ?? el.querySelector<HTMLElement>('button, input'))?.focus({ preventScroll: true });
    this.emit('change', undefined);
    return el;
  }

  close(kind: string, notify = true): void {
    const i = this.stack.findIndex((s) => s.opts.kind === kind);
    if (i < 0) return;
    const [d] = this.stack.splice(i, 1);
    d.el.remove();
    if (d.focus instanceof HTMLElement && d.focus.isConnected) d.focus.focus({ preventScroll: true });
    if (notify) d.opts.onclose?.();
    this.emit('change', undefined);
  }
  closeAll(): void { for (const s of [...this.stack]) this.close(s.opts.kind, false); }

  private focusable(el: HTMLElement): HTMLElement[] { return [...el.querySelectorAll<HTMLElement>('button:not([disabled]), input, a[href], textarea')]; }
  private trap(e: KeyboardEvent, el: HTMLElement): void {
    const list = this.focusable(el);
    if (!list.length) return;
    const i = list.indexOf(document.activeElement as HTMLElement), last = list.length - 1;
    if (e.shiftKey ? i <= 0 : i === last || i < 0) { list[e.shiftKey ? last : 0].focus(); e.preventDefault(); }
  }
  private step(el: HTMLElement, d: number): void {
    const list = [...el.querySelectorAll<HTMLElement>('.choices button')], i = list.indexOf(document.activeElement as HTMLElement);
    list[(i + d + list.length) % list.length]?.focus();
  }
}
