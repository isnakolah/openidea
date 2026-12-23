import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { BranchInfo } from "@/bindings";
import { call, commands, onIdeEvent } from "@/platform/ipc";
import { samePath, useProject } from "@/platform/project";
import {
  maybeEditorService,
  placeOfRoot,
  useWorkPlace,
  useWorkPlaces,
  type WorkPlace,
} from "@/workbench/contributions";
import { currentRepoFor } from "./repoBranches";
import { knownRoots, showPlace, useVcs, type VcsPlace, type VcsState } from "./store";

const activePath = () => maybeEditorService()?.activeInput?.()?.path ?? null;
const subscribeActiveInput = (fn: () => void) => maybeEditorService()?.onActiveInputChange?.(fn) ?? (() => {});

interface PlaceRepository {
  /** The repository Git works in: the shown place's, else the project's. */
  repo: string | null;
  /** The repositories that belong to it. */
  roots: readonly string[];
  /** The shown place when Git can't work in it: its folder is gone, or no worktree of this project. */
  outside: WorkPlace | null;
}

type Known = Pick<VcsState, "roots" | "repo" | "elsewhere"> & { place: VcsPlace | null };

/** `place` is null without a factory: the active file, else the selected repository, decides alone. */
function repositoryOf(
  path: string | null,
  known: Known,
  place: WorkPlace | null,
  places: readonly WorkPlace[],
): PlaceRepository {
  const { roots, repo: selected } = known;
  if (!place) return { repo: currentRepoFor(path, roots, selected), roots, outside: null };
  const top = known.place?.id === place.id ? known.place.repo : place.root;
  const ofPlace = place.isProject ? undefined : roots.find((root) => samePath(root, top));
  if (ofPlace) return { repo: ofPlace, roots: [ofPlace], outside: null };
  // The project's own: a worktree selected or looked at before is another place.
  const all = knownRoots(known);
  const own = all.filter((root) => !places.some((p) => !p.isProject && samePath(p.root, root)));
  const left = own.length ? own : all;
  return {
    repo: currentRepoFor(place.isProject ? path : null, left, selected),
    roots: left,
    outside: place.isProject ? null : place,
  };
}

/** The place that is shown; `null` without a factory. */
export function shownPlace(): WorkPlace | null {
  const { factory, places, kept, tab } = useWorkPlaces.getState();
  if (!factory) return null;
  const at = (id: string | null) => places.find((p) => p.id === id);
  const shown = kept === null ? at(tab) : (at(kept) ?? at(tab));
  return placeOfRoot(shown?.root ?? useProject.getState().project?.root);
}

/** The repository Git acts on: that of the shown place, also while it can't work there. */
export function activeRepository(): string | null {
  const vcs = useVcs.getState();
  const { repo, outside } = repositoryOf(activePath(), vcs, shownPlace(), useWorkPlaces.getState().places);
  return outside ? (vcs.place?.repo ?? outside.root) : repo;
}

export function usePlaceRepository(): PlaceRepository {
  const path = useSyncExternalStore(subscribeActiveInput, activePath);
  const roots = useVcs((s) => s.roots);
  const selected = useVcs((s) => s.repo);
  const elsewhere = useVcs((s) => s.elsewhere);
  const known = useVcs((s) => s.place);
  const factory = useWorkPlaces((s) => s.factory);
  const places = useWorkPlaces((s) => s.places);
  const shown = useWorkPlace();
  const place = factory ? shown : null;
  return useMemo(
    () => repositoryOf(path, { roots, repo: selected, elsewhere, place: known }, place, places),
    [path, roots, selected, elsewhere, known, place, places],
  );
}

/** Every Git action works in the place that is shown, kept or that of the tab; back in the project, in the project. */
export function installPlaceRepository(): () => void {
  let greeted: string | null = null;
  const sync = () => {
    const { available, root } = useVcs.getState();
    if (!available || !root) return;
    const place = shownPlace();
    if (place && greeted !== root) {
      greeted = root;
      // This page may have been loaded anew while the host still watches what it showed before.
      if (place.isProject) void call(commands.vcsShowPlace(null)).catch(() => undefined);
    }
    void showPlace(place && !place.isProject ? place : null);
  };
  sync();
  const offPlaces = useWorkPlaces.subscribe(sync);
  const offVcs = useVcs.subscribe((s, prev) => {
    if (s.available !== prev.available || s.root !== prev.root) sync();
  });
  return () => {
    offPlaces();
    offVcs();
  };
}

/** The branch of a worktree Git can't work in: read there where that is possible, and as published until then. */
export function useOutsideBranch(place: WorkPlace | null): BranchInfo | null {
  const root = place?.root ?? null;
  const branch = place?.branch ?? null;
  const [read, setRead] = useState<{ root: string; info: BranchInfo } | null>(null);

  useEffect(() => {
    if (!root) return;
    let generation = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      const request = ++generation;
      const info = await call(commands.vcsOpenExternalLog(root))
        .then((opened) => call(commands.vcsBranchInfo(opened)))
        .catch(() => null);
      if (generation === request) setRead(info && { root, info });
    };
    const off = onIdeEvent("vcsChanged", () => {
      generation++;
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 200);
    });
    void refresh();
    return () => {
      generation++;
      clearTimeout(timer);
      off();
    };
  }, [root, branch]);

  if (!root) return null;
  if (read?.root === root) return read.info;
  return branch ? { head: branch, headCommit: null, operation: null, upstream: null, ahead: 0, behind: 0 } : null;
}

/** Read one repository's full branch state without selecting it for other Git tools. */
export function useWidgetBranch(repo: string | null): BranchInfo | null {
  const project = useVcs((s) => s.root);
  const scoped = useVcs((s) => (s.roots.length > 1 && repo !== s.branchRoot ? repo : null));
  const selected = useVcs((s) => (scoped ? null : s.branch));
  const head = useVcs((s) => (scoped ? s.heads[scoped] : undefined));
  const operation = useVcs((s) => (scoped ? (s.operations[scoped] ?? null) : null));
  const [loaded, setLoaded] = useState<{ project: string | null; repo: string; info: BranchInfo | null } | null>(null);

  useEffect(() => {
    if (!scoped) return;
    let generation = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      const request = ++generation;
      const info = await call(commands.vcsBranchInfo(scoped)).catch(() => null);
      if (generation === request) setLoaded({ project, repo: scoped, info });
    };
    const schedule = () => {
      generation++;
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 200);
    };
    const offVcs = useVcs.subscribe((s, prev) => {
      const now = s.heads[scoped];
      const before = prev.heads[scoped];
      if (
        now?.head !== before?.head ||
        now?.headCommit !== before?.headCommit ||
        s.operations[scoped] !== prev.operations[scoped] ||
        (prev.remoteBusy && !s.remoteBusy)
      )
        schedule();
    });
    const offRefs = onIdeEvent("vcsChanged", schedule);
    void refresh();
    return () => {
      generation++;
      clearTimeout(timer);
      offVcs();
      offRefs();
    };
  }, [project, scoped]);

  if (!scoped) return selected;
  const info = loaded?.project === project && loaded.repo === scoped ? loaded.info : null;
  if (
    info &&
    (!head || (info.head === head.head && info.headCommit === head.headCommit && info.operation === operation))
  )
    return info;
  return head ? { head: head.head, headCommit: head.headCommit, operation, upstream: null, ahead: 0, behind: 0 } : null;
}
