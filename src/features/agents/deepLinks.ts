/**
 * `openidea://` links: the backend hands them to the window in front as the `agents.openLink`
 * action (see src-tauri windows.rs `open_links`).
 *
 * - `openidea://task/<id>` opens an agent session.
 * - `openidea://work/<key>` opens the newest session of a work item (`#8447`, `ENG-212`, a branch).
 * - `openidea://file?path=<absolute path>&line=<1-based>` opens a file at a line.
 */
import { registerActions, type Action } from "@/platform/actions";
import { writeClipboardText } from "@/platform/clipboard";
import { tx } from "@/platform/i18n";
import { editorService, notifications } from "@/workbench/contributions";
import { openTask, useAgents } from "./store";
import { branchIssueKey } from "@/platform/agentWorkItem";

export type AgentLink =
  | { kind: "task"; id: string }
  | { kind: "work"; key: string }
  | { kind: "file"; path: string; line: number | null };

/** Reads an `openidea://` link; `null` for anything else. */
export function parseAgentLink(link: string): AgentLink | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "openidea:") return null;
  // `openidea://task/abc`: the host is the route, the path its argument.
  const route = url.hostname;
  const arg = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  if (route === "task" && arg) return { kind: "task", id: arg };
  if (route === "work" && arg) return { kind: "work", key: arg };
  if (route === "file") {
    const path = url.searchParams.get("path");
    if (!path) return null;
    const line = Number(url.searchParams.get("line"));
    return { kind: "file", path, line: Number.isInteger(line) && line > 0 ? line - 1 : null };
  }
  return null;
}

export function taskLink(id: string): string {
  return `openidea://task/${encodeURIComponent(id)}`;
}

function openLink(link: string): boolean {
  const parsed = parseAgentLink(link);
  if (!parsed) {
    notifications().notify({ level: "warning", title: tx`Cannot open link`, body: link });
    return false;
  }
  if (parsed.kind === "file") {
    void editorService().openFile(parsed.path, {
      selection: parsed.line === null ? undefined : { line: parsed.line, col: 0 },
      scroll: "center",
    });
    return true;
  }
  const tasks = [...useAgents.getState().tasks.values()];
  const task =
    parsed.kind === "task"
      ? tasks.find((t) => t.id === parsed.id)
      : tasks
          .filter((t) => (branchIssueKey(t.branch) ?? t.branch ?? "").toLowerCase() === parsed.key.toLowerCase())
          .sort((a, b) => (b.updatedMs ?? 0) - (a.updatedMs ?? 0))[0];
  if (!task) {
    notifications().notify({ level: "warning", title: tx`This agent session is not in this project`, body: link });
    return false;
  }
  openTask(task.id, { focus: true });
  return true;
}

const actions: Action[] = [
  {
    id: "agents.openLink",
    title: "Open Agent Link",
    category: "Agents",
    hidden: true,
    run: ({ arg }) => {
      if (typeof arg === "string") openLink(arg);
    },
  },
  {
    id: "agents.copyTaskLink",
    title: "Copy Agent Link",
    category: "Agents",
    description: "Copies an openidea:// link that opens this agent session.",
    when: "projectOpen",
    run: async ({ arg }) => {
      const id = typeof arg === "string" ? arg : useAgents.getState().docked;
      if (id) await writeClipboardText(taskLink(id));
    },
  },
];

export function activateDeepLinks(): () => void {
  return registerActions(actions);
}
