/** What the Browser view of Work shows: whose result runs, where, and who drives it. */
import { create } from "zustand";
import type { FactorySnapshot, Member, Proof, TaskCard, TaskDetail, TaskState, TaskStep } from "@/platform/ipc";
import type { BrowserPagesService, WebRunConfig } from "@/workbench/contributions";

/** A task's number, or everything that is merged. */
export type Shown = number | "merged";

/** The sizes the Tester tries. */
export const SIZES = [
  { id: "phone", name: "Phone", width: 393, height: 852 },
  { id: "small", name: "Small phone", width: 320, height: 568 },
  { id: "tablet", name: "Tablet", width: 820, height: 1180 },
  { id: "desktop", name: "Desktop", width: 1280, height: 800 },
] as const;
type SizeId = (typeof SIZES)[number]["id"];
export const sizeOf = (id: SizeId) => SIZES.find((s) => s.id === id) ?? SIZES[0];

interface BrowserViewState {
  /** What the person chose, in `project`; without a choice the one that is driven comes first. */
  project: string | null;
  chosen: Shown | null;
  /** The quick task the main checkout is looked at beside. */
  compared: number | null;
  /** Whose result is in front of the person now; `null` while the view is out of sight or shows none. */
  watching: Shown | null;
  size: SizeId;
  /** Asked to start and not serving yet. */
  starting: Shown | null;
  /** The page each result was last seen in, and where the result served then: coming back shows that page. */
  kept: ReadonlyMap<Shown, { url: string | null; page: string }>;
  /** What was typed as the address of a page and not opened, while it was at `at`. */
  drafts: ReadonlyMap<string, { text: string; at: string }>;
}

export const useBrowserView = create<BrowserViewState>(() => ({
  project: null,
  chosen: null,
  compared: null,
  watching: null,
  size: "phone",
  starting: null,
  kept: new Map(),
  drafts: new Map(),
}));

/** Cards with a result to run, the nearest to done first. */
const WITH_RESULT: readonly TaskState[] = ["testing", "review", "needsYou", "building"];

export const atWork = (factory: FactorySnapshot): TaskCard[] =>
  factory.cards
    .filter((c) => WITH_RESULT.includes(c.state) && !c.mirror)
    .sort((a, b) => WITH_RESULT.indexOf(a.state) - WITH_RESULT.indexOf(b.state) || a.order - b.order);

/** The person has taken the product from `member`. A pause of the whole factory is something else. */
export const isHeld = (factory: FactorySnapshot, member: Member) =>
  member.state === "paused" && member.task !== null && !factory.paused;

/** Who drives the result of `task`, or did until the person took it: the Tester before anyone else. */
export function driverOf(factory: FactorySnapshot, task: Shown, pages: BrowserPagesService | null): Member | null {
  const drives = (m: Member) =>
    m.task === task &&
    (isHeld(factory, m) || (m.state === "working" && m.session !== null && !!pages?.pageOf(m.session)));
  const all = factory.members.filter(drives);
  return all.find((m) => m.role === "tester") ?? all[0] ?? null;
}

export interface Look {
  shown: Shown | null;
  /** What serves pages now. */
  running: readonly Shown[];
  /** Results that could be started, the first one before the others. */
  startable: readonly Shown[];
  url: string | null;
  /** Where the app of the main checkout serves, or will. */
  home: string | null;
  page: string | null;
  driver: Member | null;
  held: boolean;
}

export interface Seen {
  factory: FactorySnapshot;
  details: ReadonlyMap<number, TaskDetail>;
  web: readonly WebRunConfig[];
  pages: BrowserPagesService | null;
  view: BrowserViewState;
}

/** Marks the runs the previous version started for a task's result, which are no way to run the merged one. */
const OF_TASK = "factory:";
export const ofProject = (web: readonly WebRunConfig[]) => web.filter((c) => !c.id.startsWith(OF_TASK));

const originOf = (url: string) => (URL.canParse(url) ? new URL(url).origin : url);

export function lookAt({ factory, details, web: all, pages, view }: Seen): Look {
  const web = ofProject(all);
  const tasks = atWork(factory);
  const driven = tasks.filter((c) => driverOf(factory, c.id, pages)).map((c) => c.id);
  const addressOf = (id: number) => details.get(id)?.workspace.running ?? null;
  const merged = web.find((c) => c.running);
  const running: Shown[] = tasks.filter((c) => driven.includes(c.id) || addressOf(c.id)).map((c) => c.id);
  if (merged) running.push("merged");
  const ready = (c: TaskCard) => {
    const workspace = details.get(c.id)?.workspace;
    // Stopped at its cap, a quick task has something to look at before it is handed over.
    const built = c.candidate !== null || (!!c.quick && c.state === "needsYou");
    return built && workspace?.state === "ready" && !!workspace.path;
  };
  const startable: Shown[] = web.length
    ? tasks.filter((c) => !running.includes(c.id) && ready(c)).map((c) => c.id)
    : [];
  if (web.length && !merged) startable.push("merged");

  const chosen = view.project === factory.projectId ? view.chosen : null;
  const there = chosen !== null && (running.includes(chosen) || view.starting === chosen);
  const shown = there ? chosen : (view.starting ?? driven[0] ?? running[0] ?? null);
  const driver = shown === null ? null : driverOf(factory, shown, pages);
  const url = shown === null ? null : shown === "merged" ? (merged?.url ?? null) : addressOf(shown);
  const own = driver?.session ? (pages?.pageOf(driver.session) ?? null) : null;
  const last = shown === null ? undefined : view.kept.get(shown);
  // Served from another address it is another run, which gets a page of its own.
  const same = !!last && (last.url === null || url === null || originOf(last.url) === originOf(url));
  const kept = same && pages?.get(last.page) ? last.page : null;
  return {
    shown,
    running,
    startable,
    url,
    home: (merged ?? web[0])?.url ?? null,
    page: own ?? kept,
    driver,
    held: !!driver && isHeld(factory, driver),
  };
}

/** The quick task whose copy is in front, also while the main checkout is looked at beside it. */
export function copyOf(factory: FactorySnapshot, { shown }: Pick<Look, "shown">, compared: number | null) {
  const id = shown === "merged" ? compared : shown;
  return factory.cards.find((c) => c.id === id && c.quick) ?? null;
}

export interface Recording {
  proof: Proof;
  task: number;
  atMs: number;
}

/** The newest recording of a run that can still be played. */
export function lastRecording(details: Iterable<TaskDetail>): Recording | null {
  let newest: Recording | null = null;
  const add = (task: number, atMs: number, proof: readonly Proof[]) => {
    const found = proof.findLast((p) => p.kind === "recording" && p.available);
    if (found && (!newest || atMs > newest.atMs)) newest = { proof: found, task, atMs };
  };
  for (const d of details) {
    const { id } = d.card;
    for (const step of d.steps ?? []) add(id, step.startedMs, step.proof);
    for (const m of d.messages) add(id, m.atMs, m.proof);
    for (const check of d.checks) {
      const candidate = d.candidates.find((c) => c.letter === check.candidate);
      if (candidate) add(id, candidate.atMs, check.proof);
    }
  }
  return newest;
}

export interface Tried {
  key: string;
  state: "ok" | "failed" | "now";
  text: string;
  atMs: number | null;
  proof: Proof | null;
}

/** As many steps as are of use beside the page. */
const TRIED = 6;

/** The last steps of whoever works on the task, the present one last. */
export function triedIn(detail: TaskDetail | undefined, driver: Member | null): Tried[] {
  const steps: readonly TaskStep[] = detail?.steps ?? [];
  const tried = steps.slice(-TRIED).map((s): Tried => ({
    key: `${s.startedMs} ${s.text}`,
    state: s.endedMs === null && driver ? "now" : s.passed === false ? "failed" : "ok",
    text: s.text,
    atMs: s.startedMs,
    // What was recorded says more than the log of the same run.
    proof: s.proof.find((p) => p.kind === "recording") ?? s.proof.find((p) => p.kind !== "log") ?? s.proof[0] ?? null,
  }));
  // A member without a plan still says what it does.
  if (driver?.activity && !tried.some((t) => t.state === "now"))
    tried.push({ key: "now", state: "now", text: driver.activity, atMs: null, proof: null });
  return tried;
}
