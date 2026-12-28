/**
 * What this window follows, and where the person is in it. Following is looking: whatever comes in here changes the
 * picture in the Follow tab and the line, and nothing else of the window.
 */
import { create } from "zustand";
import { tx } from "@/platform/i18n";
import { isCancelled, isErrorKind, nextRequestId, type RequestId, type TaskCard } from "@/platform/ipc";
import { isolateListeners } from "@/platform/isolateListeners";
import { useProject } from "@/platform/project";
import { useRemote } from "@/platform/remote";
import { leaveWindowFollow, notifications } from "@/workbench/contributions";
import { now } from "../shared/format";
import { worded } from "../shared/hostWords";
import { taskName } from "../shared/names";
import { onlyHere, onOtherProject, useFactory } from "../store";
import { followClient, isOlderHost } from "./client";
import { stepInView, wasAway, type FollowState, type Target } from "./model";
import { createPace } from "./pace";
import { hasParts } from "./rows";
import type { FollowEvent, FollowTarget, StepBody, WorkStep } from "./types";

export type { FollowState, Target } from "./model";

const NOTHING: FollowState = {
  target: null,
  steps: [],
  total: 0,
  more: false,
  now: [],
  bodies: new Map(),
  at: null,
  shown: null,
  seen: 0,
  seenMs: 0,
  look: false,
  list: false,
  lost: null,
};

export const useFollow = isolateListeners(
  "what is followed",
  create<FollowState>(() => NOTHING),
);
const get = useFollow.getState;
const set = useFollow.setState;

// ---------------------------------------------------------------------------
// The switch

const LEAD: Target = { type: "lead" };
/** Who the switch follows: what the person chose last, until that is done. */
let chosen: Target = LEAD;
/** Set while a task that was over already is looked at: what was followed before it, `null` for nothing. */
let back: Target | null | undefined;
/** The tab shows. */
let inTab = false;

/** Whether the switch is on. A look back at what is done leaves it as it was. */
export const isOn = (): boolean => get().target !== null && back !== null;

const isOver = (target: Target | null): boolean => {
  if (target?.type !== "task") return false;
  const card = cardOf(target.task);
  return !card || card.state === "done";
};

export const whomToFollow = (): Target => (isOver(chosen) ? LEAD : chosen);

// ---------------------------------------------------------------------------
// Kept: who was chosen. That they are followed is kept only while the window goes to another project and back.

const keyOf = (root: string) => `openidea.factory.follow:${root}`;
/** The projects this window follows in. */
const followedIn = new Set<string>();
const rootNow = () => useProject.getState().project?.root ?? null;

function save(): void {
  const root = rootNow();
  if (root === null) return;
  const { target, seen, seenMs } = get();
  if (target && back !== undefined) return;
  if (target) followedIn.add(root);
  else followedIn.delete(root);
  try {
    if (target || !same(chosen, LEAD))
      localStorage.setItem(keyOf(root), JSON.stringify({ target: chosen, seen, atMs: seenMs }));
    else localStorage.removeItem(keyOf(root));
  } catch {
    // Without storage the choice lasts until the window closes.
  }
}

function isTarget(value: unknown): value is Target {
  if (typeof value !== "object" || value === null || !("type" in value)) return false;
  if (value.type === "task") return "task" in value && Number.isInteger(value.task);
  return value.type === "lead" || value.type === "everyone";
}

function kept(root: string): Pick<FollowState, "target" | "seen" | "seenMs"> | null {
  try {
    const read: unknown = JSON.parse(localStorage.getItem(keyOf(root)) ?? "null");
    if (typeof read !== "object" || read === null || !("target" in read) || !isTarget(read.target)) return null;
    const { seen, atMs } = read as { seen?: unknown; atMs?: unknown };
    return {
      target: read.target,
      seen: typeof seen === "number" ? seen : 0,
      seenMs: typeof atMs === "number" ? atMs : now(),
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// The steps in the picture

const MOST_BODIES = 20;
const RUNS = "runs";
/** Bodies that were asked for, by the state the step was in. */
const asked = new Map<number, string>();
/** A step that is over can be written again: with one more edit, or with texts that were held back. */
const stateOf = (s: WorkStep): string =>
  s.endedMs === null ? RUNS : [s.endedMs, s.joined, s.added, s.removed, s.hidden, s.object].join(" ");

const taskOf = (target: Target | null): number | null => (target?.type === "task" ? target.task : null);

function putBody(id: number, body: StepBody): void {
  const bodies = new Map(get().bodies);
  bodies.delete(id);
  bodies.set(id, body);
  const inView = stepInView(get())?.id;
  for (const old of bodies.keys()) {
    if (bodies.size <= MOST_BODIES) break;
    if (old === inView || old === id) continue;
    bodies.delete(old);
    asked.delete(old);
  }
  set({ bodies });
}

/** Loads the body of the step in view: once, and again when the step has ended or changed since. */
function needBody(): void {
  const step = stepInView(get());
  if (!step || step.body !== "kept") return;
  const { id } = step;
  const state = stateOf(step);
  if (asked.get(id) === state || (asked.has(id) && state === RUNS)) return;
  asked.set(id, state);
  const mine = turnOf;
  const isWanted = () => mine === turnOf && asked.get(id) === state;
  followClient()
    .step(taskOf(get().target), id)
    .then(
      // Of a running step the stream may have brought a newer one meanwhile.
      (body) => isWanted() && (state !== RUNS || !get().bodies.has(id)) && putBody(id, body),
      // Asked again the next time it is looked at.
      () => isWanted() && asked.delete(id),
    );
}

const pace = createPace((id) => {
  set((s) => ({ shown: id, seen: Math.max(s.seen, id), seenMs: now() }));
  save();
  needBody();
});

/** The person goes to a step. The newest one is Live. */
function place(id: number): void {
  if (id === get().steps.at(-1)?.id) return catchUp();
  steering++;
  pace.stop();
  set((s) => ({ at: id, shown: id, seen: Math.max(s.seen, id), seenMs: now() }));
  save();
  needBody();
}

/** The held step is not among the known ones: the next one after it takes its place, still held. */
function anchor(): void {
  const { at, steps } = get();
  if (at === null || !steps.length) return;
  const step = steps.find((s) => s.id >= at) ?? steps.at(-1)!;
  set((s) => ({ at: step.id, shown: step.id, seen: Math.min(s.seen, steps.at(-1)!.id) }));
  needBody();
}

type Place = { step: number } | { atMs: number };
/** Asked for before the first steps were there. */
let wish: Place | null = null;
/** Counts where the person went, so that a slow answer does not take them away from there. */
let steering = 0;

const reaches = (to: Place) => (first: WorkStep) => ("step" in to ? first.id <= to.step : first.startedMs <= to.atMs);

/** Loads earlier steps until `to` is among them, then does `then`. */
function reach(to: Place, then: () => void): void {
  const mine = ++steering;
  const further = () => {
    const { steps, more } = get();
    if (!steps[0] || reaches(to)(steps[0]) || !more) return then();
    void loadEarlier().then((came) => {
      if (mine !== steering) return;
      if (came) further();
      else then();
    });
  };
  further();
}

function goTo(to: Place): void {
  if (!isOpened) {
    wish = to;
    return;
  }
  reach(to, () => {
    const { steps } = get();
    const found = steps.find((s) => ("step" in to ? s.id >= to.step : s.startedMs >= to.atMs)) ?? steps.at(-1);
    if (found) place(found.id);
  });
}

const EARLIER = 200;
let loading: Promise<boolean> | null = null;

async function earlier(): Promise<boolean> {
  const { target, steps, more } = get();
  const first = steps[0];
  if (!target || target.type === "everyone" || !first || !more) return false;
  const mine = turnOf;
  try {
    const page = await followClient().steps(taskOf(target), first.id, EARLIER);
    if (mine !== turnOf) return false;
    const before = page.steps.filter((s) => s.id < first.id);
    set((s) => ({ steps: [...before, ...s.steps], more: page.more && before.length > 0 }));
    return before.length > 0;
  } catch {
    return false;
  }
}

/** The steps before the first known one. `false`: none came. */
export function loadEarlier(): Promise<boolean> {
  if (loading) return loading;
  const mine = earlier();
  loading = mine;
  void mine.finally(() => {
    if (loading === mine) loading = null;
  });
  return mine;
}

// ---------------------------------------------------------------------------
// The stream

/** Counts the connections: what an earlier one still sends is not heard. */
let turnOf = 0;
let request: RequestId | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let tries = 0;
/** The first steps of this connection are there. */
let isOpened = false;
/** The host does not know steps: asking again changes nothing. */
let isRefused = false;

function disconnect(): void {
  turnOf++;
  if (retry !== null) clearTimeout(retry);
  retry = null;
  if (request !== null) followClient().cancel(request);
  request = null;
  loading = null;
  isOpened = false;
  asked.clear();
  pace.stop();
}

const asHostKnows = (target: Target): FollowTarget => (target.type === "everyone" ? { type: "everyone" } : target);

function connect(): void {
  disconnect();
  const { target } = get();
  if (!target || !useFactory.getState().factory) return;
  if (useRemote.getState().lost) return set({ lost: "reconnecting" });
  const mine = turnOf;
  const isMine = () => mine === turnOf;
  request = nextRequestId();
  followClient()
    .follow(asHostKnows(target), request, (event) => isMine() && take(event))
    .then(
      () => isMine() && again(null),
      (e: unknown) => isMine() && failed(e),
    );
}

const SLOWEST_MS = 30_000;
/** Failures after which it is said why, while it goes on trying. */
const SAID_AFTER = 4;

function again(why: string | null): void {
  request = null;
  isOpened = false;
  set({ lost: why !== null && tries >= SAID_AFTER ? why : "reconnecting" });
  retry = setTimeout(connect, Math.min(SLOWEST_MS, 1_000 * 2 ** tries++));
}

function failed(e: unknown): void {
  request = null;
  // Only the window itself cancels it: it is closing.
  if (isCancelled(e)) return;
  if (isOlderHost(e)) {
    isRefused = true;
    return set({ lost: tx("The host has to be updated before its steps can be followed.") });
  }
  const { target } = get();
  if (isErrorKind(e, "notFound") && target?.type === "task" && !cardOf(target.task)) return finish();
  again(worded(e instanceof Error ? e.message : String(e)));
}

function take(event: FollowEvent): void {
  tries = 0;
  const { target } = get();
  if (event.type === "now") {
    if (target?.type === "everyone") set({ now: event.steps, lost: null });
    return;
  }
  if (target?.type === "everyone") return void (get().lost && set({ lost: null }));
  if (event.type === "steps") return takeAll(event);
  const task = taskOf(target);
  if (event.type === "step") return event.step.task === task ? takeStep(event.step) : undefined;
  if (event.task === task) putBody(event.step, event.body);
}

/** Replaces all that is known: at the start, and after a gap. */
function takeAll({ page, body }: Extract<FollowEvent, { type: "steps" }>): void {
  const newest = page.steps.at(-1);
  asked.clear();
  isOpened = true;
  set({ steps: page.steps, total: page.total, more: page.more, lost: null });
  if (newest && body) {
    if (newest.body === "kept") asked.set(newest.id, stateOf(newest));
    putBody(newest.id, body);
  }
  const { at, shown } = get();
  if (wish) {
    const to = wish;
    wish = null;
    goTo(to);
  } else if (at !== null) reach({ step: at }, anchor);
  else if (newest)
    showNewest(
      newest.id,
      page.steps.some((s) => s.id === shown),
    );
}

function showNewest(id: number, isStanding: boolean): void {
  if (!isStanding) return pace.put(id);
  if (get().shown !== id) return pace.offer(id);
  needBody();
}

function takeStep(step: WorkStep): void {
  const { steps } = get();
  if (steps.some((s) => s.id === step.id)) set({ steps: steps.map((s) => (s.id === step.id ? step : s)) });
  // One before the first is loaded with the others of its time.
  else if (steps[0] && step.id < steps[0].id) return;
  else set((s) => ({ steps: [...steps, step].sort((a, b) => a.id - b.id), total: s.total + 1 }));
  const s = get();
  if (s.at !== null) {
    if (stepInView(s)) needBody();
    else if (isOpened) anchor();
  } else showNewest(s.steps.at(-1)!.id, s.shown !== null);
}

// ---------------------------------------------------------------------------
// What the person does

function cardOf(task: number): TaskCard | undefined {
  const { factory } = useFactory.getState();
  return factory?.cards.find((c) => c.id === task) ?? factory?.setAside.find((c) => c.id === task);
}

/** A task that is worked on in its parts has no member of its own: everyone is shown, its parts on top. */
function asFollowed(target: Target): Target {
  const card = target.type === "task" ? cardOf(target.task) : undefined;
  return card && hasParts(card) ? { type: "everyone", partsOf: card.id } : target;
}

export const same = (a: Target, b: Target | null): boolean =>
  a.type === b?.type &&
  taskOf(a) === taskOf(b) &&
  (a.type !== "everyone" || b.type !== "everyone" || a.partsOf === b.partsOf);

function begin(state: Partial<FollowState>): void {
  wish = null;
  steering++;
  tries = 0;
  isRefused = false;
  disconnect();
  set({ ...NOTHING, ...state });
  if (isOn()) leaveWindowFollow();
  save();
  connect();
}

/** Starts or changes. What is followed already goes on where it is. */
export function follow(target: Target): void {
  const wanted = asFollowed(target);
  const { target: before } = get();
  if (same(wanted, before)) return;
  if (wanted.type === "task" && cardOf(wanted.task)?.state === "done") back = back === undefined ? before : back;
  else {
    back = undefined;
    chosen = wanted;
  }
  begin({ target: wanted, seenMs: now() });
}

/** What was followed is done: the Lead again. After a look back, what was followed before it. */
function finish(): void {
  const to = back === undefined ? LEAD : back;
  if (back === undefined) chosen = LEAD;
  back = undefined;
  if (to) begin({ target: to, seenMs: now() });
  else letGo();
}

/** Nothing is followed any more, without a word. */
export function letGo(): void {
  wish = null;
  steering++;
  back = undefined;
  disconnect();
  set(NOTHING);
  save();
}

function stoppedText(target: Target): string {
  if (target.type === "everyone") return tx("You no longer follow the team. The work goes on.");
  if (target.type === "lead") return tx("You no longer follow the Lead. The work goes on.");
  return tx`You no longer follow ${taskName(target.task)}. The work goes on.`;
}

export function stopFollowing(): void {
  const { target, at, seen, seenMs, list } = get();
  if (!target) return;
  const wasBack = back;
  letGo();
  const undo = () => {
    back = wasBack;
    begin({ target, at, seen, seenMs, list });
  };
  notifications().notify({
    level: "info",
    title: stoppedText(target),
    key: "factory.follow.stopped",
    actions: [{ label: "Undo", undo: true, run: onlyHere(undo) }],
  });
}

/** Holds the picture at a step. */
export const showStep = (id: number): void => goTo({ step: id });
/** Holds it at the first step at or after a time. */
export const showMoment = (atMs: number): void => goTo({ atMs });

/** The person looks closer: the picture stands still, and what comes is counted. */
export function hold(): void {
  const { target, at, shown } = get();
  if (!target || target.type === "everyone" || at !== null) return;
  pace.stop();
  set({ at: shown ?? 0, seenMs: now() });
  save();
}

/** Back to Live. */
export function catchUp(): void {
  wish = null;
  steering++;
  const newest = get().steps.at(-1);
  set({ at: null });
  if (newest) pace.put(newest.id);
}

export function turn(by: 1 | -1): void {
  const { steps } = get();
  const step = stepInView(get());
  if (!step) return;
  const to = steps[steps.indexOf(step) + by];
  if (to) return place(to.id);
  if (by === 1) return;
  const mine = ++steering;
  void loadEarlier().then((came) => came && mine === steering && turn(by));
}

const isDone = (): boolean => {
  const { target } = get();
  return target?.type === "task" && cardOf(target.task)?.state === "done";
};

export const enterFollow = (): void => void (inTab = true);

/** The tab is left: the picture is held. A task that is done was looked at once, and goes. */
export function leaveFollow(): void {
  if (!inTab) return;
  inTab = false;
  if (isDone()) finish();
  else hold();
}

/** The tab is closed, which ends the following. A task that is done just goes. */
export function closeFollow(): void {
  inTab = false;
  if (isDone()) return back === undefined ? letGo() : finish();
  hold();
  stopFollowing();
}

export function setLook(look: boolean): void {
  const wasOpen = get().look;
  if (wasOpen && !look && isDone()) return finish();
  set({ look });
}

export const setList = (list: boolean): void => set({ list });

// ---------------------------------------------------------------------------
// The window around it

/** The project whose kept following was taken up. */
let restored: string | null = null;

function onFactory(): void {
  // Turned off or not read yet: what is followed is kept.
  if (!useFactory.getState().factory) return;
  const root = rootNow();
  if (root !== null && root !== restored) {
    restored = root;
    const was = get().target ? null : kept(root);
    if (was?.target) chosen = was.target;
    // Behind: the line counts what came since.
    if (was && followedIn.has(root)) return begin({ ...was, at: was.target?.type === "everyone" ? null : was.seen });
  }
  const { target } = get();
  if (!target) return;
  if (target.type === "task" && !cardOf(target.task)) return finish();
  // Whoever looks at it goes on looking; it goes when they leave.
  if (isDone() && back === undefined && !inTab && !get().look) return finish();
  const wanted = asFollowed(target);
  if (!same(wanted, target)) return follow(wanted);
  if (request === null && retry === null && !isRefused) connect();
}

/** Clears what is on the screen; what is kept for the project stays for its return. */
function clear(): void {
  wish = null;
  steering++;
  isRefused = false;
  restored = null;
  chosen = LEAD;
  back = undefined;
  disconnect();
  set(NOTHING);
}

function onVisible(): void {
  if (document.visibilityState === "hidden") {
    if (get().target && get().at === null) set({ seenMs: now() });
    return;
  }
  const s = get();
  // Much happened out of sight: it is told, not jumped over.
  if (s.at === null && s.shown !== null && wasAway({ ...s, at: s.shown }, now())) {
    pace.stop();
    set({ at: s.shown });
  } else pace.wake();
}

function onClosing(): void {
  if (!get().target) return;
  if (get().at === null) set({ seenMs: now() });
  save();
}

/** Takes up whom this window follows, and keeps following through lost connections and changes of the project. */
export function startFollowStore(): () => void {
  const offFactory = useFactory.subscribe((s, before) => {
    if (s.factory !== before.factory) onFactory();
  });
  const offProject = onOtherProject(clear);
  const offRemote = useRemote.subscribe((s, before) => {
    if (!get().target) return;
    if (s.lost && !before.lost) {
      disconnect();
      set({ lost: "reconnecting" });
    } else if (before.lost && !s.lost && s.session) {
      tries = 0;
      isRefused = false;
      connect();
    }
  });
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("pagehide", onClosing);
  onFactory();
  return () => {
    offFactory();
    offProject();
    offRemote();
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("pagehide", onClosing);
    clear();
    inTab = false;
    followedIn.clear();
  };
}
