/**
 * Azure DevOps pull requests: the "Azure DevOps Pull Requests" tool window (scopes Mine,
 * Review requested, Active and Completed, with search) and Settings › Version Control ›
 * Azure DevOps for the personal access token. Azure DevOps is reached through the
 * `ado_*` commands (REST API with an `az` token or a PAT).
 *
 * The remotes are detected when a project opens (local, no network) and the connection is made
 * right after, so the current branch's pull request is known: its threads show under their
 * lines in editors and diffs (`review/`), and the agent's pull request cards (`cards/`) read it.
 *
 * Any pull request opens in its own tab (`pr/`, editor kind `azureDevOps.pr`) from the list, a
 * pull request link or card, or `azureDevOps.pullRequest.open`, whatever branch is checked out:
 * overview, threads with the code around them, and the changed files, whose diffs and files open
 * at the pull request's latest push with the threads under their lines.
 * The agent's pull request draft also opens as a tab (`cards/PrDraftTab`, `azureDevOps.prDraft`),
 * editing the same draft as its chat card.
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
  registerEditorKind,
  registerSettingsPage,
  registerToolWindow,
  toolWindowService,
} from "@/workbench/contributions";
import { cardActions } from "./cards/actions";
import { PrDraftCard } from "./cards/PrDraftCard";
import { PR_DRAFT_KIND, prDraftTabTitle } from "./cards/prDraftModel";
import { PrStatusCard } from "./cards/PrStatusCard";
import { ReviewSendCard } from "./cards/ReviewSendCard";
import { ReviewThreadCard } from "./cards/ReviewThreadCard";
import { reloadBranchPr, trackBranchPr, useBranchPr } from "./data/branchPr";
import { detect, refreshConnection, resetConnection, useAdoConnection } from "./data/connection";
import { reloadList, resetList } from "./data/list";
import { resetPullRequests } from "./data/pullRequest";
import { adoPrDiffProvider } from "./pr/diff";
import { PR_KIND } from "./pr/model";
import { clearPrFileTitles } from "./pr/open";
import { prActions } from "./pr/actions";
import { prTabTitle } from "./pr/title";
import { adoThreadsDiffProvider } from "./review/diff";
import { isSetDraftArgs, setDraft } from "./review/drafts";
import { adoThreadsEditorExtension } from "./review/editor";
import { reviewDraftsEditorExtension } from "./review/lineDrafts";
import { publishReplyDrafts } from "./review/drafts";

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
      icon: "git-merge",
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
    ...prActions(),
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
    resetPullRequests();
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
    resetPullRequests();
    clearPrFileTitles();
  };
}

export function activate(): () => void {
  return whileGitEnabled(() => {
    const disposers = [
      registerToolWindow({
        id: WINDOW,
        title: "Azure DevOps Pull Requests",
        icon: "git-merge",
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
      publishReplyDrafts(),
      registerEditorContribution({ id: "azureDevOps.threads", order: 59, extensions: adoThreadsEditorExtension }),
      registerEditorContribution({
        id: "azureDevOps.reviewDrafts",
        order: 60,
        extensions: reviewDraftsEditorExtension,
      }),
      registerDiffViewerProvider(adoThreadsDiffProvider),
      registerDiffViewerProvider(adoPrDiffProvider),
      registerEditorKind({
        kind: PR_KIND,
        restorable: true,
        keepAlive: true,
        component: lazyComponent(() => import("./pr/PrTab").then((m) => m.PrTab)),
        title: prTabTitle,
        icon: () => "git-merge",
      }),
      registerEditorKind({
        kind: PR_DRAFT_KIND,
        restorable: true,
        component: lazyComponent(() => import("./cards/PrDraftTab").then((m) => m.PrDraftTab)),
        title: prDraftTabTitle,
        icon: () => "toolwindow-pull-requests",
      }),
      registerChatCardRenderer("prStatus", PrStatusCard),
      registerChatCardRenderer("prDraft", PrDraftCard),
      registerChatCardRenderer("reviewSend", ReviewSendCard),
      registerChatCardRenderer("reviewThread", ReviewThreadCard),
    ];
    return () => disposers.reverse().forEach((d) => d());
  });
}
