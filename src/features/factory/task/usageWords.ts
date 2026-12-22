/** The words the Usage view, its trace and its actions share. */
import { tx, useI18n } from "@/platform/i18n";
import type { TaskState } from "@/platform/ipc";
import type { AgentRow, StatusRow, ToolRow } from "./usage";

const ROLES = {
  lead: "Lead",
  builder: "Builder",
  tester: "Tester",
  designer: "Designer",
  architect: "Architect",
  reviewer: "Reviewer",
  specialist: "Specialist",
} as const;

/** "Builder", or "Builder 2" when more than one of them worked on the task. */
export function nameIn(rows: readonly Pick<AgentRow, "member" | "role">[], member: string): string {
  const row = rows.find((r) => r.member === member);
  const alone = row && row.role !== "specialist" && rows.filter((r) => r.role === row.role).length === 1;
  return alone ? tx(ROLES[row.role]) : member.replace(/-/g, " ");
}

const STATUS: Record<TaskState, string> = {
  planned: "Planned",
  building: "Building",
  testing: "Testing",
  review: "In review",
  needsYou: "Needs you",
  done: "Done",
};

export function statusWord({ state, again }: Pick<StatusRow, "state" | "again">): string {
  if (!again) return tx(STATUS[state]);
  return state === "building" ? tx("Building again") : tx("Testing again");
}

export const toolName = (t: Pick<ToolRow, "name" | "server">) => (t.server ? `${t.server}: ${t.name}` : t.name);
export const calls = (n: number) => (n === 1 ? tx("1 call") : tx`${n} calls`);
export const turnCount = (n: number) => (n === 1 ? tx("1 turn") : tx`${n} turns`);

/** "Jira and Browser", in the language of the window. */
export const listed = (names: readonly string[]): string =>
  new Intl.ListFormat(useI18n.getState().locale, { type: "conjunction" }).format(names);
