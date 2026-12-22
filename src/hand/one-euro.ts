/** One Euro filter (Casiez, Roussel, Vogel 2012): heavy smoothing when still, light when moving. */
export class OneEuro {
  private x: number | null = null;
  private dx = 0;
  private last = 0;

  constructor(private minCutoff: number, private beta: number, private dCutoff = 1) {}

  reset(): void { this.x = null; this.dx = 0; }

  /** `t` in milliseconds. */
  next(v: number, t: number): number {
    if (this.x === null) { this.x = v; this.last = t; return v; }
    const dt = Math.max(1e-3, (t - this.last) / 1000);
    this.last = t;
    const a = (cutoff: number) => { const r = 2 * Math.PI * cutoff * dt; return r / (r + 1); };
    this.dx += ((v - this.x) / dt - this.dx) * a(this.dCutoff);
    this.x += (v - this.x) * a(this.minCutoff + this.beta * Math.abs(this.dx));
    return this.x;
  }
}
