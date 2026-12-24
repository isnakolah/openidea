/** The Jira site of the open project: `[jira] base_url` of `.openidea/workflow.toml`. */
import { call, commands } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { forgetAccountTicketSite, provideAccountTicketSite, ticketAddress } from "@/workbench/contributions";

/** The workflow's Jira base URL without a trailing slash; null when the project names none. */
export function workflowBaseUrl(): string | null {
  const url = useProjectWorkflow.getState().workflow?.jira?.baseUrl?.trim();
  return url ? url.replace(/\/+$/, "") : null;
}

/** The workflow's Jira project key, such as `CRT`. */
export function workflowProject(): string | null {
  return useProjectWorkflow.getState().workflow?.jira?.project?.trim() || null;
}

/** `{base}/browse/{key}`; null without a base URL. */
export function browseUrl(key: string, base: string | null = workflowBaseUrl()): string | null {
  return ticketAddress(base, key);
}

/** The site a token is saved for, for links to tickets in a project that names no site of its own. */
export function installAccountSite(): () => void {
  const offs = [
    provideAccountTicketSite(async () => {
      const { baseUrl, baseUrlSource } = await call(commands.jiraAuthStatus(null));
      return baseUrlSource === "saved" ? baseUrl : null;
    }),
    useProject.subscribe((s, before) => {
      if (s.project?.root !== before.project?.root) forgetAccountTicketSite();
    }),
    useProjectWorkflow.subscribe((s, before) => {
      if (s.workflow !== before.workflow) forgetAccountTicketSite();
    }),
  ];
  return () => offs.forEach((off) => off());
}
