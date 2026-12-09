/**
 * Diffs of Markdown files open on the rendered document with its changed blocks marked; the
 * diff toolbar's toggle switches to the text diff, remembered per file type.
 */
import { useMemo, useSyncExternalStore } from "react";
import clsx from "clsx";
import { EditorView } from "@codemirror/view";
import { tx } from "@/platform/i18n";
import { IconButton } from "@/ui";
import type { DiffData, DiffSide } from "@/features/vcs/diffInput";
import type { DiffViewerContribution, DiffViewerHost } from "@/features/vcs/diffViewerProviders";
import { diffMarkdownBlocks, sanitizeDiffBlocks } from "./renderedDiff";
import previewStyles from "./Markdown.module.css";
import styles from "./RenderedMarkdownDiff.module.css";

const MARKDOWN = /\.(md|markdown|mdx)$/i;
const storageKey = (type: string) => `openidea.diff.renderedMarkdown.${type}`;

function readShown(type: string): boolean {
  try {
    return localStorage.getItem(storageKey(type)) !== "text";
  } catch {
    return true;
  }
}

function saveShown(type: string, shown: boolean) {
  try {
    localStorage.setItem(storageKey(type), shown ? "rendered" : "text");
  } catch {
    // The choice lasts for this diff only.
  }
}

const scratch = (side: DiffSide) => side.type === "text" && !!side.editable;

/** The rendered view of a Markdown file's diff; null for other files and blank diffs. */
export function renderedMarkdownDiff(data: DiffData): DiffViewerContribution | null {
  const type = data.path.match(MARKDOWN)?.[1]?.toLowerCase();
  if (!type || scratch(data.left) || scratch(data.right)) return null;
  const fileType = type === "markdown" ? "md" : type;
  let shown = readShown(fileType);
  let version = 0;
  const shownListeners = new Set<() => void>();
  const textListeners = new Set<() => void>();
  const subscribe = (set: Set<() => void>) => (listener: () => void) => {
    set.add(listener);
    return () => void set.delete(listener);
  };
  const textChanged = () => {
    version++;
    textListeners.forEach((l) => l());
  };
  const toggle = () => {
    shown = !shown;
    saveShown(fileType, shown);
    shownListeners.forEach((l) => l());
  };
  const subscribeText = subscribe(textListeners);
  const subscribeShown = subscribe(shownListeners);
  const useShown = () => useSyncExternalStore(subscribeShown, () => shown);
  return {
    bodyShown: { get: () => shown, subscribe: subscribeShown },
    extensions: () => EditorView.updateListener.of((u) => u.docChanged && textChanged()),
    attach: textChanged,
    Toolbar: () => (
      <IconButton
        icon="markdown-read"
        title={tx("Show Rendered Markdown")}
        size="small"
        pressed={useShown()}
        onClick={toggle}
      />
    ),
    Body: ({ host, highlight }) => {
      const at = useSyncExternalStore(subscribeText, () => version);
      return host ? <RenderedDiffBody host={host} version={at} plain={highlight === "none"} /> : null;
    },
  };
}

/** `plain`: "Do not highlight" — the changed blocks show without their colours and stripes. */
function RenderedDiffBody({ host, version, plain }: { host: DiffViewerHost; version: number; plain: boolean }) {
  const html = useMemo(() => {
    const blocks = diffMarkdownBlocks(host.doc("left").toString(), host.doc("right").toString());
    const clean = sanitizeDiffBlocks(blocks);
    return blocks
      .map(({ change }, i) => {
        if (change === "same") return `<div>${clean[i]}</div>`;
        const label = change === "added" ? tx("Added") : tx("Removed");
        return `<div class="${styles[change]}" data-change="${change}" role="group" aria-label="${label}">${clean[i]}</div>`;
      })
      .join("");
    // `version`: the sides' texts changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host, version]);
  return (
    <div
      className={clsx(previewStyles.preview, plain && styles.plain)}
      role="document"
      tabIndex={0}
      aria-label={tx("Rendered Markdown diff")}
      // Links would navigate the IDE's own page.
      onClick={(e) => {
        if ((e.target as Element).closest("a")) e.preventDefault();
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
