/**
 * Reads faster than `READ_BATCH_MS` apart are batched: only the last one of a burst is
 * shown. A burst that never pauses still shows its latest read every `READ_MAX_WAIT_MS`.
 */

export const READ_BATCH_MS = 1_500;
export const READ_MAX_WAIT_MS = 4_500;

export class ReadBatcher<T> {
  private pending: T | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private firstAt = 0;

  constructor(
    private readonly show: (item: T) => void,
    private readonly delay = READ_BATCH_MS,
    private readonly maxWait = READ_MAX_WAIT_MS,
  ) {}

  push(item: T, now = Date.now()) {
    if (this.pending === null) this.firstAt = now;
    this.pending = item;
    if (this.timer !== null) clearTimeout(this.timer);
    const wait = Math.max(0, Math.min(this.delay, this.firstAt + this.maxWait - now));
    this.timer = setTimeout(() => this.flush(), wait);
  }

  /** Whether a read waits to be shown. */
  get waiting(): boolean {
    return this.pending !== null;
  }

  /** Drops the waiting read (an edit took over, or following paused). */
  cancel() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.pending = null;
  }

  private flush() {
    this.timer = null;
    const item = this.pending;
    this.pending = null;
    if (item !== null) this.show(item);
  }
}
