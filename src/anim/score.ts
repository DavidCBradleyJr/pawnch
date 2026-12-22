export type Ease = 'smooth' | 'in' | 'out' | 'linear' | 'back';
const EASE: Record<Ease, (t: number) => number> = {
  linear: (t) => t, smooth: (t) => t * t * (3 - 2 * t), in: (t) => t * t * t, out: (t) => 1 - (1 - t) ** 3,
  back: (t) => { const c = 1.9; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; },
};
interface Key { t: number; v: number[]; ease: Ease }

/** A timeline of keyed channels and one-off cues. Pure data: it neither knows nor touches the scene. */
export class Score {
  private channels = new Map<string, Key[]>();
  private cues: { t: number; fn: () => void }[] = [];
  private next = 0;
  time = 0;
  end = 0;

  /** Arrive at `v` at time `t`. */
  key(channel: string, t: number, v: number[], ease: Ease = 'smooth'): this {
    let keys = this.channels.get(channel);
    if (!keys) this.channels.set(channel, (keys = []));
    let i = keys.length;
    while (i > 0 && keys[i - 1].t > t) i--;
    keys.splice(i, 0, { t, v, ease });
    return this;
  }
  /** Keep whatever the channel holds until `t`, so the next key starts from there and not from the key before. */
  hold(channel: string, t: number): this { return this.key(channel, t, this.sample(channel, t) ?? [0, 0, 0]); }
  cue(t: number, fn: () => void): this {
    let i = this.cues.length;
    while (i > 0 && this.cues[i - 1].t > t) i--;
    this.cues.splice(i, 0, { t, fn });
    return this;
  }

  sample(channel: string, t: number): number[] | null {
    const keys = this.channels.get(channel);
    if (!keys?.length) return null;
    let i = 0;
    while (i < keys.length && keys[i].t <= t) i++;
    if (i === keys.length) return keys[i - 1].v;
    const b = keys[i], a = i ? keys[i - 1] : { t: 0, v: b.v.map(() => 0) }, u = b.t > a.t ? Math.max(0, (t - a.t) / (b.t - a.t)) : 1, e = EASE[b.ease](u);
    return b.v.map((x, k) => (a.v[k] ?? 0) + (x - (a.v[k] ?? 0)) * e);
  }
  names(): Iterable<string> { return this.channels.keys(); }

  /** Moves time on and fires cues. Returns false once the end is reached. */
  advance(dt: number): boolean {
    this.time += dt;
    while (this.next < this.cues.length && this.cues[this.next].t <= this.time) this.cues[this.next++].fn();
    return this.time < this.end;
  }
}
