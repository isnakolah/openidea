/**
 * Azure DevOps pull requests: the "Azure DevOps Pull Requests" tool window (scopes Mine,
 * Review requested, Active and Completed, with search) and Settings › Version Control ›
 * Azure DevOps for the personal access token. Azure DevOps is reached through the
 * `ado_*` commands (REST API with an `az` token or a PAT).
 *
 * The remotes are detected when a project opens (local, no network) and the connection is made
 * right after, so the current branch's pull request is known: its threads show under their
 * lines in editors and diffs (`review/`), and the agent's pull request cards (`cards/`) read it.
 * Every write (reply, resolve, vote, review, pull request) runs from a button only.
 */
import { registerEditorContribution } from "@/editor/api";
import { registerDiffViewerProvider } from "@/features/vcs/diffViewerProviders";
import { registerActions, type Action } from "@/platform/actions";
import { whileGitEnabled } from "@/platform/gitEnabled";
import { useProject } from "@/platform/project";
import { lazyComponent } from "@/ui";
import {
  registerChatCardRenderer,
  registerSettingsPage,
  registerToolWindow,
  toolWindowService,
} from "@/workbench/contributions";
import { cardActions } from "./cards/actions";
import { PrDraftCard } from "./cards/PrDraftCard";
import { PrStatusCard } from "./cards/PrStatusCard";
import { ReviewSendCard } from "./cards/ReviewSendCard";
import { reloadBranchPr, trackBranchPr, useBranchPr } from "./data/branchPr";
import { detect, refreshConnection, resetConnection, useAdoConnection } from "./data/connection";
import { reloadList, resetList } from "./data/list";
import { adoThreadsDiffProvider } from "./review/diff";
import { isSetDraftArgs, setDraft } from "./review/drafts";
import { adoThreadsEditorExtension } from "./review/editor";

const WINDOW = "azureDevOpsPullRequests";
const WHEN = "projectOpen && azureDevOpsRemote";
const IN_WINDOW = `activeToolWindow == '${WINDOW}'`;

/** Refresh: connects first when not connected, then reloads the selected scope. */
async function refresh() {
  if (useAdoConnection.getState().availability?.kind !== "ready") {
    resetList();
    await refreshConnection();
  }
  if (useAdoConnection.getState().availability?.kind === "ready") await reloadList();
}

function actions(): Action[] {
  return [
    {
      id: "azureDevOps.pullRequests",
      title: "View Azure DevOps Pull Requests",
      category: "Azure DevOps",
      icon: "toolwindow-pull-requests",
      keywords: ["azure", "devops", "ado", "pr", "review", "merge request", "code review"],
      when: WHEN,
      run: () => toolWindowService().show(WINDOW, true),
    },
    {
      id: "azureDevOps.pullRequests.refresh",
      title: "Refresh Azure DevOps Pull Requests",
      category: "Azure DevOps",
      icon: "refresh",
      keywords: ["refresh list", "reload"],
      when: WHEN,
      keyWhen: IN_WINDOW,
      run: () => refresh(),
    },
    {
      id: "azureDevOps.pullRequest.refreshThreads",
      title: "Refresh Pull Request Threads",
      category: "Azure DevOps",
      icon: "refresh",
      keywords: ["azure", "devops", "threads", "comments", "review"],
      when: "projectOpen && azureDevOpsConnected",
      run: () => reloadBranchPr(),
    },
    {
      // The agent fills a thread's "Suggested reply" through this; only the user posts it.
      id: "azureDevOps.thread.setDraft",
      title: "Set Suggested Reply",
      category: "Azure DevOps",
      hidden: true,
      enabled: ({ arg }) => isSetDraftArgs(arg),
      run: ({ arg }) => {
        if (!isSetDraftArgs(arg)) return;
        const pr = arg.pr ?? useBranchPr.getState().pr?.pr.id;
        if (pr != null) setDraft(pr, arg.thread, arg.text, "agent");
      },
    },
    ...cardActions(),
  ];
}

const lazyView = (
  name: "AzureDevOpsPullRequestsToolWindow" | "AzureDevOpsPullRequestsTabs" | "AzureDevOpsPullRequestsHeaderActions",
) => lazyComponent<{ id: string }>(() => import("./toolwindow/PullRequestsToolWindow").then((m) => m[name]));

/** Detects the remotes of the open project again whenever the project changes. */
function trackProject(): () => void {
  let root = useProject.getState().project?.root ?? null;
  const sync = () => {
    resetList();
    resetConnection();
    if (root) void detect();
  };
  sync();
  const off = useProject.subscribe((s) => {
    const next = s.project?.root ?? null;
    if (next === root) return;
    root = next;
    sync();
  });
  return () => {
    off();
    resetList();
    resetConnection();
  };
}

export function activate(): () => void {
  return whileGitEnabled(() => {
    const disposers = [
      registerToolWindow({
        id: WINDOW,
        title: "Azure DevOps Pull Requests",
        icon: "toolwindow-pull-requests",
        anchor: "left",
        order: 4,
        stripe: "onUse",
        component: lazyView("AzureDevOpsPullRequestsToolWindow"),
        headerContent: lazyView("AzureDevOpsPullRequestsTabs"),
        headerActions: lazyView("AzureDevOpsPullRequestsHeaderActions"),
      }),
      registerSettingsPage({
        id: "vcs.azureDevOps",
        title: "Azure DevOps",
        order: 10,
        keywords: ["azure", "devops", "pull request", "pat", "personal access token", "az", "token"],
        component: lazyComponent(() =>
          import("./settings/AzureDevOpsSettingsPage").then((m) => m.AzureDevOpsSettingsPage),
        ),
      }),
      registerActions(actions()),
      trackProject(),
      trackBranchPr(),
      registerEditorContribution({ id: "azureDevOps.threads", order: 59, extensions: adoThreadsEditorExtension }),
      registerDiffViewerProvider(adoThreadsDiffProvider),
      registerChatCardRenderer("prStatus", PrStatusCard),
      registerChatCardRenderer("prDraft", PrDraftCard),
      registerChatCardRenderer("reviewSend", ReviewSendCard),
    ];
    return () => disposers.reverse().forEach((d) => d());
  });
}
