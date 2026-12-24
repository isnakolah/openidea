/**
 * The projects of this computer that are software factories, for the lists of projects outside them (Welcome,
 * the project dropdown). The factory feature answers; without it every project is an ordinary one.
 */
import { useEffect } from "react";
import { create } from "zustand";
import type { DecisionOption, FactoryProject, TaskState } from "@/platform/ipc";

export interface ProjectFactories {
  list(): Promise<FactoryProject[]>;
  /** The answers of a waiting question, in the order and the words the factory shows them. */
  answers(options: readonly DecisionOption[]): DecisionOption[];
  /** "Building", as the board says it; still to be translated. */
  stateWord(state: TaskState): string;
}

const REFRESH_MS = 20_000;

interface State {
  source: ProjectFactories | null;
  projects: FactoryProject[];
}

export const useFactorySource = create<State>(() => ({ source: null, projects: [] }));

export function provideProjectFactories(source: ProjectFactories): () => void {
  useFactorySource.setState({ source });
  return () => useFactorySource.setState((s) => (s.source === source ? { source: null, projects: [] } : s));
}

const same = (a: readonly FactoryProject[], b: readonly FactoryProject[]) => JSON.stringify(a) === JSON.stringify(b);

let reading = 0;

/** Reads them again. One that can't answer leaves what was shown. */
export async function refreshProjectFactories(): Promise<void> {
  const { source } = useFactorySource.getState();
  if (!source) return;
  const request = ++reading;
  const projects = await source.list().catch(() => null);
  if (!projects || request !== reading || useFactorySource.getState().source !== source) return;
  if (!same(projects, useFactorySource.getState().projects)) useFactorySource.setState({ projects });
}

/** The factories of this computer, read again every 20 seconds while a list shows them. */
export function useProjectFactories(): FactoryProject[] {
  const source = useFactorySource((s) => s.source);
  useEffect(() => {
    if (!source) return;
    void refreshProjectFactories();
    const timer = setInterval(() => void refreshProjectFactories(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [source]);
  return useFactorySource((s) => s.projects);
}
