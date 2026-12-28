/**
 * The time a board lives in. It stands still until it is told to go on, so a board that plays by itself is drawn
 * at the same moment in every run, however fast the computer is.
 */

/** 15 January 2026, 10:00 UTC: the moment the capture uses too. */
const START = Date.UTC(2026, 0, 15, 10);
const FRAME = 16;
/** A board that asks for more than this in one go is taken to be stuck. */
const MOST_RUNS = 50_000;

interface Due {
  id: number;
  at: number;
  every: number | null;
  run: () => void;
}

export class Clock {
  now = 0;
  #due: Due[] = [];
  #last = 0;
  #after: () => void;

  /** `after` runs behind every timer: the board draws itself again there. */
  constructor(after: () => void) {
    this.#after = after;
  }

  get waiting(): boolean {
    return this.#due.length > 0;
  }

  advance(ms: number): void {
    const end = this.now + ms;
    for (let runs = 0; ; runs++) {
      const next = this.#due.reduce<Due | null>((first, due) => (first && first.at <= due.at ? first : due), null);
      if (!next || next.at > end) break;
      if (runs === MOST_RUNS) throw new Error("its timers never come to rest");
      this.now = Math.max(this.now, next.at);
      if (next.every === null) this.#clear(next.id);
      else next.at += next.every;
      next.run();
      this.#after();
    }
    this.now = end;
  }

  /** What the logic of a board gets in place of the browser's own. */
  globals(): Record<string, unknown> {
    const wall = () => START + this.now;
    const add = (run: unknown, delay: unknown, repeat: boolean, args: unknown[]) => {
      const wait = Math.max(repeat ? 1 : 0, Number(delay) || 0);
      const id = ++this.#last;
      const call = () => (run as (...given: unknown[]) => void)(...args);
      this.#due.push({ id, at: this.now + wait, every: repeat ? wait : null, run: call });
      return id;
    };
    const clear = (id: unknown) => this.#clear(id);
    return {
      setTimeout: (run: unknown, delay?: unknown, ...args: unknown[]) => add(run, delay, false, args),
      setInterval: (run: unknown, delay?: unknown, ...args: unknown[]) => add(run, delay, true, args),
      requestAnimationFrame: (run: (at: number) => void) => add(() => run(this.now), FRAME, false, []),
      clearTimeout: clear,
      clearInterval: clear,
      cancelAnimationFrame: clear,
      performance: { now: () => this.now },
      Date: class extends Date {
        constructor(...args: unknown[]) {
          super(...((args.length ? args : [wall()]) as [number]));
        }
        static override now(): number {
          return wall();
        }
      },
    };
  }

  #clear(id: unknown): void {
    this.#due = this.#due.filter((due) => due.id !== id);
  }
}
