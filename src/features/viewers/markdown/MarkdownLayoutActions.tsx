import clsx from "clsx";
import { useRef } from "react";
import { tx } from "@/platform/i18n";
import { readingAppliesTo, useReadingSettings } from "@/platform/readingSettings";
import { Icon, showContextMenu, tooltipAttrs, useContextMenuStore } from "@/ui";
import { RenderedDocumentToolbar } from "@/workbench/contributions";
import { isMdxPath } from "../fileKinds";
import { DRAFT_SCHEME, useMarkdownMode, type MarkdownLayoutMode } from "./modes";
import { ReadingActions } from "./ReadingPopover";
import styles from "./Markdown.module.css";

/**
 * Source / Split / Live / Read: the Editor Only / Editor and Preview / Live Preview / Preview Only
 * actions as one button showing the current view; its menu rows are the actions, with their names
 * and shortcuts.
 */
const VIEWS: readonly {
  mode: MarkdownLayoutMode;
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
    mode: "live",
    action: "markdown.livePreview",
    icon: "live-preview",
    title: "Live Preview",
  },
  {
    mode: "preview",
    action: "markdown.previewOnly",
    icon: "markdown-read",
    title: "Preview Only",
  },
];

export function MarkdownLayoutActions({ path, tabId }: { path: string; tabId: string }) {
  const isMdx = !path.startsWith(DRAFT_SCHEME) && isMdxPath(path);
  const mode = useMarkdownMode(tabId, path);
  const views = isMdx ? VIEWS.filter((v) => v.mode !== "live") : VIEWS;
  const reading = readingAppliesTo(useReadingSettings(), path) && mode === "preview";
  const button = useRef<HTMLButtonElement>(null);
  const open = useContextMenuStore((s) => !!s.menu && s.menu.owner === button.current && !!button.current);
  const current = views.find((v) => v.mode === mode) ?? VIEWS[0]!;
  const label = `${tx("Markdown view")} · ${tx(current.title)}`;
  return (
    <>
      <div className={styles.layoutActions} role="toolbar" aria-label={tx("Markdown editor layout")}>
        <button
          ref={button}
          type="button"
          className={clsx(styles.viewMenu, open && styles.viewMenuOpen)}
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          {...tooltipAttrs(label, undefined, true)}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            showContextMenu(
              { x: r.left, y: r.bottom + 4 },
              views.map((v) => ({
                kind: "action",
                action: v.action,
                arg: tabId,
                icon: v.icon,
                checked: v.mode === mode,
              })),
              { owner: e.currentTarget },
            );
          }}
        >
          <Icon name={current.icon} size={16} />
          <Icon name="chevron-down" size={10} className={styles.viewMenuChevron} />
        </button>
        {reading && <ReadingActions tabId={tabId} />}
      </div>
      {mode !== "editor" && <RenderedDocumentToolbar path={path} tabId={tabId} />}
    </>
  );
}
