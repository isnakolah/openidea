/**
 * Opening a pull request. M1 opens its page in the browser; the pull request view replaces
 * `openPullRequest` without touching the list.
 */
import type { AdoPrSummary } from "@/platform/ipc";
import { writeClipboardText } from "@/platform/clipboard";
import { openExternalUrl } from "@/platform/openUrl";

export function openPullRequest(pr: AdoPrSummary): Promise<void> {
  return openPullRequestInBrowser(pr);
}

export function openPullRequestInBrowser(pr: AdoPrSummary): Promise<void> {
  return openExternalUrl(pr.webUrl);
}

export function copyPullRequestUrl(pr: AdoPrSummary): Promise<void> {
  return writeClipboardText(pr.webUrl);
}
