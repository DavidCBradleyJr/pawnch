import * as THREE from 'three';
import type { PieceSymbol } from '../core/game';
import type { Fight } from './fight';
import { HALF, type Fighter } from './scene';

/** A part fills the time from `t` to `end`. Finishers land their blow exactly at `end`. */
export type Part = (f: Fight, t: number, end: number) => void;

/** How far from the defender each attacker likes to stand. */
export const GUARD: Record<PieceSymbol, number> = { p: 0.98, n: 1.05, b: 1.75, r: 0.86, q: 0.8, k: 0.92 };

const beats = (d: number, each: number) => Math.max(1, Math.round(d / each));
/** Ready stance, so nobody walks in looking like a chess piece on a shelf. */
export function guard(a: Fighter, t: number): void {
  switch (a.type) {
    case 'p': a.arm(t, 'R', -0.7, -0.9, 1.35).pose(t, { body: [0.12, 0, 0], torso: [0, -0.35, 0] }); break;
    case 'n': a.arm(t, 'R', -0.55, -0.9, 1.45).pose(t, { neck: [0.15, 0, 0] }); break;
    case 'b': a.arm(t, 'R', -1.0, -0.6, 0.2).pose(t, { armL: [-1.2, 0, 0.3], foreL: [-0.5, 0, 0] }); break;
    case 'r': a.pose(t, { armR: [-0.9, 0, -0.35], armL: [-0.9, 0, 0.35], foreR: [-1.3, 0, 0.2], foreL: [-1.3, 0, -0.2], torso: [0.12, 0, 0] }); break;
    case 'q': a.arm(t, 'R', -0.8, -1.1, 0.5, 'smooth', 0.35).arm(t, 'L', -0.4, -1.2, 0.9, 'smooth', 0.5); break;
    case 'k': a.arm(t, 'R', -0.75, -0.9, 0.25).pose(t, { armL: [-0.8, 0, -0.1], foreL: [-1.1, 0, -0.5], torso: [0.05, -0.25, 0] }); break;
  }
}

// ---- entrances -------------------------------------------------------------

export const ENTRANCES: Record<string, Part> = {
  march: (f, t, e) => {
    const { a } = f, n = beats(e - t, 0.24), from = a.forward, to = -f.reach;
    for (let i = 1; i <= n; i++) {
      const m = t + ((e - t) * (i - 0.5)) / n, k = t + ((e - t) * i) / n, x = (u: number) => from + ((to - from) * u) / n;
      a.go(m, x(i - 0.5), 0, 0.13, 'out').go(k, x(i), 0, 0, 'in').tilt(m, 0.12, i % 2 ? 0.1 : -0.1).tilt(k, 0, 0);
      f.dust(k, a, 0.6);
    }
    guard(a, e);
  },
  leap: (f, t, e) => {
    const { a } = f, from = a.forward, m = (t + e) / 2;
    a.tilt(t + (e - t) * 0.2, -0.2).go(m, (from - f.reach) / 2, 0, 1.25, 'out').tilt(m, 0.1).go(e - 0.02, -f.reach, 0, 0, 'in').tilt(e, 0.2);
    f.dust(e - 0.02, a, 1.4); guard(a, e);
  },
  dash: (f, t, e) => {
    const { a } = f, k = t + (e - t) * 0.4;
    a.tilt(k, -0.18, 0, 'out').stay(k).tilt(k + 0.08, 0.42).go(e, -f.reach, 0, 0, 'in').tilt(e, 0.05);
    guard(a, k);
    for (let i = 0; i < 4; i++) f.at(k + ((e - k) * i) / 4, () => { f.fx.dust(a.point(0), 4, 0.5); f.fx.spark(a.point(0.05), a.spark, 5, 2); });
    f.sound(k, 'swing', 0.7);
  },
  drop: (f, t, e) => {
    const { a } = f, up = t + (e - t) * 0.4;
    a.go(up, -f.reach - 0.4, 0, 3.4, 'in').go(up + 0.02, -f.reach, 0, 3.6).go(e - 0.03, -f.reach, 0, 0, 'in').tilt(e, 0.18);
    guard(a, e);
    f.at(e - 0.03, () => { f.fx.dust(a.point(0), 16, 1.6); f.fx.shockwave(a.point(0), a.spark, 1.3); f.stop(0.04, 0.5); }); f.sound(e - 0.03, 'slam', 0.7);
  },
  gallop: (f, t, e) => {
    const { a } = f, n = beats(e - t, 0.22), from = a.forward;
    for (let i = 1; i <= n; i++) {
      const m = t + ((e - t) * (i - 0.5)) / n, k = t + ((e - t) * i) / n;
      a.go(m, from + ((-f.reach - from) * (i - 0.5)) / n, 0, 0.2, 'out').tilt(m, -0.2).go(k, from + ((-f.reach - from) * i) / n, 0, 0, 'in').tilt(k, 0.16)
        .pose(m, { legL: [-1.5, 0, 0], legR: [-0.3, 0, 0], neck: [-0.15, 0, 0] }).pose(k, { legL: [-0.4, 0, 0], legR: [-1.4, 0, 0], neck: [0.25, 0, 0] });
      f.dust(k, a, 0.8); f.sound(k, 'step', 0.8);
    }
    guard(a, e);
  },
  rear: (f, t, e) => {
    const { a } = f, m = t + (e - t) * 0.55;
    a.go(m, a.forward * 0.6 - f.reach * 0.4, 0, 0.1).tilt(m, -0.6, 0, 'out').pose(m, { legL: [-1.8, 0, 0], legR: [-1.2, 0, 0], neck: [-0.3, 0, 0] })
      .arm(m, 'R', -2.6, -0.2, 0.2).go(e, -f.reach, 0, 0, 'in').tilt(e, 0.12, 0, 'in').pose(e, { legL: [-0.95, 0, 0], legR: [-0.55, 0, 0], neck: [0.1, 0, 0] });
    f.sound(t, 'charge', 0.6); f.dust(e, a, 1.3); guard(a, e);
  },
  blink: (f, t, e) => {
    const { a } = f, k = t + (e - t) * 0.45;
    a.scale(k, 0.01, 'in').face(k, 3, 'in').go(k, a.forward, 0, 0.3).go(k + 0.01, -f.reach, 0, 0.3).face(k + 0.01, -3).scale(e - 0.05, 1, 'back').face(e, 0, 'out').go(e, -f.reach, 0, 0);
    f.at(k - 0.04, () => { f.fx.burst(a.point(), a.spark, 0.5); f.fx.spark(a.point(), a.spark, 20, 3); });
    f.at(k + 0.03, () => { f.fx.burst(a.point(), a.spark, 0.6); f.fx.shockwave(a.point(), a.spark, 0.9); });
    f.sound(k - 0.04, 'magic', 0.7); guard(a, e);
  },
  float: (f, t, e) => {
    const { a } = f, m = (t + e) / 2;
    a.go(m, (a.forward - f.reach) / 2, 0.3, 0.42).tilt(m, 0.22, 0.12).go(e, -f.reach, 0, 0.02).tilt(e, 0, 0);
    for (let i = 0; i < 5; i++) f.at(t + ((e - t) * i) / 5, () => f.fx.spark(a.point(0.05), a.spark, 7, 1.2, undefined, 1));
    f.sound(t, 'magic', 0.4); guard(a, m);
  },
  stomp: (f, t, e) => {
    const { a } = f, n = beats(e - t, 0.35), from = a.forward;
    for (let i = 1; i <= n; i++) {
      const m = t + ((e - t) * (i - 0.45)) / n, k = t + ((e - t) * i) / n;
      a.go(m, from + ((-f.reach - from) * (i - 0.4)) / n, 0, 0.3, 'out').tilt(m, 0, i % 2 ? 0.2 : -0.2).go(k, from + ((-f.reach - from) * i) / n, 0, 0, 'in').tilt(k, 0, 0, 'in');
      f.dust(k, a, 1.3); f.sound(k, 'slam', 0.4); f.at(k, () => f.stop(0, 0.35));
    }
    guard(a, e);
  },
  pirouette: (f, t, e) => {
    const { a } = f;
    a.arm(t + (e - t) * 0.3, 'R', -1.4, -0.1, 1.5, 'smooth', 1.0).arm(t + (e - t) * 0.3, 'L', -1.4, -0.1, 1.5, 'smooth', 1.0)
      .go(e, -f.reach, 0, 0).face(e, Math.PI * 4, 'out').tilt((t + e) / 2, 0.1, 0.14).tilt(e, 0);
    for (let i = 1; i < 5; i++) f.at(t + ((e - t) * i) / 5, () => f.fx.spark(a.tip(), a.spark, 5, 1.6));
    f.sound(t, 'swing'); guard(a, e);
  },
  stride: (f, t, e) => {
    const { a } = f, m = t + (e - t) * 0.6;
    a.go(e, -f.reach, 0, 0, 'linear').pose(m, { cape: [0.7, 0, 0], head: [-0.15, 0, 0] }).pose(e, { cape: [0.2, 0, 0], head: [0, 0, 0] })
      .tilt(t + (e - t) * 0.25, 0.04, 0.06).tilt(m, 0.04, -0.06).tilt(e, 0);
    f.at(m, () => f.fx.spark(a.point(0.05, 0.3), 0xffd9a0, 8, 1.5));
    f.dust(e, a, 0.8); guard(a, e);
  },
};

// ---- exchanges -------------------------------------------------------------

/** The defender takes a swing and the attacker turns it aside. */
const counter: Part = (f, t, e) => {
  const { a, v } = f, n = beats(e - t, 0.6), d = (e - t) / n;
  for (let i = 0; i < n; i++) {
    const s = t + i * d, k = s + d * 0.38, back = s + d * 0.78;
    f.swing(v, s, k, i);
    a.pose(k, { torso: [-0.2, 0.3, 0] }, 'out').tilt(k, -0.16, 0, 'out').go(k, -f.reach - 0.16, 0, 0, 'out');
    f.parry(k, a, v);
    a.go(back, -f.reach, 0, 0);
    f.swing(a, k + 0.03, back, i + 1);
    f.hit(back, 'light');
  }
};

export const EXCHANGES: Record<string, Part> = {
  counter,
  jabs: (f, t, e) => {
    const { a } = f, n = beats(e - t, 0.32), d = (e - t) / n;
    for (let i = 0; i < n; i++) {
      const s = t + i * d, k = s + d * 0.62;
      a.arm(s + d * 0.3, 'R', 0.2, -1.5, HALF + 0.05, 'out').go(s + d * 0.3, -f.reach - 0.1).arm(k, 'R', -1.35, -0.15, HALF + (i % 2 ? 0.12 : -0.12), 'in').go(k, -f.reach + 0.14, i % 2 ? 0.06 : -0.06, 0, 'in').pose(k, { torso: [0.15, 0.35, 0] }, 'in');
      f.sound(s + d * 0.35, 'swing', 0.6); f.hit(k, 'light');
    }
  },
  bash: (f, t, e) => {
    const { a } = f, k = t + (e - t) * 0.45;
    a.pose(t + (e - t) * 0.25, { armL: [-0.3, 0, 0.3], torso: [0, 0.6, 0] }).pose(k, { armL: [-1.5, 0, -0.1], foreL: [-0.3, 0, -0.1], torso: [0.2, -0.7, 0] }, 'in').go(k, -f.reach + 0.42, 0, 0, 'in').tilt(k, 0.22, 0, 'in');
    f.hit(k, 'heavy');
    a.go(e, -f.reach - 0.05).tilt(e, 0); guard(a, e);
  },
  trample: (f, t, e) => {
    const { a } = f, n = beats(e - t, 0.42), d = (e - t) / n;
    for (let i = 0; i < n; i++) {
      const s = t + i * d, up = s + d * 0.45, k = s + d * 0.75;
      a.tilt(up, -0.62, 0, 'out').go(up, -f.reach + 0.15, 0, 0.08).pose(up, { legL: [-1.9, 0, 0], legR: [-1.5, 0, 0], neck: [-0.3, 0, 0] }, 'out')
        .tilt(k, 0.2, 0, 'in').go(k, -f.reach + 0.25, 0, 0, 'in').pose(k, { legL: [-0.7, 0, 0], legR: [-0.7, 0, 0], neck: [0.35, 0, 0] }, 'in');
      f.hit(k, 'heavy'); a.go(s + d, -f.reach).tilt(s + d, 0);
    }
  },
  joust: (f, t, e) => {
    const { a } = f, b = t + (e - t) * 0.35, k = t + (e - t) * 0.68;
    a.go(b, -f.reach - 0.45).tilt(b, -0.22).arm(b, 'R', -0.4, -1.1, HALF).go(k, -f.reach + 0.12, -0.12, 0, 'in').tilt(k, 0.2, 0, 'in').arm(k, 'R', -1.2, -0.3, HALF, 'in');
    f.sound(b, 'charge', 0.6); f.hit(k, 'heavy'); a.go(e, -f.reach).tilt(e, 0);
  },
  bolts: (f, t, e) => {
    const { a, v } = f, n = beats(e - t, 0.28), d = (e - t) / n;
    for (let i = 0; i < n; i++) {
      const s = t + i * d, k = s + d * 0.95, L = i % 2;
      if (L) a.pose(s + d * 0.4, { armL: [-1.7, 0, 0.1], foreL: [-0.1, 0, 0] }, 'out').pose(k, { armL: [-1.1, 0, 0.3], foreL: [-0.6, 0, 0] });
      else a.arm(s + d * 0.4, 'R', -1.6, -0.2, 0.9, 'out').arm(k, 'R', -1.0, -0.6, 0.2);
      f.at(s + d * 0.3, () => f.fx.orb(L ? a.point(0.75, 0.35) : a.tip('weapon', 0.57), v.point(0.6), a.spark, d * 0.62, 0.085, 0.12, i % 2 ? 0.35 : -0.35));
      f.sound(s + d * 0.3, 'magic', 0.45); f.hit(k, 'light');
    }
  },
  push: (f, t, e) => {
    const { a, v } = f, s = t + (e - t) * 0.25;
    a.arm(s, 'R', -1.55, -0.1, 1.1).pose(s, { armL: [-1.5, 0, 0], foreL: [0, 0, 0] }).tilt(s, 0.12);
    const n = beats(e - s, 0.16);
    for (let i = 0; i < n; i++) f.at(s + ((e - s) * i) / n, () => { f.fx.beam(a.tip('weapon', 0.57), v.point(0.6, 0.15), a.spark, 0.055, 0.22); f.fx.spark(v.point(0.6, 0.2), a.spark, 10, 3); f.theatre.stage.flash(v.point(0.7, 0.3), a.spark, 9); });
    f.sound(s, 'magic'); v.stay(s).go(e, 0.22).tilt(e, -0.2); f.block(s, v); f.hit(e - 0.02, 'light'); a.tilt(e, 0);
  },
  duel: (f, t, e) => {
    const { a, v } = f, m = t + (e - t) * 0.55, k = e - 0.04;
    f.swing(v, t, t + (m - t) * 0.5, 0);
    f.at(t + (m - t) * 0.4, () => f.fx.orb(v.point(0.7, 0.35), a.point(0.6, 0.3), v.spark, (m - t) * 0.6, 0.1, 0.2));
    a.arm(m, 'R', -1.3, -0.4, 0.1).pose(m, { armL: [-1.6, 0, 0], foreL: [0, 0, 0] });
    f.at(m, () => { f.fx.ward(a.point(0.6), a.spark); f.fx.spark(a.point(0.6, 0.5), v.spark, 24, 4); f.stop(0.05, 0.3); }); f.sound(m, 'clash', 0.8);
    a.arm(m + (k - m) * 0.5, 'R', -1.7, -0.1, 1.0, 'out');
    f.at(m + (k - m) * 0.4, () => f.fx.orb(a.tip('weapon', 0.57), v.point(0.6), a.spark, (k - m) * 0.6, 0.12, 0.1)); f.hit(k, 'heavy');
  },
  punches: (f, t, e) => {
    const { a } = f, n = beats(e - t, 0.36), d = (e - t) / n;
    for (let i = 0; i < n; i++) {
      const s = t + i * d, k = s + d * 0.62, S = i % 2 ? 'L' : 'R', o = S === 'R' ? 1 : -1;
      a.pose(s + d * 0.32, { [`arm${S}`]: [0.6, 0, -o * 0.4], [`fore${S}`]: [-1.7, 0, 0], torso: [0, -o * 0.6, 0] }, 'out')
        .pose(k, { [`arm${S}`]: [-1.65, 0, o * 0.1], [`fore${S}`]: [-0.05, 0, 0], torso: [0.2, o * 0.7, 0] }, 'in').go(k, -f.reach + 0.14, 0, 0, 'in').go(s + d, -f.reach);
      f.sound(s + d * 0.4, 'swing', 0.5); f.hit(k, i === n - 1 ? 'heavy' : 'light');
      a.pose(s + d * 1.05, { [`arm${S}`]: [-0.9, 0, -o * 0.35], [`fore${S}`]: [-1.3, 0, 0] });
    }
  },
  quake: (f, t, e) => {
    const { a, v } = f, up = t + (e - t) * 0.4, k = t + (e - t) * 0.62;
    a.pose(up, { armR: [-2.9, 0, -0.1], armL: [-2.9, 0, 0.1], foreR: [-0.2, 0, 0], foreL: [-0.2, 0, 0], torso: [-0.2, 0, 0] }).pose(k, { armR: [-0.7, 0, 0.1], armL: [-0.7, 0, -0.1], torso: [0.6, 0, 0] }, 'in').tilt(k, 0.18, 0, 'in');
    f.at(k, () => { f.fx.shockwave(a.point(0, 0.4), 0xffc890, 1.8); f.fx.dust(a.point(0, 0.5), 22, 1.5); f.stop(0.06, 0.8); }); f.sound(k, 'slam');
    v.stay(k).go(k + (e - k) * 0.45, 0.08, 0, 0.42, 'out').tilt(k + (e - k) * 0.45, -0.3, 0.15).go(e, 0.05, 0, 0, 'in').tilt(e, 0, 0);
    guard(a, e); a.tilt(e, 0);
  },
  shove: (f, t, e) => {
    const { a, v } = f, k = t + (e - t) * 0.3;
    a.go(k, -0.58, 0, 0, 'in').tilt(k, 0.3, 0, 'in').pose(k, { armR: [-1.4, 0, 0], armL: [-1.4, 0, 0], foreR: [-0.3, 0, 0], foreL: [-0.3, 0, 0] }, 'in');
    f.hit(k, 'heavy');
    a.go(e - 0.05, -0.3, 0, 0, 'linear'); v.go(e - 0.05, 0.28, 0, 0, 'linear').tilt(e - 0.05, -0.3);
    for (let i = 1; i < 4; i++) f.at(k + ((e - k) * i) / 4, () => { f.fx.spark(v.point(0.04), 0xffb060, 12, 3); f.fx.dust(v.point(0), 4, 0.5); });
    f.reach = 0.62;
  },
  flurry: (f, t, e) => {
    const { a } = f, n = beats(e - t, 0.17), d = (e - t) / n;
    for (let i = 0; i < n; i++) {
      const s = t + i * d, k = s + d * 0.7;
      f.swing(a, s, k, i); a.go(k, -f.reach + 0.05, i % 2 ? 0.1 : -0.1); f.hit(k, 'light');
      f.at(k, () => f.fx.slash(f.v.point(0.65, 0.2), a.yaw, i % 2 ? 0.7 : -0.7 + Math.PI, a.spark, 0.6));
    }
  },
  whirl: (f, t, e) => {
    const { a } = f, n = beats(e - t, 0.3);
    a.arm(t + 0.08, 'R', -1.45, -0.05, HALF, 'out', 1.1).arm(t + 0.08, 'L', -1.45, -0.05, HALF, 'out', 1.1).face(e, Math.PI * 2 * n, 'linear').face(e + 0.001, 0).go(e, -f.reach + 0.05);
    for (let i = 0; i < n; i++) { const k = t + ((e - t) * (i + 0.6)) / n; f.hit(k, 'light'); f.sound(k - 0.08, 'swing', 0.7); f.at(k, () => f.fx.slash(f.v.point(0.6, 0.2), a.yaw, HALF, a.spark, 0.75)); }
  },
  heavy: (f, t, e) => {
    const { a } = f, n = beats(e - t, 0.6), d = (e - t) / n;
    for (let i = 0; i < n; i++) { const s = t + i * d, k = s + d * 0.7; f.swing(a, s, k, i); a.go(k, -f.reach + 0.08, 0, 0, 'in'); f.hit(k, 'heavy'); }
  },
  lock: (f, t, e) => {
    const { a, v } = f, k = t + (e - t) * 0.3;
    f.swing(a, t, k, 0); a.go(k, -0.72, 0, 0, 'in'); f.block(k, v); f.parry(k, v, a);
    const p = e - 0.12;
    a.arm(k + 0.05, 'R', -1.3, -0.5, 0.35).go(p, -0.62, 0, 0, 'linear').tilt(p, 0.2);
    for (let i = 1; i < 4; i++) f.at(k + ((p - k) * i) / 4, () => { f.fx.spark(v.point(0.75, 0.35), 0xffd090, 14, 3); f.stop(0, 0.2); });
    v.go(p, 0.08, 0, 0, 'linear').tilt(p, -0.24); f.hit(p, 'heavy'); a.go(e, -f.reach).tilt(e, 0);
  },
};

// ---- finishers -------------------------------------------------------------

export const FINISHERS: Record<string, Part> = {
  lunge: (f, t, e) => {
    const { a } = f, w = t + (e - t) * 0.68;
    a.arm(w, 'R', 0.5, -1.7, HALF).pose(w, { torso: [-0.1, -0.8, 0], armL: [-1.4, 0, 0.2] }).go(w, -f.reach - 0.3).tilt(w, -0.12);
    f.charge(w - 0.12, a);
    a.arm(e, 'R', -1.5, 0, HALF, 'in').pose(e, { torso: [0.25, 0.7, 0] }, 'in').go(e, -0.62, 0, 0, 'in').tilt(e, 0.34, 0, 'in');
    f.sound(w, 'swing');
  },
  vault: (f, t, e) => {
    const { a } = f, w = t + (e - t) * 0.6;
    a.go(w, -0.55, 0, 1.5, 'out').arm(w, 'R', -2.9, -0.6, 2.2).tilt(w, -0.25);
    f.charge(w - 0.1, a); a.go(e, -0.5, 0, 0.25, 'in').arm(e, 'R', -1.3, -0.1, 2.35, 'in').tilt(e, 0.45, 0, 'in'); f.sound(w, 'swing'); f.dust(t + 0.05, a, 0.9);
  },
  rising: (f, t, e) => {
    const { a, v } = f, w = t + (e - t) * 0.45, m = w + (e - w) * 0.4;
    a.arm(w, 'R', 0.3, -0.6, 2.3).tilt(w, 0.25).go(w, -f.reach + 0.05).arm(m, 'R', -2.4, -0.1, 0.5, 'in').tilt(m, -0.2, 0, 'in');
    f.hit(m, 'light'); v.go(e, 0.15, 0, 1.0, 'out').tilt(e, -1.1); f.charge(m + 0.04, a);
    a.arm(e - 0.06, 'R', -2.2, -0.9, 0.9).go(e, -0.5, 0, 0.45, 'in').arm(e, 'R', -2.3, 0, 0.75, 'in');
  },
  charge: (f, t, e) => {
    const { a } = f, w = t + (e - t) * 0.5;
    a.go(w, -f.reach - 1.15, 0, 0, 'out').tilt(w, -0.35).pose(w, { legL: [-1.8, 0, 0], legR: [-1.2, 0, 0], neck: [-0.25, 0, 0] }).arm(w, 'R', -0.5, -1.0, HALF);
    f.charge(w - 0.05, a); f.sound(w, 'charge');
    a.go(e, -0.55, 0, 0.05, 'in').tilt(e, 0.24, 0, 'in').arm(e, 'R', -1.1, -0.4, HALF, 'in').pose(e, { legL: [-1.5, 0, 0], legR: [-1.4, 0, 0], neck: [0.3, 0, 0] });
    for (let i = 0; i < 4; i++) f.at(w + ((e - w) * (i + 1)) / 5, () => f.fx.dust(a.point(0), 7, 0.9));
  },
  crash: (f, t, e) => {
    const { a } = f, w = t + (e - t) * 0.62;
    a.go(w, -0.6, 0, 1.55, 'out').tilt(w, -0.5).pose(w, { legL: [-1.9, 0, 0], legR: [-1.7, 0, 0], neck: [-0.3, 0, 0] }); f.charge(w - 0.1, a); f.dust(t + 0.04, a, 1.2);
    a.go(e, -0.32, 0, 0.12, 'in').tilt(e, 0.5, 0, 'in').pose(e, { legL: [-0.8, 0, 0], legR: [-0.8, 0, 0], neck: [0.4, 0, 0] }, 'in');
  },
  sweep: (f, t, e) => {
    const { a } = f, w = t + (e - t) * 0.6;
    a.arm(w, 'R', -0.9, -0.3, 1.8, 'smooth', 0.9).face(w, -0.9).go(w, -f.reach, 0.2).tilt(w, -0.1, 0.15); f.charge(w - 0.1, a); f.sound(w, 'swing');
    a.face(e, 0.9, 'in').go(e, -0.72, -0.05, 0, 'in').tilt(e, 0.1, -0.2, 'in'); f.at(e, () => f.fx.slash(f.v.point(0.5), a.yaw, HALF, a.spark, 1.1));
  },
  blast: (f, t, e) => {
    const { a, v } = f, w = e - 0.14;
    a.arm(w, 'R', -2.5, -0.3, 0).pose(w, { armL: [-2.4, 0, 0.5], foreL: [-0.3, 0, 0], head: [-0.25, 0, 0] }).go(w, -f.reach - 0.1, 0, 0.3, 'out');
    f.charge(t + 0.05, a, 'weapon', 0.57); f.charge(t + (w - t) * 0.5, a, 'weapon', 0.57);
    a.arm(w + 0.07, 'R', -1.55, 0, 1.3, 'in').pose(w + 0.07, { armL: [-1.5, 0, 0], head: [0.1, 0, 0] }, 'in').tilt(w + 0.07, 0.15);
    f.at(w + 0.08, () => { f.fx.beam(a.tip('weapon', 0.57), v.point(0.6), a.spark, 0.2, 0.5); f.theatre.stage.flash(v.point(0.7), a.spark, 30); }); f.sound(w, 'magic');
  },
  meteor: (f, t, e) => {
    const { a, v } = f, w = e - 0.3;
    a.arm(w, 'R', -3.0, -0.05, 0).pose(w, { armL: [-2.9, 0, 0.3], foreL: [0, 0, 0], head: [-0.4, 0, 0] }); f.charge(t + 0.05, a, 'weapon', 0.57);
    f.at(w, () => f.fx.orb(v.point(0).add(new THREE.Vector3(-0.8, 4.5, -0.6)), v.point(0.5), a.spark, 0.3, 0.26, 0)); f.sound(w, 'magic');
    a.arm(e, 'R', -1.2, -0.1, 1.4, 'in').pose(e, { armL: [-1.0, 0, 0.2], head: [0.1, 0, 0] }, 'in'); v.pose(e - 0.05, { head: [-0.5, 0, 0] });
  },
  implode: (f, t, e) => {
    const { a, v } = f, w = t + (e - t) * 0.35;
    a.arm(w, 'R', -1.5, -0.2, 0.4).pose(w, { armL: [-1.6, 0, 0], foreL: [-0.2, 0, 0] });
    v.go(e - 0.12, 0, 0, 0.75).tilt(e - 0.12, -0.35, 0.2).face(e, 2.5, 'in').scale(e - 0.1, 1.05).scale(e, 0.72, 'in');
    for (let i = 0; i < 7; i++) f.at(w + ((e - w) * i) / 7, () => { const p = v.point(0.5), r = i * 1.7; f.fx.orb(p.clone().add(new THREE.Vector3(Math.cos(r) * 1.1, 0.4 * Math.sin(r * 2), Math.sin(r) * 1.1)), p, a.spark, 0.2, 0.05, 0); });
    f.sound(w, 'magic', 0.8); a.pose(e, { armL: [-1.7, 0, -0.3], foreL: [-1.4, 0, 0] }, 'in');
  },
  slam: (f, t, e) => {
    const { a, v } = f, w = t + (e - t) * 0.66;
    a.pose(w, { armR: [-3.0, 0, 0.05], armL: [-3.0, 0, -0.05], foreR: [-0.15, 0, 0], foreL: [-0.15, 0, 0], torso: [-0.28, 0, 0] }).go(w, -f.reach + 0.1, 0, 0.35, 'out'); f.charge(w - 0.12, a, 'foreR', -0.2);
    a.pose(e, { armR: [-0.9, 0, 0.12], armL: [-0.9, 0, -0.12], torso: [0.62, 0, 0] }, 'in').go(e, -0.52, 0, 0, 'in').tilt(e, 0.2, 0, 'in');
    f.at(e, () => { f.fx.shockwave(v.point(0), 0xffc080, 2.4, 0.6); f.fx.dust(v.point(0), 30, 2); }); f.sound(e, 'slam');
  },
  clap: (f, t, e) => {
    const { a, v } = f, w = t + (e - t) * 0.7;
    a.pose(w, { armR: [-1.5, 0, -1.4], armL: [-1.5, 0, 1.4], foreR: [-0.1, 0, 0], foreL: [-0.1, 0, 0], torso: [-0.18, 0, 0] }).go(w, -0.6); f.charge(w - 0.1, a, 'foreR', -0.2);
    a.pose(e, { armR: [-1.6, 0, 0.35], armL: [-1.6, 0, -0.35], torso: [0.15, 0, 0] }, 'in').go(e, -0.45, 0, 0, 'in'); v.scale(e, 0.9, 'in'); f.sound(e, 'slam', 0.8);
  },
  bodydrop: (f, t, e) => {
    const { a, v } = f, w = t + (e - t) * 0.62;
    a.go(w, -0.15, 0, 2.3, 'out').pose(w, { armR: [-2.6, 0, -0.5], armL: [-2.6, 0, 0.5] }).tilt(w, -0.1); f.charge(w - 0.1, a, 'foreR', -0.2); f.dust(t + 0.05, a, 1.4);
    a.go(e, 0, 0, 0.55, 'in').pose(e, { armR: [-0.4, 0, -0.8], armL: [-0.4, 0, 0.8] }, 'in'); v.pose(e, { head: [-0.5, 0, 0] });
    f.at(e, () => { f.fx.shockwave(v.point(0), 0xffc080, 2.2); f.fx.dust(v.point(0), 24, 1.8); }); f.sound(e, 'slam');
  },
  combo: (f, t, e) => {
    const { a } = f, w = e - 0.2, n = beats(w - t, 0.11), d = (w - t) / n;
    for (let i = 0; i < n; i++) {
      const k = t + (i + 0.75) * d, s = ((i * 2.4) % 2) - 1;
      f.swing(a, t + i * d, k, i); a.go(k, -0.68, s * 0.3).face(k, -s * 0.4); if (i % 2 === 0) f.hit(k, 'light');
      f.at(k, () => f.fx.slash(f.v.point(0.45 + (i % 3) * 0.2, 0.1), a.yaw, i * 2.1, a.spark, 0.55));
    }
    a.arm(w + 0.06, 'R', -2.6, -0.3, -0.4, 'out', 0.5).arm(w + 0.06, 'L', -2.6, -0.3, -0.4, 'out', 0.5).face(w + 0.06, 0).go(w + 0.06, -0.85, 0, 0.2);
    a.arm(e, 'R', -0.8, 0, 1.9, 'in', -0.35).arm(e, 'L', -0.8, 0, 1.9, 'in', -0.35).go(e, -0.5, 0, 0, 'in').tilt(e, 0.25, 0, 'in');
    f.at(e, () => { for (const r of [0.8, -0.8]) f.fx.slash(f.v.point(0.6), a.yaw, r, a.spark, 1.2, 0.3); });
  },
  cyclone: (f, t, e) => {
    const { a, v } = f, w = t + (e - t) * 0.25;
    a.arm(w, 'R', -1.5, 0, HALF, 'smooth', 1.2).arm(w, 'L', -1.5, 0, HALF, 'smooth', 1.2).go(w, -0.75).face(e, Math.PI * 8, 'in').go(e, -0.62, 0, 0.55); a.face(e + 0.001, 0);
    v.stay(w).go(e, 0, 0, 0.85, 'in').face(e, Math.PI * 4, 'in').tilt(e, -0.3);
    for (let i = 0; i < 6; i++) f.at(w + ((e - w) * i) / 6, () => { f.fx.slash(v.point(0.3 + i * 0.12), a.yaw + i, HALF, a.spark, 0.8, 0.25); f.fx.dust(v.point(0), 4, 0.8); f.fx.spark(v.point(0.5), v.spark, 8, 3); });
    f.sound(w, 'swing'); f.sound((w + e) / 2, 'swing');
  },
  execute: (f, t, e) => {
    const { a } = f, w = t + (e - t) * 0.4, k = w + 0.1;
    a.arm(w, 'R', -0.5, -1.6, -0.5, 'smooth', 0.5).go(w, -f.reach - 0.35).tilt(w, 0.3).pose(w, { torso: [0, 0.9, 0] }); f.charge(w - 0.1, a); f.sound(w, 'swing');
    a.go(k, 0.62, 0.28, 0, 'linear').pose(k, { torso: [0, -0.9, 0] }).arm(k, 'R', -1.4, 0, HALF, 'linear', 0.8);
    f.at(w + 0.05, () => { f.fx.slash(f.v.point(0.6), a.yaw, HALF - 0.3, 0xffffff, 1.4, 0.3); f.stop(0.09, 0.25); });
    f.at(k, () => f.fx.spark(a.point(0.05), a.spark, 18, 3)); f.at(k + (e - k) * 0.5, () => f.fx.spark(f.v.point(0.6), 0xffffff, 6, 1));
    a.arm(e, 'R', -0.3, -0.4, 2.4, 'smooth', 0.3); f.v.wait(e - 0.02);
  },
  cleave: (f, t, e) => {
    const { a, v } = f, w = t + (e - t) * 0.74;
    a.arm(w, 'R', -2.9, -0.35, -0.7).pose(w, { armL: [-2.8, 0, -0.35], foreL: [-0.4, 0, -0.3], torso: [-0.25, 0, 0], cape: [0.4, 0, 0] }).go(w, -f.reach + 0.06, 0, 0.06); f.charge(t + (w - t) * 0.6, a, 'weapon', -0.5);
    v.pose(w, { head: [-0.35, 0, 0] }).go(w, 0.05).tilt(w, -0.12);
    a.arm(e, 'R', -0.8, 0, 2.0, 'in').pose(e, { armL: [-0.8, 0, -0.35], torso: [0.6, 0, 0], cape: [1.1, 0, 0] }, 'in').go(e, -0.66, 0, 0, 'in').tilt(e, 0.2, 0, 'in');
    f.at(e, () => { f.fx.slash(v.point(0.6), a.yaw, 0, a.spark, 1.5, 0.35); f.fx.shockwave(v.point(0), 0xffd090, 2); }); f.sound(w, 'swing'); f.sound(e, 'slam');
  },
  arc: (f, t, e) => {
    const { a } = f, w = t + (e - t) * 0.72;
    a.arm(w, 'R', -1.3, -0.2, 1.35).pose(w, { torso: [0, -1.5, 0], armL: [-1.3, 0, -0.4], cape: [0.4, 0, 0.3] }).face(w, -0.5); f.charge(t + (w - t) * 0.6, a, 'weapon', -0.5);
    a.pose(e, { torso: [0.1, 0.9, 0], cape: [0.8, 0, -0.4] }, 'in').face(e, 0.45, 'in').go(e, -0.68, 0, 0, 'in'); f.sound(w, 'swing');
    f.at(e, () => f.fx.slash(f.v.point(0.6), a.yaw, HALF, a.spark, 1.5, 0.35));
  },
  judgment: (f, t, e) => {
    const { a, v } = f, w = t + (e - t) * 0.55, k = w + 0.12;
    a.arm(w, 'R', -2.7, -0.2, 0).pose(w, { armL: [-2.6, 0, -0.35], torso: [-0.15, 0, 0] }); f.charge(w - 0.15, a, 'weapon', -0.5);
    a.arm(k, 'R', -0.7, -0.7, Math.PI, 'in').pose(k, { armL: [-0.7, 0, -0.1], foreL: [-0.9, 0, -0.6], torso: [0.35, 0, 0] }, 'in');
    f.at(k, () => { f.fx.dust(a.point(0, 0.35), 14, 1.2); f.stop(0.05, 0.6); }); f.sound(k, 'slam');
    for (let i = 0; i < 5; i++) f.at(k + ((e - k) * i) / 5, () => { const p = f.place(-f.reach + 0.35 + ((f.reach - 0.35) * i) / 5, 0, 0); f.fx.spark(p, a.spark, 16, 4, new THREE.Vector3(0, 1, 0)); f.fx.shockwave(p, a.spark, 0.5, 0.3); });
    f.at(e - 0.02, () => { const p = v.point(0); f.fx.beam(p, p.clone().add(new THREE.Vector3(0, 5, 0.01)), a.spark, 0.4, 0.6); }); f.sound(e - 0.02, 'magic');
  },
};
