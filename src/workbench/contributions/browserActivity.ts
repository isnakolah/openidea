/**
 * What agent chats do in their workspaces' browsers, across the windows of a project: a chat
 * that works in a checkout behind the frame says so in Sessions and under the chat on screen.
 * Each window's Browser feature publishes its own chats; windows hear one another through
 * `localStorage`.
 */
import { create } from "zustand";

export interface BrowserActivity {
  /** Translated, lower case: `typing into Email`. Null before the chat's first action. */
  doing: string | null;
  /** The page, as the address field shows it: `localhost:3001/login`. */
  address: string;
  /** The tabs of that workspace's browser. */
  tabs: number;
}

const PREFIX = "openidea.browserActivity.v1:";
/** An entry not refreshed for this long was left by a window that went away without saying so. */
const STALE_MS = 3 * 60_000;

function parse(raw: string | null, now: number): BrowserActivity | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<BrowserActivity> & { atMs?: unknown };
    if (typeof v.address !== "string" || typeof v.atMs !== "number" || now - v.atMs > STALE_MS) return null;
    return {
      doing: typeof v.doing === "string" ? v.doing : null,
      address: v.address,
      tabs: typeof v.tabs === "number" ? v.tabs : 1,
    };
  } catch {
    return null;
  }
}

const same = (a: BrowserActivity, b: BrowserActivity) =>
  a.doing === b.doing && a.address === b.address && a.tabs === b.tabs;

/** Every window's entries; one that did not change keeps its object, so its row does not render again. */
function readAll(was: ReadonlyMap<string, BrowserActivity>): ReadonlyMap<string, BrowserActivity> {
  const all = new Map<string, BrowserActivity>();
  const now = Date.now();
  let changed = false;
  const localStorage = globalThis.localStorage;
  if (!localStorage) return was;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(PREFIX)) continue;
    const read = parse(localStorage.getItem(key), now);
    if (!read) continue;
    const task = key.slice(PREFIX.length);
    const before = was.get(task);
    const kept = before && same(before, read) ? before : read;
    if (kept !== before) changed = true;
    all.set(task, kept);
  }
  return changed || all.size !== was.size ? all : was;
}

/** By agent task id. */
export const useBrowserActivity = create<{ byTask: ReadonlyMap<string, BrowserActivity> }>(() => ({
  byTask: readAll(new Map()),
}));

const refresh = () => useBrowserActivity.setState((s) => ({ byTask: readAll(s.byTask) }));

let own = new Set<string>();

/** This window's chats and what they do in its browser, replacing what it published before. */
export function publishBrowserActivity(tasks: ReadonlyMap<string, BrowserActivity>): void {
  for (const task of own) if (!tasks.has(task)) localStorage.removeItem(PREFIX + task);
  const atMs = Date.now();
  for (const [task, activity] of tasks) localStorage.setItem(PREFIX + task, JSON.stringify({ ...activity, atMs }));
  own = new Set(tasks.keys());
  refresh();
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === null || e.key.startsWith(PREFIX)) refresh();
  });
  window.addEventListener("pagehide", () => publishBrowserActivity(new Map()));
}
