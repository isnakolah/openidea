/** Opening a pull request from the list: its tab in the editor, or its page in the browser. */
import type { AdoPrSummary } from "@/platform/ipc";
import { writeClipboardText } from "@/platform/clipboard";
import { openExternalUrl } from "@/platform/openUrl";
import { openPrTab } from "./pr/open";

export function openPullRequest(pr: AdoPrSummary): Promise<void> {
  return openPrTab(pr.id);
}

export function openPullRequestInBrowser(pr: AdoPrSummary): Promise<void> {
  return openExternalUrl(pr.webUrl);
}

export function copyPullRequestUrl(pr: AdoPrSummary): Promise<void> {
  return writeClipboardText(pr.webUrl);
}
