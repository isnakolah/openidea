/** Steps for the tests of this folder. */
import type { StepBody, WorkStep } from "./types";

export const step = (id: number, over: Partial<WorkStep> = {}): WorkStep => ({
  id,
  task: 52,
  repository: null,
  place: null,
  member: "Builder-5",
  role: "builder",
  kind: "edit",
  verb: "edit",
  object: "OrderService.cs",
  count: null,
  say: null,
  next: null,
  path: null,
  lines: null,
  added: null,
  removed: null,
  exit: null,
  tests: null,
  of: null,
  joined: 1,
  startedMs: id * 1_000,
  endedMs: id * 1_000 + 500,
  end: "done",
  body: "kept",
  picture: false,
  hidden: false,
  texts: "shown",
  ...over,
});

export const running = { endedMs: null, end: null } satisfies Partial<WorkStep>;

export const body = (output: string): StepBody => ({
  diff: null,
  files: [],
  output,
  earlierLines: 0,
  rows: [],
  notes: [],
  commits: [],
  left: [],
  hiddenLines: [],
});
