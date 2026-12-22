/** What the Usage view of a task shows: whose use, as charts, tables or the trace. */
import { create } from "zustand";

export interface UsageView {
  task: number | null;
  /** A member's name; `null` is the whole task. */
  member: string | null;
  table: boolean;
  trace: boolean;
}

const START: UsageView = { task: null, member: null, table: false, trace: false };

const useView = create<UsageView>(() => START);

const of = (s: UsageView, task: number): UsageView => (s.task === task ? s : { ...START, task, table: s.table });

/** Another task starts over; tables or charts is a habit and stays. */
export function setUsageView(task: number, change: Partial<Omit<UsageView, "task">>): void {
  useView.setState((s) => ({ ...of(s, task), ...change }));
}

export function useUsageView(task: number): UsageView {
  const s = useView();
  return of(s, task);
}
