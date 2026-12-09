/** The Jira site of the open project: `[jira] base_url` of `.openidea/workflow.toml`. */
import { useProjectWorkflow } from "@/platform/projectWorkflow";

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
  return base ? `${base.replace(/\/+$/, "")}/browse/${encodeURIComponent(key)}` : null;
}
