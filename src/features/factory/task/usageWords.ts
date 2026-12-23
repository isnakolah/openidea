/** The words the Usage view, its trace and its actions share. */
import { tx, useI18n } from "@/platform/i18n";
import type { TaskState } from "@/platform/ipc";
import { short, type AgentRow, type StatusRow, type Tokens, type ToolRow } from "./usage";

const ROLES = {
  lead: "Lead",
  builder: "Builder",
  tester: "Tester",
  designer: "Designer",
  architect: "Architect",
  reviewer: "Reviewer",
  specialist: "Specialist",
} as const;

type Rows = readonly Pick<AgentRow, "member" | "role">[];

/** The role `member` had alone, which then names it. */
function soleRole(rows: Rows, member: string): string | null {
  const row = rows.find((r) => r.member === member);
  const sole = row && row.role !== "specialist" && rows.filter((r) => r.role === row.role).length === 1;
  return sole ? tx(ROLES[row.role]) : null;
}

/** "Builder", or "Builder 2" when more than one of them worked on the task. */
export const nameIn = (rows: Rows, member: string): string => soleRole(rows, member) ?? member.replace(/-/g, " ");

/** "the Builder's session", "Builder 2's session". */
export function sessionOf(rows: Rows, member: string): string {
  const [role, name] = [soleRole(rows, member), nameIn(rows, member)];
  return role ? tx`the ${role}'s session` : tx`${name}'s session`;
}

/** "the Tester alone", "Builder 2 alone". */
export function aloneIn(rows: Rows, member: string): string {
  const [role, name] = [soleRole(rows, member), nameIn(rows, member)];
  return role ? tx`the ${role} alone` : tx`${name} alone`;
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

/** The IDE's own server is called by the name of the IDE. */
export const serverName = (name: string) => (name === "openidea" ? "OpenIDEA" : name);
export const toolName = (t: Pick<ToolRow, "name" | "server">) =>
  t.server ? `${serverName(t.server)}: ${t.name}` : t.name;
/** "12k"; nothing to say yet is not a zero. */
export const tokenCount = (t: Tokens) => (t.known ? short(t.all) : "–");
export const calls = (n: number) => (n === 1 ? tx("1 call") : tx`${n} calls`);
export const turnCount = (n: number) => (n === 1 ? tx("1 turn") : tx`${n} turns`);

/** "Jira and Browser", in the language of the window. */
export const listed = (names: readonly string[]): string =>
  new Intl.ListFormat(useI18n.getState().locale, { type: "conjunction" }).format(names);

/** What a row says on hover while it has no tokens to show. */
export const untold = (name: string, running: boolean) =>
  running ? tx`${name}: it runs, and its tokens come when it ends` : tx`${name}: its tokens were not reported`;
export const notesRead = (n: number) => (n === 1 ? tx("1 note read") : tx`${n} notes read`);
