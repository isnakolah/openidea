/**
 * Markdown opened as a document (an agent reply's "Open as document"): a read-only Read view
 * tab with the reading settings, Contents and code-symbol links, but no source editor.
 */
import { Suspense, useMemo, useRef } from "react";
import { Text } from "@codemirror/state";
import { tx } from "@/platform/i18n";
import { FloatingToolbar, Spinner } from "@/ui";
import { RenderedDocumentToolbar, usePaneShown, type EditorInput } from "@/workbench/contributions";
import { MarkdownPreview } from "./MarkdownEditor";
import { ReadingActions } from "./ReadingPopover";
import { useMarkdownReadingContext } from "./readingView";
import type { MarkdownDocumentData } from "./markdownDocumentInput";
import styles from "./Reading.module.css";

export function MarkdownDocument({ input }: { input: EditorInput }) {
  const data = input.data as MarkdownDocumentData;
  const source = useMemo(() => Text.of(data.text.split("\n")), [data.text]);
  const shown = usePaneShown();
  useMarkdownReadingContext(shown, data.path);
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} className={styles.document}>
      <Suspense fallback={<Spinner label={tx("Loading")} />}>
        <MarkdownPreview
          path={input.key}
          filePath={data.path}
          tabId={input.key}
          sync={false}
          overrideSource={source}
          reading
        />
      </Suspense>
      <FloatingToolbar targetRef={ref} hideOnTyping={false}>
        <div className={styles.documentActions} role="toolbar" aria-label={tx("Reading view")}>
          <ReadingActions tabId={input.key} />
          {/* The preview mounts the rendered-document layers (comments); their toolbar buttons go here. */}
          <RenderedDocumentToolbar path={data.path} tabId={input.key} />
        </div>
      </FloatingToolbar>
    </div>
  );
}
