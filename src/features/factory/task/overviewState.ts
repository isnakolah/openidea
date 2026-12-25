/** Whether the line to ask the Lead about an overview is open, by task; the page is not the only one to open it. */
import { create } from "zustand";
import { keepByProject } from "../store";

const useForms = create<{ open: ReadonlySet<number> }>(() => ({ open: new Set() }));
keepByProject(
  () => useForms.getState(),
  (was) => useForms.setState(was ?? { open: new Set() }),
);

export const useOverviewForm = (task: number | null): boolean => useForms((s) => task !== null && s.open.has(task));

/** Opens the line under the overview of `task`, with the keyboard in it when its page is shown. */
export const openOverviewForm = (task: number) => useForms.setState((s) => ({ open: new Set([...s.open, task]) }));

export const closeOverviewForm = (task: number) =>
  useForms.setState((s) => ({ open: new Set([...s.open].filter((id) => id !== task)) }));

/** Where the unsent words are kept, with the other drafts of the factory. */
export const overviewDraft = (task: number) => `overview:${task}`;
