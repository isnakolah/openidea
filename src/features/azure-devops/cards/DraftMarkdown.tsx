/** A draft section's Markdown, rendered by the editor's renderer (tables included); links open in the browser. */
import clsx from "clsx";
import { useMarkupHtml } from "@/editor/lsp/markdown";
import { openExternalUrl } from "@/platform/openUrl";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { linkIssueKeys } from "./prDraftModel";
import styles from "./Cards.module.css";

export function DraftMarkdown({ text, className }: { text: string; className?: string }) {
  const base = useProjectWorkflow((s) => s.workflow?.jira?.baseUrl ?? null);
  const html = useMarkupHtml({ kind: "markdown", value: linkIssueKeys(text, base) });
  return (
    <div
      className={clsx(styles.markdown, className)}
      onClick={(e) => {
        const a = (e.target as HTMLElement).closest("a");
        if (!a) return;
        e.preventDefault();
        const href = a.getAttribute("href") ?? "";
        if (/^https?:/i.test(href)) void openExternalUrl(href);
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
