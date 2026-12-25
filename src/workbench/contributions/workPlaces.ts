/**
 * Where the open tab works: the project's own folder or a worktree of it. Run, Build and the branch
 * in the title bar follow it. The factory publishes its places; without one there is the project alone.
 * (An editor tab that many kinds share is an `EditorPlace`, in `place.ts`.)
 */
import { useCallback, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { create } from "zustand";
import type { ProjectInfo } from "@/platform/ipc";
import { isolateListeners } from "@/platform/isolateListeners";
import { samePath, useProject } from "@/platform/project";

/** The repository a place is in, in a factory that works in several. */
export interface PlaceRepository {
  id: string;
  name: string;
  /** Its main checkout. */
  root: string;
  /** The one the factory lives in. */
  home: boolean;
}

export interface WorkPlace {
  /** "project", "task:52", "pr:8790". */
  id: string;
  /** Its folder; the project's root for the project itself. */
  root: string;
  /** "orders", "CRT-733", "#43", "PR 8790". */
  ref: string;
  /** "orders", "Refuse orders after closing". */
  title: string;
  branch: string | null;
  task: number | null;
  isProject: boolean;
  /** Its place in the menu. */
  order: number;
  /** Nothing where home is the only repository. */
  repository?: PlaceRepository | null;
}

/** Who runs or built something. */
export interface PlaceFace {
  role: string | null;
  name: string;
}

interface WorkPlaces {
  factory: boolean;
  /** The place of the open tab. */
  tab: string | null;
  places: readonly WorkPlace[];
  /** The place that was chosen to stay, whichever tab is open; `null` while the tab is followed. */
  kept: string | null;
}

export const useWorkPlaces = isolateListeners(
  "the work places",
  create<WorkPlaces>(() => ({ factory: false, tab: null, places: [], kept: null })),
);

const PROJECT = "project";
const KEPT = "openidea.place.kept:";

/** The project the places are of, and the place that is kept for it, also while that is not there yet. */
let shownFor: string | null = null;
let wanted: string | null = null;

const rootNow = () => useProject.getState().project?.root ?? null;

function stored(root: string): string | null {
  try {
    return localStorage.getItem(KEPT + root);
  } catch {
    return null;
  }
}

function store(root: string, id: string | null) {
  try {
    if (id === null) localStorage.removeItem(KEPT + root);
    else localStorage.setItem(KEPT + root, id);
  } catch {
    // Kept in this window only.
  }
}

const isThere = (id: string | null, places: readonly WorkPlace[]) => id === PROJECT || places.some((p) => p.id === id);

const FIELDS = ["id", "root", "ref", "title", "branch", "task", "isProject", "order"] as const;
const OF_REPOSITORY = ["id", "name", "root", "home"] as const;
const inSame = (a: WorkPlace["repository"], b: WorkPlace["repository"]) =>
  a && b ? OF_REPOSITORY.every((field) => a[field] === b[field]) : !a && !b;
const isSame = (a: WorkPlace, b: WorkPlace) =>
  FIELDS.every((field) => a[field] === b[field]) && inSame(a.repository, b.repository);

/** `next` with every place that did not change as it was, so that nothing is drawn again for it. */
function settled(before: readonly WorkPlace[], next: readonly WorkPlace[]): readonly WorkPlace[] {
  const places = next.map((place) => before.find((was) => isSame(was, place)) ?? place);
  return places.length === before.length && places.every((p, i) => p === before[i]) ? before : places;
}

export function publishWorkPlaces(next: { factory: boolean; tab: string | null; places: readonly WorkPlace[] }): void {
  const root = rootNow();
  const before = useWorkPlaces.getState();
  if (root !== shownFor) {
    shownFor = root;
    wanted = root === null ? null : stored(root);
  } else if (root !== null && next.factory && before.kept !== null && !isThere(before.kept, next.places)) {
    // Its worktree is gone: a later one under the same name is not what was chosen.
    wanted = null;
    store(root, null);
  }
  const places = settled(before.places, next.places);
  const kept = next.factory && isThere(wanted, places) ? wanted : null;
  if (before.factory === next.factory && before.tab === next.tab && before.places === places && before.kept === kept)
    return;
  useWorkPlaces.setState({ factory: next.factory, tab: next.tab, places, kept });
}

/** Stays in place `id` whichever tab is open; `null` follows the tab again. Remembered for the project. */
export function keepPlace(id: string | null): void {
  const root = rootNow();
  if (root === null) return;
  const places = shownFor === root ? useWorkPlaces.getState().places : [];
  shownFor = root;
  wanted = id;
  store(root, id);
  useWorkPlaces.setState({ places, kept: isThere(id, places) ? id : null });
}

const projectPlaces = new WeakMap<ProjectInfo, WorkPlace>();

/** The project itself, where nobody published it. */
function placeOfProject(project: ProjectInfo): WorkPlace {
  let place = projectPlaces.get(project);
  if (!place) {
    const name = project.displayName || project.name;
    place = {
      id: PROJECT,
      root: project.root,
      ref: name,
      title: name,
      branch: null,
      task: null,
      isProject: true,
      order: 0,
    };
    projectPlaces.set(project, place);
  }
  return place;
}

/** What was published for `project`; places of the project before it are not its own. */
const placesOf = (project: ProjectInfo, { places }: WorkPlaces) => (shownFor === project.root ? places : []);

function current(project: ProjectInfo | null, state: WorkPlaces): WorkPlace | null {
  if (!project) return null;
  const places = placesOf(project, state);
  const at = (id: string | null) => places.find((p) => p.id === id);
  // One that is kept but not there follows the tab.
  const kept = state.kept === PROJECT ? (at(PROJECT) ?? placeOfProject(project)) : at(state.kept);
  return kept ?? at(state.tab) ?? at(PROJECT) ?? placeOfProject(project);
}

/** The place that is kept, else the tab's, else the project; `null` without a project. */
export function useWorkPlace(): WorkPlace | null {
  const project = useProject((s) => s.project);
  return useWorkPlaces((s) => current(project, s));
}

export function placeOfRoot(root: string | null | undefined): WorkPlace | null {
  const { project } = useProject.getState();
  if (!root || !project) return null;
  const found = placesOf(project, useWorkPlaces.getState()).find((p) => samePath(p.root, root));
  return found ?? (samePath(project.root, root) ? placeOfProject(project) : null);
}

/** The place that is shown; `null` without a factory. */
export function shownPlace(): WorkPlace | null {
  const { factory, places, kept, tab } = useWorkPlaces.getState();
  if (!factory) return null;
  const at = (id: string | null) => places.find((p) => p.id === id);
  const shown = kept === null ? at(tab) : (at(kept) ?? at(tab));
  return placeOfRoot(shown?.root ?? useProject.getState().project?.root);
}

/** What the Project window shows: home and where the person is, or every repository of the factory. */
export type ShownRepositories = "here" | "all";
const SHOWN = "openidea.place.repositories:";
const useShown = create<Record<string, ShownRepositories>>(() => ({}));

function storedShown(root: string): ShownRepositories {
  try {
    return localStorage.getItem(SHOWN + root) === "all" ? "all" : "here";
  } catch {
    return "here";
  }
}

export function useShownRepositories(): ShownRepositories {
  const root = useProject((s) => s.project?.root ?? null);
  const chosen = useShown((s) => (root === null ? undefined : s[root]));
  return useMemo(() => chosen ?? (root === null ? "here" : storedShown(root)), [chosen, root]);
}

/** Remembered for the project of the window. */
export function setShownRepositories(shown: ShownRepositories): void {
  const root = rootNow();
  if (root === null) return;
  useShown.setState({ [root]: shown });
  try {
    if (shown === "here") localStorage.removeItem(SHOWN + root);
    else localStorage.setItem(SHOWN + root, shown);
  } catch {
    // Kept in this window only.
  }
}

export interface PlaceItem {
  id: string;
  icon: ReactNode;
  label: string;
  detail: string;
  run(): void;
}

type ItemSource = (place: WorkPlace) => readonly PlaceItem[];
let itemSources: readonly ItemSource[] = [];

/** What can be started in one place only: the flows of a task, its Try It. */
export function registerPlaceItems(source: ItemSource): () => void {
  itemSources = [...itemSources, source];
  return () => void (itemSources = itemSources.filter((s) => s !== source));
}

export const placeItems = (place: WorkPlace): readonly PlaceItem[] => itemSources.flatMap((source) => source(place));

export interface PlaceState {
  /** "2 errors", "building", "1 running". */
  text: string;
  tone: "danger" | "info" | "muted";
}

interface StateSource {
  read: (root: string) => PlaceState | null;
  subscribe: (changed: () => void) => () => void;
  /** The lowest that has something is shown. */
  rank: number;
}

const useStateSources = create<{ sources: readonly StateSource[] }>(() => ({ sources: [] }));

export function registerPlaceState(source: StateSource): () => void {
  useStateSources.setState((s) => ({ sources: [...s.sources, source].sort((a, b) => a.rank - b.rank) }));
  return () => useStateSources.setState((s) => ({ sources: s.sources.filter((o) => o !== source) }));
}

/** What the place at `root` is doing, from the first source that has something. */
export function usePlaceState(root: string): PlaceState | null {
  const sources = useStateSources((s) => s.sources);
  const subscribe = useCallback(
    (changed: () => void) => {
      const offs = sources.map((source) => source.subscribe(changed));
      return () => offs.forEach((off) => off());
    },
    [sources],
  );
  // A source may answer with a new object each time: only its words tell whether something changed.
  const said = useSyncExternalStore(subscribe, () => {
    for (const source of sources) {
      const state = source.read(root);
      if (state) return `${state.tone} ${state.text}`;
    }
    return null;
  });
  return useMemo(() => {
    if (said === null) return null;
    const at = said.indexOf(" ");
    return { tone: said.slice(0, at) as PlaceState["tone"], text: said.slice(at + 1) };
  }, [said]);
}
