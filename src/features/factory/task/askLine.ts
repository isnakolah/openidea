/** Asking the team about a line of the change: its place goes into the task's message box. */
import { tx } from "@/platform/i18n";
import { writeToLead } from "../place/Conversation";

export interface AskedLine {
  task: number;
  /** As the change names the file. */
  path: string;
  /** 1-based. */
  line: number;
  /** The line is of the file as it was before the change. */
  before?: boolean;
}

export function askTeamAboutLine({ task, path, line, before }: AskedLine): void {
  const place = `\`${path}:${line}\``;
  writeToLead(task, before ? `${tx`${place} before the change`}: ` : `${place}: `);
}
