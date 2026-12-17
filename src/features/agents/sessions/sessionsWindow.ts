/**
 * Sessions' window size and the width of its list, kept between openings: it opens at the size
 * it was left at, never below its minimum.
 */

export const SESSIONS_MIN = { w: 880, h: 560 } as const;
export const SESSIONS_DEFAULT = { w: 1040, h: 680 } as const;
/** The list never gets narrower than this, the chat beside it never narrower than `CHAT_MIN`. */
export const LIST_MIN = 340;
export const CHAT_MIN = 420;
const LIST_DEFAULT = 400;

const SIZE_KEY = "openidea.sessions.size.v1";
const LIST_KEY = "openidea.sessions.listWidth.v1";

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** The size Sessions opens at: the one it was last left at, at least its minimum. */
export function sessionsWindowSize(): { w: number; h: number } {
  const v = read(SIZE_KEY) as { w?: unknown; h?: unknown } | null;
  if (!v || !finite(v.w) || !finite(v.h)) return { ...SESSIONS_DEFAULT };
  return { w: Math.max(SESSIONS_MIN.w, Math.round(v.w)), h: Math.max(SESSIONS_MIN.h, Math.round(v.h)) };
}

export function saveSessionsWindowSize(size: { w: number; h: number }) {
  write(SIZE_KEY, { w: Math.round(size.w), h: Math.round(size.h) });
}

/** The list's width as last left, before it is fitted to the window. */
export function sessionsListWidth(): number {
  const v = read(LIST_KEY);
  return finite(v) ? Math.round(v) : LIST_DEFAULT;
}

export function saveSessionsListWidth(width: number) {
  write(LIST_KEY, Math.round(width));
}

/** `width` kept between the list's minimum and what leaves the chat its own, in a body `total` wide. */
export function clampListWidth(width: number, total: number): number {
  const max = Math.max(LIST_MIN, total - CHAT_MIN);
  return Math.min(max, Math.max(LIST_MIN, width));
}
