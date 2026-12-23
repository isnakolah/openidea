/**
 * News in the status bar: what the IDE has to tell you, one item at a time where the file path
 * is, instead of balloons over the editor. Each notification shown as news is one item; one that
 * reports problems in code (a build's errors) is one item per problem.
 */
import { create } from "zustand";
import type { NewsProblem } from "./contributions";
import type { IdeNotification, NotificationLevel } from "./notificationStore";

/** Problems of one notification shown as items at most; the rest are in the Build window. */
export const MAX_PROBLEM_ITEMS = 20;
/** "Fixed" stays this long before the item leaves. */
export const FIXED_LINGER_MS = 1600;

export interface NewsItem {
  /** `<notification id>` or `<notification id>:<problem index>`. */
  key: string;
  id: number;
  level: NotificationLevel;
  notification: IdeNotification;
  problem?: NewsProblem;
}

/** While Claude works on an item, and just after its problem is gone. */
export type NewsPhase = "fixing" | "fixed";

const RANK: Record<NotificationLevel, number> = { error: 0, warning: 1, info: 2 };

export const problemKey = (id: number, index: number) => `${id}:${index}`;

/** News items of the notifications shown as news: most severe first, then newest, problems in order. */
export function newsItems(notifications: readonly IdeNotification[], resolved: ReadonlySet<string>): NewsItem[] {
  const out: NewsItem[] = [];
  for (const n of notifications) {
    if (!n.balloon) continue;
    const problems = n.problems?.slice(0, MAX_PROBLEM_ITEMS) ?? [];
    if (!problems.length) {
      out.push({ key: String(n.id), id: n.id, level: n.level, notification: n });
      continue;
    }
    problems.forEach((p, i) => {
      const key = problemKey(n.id, i);
      if (!resolved.has(key)) out.push({ key, id: n.id, level: p.level ?? n.level, notification: n, problem: p });
    });
  }
  // Stable: within a level, the notifications keep their order (newest first) and problems theirs.
  return out
    .map((item, order) => ({ item, order }))
    .sort((a, b) => RANK[a.item.level] - RANK[b.item.level] || a.order - b.order)
    .map((x) => x.item);
}

/** Whether a diagnostic still reports `problem` (same text; a build's line may have moved). */
export function stillReported(problem: NewsProblem, diagnostics: ReadonlyArray<{ message: string }>): boolean {
  const want = normalize(problem.message);
  return diagnostics.some((d) => normalize(d.message) === want);
}

const normalize = (s: string) => s.replace(/\s+/g, " ").trim();

/** File name of `path`, for the item's place. */
export function baseName(path: string): string {
  const slash = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return path.slice(slash + 1);
}

/** The item's place: `File.cs:42` (1-based line, as editors show it). */
export function placeLabel(p: NewsProblem): string {
  return `${baseName(p.path)}:${p.line + 1}`;
}

/** The item a step of `delta` from `current` lands on, wrapping around. */
export function stepKey(items: readonly NewsItem[], current: string | null, delta: number): string | null {
  if (!items.length) return null;
  const at = Math.max(
    0,
    items.findIndex((i) => i.key === current),
  );
  const n = items.length;
  return items[(((at + delta) % n) + n) % n]!.key;
}

interface StatusNewsState {
  /** The item shown; when it leaves, the one that took its place. */
  current: string | null;
  /** Its index when last shown, to land on its neighbour when it leaves. */
  lastIndex: number;
  /** The item shown before one that came to the front (`frontNews`): it returns when that one leaves. */
  back: string | null;
  /** All of them hidden (`workbench.news.hide`): shown again once a notification newer than this arrives. */
  hiddenAfter: number | null;
  phase: ReadonlyMap<string, NewsPhase>;
  /** Problems found gone from their file, or closed with ✕: their items left. */
  resolved: ReadonlySet<string>;
}

export const useStatusNews = create<StatusNewsState>(() => ({
  current: null,
  lastIndex: 0,
  back: null,
  hiddenAfter: null,
  phase: new Map(),
  resolved: new Set(),
}));

export function setNewsPhase(key: string, phase: NewsPhase | null) {
  useStatusNews.setState((s) => {
    const next = new Map(s.phase);
    if (phase) next.set(key, phase);
    else next.delete(key);
    return { phase: next };
  });
}

export function resolveNews(key: string) {
  useStatusNews.setState((s) => {
    const resolved = new Set(s.resolved);
    resolved.add(key);
    const phase = new Map(s.phase);
    phase.delete(key);
    return { resolved, phase };
  });
}

export function showNews(key: string | null) {
  useStatusNews.setState({ current: key, back: null, hiddenAfter: null });
}

/** Shows `key` until it leaves, then the item it took the place of. */
export function frontNews(key: string) {
  useStatusNews.setState((s) => ({ current: key, back: s.current === key ? s.back : (s.back ?? s.current) }));
}

/** A notification that takes the place of an earlier one (the same `key`) is shown where that one was. */
export function replaceNews(from: string, to: string) {
  const { current, back } = useStatusNews.getState();
  if (current === from) useStatusNews.setState({ current: to });
  if (back === from) useStatusNews.setState({ back: to });
}

export function hideNews(newestId: number) {
  useStatusNews.setState({ hiddenAfter: newestId });
}

export function resetStatusNews() {
  useStatusNews.setState({
    current: null,
    lastIndex: 0,
    back: null,
    hiddenAfter: null,
    phase: new Map(),
    resolved: new Set(),
  });
}

/** The item shown now: the chosen one while it is there, else the one it took the place of, else its neighbour. */
export function currentItem(
  items: readonly NewsItem[],
  { current, back, lastIndex }: Pick<StatusNewsState, "current" | "back" | "lastIndex">,
): NewsItem | null {
  if (!items.length) return null;
  const at = (key: string | null) => items.find((i) => i.key === key);
  return at(current) ?? at(back) ?? items[Math.min(lastIndex, items.length - 1)]!;
}

/** All hidden, and nothing newer since. */
export function isHidden(items: readonly NewsItem[], hiddenAfter: number | null): boolean {
  return hiddenAfter !== null && !items.some((i) => i.id > hiddenAfter);
}
