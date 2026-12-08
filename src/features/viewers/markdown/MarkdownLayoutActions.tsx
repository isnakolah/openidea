import { tx } from "@/platform/i18n";
import { readingAppliesTo, useReadingSettings } from "@/platform/readingSettings";
import { IconButton } from "@/ui";
import { RenderedDocumentToolbar } from "@/workbench/contributions";
import type { LayoutMode } from "../layoutModes";
import { modeOf, useMarkdownModes } from "./modes";
import { ReadingActions } from "./ReadingPopover";
import styles from "./Markdown.module.css";

/**
 * Source / Split / Read: the Editor Only / Editor and Preview / Preview Only actions as one switch.
 * The buttons keep the actions' names, so the same action reads the same everywhere.
 */
const VIEWS: readonly {
  mode: LayoutMode;
  action: string;
  icon: string;
  title: string;
}[] = [
  {
    mode: "editor",
    action: "markdown.editorOnly",
    icon: "markdown-source",
    title: "Editor Only",
  },
  {
    mode: "split",
    action: "markdown.editorAndPreview",
    icon: "markdown-split",
    title: "Editor and Preview",
  },
  {
    mode: "preview",
    action: "markdown.previewOnly",
    icon: "markdown-read",
    title: "Preview Only",
  },
];

export function MarkdownLayoutActions({ path, tabId }: { path: string; tabId: string }) {
  const mode = useMarkdownModes((s) => modeOf(s, tabId));
  const reading = readingAppliesTo(useReadingSettings(), path) && mode === "preview";
  return (
    <>
      <div className={styles.layoutActions} role="toolbar" aria-label={tx("Markdown editor layout")}>
        <div className={styles.viewSwitch} role="group" aria-label={tx("Markdown view")}>
          {VIEWS.map((v) => (
            <IconButton
              key={v.mode}
              icon={v.icon}
              iconSize={16}
              size="small"
              title={v.title}
              action={v.action}
              actionArg={tabId}
              pressed={mode === v.mode}
            />
          ))}
        </div>
        {reading && <ReadingActions tabId={tabId} />}
      </div>
      {mode !== "editor" && <RenderedDocumentToolbar path={path} tabId={tabId} />}
    </>
  );
}
