/** "Ask the agent" on a failed terminal command: the command and its output as an editable draft. */
import { tx } from "@/platform/i18n";
import { failureDetails } from "./testFailure";
import { appendToComposer } from "./store";

/** The `arg` of `agents.diagnoseCommandFailure`, from a terminal command block. */
export interface CommandFailure {
  command: string;
  exitCode: number | null;
  /** The command's output, one entry per line. */
  output: readonly string[];
  cwd?: string;
}

export function isCommandFailure(arg: unknown): arg is CommandFailure {
  const a = arg as Partial<CommandFailure> | null;
  return !!a && typeof a.command === "string" && Array.isArray(a.output);
}

export function commandFailureDraft(failure: CommandFailure): string {
  const intro =
    failure.exitCode === null
      ? tx`This command failed. Help me find out why.`
      : tx`This command failed with exit code ${failure.exitCode}. Help me find out why.`;
  const longest = Math.max(0, ...(failure.command.match(/`+/g) ?? []).map((r) => r.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  const parts = [intro, `${fence}sh\n${failure.command}\n${fence}`];
  if (failure.cwd) parts.push(tx`Directory: ${failure.cwd}`);
  parts.push(...failureDetails({ name: "", output: failure.output }));
  return parts.join("\n\n");
}

/** Appends the failure to the agent message typed last and opens it; the user reviews it and sends it. */
export function diagnoseCommandFailure(failure: CommandFailure): void {
  appendToComposer(() => commandFailureDraft(failure));
}
