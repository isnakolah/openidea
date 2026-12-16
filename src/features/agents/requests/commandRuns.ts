/**
 * The commands of `commands` cards the user started: each runs in the chat's folder and shows its
 * output in the conversation, which the agent reads. One that needs a terminal opens in one.
 */
import type { CardCommand } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { usePlatform } from "@/platform/platformInfo";
import { notifications } from "@/workbench/contributions";
import { create } from "zustand";
import { execShell } from "../store";

/** `opened`: it runs in a terminal tab, so how it ends isn't known. */
export type CommandState = "running" | "ran" | "failed" | "opened";

export const useCommandRuns = create<{
  runs: ReadonlyMap<string, readonly (CommandState | undefined)[]>;
}>(() => ({
  runs: new Map(),
}));

function setState(card: string, index: number, state: CommandState) {
  useCommandRuns.setState((s) => {
    const states = [...(s.runs.get(card) ?? [])];
    states[index] = state;
    return { runs: new Map(s.runs).set(card, states) };
  });
}

export const statesOf = (card: string) => useCommandRuns.getState().runs.get(card) ?? [];

/** The user's shell, started as their terminal would, so the command finds what it does there. */
function terminalCommand(command: string): { program: string; args: string[] } {
  const os = usePlatform.getState().os;
  if (os === "windows") return { program: "cmd.exe", args: ["/d", "/s", "/c", command] };
  return os === "macos"
    ? { program: "/bin/zsh", args: ["-lic", command] }
    : { program: "/bin/bash", args: ["-lic", command] };
}

/** Runs command `index` of card `card`; whether the ones after it can go on. */
export async function runCardCommand(
  task: string,
  cwd: string,
  card: string,
  index: number,
  { command, interactive }: CardCommand,
): Promise<boolean> {
  if (statesOf(card)[index] === "running") return false;
  setState(card, index, "running");
  if (interactive) {
    const done = await executeAction("terminal.runCommand", {
      ...terminalCommand(command),
      name: command.split(/\s+/, 2).join(" "),
      cwd,
      keepOpen: true,
    });
    setState(card, index, done ? "opened" : "failed");
    return done;
  }
  try {
    const code = await execShell(task, command);
    setState(card, index, code === 0 ? "ran" : "failed");
    return code === 0;
  } catch (e) {
    setState(card, index, "failed");
    notifications().notify({
      level: "error",
      title: tx("Couldn't run the command"),
      body: e instanceof Error ? e.message : String(e),
    });
    return false;
  }
}
