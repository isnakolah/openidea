/** How fast the picture changes by itself: a step stands long enough to be read, and what came meanwhile is skipped. */

/** How long a step stands before a newer one takes its place. */
export const STOOD_MS = 1_800;

export interface Pace {
  /** A newer step is there. It shows once the last one has stood; of several only the newest. */
  offer(id: number): void;
  /** Shows a step now. */
  put(id: number): void;
  /** The window is seen again. */
  wake(): void;
  /** Nothing more is shown until the next offer. */
  stop(): void;
}

const isHidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

export function createPace(show: (id: number) => void, hidden: () => boolean = isHidden): Pace {
  let since = -Infinity;
  let next: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const stop = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    next = null;
  };
  const put = (id: number) => {
    stop();
    since = Date.now();
    show(id);
  };
  const offer = (id: number) => {
    next = id;
    if (timer !== null) return;
    const left = since + STOOD_MS - Date.now();
    if (left > 0) timer = setTimeout(turn, left);
    else turn();
  };
  function turn() {
    timer = null;
    // Kept until the window is seen again.
    if (next !== null && !hidden()) put(next);
  }
  return { offer, put, stop, wake: () => void (next !== null && timer === null && offer(next)) };
}
