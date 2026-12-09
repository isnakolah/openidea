/**
 * Azure DevOps pull requests: the "Azure DevOps Pull Requests" tool window (scopes Mine,
 * Review requested, Active and Completed, with search) and Settings › Version Control ›
 * Azure DevOps for the personal access token. Azure DevOps is reached through the
 * `ado_*` commands (REST API with an `az` token or a PAT).
 *
 * The remotes are detected when a project opens (local, no network); the connection is
 * made when the tool window is first shown or refreshed.
 */
import { registerActions, type Action } from "@/platform/actions";
import { whileGitEnabled } from "@/platform/gitEnabled";
import { useProject } from "@/platform/project";
import { lazyComponent } from "@/ui";
import { registerSettingsPage, registerToolWindow, toolWindowService } from "@/workbench/contributions";
import { detect, refreshConnection, resetConnection, useAdoConnection } from "./data/connection";
import { reloadList, resetList } from "./data/list";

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
    ];
    return () => disposers.reverse().forEach((d) => d());
  });
}
