type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown> & { class?: string };

/** Tiny element builder. `on*` props become listeners; everything else an attribute. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'value' && 'value' in el) (el as unknown as HTMLInputElement).value = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...children.flat().filter((c): c is Node | string => !!c));
  return el;
}

const ICONS: Record<string, string> = {
  hand: 'M7 11V6.5a1.5 1.5 0 0 1 3 0V11m0-1V4.5a1.5 1.5 0 0 1 3 0V10m0 0V5.5a1.5 1.5 0 0 1 3 0V11m0-1.500a1.5 1.5 0 0 1 3 0V14c0 4-2.500 7-6.500 7-3 0-4.500-1.500-6-4l-2.400-4a1.500 1.500 0 0 1 2.600-1.500L7 14',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', hint: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.500 10.900V15h7v-1.100A6 6 0 0 0 12 3z',
  view: 'M3 12s3.500-6 9-6 9 6 9 6-3.500 6-9 6-9-6-9-6zM12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z',
  flag: 'M5 21V4m0 0h12l-2.500 4L17 12H5', settings: 'M4 7h10m4 0h2M4 17h2m4 0h10M14 4.500v5M8 14.500v5', draw: 'M4 9h16M4 15h16',
  clip: 'M4 6h11v12H4zM15 10l5-3v10l-5-3', smile: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.500 14.500c1.800 2 5.200 2 7 0M9 9.500v.5M15 9.500v.5', menu: 'M4 7h16M4 12h16M4 17h16', close: 'M6 6l12 12M18 6 6 18',
};
export function icon(name: string): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.classList.add('icon');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', ICONS[name]);
  s.append(p);
  return s;
}

/** One-of-many picker built from real radio inputs, so arrow keys and screen readers work. */
export function segmented<T extends string>(label: string, options: [T, string][], value: T, onpick: (v: T) => void): HTMLElement {
  const name = `seg-${Math.random().toString(36).slice(2)}`;
  return h('fieldset', { class: 'seg' }, h('legend', {}, label), h('div', { class: 'seg-row' }, options.map(([v, text]) =>
    h('label', {}, h('input', { type: 'radio', name, value: v, checked: v === value, onchange: () => onpick(v) }), h('span', {}, text)))));
}
export function toggle(label: string, value: boolean, onpick: (v: boolean) => void, note?: string): HTMLElement {
  return h('label', { class: 'row' }, h('span', {}, label, note && h('small', {}, note)), h('input', { type: 'checkbox', class: 'switch', checked: value, onchange: (e: Event) => onpick((e.target as HTMLInputElement).checked) }));
}
export function slider(label: string, value: number, onpick: (v: number) => void, min = 0, max = 1): HTMLElement {
  return h('label', { class: 'row' }, h('span', {}, label), h('input', { type: 'range', min, max, step: 0.01, value, oninput: (e: Event) => onpick(Number((e.target as HTMLInputElement).value)) }));
}
export const button = (text: string, onclick: () => void, kind = '', extra: Props = {}) => h('button', { type: 'button', class: `btn ${kind}`, onclick, ...extra }, text);
