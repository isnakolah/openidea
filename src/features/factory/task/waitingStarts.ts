/**
 * The starts that wait at a limit, told to the Run dropdown: runs, checks and builds of any task and of the
 * person. Tasks and sessions that wait are the board's to show.
 */
import { registerActions } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import type { FactorySnapshot, Meter, WaitingStart } from "@/platform/ipc";
import { notifications, type WorkPlace } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { calledIn } from "../shared/mentions";
import { worded } from "../shared/hostWords";
import { isPassable } from "../shared/passable";
import { taskName, withNames } from "../shared/names";
import { roleOf } from "../shared/ui";
import { loadTask, refreshFactory, refused, useFactory } from "../store";

/** What the Run feature reads as `WaitingRun`. */
interface Start {
  id: string | null;
  passable: boolean;
  name: string;
  yours: boolean;
  task: number | null;
  taskName: string | null;
  role: string | null;
  who: string;
}
interface Told {
  why: string | null;
  starts: readonly Start[];
}

const RUNS: readonly WaitingStart["kind"][] = ["check", "build", "server"];

const isRun = (s: WaitingStart) => !!s.yours || RUNS.includes(s.kind);

function nameOfStart({ config, what, kind }: WaitingStart): string {
  if (config || what) return config || what!;
  return kind === "check" ? tx("Tests") : kind === "build" ? tx("Build") : tx("Dev server");
}

/** `place` is the project's name or the task as "#52". */
function taskOfStart({ task, place }: WaitingStart): number | null {
  const named = /^#(\d+)$/.exec(place ?? "")?.[1];
  return named ? Number(named) : task;
}

const tenth = (n: number) => Math.round(n * 10) / 10;
const isFull = ({ used, limit }: Meter) => limit !== null && limit > 0 && used >= limit;

/** Which limit it is, with its numbers; else what the factory says itself. */
function whyOf(first: WaitingStart, { usage }: FactorySnapshot): string {
  const { memoryGb, cpuCores, diskGb } = usage;
  if (first.reason === "memory" && isFull(memoryGb))
    return tx`Memory is at its limit, ${tenth(memoryGb.used)} of ${tenth(memoryGb.limit!)} GB`;
  if (first.reason === "capacity" && isFull(cpuCores))
    return tx`The processor is at its limit, ${tenth(cpuCores.used)} of ${tenth(cpuCores.limit!)} cores`;
  if (first.reason === "disk" && isFull(diskGb))
    return tx`The disk is at its limit, ${tenth(diskGb.used)} of ${tenth(diskGb.limit!)} GB`;
  return withNames(worded(first.text));
}

function toldOf(factory: FactorySnapshot | null | undefined): Told {
  const waiting = (factory?.usage.queue ?? []).filter(isRun);
  if (!factory || !waiting[0]) return { why: null, starts: [] };
  return {
    why: whyOf(waiting[0], factory),
    starts: waiting.map((s): Start => {
      const task = taskOfStart(s);
      return {
        id: s.id ?? null,
        passable: isPassable(s.reason),
        name: nameOfStart(s),
        yours: !!s.yours,
        task,
        taskName: task === null ? null : taskName(task, factory),
        role: s.member ? roleOf(s.member) : null,
        who: s.member ? calledIn(s.member, factory.members) : "",
      };
    }),
  };
}

interface Follow {
  place: WorkPlace | null;
  signal: AbortSignal;
  changed: (told: Told) => void;
}

/** Tells it now, and again whenever the factory or a task that was read changes, until `signal` ends it. */
function follow({ place, signal, changed }: Follow, taskOfPlace: (place: WorkPlace) => number | null) {
  if (signal.aborted) return;
  const tell = () => changed(toldOf(useFactory.getState().factory));
  tell();
  const off = useFactory.subscribe((s, before) => {
    if (s.factory !== before.factory || s.details !== before.details) tell();
  });
  signal.addEventListener("abort", off, { once: true });
  const task = place && !place.isProject ? taskOfPlace(place) : null;
  // What a task brings is missing from the list until it was read; the list itself does not wait for it.
  if (task !== null && !useFactory.getState().details.has(task)) loadTask(task).catch(() => undefined);
}

async function startNow(id: string, name: string): Promise<void> {
  const reason = useFactory.getState().factory?.usage.queue?.find((s) => s.id === id)?.reason;
  try {
    await factoryClient().startNow(id);
  } catch (e) {
    refused("It could not be started now", e);
    return;
  }
  notifications().notify({
    level: "info",
    title: reason === "memory" ? tx`${name} started past the memory limit.` : tx`${name} started past the limit.`,
    key: `factory.starts.now:${id}`,
  });
  await refreshFactory();
}

export const registerWaitingStarts = (taskOfPlace: (place: WorkPlace) => number | null): (() => void) =>
  registerActions([
    {
      // `{ place, signal, changed }`: only the Run dropdown asks for it, while it is open.
      id: "factory.starts.follow",
      title: "Follow Waiting Starts",
      category: "Software Factory",
      hidden: true,
      when: "projectOpen",
      run: ({ arg }) => follow(arg as Follow, taskOfPlace),
    },
    {
      // `{ id, name }`
      id: "factory.starts.now",
      title: "Start Now",
      category: "Software Factory",
      hidden: true,
      when: "projectOpen",
      run: async ({ arg }) => {
        const { id, name } = (arg ?? {}) as { id?: unknown; name?: unknown };
        if (typeof id === "string" && typeof name === "string") await startNow(id, name);
      },
    },
  ]);
