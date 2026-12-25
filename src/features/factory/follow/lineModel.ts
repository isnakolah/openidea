/** What the line under the person's own work says of what they follow. */
import { tx } from "@/platform/i18n";
import type { FactorySnapshot, Member, TaskCard } from "@/platform/ipc";
import { isAbsolutePath } from "@/platform/paths";
import { worded } from "../shared/hostWords";
import { nameOf, plainNames, taskName } from "../shared/names";
import { repositoriesOf } from "../shared/repository";
import type { Target } from "./kind";
import { standingOf } from "./model";
import { evidenceOf, followRows, memberOf, quietOf, type FollowRow } from "./rows";
import { said } from "./sentences";
import type { WorkStep } from "./types";

export interface LineModel {
  /** `null`: more than one. */
  who: Member | null;
  /** "CRT-733", or what else is followed. */
  name: string;
  /** The name is a task's. */
  isTask: boolean;
  doing: string;
  evidence: string;
  /** Since when; `null` when it would say nothing. */
  sinceMs: number | null;
  /** `needs`: it waits for the person, or failed. `still`: nothing moves. */
  is: "live" | "needs" | "still";
}

const cardOf = (factory: FactorySnapshot, task: number): TaskCard | undefined =>
  factory.cards.find((c) => c.id === task) ?? factory.setAside.find((c) => c.id === task);

function everyoneLine(factory: FactorySnapshot, now: readonly WorkStep[], atMs: number): LineModel {
  const rows = followRows(factory, now, { atMs });
  const count = (group: FollowRow["group"]) => rows.filter((r) => r.group === group && r.number !== null).length;
  const [needs, works] = [count("needs"), count("works")];
  const parts = [
    needs === 0 ? "" : needs === 1 ? tx("1 needs you") : tx`${needs} need you`,
    works === 0 ? "" : tx`${works} working`,
  ].filter(Boolean);
  return {
    who: null,
    name: tx("Everyone"),
    isTask: false,
    doing: factory.paused ? tx("Paused") : parts.join(", ") || tx("Nobody is on a task now"),
    evidence: "",
    sinceMs: null,
    is: needs ? "needs" : works && !factory.paused ? "live" : "still",
  };
}

const IS: Partial<Record<ReturnType<typeof standingOf>["is"], LineModel["is"]>> = {
  live: "live",
  asks: "needs",
  failed: "needs",
};

/** `step` is the newest one that is shown; `null` before there is any. */
export function lineOf(
  factory: FactorySnapshot,
  target: Target,
  step: WorkStep | null,
  now: readonly WorkStep[],
  atMs: number,
): LineModel {
  if (target.type === "everyone") return everyoneLine(factory, now, atMs);
  const card = target.type === "task" ? (cardOf(factory, target.task) ?? null) : null;
  const steps = step ? [step] : [];
  const standing = standingOf(factory, card, steps);
  const name = target.type === "lead" ? tx("Lead") : card ? nameOf(card) : taskName(target.task, factory);
  const row = followRows(factory, steps, { atMs }).find((r) => (r.card?.id ?? null) === (card?.id ?? null));
  const base = { name, isTask: card !== null, is: IS[standing.is] ?? "still" };
  const who = row?.member ?? (step ? memberOf(factory, step) : null);
  if (standing.is === "done") return { ...base, who, doing: tx("Done"), evidence: "", sinceMs: null };
  // Nobody has it now: what was done last, or what its card says.
  const plain = () =>
    step ? said(step, tx) : plainNames(worded(card?.hold?.text || card?.line || tx("Nothing yet")), factory);
  if (!row) return { ...base, who, doing: plain(), evidence: step ? evidenceOf(step) : "", sinceMs: null };
  const isQuiet = card !== null && standing.is === "live" && quietOf(row.step, row.member.sinceMs, atMs) !== "";
  const since = standing.is === "live" && row.step ? row.step.startedMs : row.sinceMs;
  return { ...base, who, doing: row.doing, evidence: row.evidence, sinceMs: isQuiet ? null : since };
}

/** The file of the person's own that this step changes in the task's worktree, when it is open. */
export function openFileOf(
  step: WorkStep | null,
  factory: FactorySnapshot,
  projectRoot: string | null,
  open: readonly string[],
): string | null {
  if (step?.kind !== "edit" || !step.path || step.task === null) return null;
  const root = step.repository
    ? (repositoriesOf(factory).find((r) => r.id === step.repository)?.root ?? null)
    : projectRoot;
  const inside =
    step.place && step.path.startsWith(`${step.place}/`) ? step.path.slice(step.place.length + 1) : step.path;
  if (root === null || isAbsolutePath(inside) || !open.includes(`${root}/${inside}`)) return null;
  return inside.split("/").at(-1)!;
}
