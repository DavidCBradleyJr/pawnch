/** Anything that speaks UCI one line at a time: the browser worker, or Node in tests. */
export interface EngineIo {
  send(line: string): void;
  onLine(fn: (line: string) => void): void;
  onError(fn: (message: string) => void): void;
  close(): void;
}

export interface Line {
  move: string;
  /** Centipawns for the side to move. Mates are folded in as large numbers. */
  score: number;
  mate: number | null;
  /** How the move looked at the shallow depth, before the engine saw further. */
  shallow: number;
  pv: string[];
}
export interface Analysis { best: string; lines: Line[] }

export interface SearchOptions {
  startFen: string;
  moves: string[];
  multipv?: number;
  depth?: number;
  movetime?: number;
  shallowDepth?: number;
  /** UCI options for this search, such as strength limits. */
  options?: Record<string, string | number | boolean>;
}

export function workerIo(url: string): EngineIo {
  const w = new Worker(url);
  return {
    send: (l) => w.postMessage(l),
    onLine: (fn) => { w.onmessage = (e: MessageEvent<unknown>) => { for (const l of String(e.data).split('\n')) fn(l); }; },
    onError: (fn) => { w.onerror = (e) => { e.preventDefault(); fn(e.message || 'The chess engine could not load.'); }; },
    close: () => w.terminate(),
  };
}

const mateScore = (n: number) => (n > 0 ? 1600 - Math.min(n, 12) * 40 : -1600 + Math.min(-n, 12) * 40);

/** One Stockfish process. Searches queue up, and `stop` ends the running one early. */
export class Engine {
  private ready: Promise<void>;
  private queue: Promise<unknown>;
  private listener: ((line: string) => void) | null = null;
  private fail: ((e: Error) => void) | null = null;
  private applied = new Map<string, string>();
  private dead: Error | null = null;

  constructor(private io: EngineIo) {
    io.onLine((l) => this.listener?.(l));
    io.onError((m) => { this.dead = new Error(m); this.fail?.(this.dead); });
    this.ready = this.wait('uci', (l) => l === 'uciok').then(() => this.wait('isready', (l) => l === 'readyok'));
    this.queue = this.ready.catch(() => undefined);
  }

  analyse(o: SearchOptions): Promise<Analysis> {
    const run = async () => { await this.ready; return this.search(o); };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }
  stop(): void { this.io.send('stop'); }
  close(): void { this.io.close(); this.dead = new Error('closed'); this.fail?.(this.dead); }

  private wait(cmd: string, done: (l: string) => boolean): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.dead) return reject(this.dead);
      this.fail = reject;
      this.listener = (l) => { if (done(l)) { this.listener = null; resolve(); } };
      this.io.send(cmd);
    });
  }

  private set(name: string, value: string | number | boolean): void {
    if (this.applied.get(name) === String(value)) return;
    this.applied.set(name, String(value));
    this.io.send(`setoption name ${name} value ${value}`);
  }

  private async search(o: SearchOptions): Promise<Analysis> {
    for (const [k, v] of Object.entries({ UCI_LimitStrength: false, 'Skill Level': 20, MultiPV: o.multipv ?? 1, ...o.options })) this.set(k, v);
    await this.wait('isready', (l) => l === 'readyok');
    const found = new Map<string, Line>();
    let best = '';
    this.io.send(`position fen ${o.startFen}${o.moves.length ? ` moves ${o.moves.join(' ')}` : ''}`);
    const go = `go${o.depth ? ` depth ${o.depth}` : ''}${o.movetime ? ` movetime ${o.movetime}` : ''}`;
    let deepest = 0;
    await this.wait(go, (l) => {
      const m = /^info depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+)( lowerbound| upperbound)?.*? pv (.+)$/.exec(l);
      if (m && !m[5]) {
        const depth = Number(m[1]), pv = m[6].split(' '), mate = m[3] === 'mate' ? Number(m[4]) : null, score = mate === null ? Number(m[4]) : mateScore(mate);
        const old = found.get(pv[0]);
        deepest = Math.max(deepest, depth);
        found.set(pv[0], { move: pv[0], score, mate, pv, shallow: old && depth > (o.shallowDepth ?? 0) ? old.shallow : score });
      }
      if (!l.startsWith('bestmove')) return false;
      best = l.split(' ')[1];
      return true;
    });
    if (!best || best === '(none)') throw new Error('No move found');
    return { best, lines: [...found.values()].sort((a, b) => b.score - a.score) };
  }
}
