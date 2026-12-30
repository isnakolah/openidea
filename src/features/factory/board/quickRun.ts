/** A quick task: which question it waits with, and its result running in front of the person. */
import { useSyncExternalStore } from "react";
import { executeAction, getAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import type { Decision, Fault, SuiteProgress, TaskCard } from "@/platform/ipc";
import type { IconName } from "@/ui";
import { editorService, notifications, runConfigurationChecks, useWebRunConfigs } from "@/workbench/contributions";
import { loadTask, useFactory } from "../store";
import { ofProject, useBrowserView } from "./browserModel";
import { look, openPlace, start, startThere, watch } from "./browserRun";
import { agentsShown } from "./panels";
import { showWait } from "./waits";

/** Why a quick task asks: it is ready, it does not build, the suite failed, or it reached its cap. */
export type QuickAsk = "result" | "build" | "suite" | "cap";

const OWN = /^quick-(build|suite|cap)-/;

/** `null`: a question any task can have. */
export function quickAsk(decision: Pick<Decision, "id">, card: Pick<TaskCard, "quick"> | undefined): QuickAsk | null {
  const own = OWN.exec(decision.id)?.[1];
  if (own) return own as QuickAsk;
  return card?.quick && decision.id.startsWith("result-") ? "result" : null;
}

export const cardOf = (task: number | null): TaskCard | undefined =>
  useFactory.getState().factory?.cards.find((c) => c.id === task);

/** There is something to look at: what does not build, or not with the others, is read instead. */
export const canBeSeen = (ask: QuickAsk | null) => ask === "result" || ask === "cap";

/** It is merged aside and the whole suite runs on it. */
export const isKept = (card: Pick<TaskCard, "state" | "quick">) => card.state === "testing" && !!card.quick;

/**
 * How long its Builder has worked on it, over all rounds; the time it waits for the person is not in it. `null`: not
 * known. The host counts up to the card's present state.
 */
export function workedFor({ quick, state, sinceMs }: Pick<TaskCard, "quick" | "state" | "sinceMs">, now: number) {
  if (!quick) return null;
  const before = quick.workedMs ?? 0;
  if (state === "building" && sinceMs > 0) return before + Math.max(0, now - sinceMs);
  return before || null;
}

/** What its card says meanwhile; a runner that tells nothing until it ends gives no number. */
export function suiteLine(suite: SuiteProgress | null): string {
  if (!suite) return tx("Running the whole suite");
  const { done, total } = suite;
  return total === null
    ? tx`Running the whole suite: ${done} so far`
    : tx`Running the whole suite: ${done} of ${total}`;
}

/** The configuration a product without a page is started with. */
const configured = () =>
  runConfigurationChecks()
    ?.configurations()
    .find((c) => !c.isTest);

/** The kind has a place where its result runs, and there is something to start in it. */
function runsSomewhere(): boolean {
  const surface = useFactory.getState().factory?.kind.surface;
  if (!surface) return false;
  if (surface === "browser") return ofProject(useWebRunConfigs.getState().configs).length > 0;
  return !!getAction(`${surface}.place`) || (openPlace(surface) !== null && !!configured());
}

function subscribe(changed: () => void): () => void {
  const offs = [
    useFactory.subscribe(changed),
    useWebRunConfigs.subscribe(changed),
    runConfigurationChecks()?.subscribe(changed),
  ];
  return () => offs.forEach((off) => off?.());
}

interface Seeing {
  label: string;
  icon: IconName;
}
const RUNNING: Seeing = { label: "See It Running", icon: "run" };
const CHANGES: Seeing = { label: "See the Changes", icon: "diff" };

/** What shows a result is called here: a project that runs nowhere shows its changes. */
export const seeing = (): Seeing => (runsSomewhere() ? RUNNING : CHANGES);
export const useSeeing = (): Seeing => useSyncExternalStore(subscribe, seeing);

/**
 * Shows the result of `task` where the kind of the project runs, started from the task's folder; its changes where it
 * runs nowhere. `question`: the person came by it, and goes on at its first answer.
 */
export async function seeRunning(task: number, question: string | null = null): Promise<void> {
  const { factory } = useFactory.getState();
  if (!factory) return;
  const { surface } = factory.kind;
  if (!runsSomewhere()) await executeAction("factory.task.changes", { task });
  else if (surface === "browser") {
    await loadTask(task).catch(() => undefined);
    await watch(task);
    if (!look()?.running.includes(task) && useBrowserView.getState().starting !== task) void start(task);
  } else await seeElsewhere(task, surface);
  if (question && agentsShown()) focusAnswer(question);
  else if (surface === "browser") focusPage();
}

async function seeElsewhere(task: number, surface: string): Promise<void> {
  if (!getAction(`${surface}.place`)) {
    const config = configured();
    if (config) await startThere(task, config);
    openPlace(surface)?.();
    return;
  }
  const letter = cardOf(task)?.candidate;
  const play = `${surface}.playCandidate`;
  if (letter && getAction(play)) await executeAction(play, { task, letter });
  else await executeAction(`${surface}.place`, { task });
}

/** How many frames what was just opened has to draw itself. */
const FRAMES = 30;

function whenDrawn(find: () => HTMLElement | null | undefined, left = FRAMES): void {
  requestAnimationFrame(() => {
    const at = find();
    at?.focus({ preventScroll: true });
    if (!(at && document.activeElement === at) && left > 0) whenDrawn(find, left - 1);
  });
}

/** The keyboard goes to the first answer of `question` in the Lead's window. */
export function focusAnswer(question: string): void {
  whenDrawn(() => document.querySelector<HTMLElement>(`[data-wait="${CSS.escape(question)}"] [data-answer]`));
}

/** The control that had the keyboard went with its page. */
function focusPage(): void {
  requestAnimationFrame(() => {
    if (document.activeElement === document.body) document.querySelector<HTMLElement>("[data-address]")?.focus();
  });
}

/** Opens the Lead's window on `question`. */
export async function openQuestion(project: string, question: string): Promise<void> {
  showWait(project, question);
  await executeAction("factory.lead.open");
  focusAnswer(question);
}

/** "home.test.tsx:9". */
export function placeOfFault({ file, line }: Pick<Fault, "file" | "line">): string {
  const name = file?.split(/[\\/]/).findLast(Boolean) ?? "";
  return name && line !== null ? `${name}:${line + 1}` : name;
}

/** Opens the file of the task's own folder where it failed. */
export async function openFault(task: number, { file, line }: Pick<Fault, "file" | "line">): Promise<void> {
  if (!file) return;
  const path = (await loadTask(task).catch(() => null))?.workspace.path;
  if (!path)
    return notifications().notify({
      level: "info",
      title: tx("Its worktree is not there any more."),
      userInitiated: true,
      system: false,
    });
  const whole = /^([\\/]|[A-Za-z]:)/.test(file) ? file : `${path}/${file}`;
  await editorService().openFile(whole, { ...(line !== null && { selection: { line, col: 0 } }), focus: true });
}
