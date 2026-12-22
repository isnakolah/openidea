/** Asking the team about a line of the change: its place goes into the task's message box. */
import { tx } from "@/platform/i18n";
import { writeInBox } from "./activityState";
import { openTaskSubView } from "./taskViews";

export interface AskedLine {
  task: number;
  /** As the change names the file. */
  path: string;
  /** 1-based. */
  line: number;
  /** The line is of the file as it was before the change. */
  before?: boolean;
}

/** The box is under the task's activity, so the overview is shown. */
export function askTeamAboutLine({ task, path, line, before }: AskedLine): void {
  const place = `\`${path}:${line}\``;
  writeInBox(task, before ? `${tx`${place} before the change`}: ` : `${place}: `);
  void openTaskSubView(task, null);
}
