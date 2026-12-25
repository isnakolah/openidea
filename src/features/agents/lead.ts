/**
 * Who leads. The user takes the lead: the agent stops before its next edit or run, and hears what
 * they changed when they hand it back. A file they type in while the agent leads is theirs until
 * they give it back or the turn ends: the agent works around it.
 */
import { commands } from "@/bindings";
import { call } from "@/platform/ipc";
import { claimYours, releaseYours, useYours, type YoursItem } from "@/platform/yours";
import { follower } from "@/workbench/contributions";
import { fileName } from "./follow/model";
import type { Action } from "@/platform/actions";
import { askForStep } from "./follow/pacer";
import { isPaused, pauseTarget, setPaused, stepTask } from "./pause";
import { isBusy } from "./model";
import { useAgents } from "./store";

const FILE = "file:";

/** Files the user typed in while they led, by task. */
const led = new Map<string, Set<string>>();

/** The agent is told only which files changed: it reads them itself, as it would any file. */
export function noteLedFile(task: string, path: string) {
  if (!led.has(task)) led.set(task, new Set());
  led.get(task)!.add(path);
}

export const takeLead = (task: string) => {
  led.delete(task);
  return setPaused(task, true);
};

/** What the agent hears when it gets the lead back. English: it is for the agent. */
export function handBackNote(paths: readonly string[], cwd: string): string | undefined {
  if (!paths.length) return undefined;
  const root = cwd.endsWith("/") ? cwd : `${cwd}/`;
  const names = paths.map((p) => (p.startsWith(root) ? p.slice(root.length) : p));
  return `The user had the lead and changed ${names.join(", ")}. Read them again before you rely on them, and go on from there.`;
}

export function handBack(task: string) {
  const cwd = useAgents.getState().tasks.get(task)?.cwd ?? "";
  const note = handBackNote([...(led.get(task) ?? [])], cwd);
  led.delete(task);
  return setPaused(task, false, note);
}

/** Take the lead of the session `arg` names (or the one on screen) while it works, or hand it back. */
export function swapLead(arg?: unknown) {
  const task = pauseTarget(arg);
  if (!task) return;
  if (isPaused(task.id)) void handBack(task.id);
  else if (isBusy(task.status)) void takeLead(task.id);
}

/** Named by the caller, the session is meant. Else the key is for whatever is followed. */
const otherThan = (arg: unknown) => (arg === undefined ? follower() : null);

export const leadActions: Action[] = [
  {
    id: "agents.togglePause",
    title: "Take or Hand Back the Lead",
    description:
      "Takes the lead from the agent session that works through the IDE: it stops before its next edit or run. Again to hand it back, with what you changed.",
    category: "Agents",
    icon: "pause",
    when: "projectOpen",
    keywords: ["agent", "pause", "resume", "hold", "lead", "take over", "hand back"],
    enabled: ({ arg }) => {
      const other = otherThan(arg);
      if (other) return other.pause.enabled();
      const task = pauseTarget(arg);
      return !!task && (isPaused(task.id) || isBusy(task.status));
    },
    toggled: () => follower()?.pause.toggled() ?? isPaused(pauseTarget()?.id),
    run: ({ arg }) => {
      const other = otherThan(arg);
      if (other) other.pause.run();
      else swapLead(arg);
    },
  },
  {
    id: "agents.stepAgent",
    title: "One Agent Step",
    description: "While you have the lead, lets the agent do its next edit or run, and stops it before the one after.",
    category: "Agents",
    icon: "step-over",
    when: "projectOpen",
    keywords: ["agent", "pause", "step", "next", "one"],
    enabled: ({ arg }) => isPaused(pauseTarget(arg)?.id),
    run: ({ arg }) => {
      const task = pauseTarget(arg);
      if (!task || !isPaused(task.id)) return;
      askForStep();
      void stepTask(task.id);
    },
  },
];

/** Whether the user works in `path`: the agent leaves it alone. */
export const isYours = (path: string) => useYours.getState().items.some((i) => i.id === `${FILE}${path}`);

export function claimFile(task: string, path: string) {
  const id = `${FILE}${path}`;
  if (useYours.getState().items.at(-1)?.id === id) return;
  claimYours({ id, label: fileName(path), task, giveBack: () => releaseYours(id) });
}

/** The turn is over: nothing the user worked in is kept from the agent any more. */
export function giveBackAll(task: string) {
  for (const item of useYours.getState().items)
    if (item.task === task && item.id.startsWith(FILE)) releaseYours(item.id);
}

const pathsOf = (items: readonly YoursItem[], task: string) =>
  items.filter((i) => i.task === task && i.id.startsWith(FILE)).map((i) => i.id.slice(FILE.length));

/** Tells the host which files are the user's, so the agent's edits of them wait. */
export function shareYours(): () => void {
  return useYours.subscribe((s, prev) => {
    const tasks = new Set([...s.items, ...prev.items].map((i) => i.task));
    for (const task of tasks) {
      if (task === null) continue;
      const paths = pathsOf(s.items, task);
      if (paths.join("\n") !== pathsOf(prev.items, task).join("\n"))
        void call(commands.agentSetYours(task, paths)).catch(() => undefined);
    }
  });
}
