import { executeAction, type Action } from "@/platform/actions";
import { shellBlock, shellBlockLines, shellBlockTitle } from "./shellBlock";

/** A fenced code block of an agent reply, and the folder of its session. */
export interface CodeBlockTarget {
  lang: string | null;
  code: string;
  /** The session's working folder (its worktree when it has one); empty for the project root. */
  cwd: string;
}

function isTarget(arg: unknown): arg is CodeBlockTarget {
  const a = arg as Partial<CodeBlockTarget> | undefined;
  return typeof a?.code === "string" && typeof a.cwd === "string" && (a.lang == null || typeof a.lang === "string");
}

/**
 * Opens a new terminal tab of the user's own (not the agent session's, so the guards on agent
 * commands leave it alone) in the session's folder and types the block's commands into it.
 */
async function openInTerminal(arg: unknown, paste: boolean): Promise<void> {
  if (!isTarget(arg)) return;
  const block = shellBlock(arg.lang, arg.code);
  if (!block) return;
  await executeAction("terminal.runLines", {
    lines: shellBlockLines(block),
    name: shellBlockTitle(block),
    cwd: arg.cwd || undefined,
    paste,
  });
}

export const codeBlockActions: Action[] = [
  {
    id: "agents.codeBlock.runInTerminal",
    title: "Run in a New Terminal",
    description: "Runs the commands of a shell code block `{ lang, code, cwd }` in a new terminal tab.",
    category: "Agents",
    icon: "run",
    when: "projectOpen",
    hidden: true,
    run: ({ arg }) => openInTerminal(arg, false),
  },
  {
    id: "agents.codeBlock.pasteInTerminal",
    title: "Paste into a New Terminal",
    description:
      "Types the commands of a shell code block `{ lang, code, cwd }` into a new terminal tab without running them.",
    category: "Agents",
    icon: "terminal",
    when: "projectOpen",
    hidden: true,
    run: ({ arg }) => openInTerminal(arg, true),
  },
];
