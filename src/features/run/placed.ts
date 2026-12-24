/**
 * The runs of all places of a project with a factory, as the chooser lists them: what runs, where and by
 * whom, and what waits for room. Without a factory the chooser lists `RunProcess`es as they are.
 */
import { useEffect, useState } from "react";
import { executeActionQuietly, getAction } from "@/platform/actions";
import type { RunId, RunInfo, RunOwner } from "@/platform/ipc";
import { basename, samePath } from "@/platform/project";
import { fuzzyMatch } from "@/ui";
import { placeOfRoot, type WorkPlace } from "@/workbench/contributions";
import { ownerOf, type Placed, type PlacedSession } from "./owner";
import { placeName, projectRoot, worktreeAt, type Place } from "./places";
import type { RunProcess } from "./processes";

/** A start that waits at a limit, as `factory.starts.follow` tells it. */
interface WaitingRun {
  /** Lets it start now; `null` when an older host cannot. */
  id: string | null;
  /** The limit it waits at can be passed once: memory can, money and an open question can not. */
  passable: boolean;
  /** Its configuration, else its command. */
  name: string;
  yours: boolean;
  /** The task it is for; `null` for the project itself. */
  task: number | null;
  /** The task's name, for one whose worktree is not known here. */
  taskName: string | null;
  role: string | null;
  /** Who asked for it, in the person's language. */
  who: string;
}

interface WaitingStarts {
  /** "Memory is at its limit, 4 of 4 GB". */
  why: string | null;
  starts: readonly WaitingRun[];
}
const NONE: WaitingStarts = { why: null, starts: [] };

export interface PlacedRun {
  key: string;
  name: string;
  configId: string | null;
  /** What runs; `null` for a start that has no process here to give it up with. */
  process: RunProcess | null;
  waiting: WaitingRun | null;
  /** The host's id of your start that waits and has no process here: Do Not Start gives it up. */
  giveUp: RunId | null;
  waits: boolean;
  place: WorkPlace | null;
  /** "CRT-733", or the project's branch. */
  ref: string;
  /** It belongs to the place the window works in. */
  here: boolean;
  owner: RunOwner;
  port: number | null;
}

/** A place in a word; the project goes by its branch, as its name is in the title bar already. */
export const refOf = (place: WorkPlace): string => (place.isProject ? (place.branch ?? place.ref) : place.ref);

/** The same for a worktree; `null` is the project. */
export function refOfPlace(place: Place): string {
  const known = placeOfRoot(place ?? projectRoot());
  return known ? refOf(known) : placeName(place);
}

const placedOf = (process: RunProcess): Placed & { owner: RunOwner } => {
  const own = process as RunProcess & Placed;
  const session = process.session as PlacedSession | undefined;
  return {
    root: own.root ?? session?.root,
    owner: own.owner ?? ownerOf(session),
    port: own.port ?? session?.port,
  };
};

const isStarting = ({ status }: RunProcess) => status === "starting" || (status as string) === "waiting";

const ownerOfWaiting = ({ yours, role, who, task }: WaitingRun): RunOwner => ({
  kind: yours ? "you" : role ? "member" : "agent",
  name: yours ? "" : who,
  role: yours ? null : role,
  task,
  startedBy: null,
  taken: false,
});

/** This place first; in each place what waits is last, and the newest of the others is first. */
const byPlace = (a: PlacedRun, b: PlacedRun) =>
  Number(b.here) - Number(a.here) ||
  Number(a.waits) - Number(b.waits) ||
  (b.process?.startedAt ?? 0) - (a.process?.startedAt ?? 0);

/** Every run and waiting start but the build, which is not something that runs. */
export function placedRuns(
  processes: readonly RunProcess[],
  waiting: readonly WaitingRun[],
  places: readonly WorkPlace[],
  current: WorkPlace | null,
  /** What the host says runs and waits. */
  hosts: readonly RunInfo[] = [],
): PlacedRun[] {
  const project = places.find((p) => p.isProject) ?? (current?.isProject ? current : null);
  const isHere = (place: WorkPlace | null) => place !== null && place.id === current?.id;
  const left = [...waiting];
  const runs = processes
    .filter((p) => p.key !== "build")
    .map((process): PlacedRun => {
      const { root, owner, port } = placedOf(process);
      const place = root ? (places.find((p) => samePath(p.root, root)) ?? placeOfRoot(root)) : project;
      // The start of this run stands in line: one row says both.
      const at = isStarting(process)
        ? left.findIndex((w) => w.name === process.name && w.task === (place?.task ?? null))
        : -1;
      const start = at < 0 ? null : left.splice(at, 1)[0]!;
      return {
        key: process.key,
        name: process.name,
        configId: process.configId,
        process,
        waiting: start,
        giveUp: null,
        waits: start !== null || (process.status as string) === "waiting",
        place,
        ref: place ? refOf(place) : root ? basename(root) : "",
        here: isHere(place),
        owner,
        port: port ?? null,
      };
    });
  // Those a tab here shows are given up with it.
  const shown = new Set(processes.flatMap((p) => (p.session && p.session.runId !== null ? [p.session.runId] : [])));
  const inLine = hosts.filter((r) => !r.running && !shown.has(r.id) && (!r.owner || r.owner.kind === "you"));
  const hostOf = ({ yours, name, task }: WaitingRun, place: WorkPlace | null): RunId | null => {
    if (!yours) return null;
    const root = place && worktreeAt(place.root);
    const unknown = task !== null && !place;
    const same = inLine.filter((r) => r.name === name && (unknown || worktreeAt(r.root) === root));
    // Two of one name in a place nobody knows here: neither is given up for the other.
    if (!same[0] || (unknown && same.length > 1)) return null;
    inLine.splice(inLine.indexOf(same[0]), 1);
    return same[0].id;
  };
  const starts = left.map((start, i): PlacedRun => {
    const place = start.task === null ? project : (places.find((p) => p.task === start.task) ?? null);
    return {
      key: `waits:${start.id ?? `${start.task}:${start.name}:${i}`}`,
      name: start.name,
      configId: null,
      process: null,
      waiting: start,
      giveUp: hostOf(start, place),
      waits: true,
      place,
      ref: place ? refOf(place) : (start.taskName ?? ""),
      here: isHere(place),
      owner: ownerOfWaiting(start),
      port: null,
    };
  });
  return [...runs, ...starts].sort(byPlace);
}

/** By its name, or by where it runs. */
export function matchesRun({ name, ref, place }: PlacedRun, query: string): boolean {
  if (!query || fuzzyMatch(name, query)) return true;
  const typed = query.toLowerCase();
  return [ref, place?.ref, place?.title].some((text) => text?.toLowerCase().includes(typed));
}

/** The runs "Stop All of Yours" stops. */
export const yourRuns = (runs: readonly PlacedRun[]): RunProcess[] =>
  runs.flatMap((r) => (r.process && !r.waits && r.owner.kind === "you" ? [r.process] : []));

/**
 * What waits at a limit, followed while the chooser is open; `null` until it was told once. The factory
 * tells it again when a task it reads for `place` has come, so what can start only there is read anew.
 */
export function useWaitingStarts(on: boolean, place: WorkPlace | null): WaitingStarts | null {
  const [told, setTold] = useState<WaitingStarts | null>(null);
  const follows = on && !!getAction("factory.starts.follow");
  useEffect(() => {
    if (!follows) return;
    const until = new AbortController();
    void executeActionQuietly("factory.starts.follow", { place, signal: until.signal, changed: setTold });
    return () => until.abort();
  }, [follows, place]);
  return follows ? told : NONE;
}
