/** Searching everything the factory remembers: the query, its filters and the hit on show. */
import { create } from "zustand";
import { executeAction } from "@/platform/actions";
import type { MemoryHit, MemoryQuery } from "@/platform/ipc";
import { factoryClient } from "../client";
import { now } from "../shared/format";
import { openSection, showPopup } from "./state";

export type Period = "any" | "today" | "week" | "month";

export interface Filters {
  task: number | null;
  person: string | null;
  period: Period;
  version: number | null;
}

interface SearchState extends Filters {
  text: string;
  /** `null` before the first search. */
  hits: MemoryHit[] | null;
  shown: number;
  busy: boolean;
  error: string | null;
}

const EMPTY: SearchState = {
  text: "",
  task: null,
  person: null,
  period: "any",
  version: null,
  hits: null,
  shown: 0,
  busy: false,
  error: null,
};

export const useSearch = create<SearchState>(() => EMPTY);

const DAY = 24 * 60 * 60_000;

/** "Today" begins at midnight; a week and a month are counted back from now. */
export function since(period: Period, nowMs: number): number | null {
  if (period === "any") return null;
  if (period === "today") return new Date(nowMs).setHours(0, 0, 0, 0);
  return nowMs - (period === "week" ? 7 : 30) * DAY;
}

export const queryOf = (s: Pick<SearchState, "text" | keyof Filters>, nowMs: number): MemoryQuery => ({
  text: s.text.trim(),
  task: s.task,
  person: s.person,
  sinceMs: since(s.period, nowMs),
  untilMs: null,
  version: s.version,
});

const asks = (q: MemoryQuery) =>
  !!q.text || q.task !== null || q.person !== null || q.sinceMs !== null || q.version !== null;

let turn = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

async function run(): Promise<void> {
  const mine = ++turn;
  const query = queryOf(useSearch.getState(), now());
  if (!asks(query)) return useSearch.setState({ hits: null, shown: 0, busy: false, error: null });
  useSearch.setState({ busy: true });
  try {
    const hits = await factoryClient().search(query);
    if (mine === turn) useSearch.setState({ hits, shown: 0, busy: false, error: null });
  } catch (e) {
    if (mine === turn)
      useSearch.setState({ hits: null, busy: false, error: e instanceof Error ? e.message : String(e) });
  }
}

/** Typing waits for a pause; a chosen filter searches at once. */
export function search(over: Partial<Pick<SearchState, "text" | keyof Filters>>): Promise<void> {
  useSearch.setState(over);
  clearTimeout(timer);
  if (!("text" in over)) return run();
  return new Promise((done) => {
    timer = setTimeout(() => void run().then(done), 120);
  });
}

export function startSearch(text: string): void {
  clearTimeout(timer);
  turn++;
  useSearch.setState({ ...EMPTY, text });
  if (text.trim()) void run();
}

/** Opens a hit where it happened. */
export async function openHit(hit: MemoryHit): Promise<void> {
  showPopup(null);
  if (hit.kind === "design") return void (await executeAction("factory.design.open"));
  if (hit.task !== null) await executeAction("factory.task.open", { task: hit.task });
  if (hit.message !== null) await executeAction("factory.task.showMessage", { message: hit.message });
  else if (hit.task === null && hit.kind === "version") await openSection("versions");
  else if (hit.task === null) await executeAction("factory.lead.open");
}

/** The words to mark in a hit, longest first so that a part never hides the whole. */
export const wordsOf = (text: string): string[] =>
  [...text.matchAll(/"([^"]+)"|(\S+)/g)]
    .map((m) => (m[1] ?? m[2] ?? "").replace(/^@/, "").trim())
    .filter((w) => w.length > 1 && !w.startsWith("#") && w !== '"')
    .sort((a, b) => b.length - a.length);

/** `text` in pieces; the odd ones match a word of the query. */
export function marked(text: string, words: readonly string[]): string[] {
  if (words.length === 0) return [text];
  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return text.split(new RegExp(`(${escaped.join("|")})`, "gi"));
}
