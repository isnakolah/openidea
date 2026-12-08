/** What Sessions offers to start from (the active file's problems and TODO), and the branches a worktree can start from. */
import { useEffect, useState } from "react";
import type { Branch } from "@/bindings";
import { activeEditor } from "@/editor/api";
import { diagnosticsFor } from "@/editor/lsp/diagnostics";
import type { tx as Tx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { basename } from "@/platform/project";
import { maybeEditorService } from "@/workbench/contributions";
import { mentionOf, referenceOf } from "../composerModel";
import type { Suggestion } from "./sessionsModel";

const SUGGESTIONS_MAX = 5;
const TODO_SCAN_LINES = 5000;
const TODO = /\b(?:TODO|FIXME)\b[:\s-]*(.*)$/;

/** What the IDE sees in the active file as Sessions opens: its problems and its first TODO. */
export function suggestionsFor(root: string, members: readonly string[] | undefined, tx: typeof Tx): Suggestion[] {
  const path = maybeEditorService()?.activePath() ?? null;
  if (!path || !root) return [];
  const rel = referenceOf({ root, projectRoot: root, members }, path)?.rel;
  if (!rel || rel === ".") return [];
  const file = basename(rel);
  const out: Suggestion[] = [];
  const problems = diagnosticsFor(path).filter((d) => d.severity === "error" || d.severity === "warning");
  if (problems.length) {
    const lines = problems
      .slice(0, 20)
      .map((d) => `- ${mentionOf(rel, { from: d.range.start.line + 1, to: d.range.start.line + 1 })}: ${d.message}`);
    out.push({
      id: "problems",
      icon: "problems",
      text: problems.length === 1 ? tx`Fix the problem in ${file}` : tx`Fix ${problems.length} problems in ${file}`,
      source: tx("Problems tool window"),
      prompt: `Fix these problems in ${mentionOf(rel)}:\n${lines.join("\n")}`,
    });
  }
  const doc = activeEditor()?.ctx.path === path ? activeEditor()?.view?.state.doc : undefined;
  if (doc) {
    for (let n = 1; n <= Math.min(doc.lines, TODO_SCAN_LINES); n++) {
      const match = TODO.exec(doc.line(n).text);
      if (!match) continue;
      const note = (match[1] ?? "").trim();
      out.push({
        id: "todo",
        icon: "todo",
        text: note ? tx`TODO: ${note}` : tx`Do the TODO in ${file}`,
        source: `${file}:${n}`,
        prompt: `Do the TODO at ${mentionOf(rel, { from: n, to: n })}${note ? `: ${note}` : ""}`,
      });
      break;
    }
  }
  return out.slice(0, SUGGESTIONS_MAX);
}

/** Branches for the base of a new worktree, read when one is picked. */
export function useBranches(repo: string | null, wanted: boolean) {
  const [state, setState] = useState<{ branches: Branch[]; current: string | null } | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void Promise.all([call(commands.vcsBranchInfo(repo)), call(commands.vcsBranches(repo))])
      .then(([info, branches]) => live && setState({ branches, current: info.head }))
      .catch(() => live && setState({ branches: [], current: null }));
    return () => {
      live = false;
    };
  }, [repo, wanted]);
  return state;
}
