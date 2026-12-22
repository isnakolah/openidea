/** Small makers for sample tasks. */
import type {
  Candidate,
  Decision,
  Delivery,
  DeliveryState,
  Grant,
  Message,
  Proof,
  ProofKind,
  TaskCard,
  TaskCheck,
  TaskDetail,
  TaskLink,
} from "@/platform/ipc";
import { at } from "./people";
import { message } from "./table";

export const proof = (
  digest: string,
  kind: ProofKind,
  title: string,
  detail: string | null = null,
  momentMs: number | null = null,
): Proof => ({
  digest,
  kind,
  title,
  detail,
  momentMs,
  bytes: 48_000,
  available: true,
});

let sent = 0;
export const delivery = (
  to: string,
  member: string | null,
  state: DeliveryState,
  time: string,
  over: Partial<Delivery> = {},
): Delivery => ({
  id: `delivery-${++sent}`,
  to,
  member,
  state,
  atMs: at(time),
  reason: null,
  answer: null,
  attempts: 1,
  ...over,
});

export const say = (id: string, author: string, time: string, text: string, over: Partial<Message> = {}): Message =>
  message(id, author, at(time), text, over);

/** A line the factory itself writes: a move, a landing, an interruption. */
export const event = (id: string, time: string, text: string, over: Partial<Message> = {}): Message =>
  message(id, "Factory", at(time), text, { kind: "notice", ...over });

export const checksOf = (
  texts: readonly string[],
  states: readonly TaskCheck["state"][] = [],
  candidate: string | null = null,
  over: Record<number, Partial<TaskCheck>> = {},
): TaskCheck[] =>
  texts.map((text, i) => ({
    id: `check-${i + 1}`,
    text,
    state: states[i] ?? "notRun",
    note: null,
    expected: null,
    candidate: states[i] ? candidate : null,
    proof: [],
    fromComment: false,
    test: null,
    untested: null,
    ...over[i],
  }));

export const candidate = (
  letter: string,
  round: number,
  commit: string,
  by: string,
  time: string,
  files: number,
  added: number,
  removed: number,
  over: Partial<Candidate> = {},
): Candidate => ({
  letter,
  round,
  commit,
  base: "5d20b7f1",
  branch: "",
  by,
  atMs: at(time),
  files,
  added,
  removed,
  state: "testing",
  note: null,
  ...over,
});

export const grant = (
  id: string,
  task: number,
  by: string,
  target: string,
  why: string,
  asked: string,
  over: Partial<Grant> = {},
): Grant => ({
  id,
  task,
  by,
  action: "edit",
  target,
  why,
  until: "until handoff",
  state: "waiting",
  askedMs: at(asked),
  answeredMs: null,
  endedMs: null,
  answeredBy: null,
  note: null,
  used: null,
  revision: 1,
  ...over,
});

export const link = (
  id: string,
  kind: TaskLink["kind"],
  task: number | null,
  title: string,
  time: string,
  note: string | null,
  over: Partial<TaskLink> = {},
): TaskLink => ({
  id,
  kind,
  task,
  title,
  message: null,
  by: "Lead",
  atMs: at(time),
  note,
  removed: false,
  ...over,
});

export const detailOf = (card: TaskCard, over: Partial<TaskDetail> = {}): TaskDetail => ({
  card,
  ticket: null,
  goal: "",
  includes: [],
  excludes: [],
  personJudges: [],
  findings: null,
  mayTouch: [],
  mustNotTouch: [],
  checks: [],
  checksLocked: true,
  people: [],
  candidates: [],
  rounds: [],
  links: [],
  grants: [],
  decisions: [] as Decision[],
  changes: [],
  edits: [],
  workspace: { state: "none", path: null, branch: null, note: null, running: null },
  landing: null,
  cleanup: null,
  timeMs: null,
  ...over,
  messages: (over.messages ?? []).map((m) => ({ ...m, task: card.id })),
});
