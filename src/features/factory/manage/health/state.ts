/** What the parts of Health share: what was read, the open row, and what a message written under it is about. */
import { useCallback, useEffect, useMemo } from "react";
import { create } from "zustand";
import type { Health } from "@/platform/ipc";
import { notifications } from "@/workbench/contributions";
import { factoryClient } from "../../client";
import { useNow } from "../../shared/format";
import { useFactory } from "../../store";
import { dayStart, edgesBetween, edgesOf, useHealthRange } from "../healthNumbers";

interface PageState {
  /** The row that is open; one at a time. */
  open: string | null;
  about: { id: string; name: string } | null;
  draft: string;
}

const CLOSED: PageState = { open: null, about: null, draft: "" };

export const useHealthPage = create<PageState>(() => CLOSED);

/** What was written in the box and not sent, by project. */
const unsent = new Map<string, Pick<PageState, "about" | "draft">>();

/** What was open and written belongs to one project; the words wait there until it is open again. */
export function turnHealthPage(from: string | undefined, to: string | undefined): void {
  const { about, draft } = useHealthPage.getState();
  if (from !== undefined) unsent.set(from, { about, draft });
  useHealthPage.setState({ ...CLOSED, ...(to !== undefined && unsent.get(to)) });
}

/** The id of the text field under Health. */
export const HEALTH_BOX = "factory-health-box";

/** The name a row moves by. A suggestion that was agreed to is found again as the rule with `rowName(rule.id)`. */
export const rowName = (id: string): string => `hl:${id}`;

/** Puts it in the box under Health and focuses the box, once a menu it was chosen in has closed. */
export function askAbout(id: string, name: string): void {
  useHealthPage.setState({ about: { id, name } });
  setTimeout(() => document.getElementById(HEALTH_BOX)?.focus());
}

/** A notice, with Undo when `undo` puts everything back. */
export function say(text: string, undo?: () => void): void {
  notifications().notify({
    level: "info",
    title: text,
    system: false,
    ...(undo && { actions: [{ label: "Undo", undo: true, run: undo }] }),
  });
}

interface ReadState {
  project: string | null;
  health: Health | null;
  /** The borders of the parts of `health`. */
  edges: readonly number[];
  error: string | null;
}

const useRead = create<ReadState>(() => ({ project: null, health: null, edges: [], error: null }));

/** What was read last of the project that is open. */
export const healthNow = (): Health | null => {
  const { project, health } = useRead.getState();
  return project === useFactory.getState().factory?.projectId ? health : null;
};

/** What is being read, so that two views that ask for the same read it once. */
let reading: { key: string } | null = null;

async function read(project: string, edges: number[], key: string): Promise<void> {
  if (reading?.key === key) return;
  const mine = { key };
  reading = mine;
  try {
    const health = await factoryClient().health(edges);
    if (reading === mine) useRead.setState({ project, health, edges, error: null });
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    // What was read before stays: it is older, not wrong.
    if (reading === mine)
      useRead.setState((s) => (s.project === project ? { error } : { project, health: null, edges: [], error }));
  } finally {
    if (reading === mine) reading = null;
  }
}

/** Health for the time that was chosen, read again whenever the factory's record changes. */
export function useHealth(): {
  health: Health | null;
  edges: readonly number[];
  error: string | null;
  reload(): void;
} {
  const project = useFactory((s) => s.factory?.projectId);
  const revision = useFactory((s) => s.factory?.revision);
  const { range, lookBack } = useHealthRange();
  const today = dayStart(useNow());
  const edges = useMemo(
    () =>
      lookBack && lookBack.project === project ? edgesBetween(lookBack.fromMs, lookBack.toMs) : edgesOf(range, today),
    [range, lookBack, project, today],
  );
  const shown = useRead();
  useEffect(() => {
    if (project) void read(project, edges, `${project} ${revision} ${edges.join()}`);
  }, [project, revision, edges]);
  const reload = useCallback(() => {
    if (!project) return;
    useRead.setState((s) => (s.health ? s : { error: null }));
    void read(project, edges, `${project} again ${edges.join()}`);
  }, [project, edges]);
  if (!project || shown.project !== project) return { health: null, edges, error: null, reload };
  return { health: shown.health, edges: shown.edges, error: shown.error, reload };
}
