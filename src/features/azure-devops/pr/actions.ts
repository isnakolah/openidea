/**
 * The pull request tab's actions: `azureDevOps.pullRequest.open` ({id, thread?, url?}, a number,
 * a pull request URL, or nothing to ask for the number) opens the tab; a pull request of another
 * repository opens in the browser. `azureDevOps.pullRequest.openFile` opens a file of a pull
 * request at a line with its threads, at the pull request's revision when another branch is
 * checked out; `azureDevOps.pullRequest.openDiff` ({pr, path, line?}) opens that file's diff.
 */
import type { Action } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { openExternalUrl } from "@/platform/openUrl";
import { promptInput } from "@/workbench/inputDialogs";
import { useAdoConnection } from "../data/connection";
import { OPEN_PR_ACTION, isPrOfRepo, parseOpenPrArgs, parsePrUrl, positiveInt, type OpenPrArgs } from "./model";
import { openPrFileDiff, openPrLocation, openPrTab } from "./open";

/** Opens the pull request's tab, or its page when it is not in the project's repository. */
export async function openPr(args: OpenPrArgs): Promise<void> {
  const link = args.url ? parsePrUrl(args.url) : null;
  const repo = useAdoConnection.getState().remotes[0]?.repo;
  if (args.url && (!repo || (link && !isPrOfRepo(link, repo)))) {
    await openExternalUrl(args.url);
    return;
  }
  await openPrTab(args.id, { thread: args.thread ?? null });
}

interface OpenFileArgs {
  pr: number;
  path: string;
  /** 1-based. */
  line: number | null;
  thread: number | null;
}

function parseOpenFileArgs(arg: unknown): OpenFileArgs | null {
  if (!arg || typeof arg !== "object") return null;
  const a = arg as Record<string, unknown>;
  const pr = positiveInt(a.pr);
  if (!pr || typeof a.path !== "string" || !a.path.trim()) return null;
  return { pr, path: a.path.replace(/^\/+/, ""), line: positiveInt(a.line), thread: positiveInt(a.thread) };
}

export function prActions(): Action[] {
  return [
    {
      id: OPEN_PR_ACTION,
      title: "Open Azure DevOps Pull Request…",
      category: "Azure DevOps",
      icon: "git-merge",
      keywords: ["azure", "devops", "ado", "pr", "pull request", "review", "threads", "comments"],
      when: "projectOpen && azureDevOpsRemote",
      enabled: ({ arg }) => arg === undefined || arg === null || parseOpenPrArgs(arg) !== null,
      run: async ({ arg }) => {
        const parsed = parseOpenPrArgs(arg);
        if (parsed) return openPr(parsed);
        const value = await promptInput({
          title: "Open Azure DevOps Pull Request",
          label: "Pull request number or link:",
          placeholder: "8768",
          okLabel: "Open",
          validate: (v) => (parseOpenPrArgs(v.trim()) ? null : tx("Enter a pull request number, such as 8768")),
        });
        const typed = value ? parseOpenPrArgs(value.trim()) : null;
        if (typed) await openPr(typed);
      },
    },
    {
      id: "azureDevOps.pullRequest.openFile",
      title: "Open Pull Request File",
      category: "Azure DevOps",
      hidden: true,
      when: "projectOpen && azureDevOpsRemote",
      enabled: ({ arg }) => parseOpenFileArgs(arg) !== null,
      run: ({ arg }) => {
        const a = parseOpenFileArgs(arg);
        if (a) return openPrLocation(a.pr, a.path, a.line === null ? null : a.line - 1, a.thread);
      },
    },
    {
      id: "azureDevOps.pullRequest.openDiff",
      title: "Open Pull Request File Diff",
      category: "Azure DevOps",
      hidden: true,
      when: "projectOpen && azureDevOpsRemote",
      enabled: ({ arg }) => parseOpenFileArgs(arg) !== null,
      run: ({ arg }) => {
        const a = parseOpenFileArgs(arg);
        if (a) return openPrFileDiff(a.pr, a.path, a.line === null ? undefined : { line: a.line - 1, side: "right" });
      },
    },
  ];
}
