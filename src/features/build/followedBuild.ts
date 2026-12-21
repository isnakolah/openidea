/**
 * A build an agent ran (`build_project`), shown in the Build window when Follow gets to it. The
 * host builds for the agent alone, so what the window shows comes from the call's answer.
 */
import type { BuildMessage } from "@/bindings";
import { tx } from "@/platform/i18n";
import { ipcPath } from "@/platform/paths";
import { linesFromOutputText } from "./model";
import { INITIAL, isBuilding, useBuildRun, useBuildTab, type BuildState } from "./store";

export interface FollowedBuild {
  running: boolean;
  /** `build_project`'s answer; null while it runs. */
  output: string | null;
  /** The folder its paths are relative to. */
  root: string;
}

interface Problem {
  message?: string;
  kind?: string;
  description?: string;
  group?: string;
  file?: string;
  line?: number;
  column?: number;
}

/** What the Build window shows for `build`. */
export function followedBuild({ running, output, root }: FollowedBuild): BuildState {
  const title = tx("Build by Claude");
  if (running) return { ...INITIAL, kind: "build", title, status: "running" };
  let answer: { isSuccess?: boolean; timedOut?: boolean; problems?: Problem[] } = {};
  try {
    answer = JSON.parse(output ?? "{}") as typeof answer;
  } catch {
    // An error's text rather than an answer: shown as output.
    return { ...INITIAL, kind: "build", title, status: "failed", lines: linesFromOutputText(output ?? "", "err") };
  }
  const problems = answer.problems ?? [];
  const messages = problems.map((p): BuildMessage => {
    const at = { line: Math.max(0, (p.line ?? 1) - 1), col: Math.max(0, (p.column ?? 1) - 1) };
    const path = p.file ? (p.file.startsWith("/") ? p.file : `${root}/${p.file}`) : null;
    return {
      severity: p.kind === "WARNING" ? "warning" : "error",
      text: p.message ?? "",
      path: path && ipcPath(path),
      range: path && p.line ? { start: at, end: at } : null,
      code: p.group ?? null,
    };
  });
  const log = problems.flatMap((p) => (p.description ? [p.description] : [])).join("\n");
  return {
    ...INITIAL,
    kind: "build",
    title,
    status: answer.timedOut ? "cancelled" : answer.isSuccess ? "success" : "failed",
    messages,
    lines: log ? linesFromOutputText(log, "out", root) : [],
  };
}

/** Never over a build of the user's that runs now. */
export function showFollowedBuild(build: FollowedBuild) {
  if (isBuilding() && useBuildRun.getState().request !== null) return;
  useBuildTab.setState({ tab: "build" });
  useBuildRun.setState(followedBuild(build));
}
