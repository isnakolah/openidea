/** Around what the one agents' tab shows: the views of what is picked, and what can be done with it. */
import { createElement, useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { useT, useTx } from "@/platform/i18n";
import { Button, SegmentedControl, isPopupOpen, tooltipAttrs } from "@/ui";
import {
  agentSourceOf,
  agentViewOf,
  maybeEditorService,
  pickAgent,
  showAgentView,
  useAgentPlace,
  useAgentRevision,
  usePickedAgent,
  type EditorInput,
} from "@/workbench/contributions";
import { AgentsBarProvider } from "@/workbench/AgentsBar";
import { homeView, ownTitle } from "./place";
import styles from "./AgentsFrame.module.css";

/** Where Escape means something else: writing, code, and what is open over the page. */
const KEEPS_ESCAPE =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .cm-editor, [role="dialog"], [role="menu"], [data-popup]';

export function AgentsFrame({ input, children }: { input: EditorInput; children: ReactNode }) {
  const tx = useTx();
  const t = useT();
  const picked = usePickedAgent();
  useAgentRevision();
  // The tab can come to a page by itself (Back, a link, the last session): the list follows it.
  const about = useAgentPlace((s) => s.sources.map((o) => o.rowOf(input)).find((k) => k !== null) ?? null);
  useEffect(() => {
    if (about !== null && about !== picked) pickAgent(about, { quiet: true });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- a pick that opens another page is followed by it
  }, [about, input.key]);
  const source = agentSourceOf(picked);
  const view = picked === null ? undefined : agentViewOf(picked, input);
  useEffect(() => {
    if (picked !== null && view)
      useAgentPlace.setState((s) => (s.views[picked] === view.id ? s : { views: { ...s.views, [picked]: view.id } }));
  }, [picked, view]);
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const views = picked === null ? [] : (source?.views(picked) ?? []);
  const Tools = source?.ViewTools;
  // Read with every pick and view, which is all it is made of.
  useAgentPlace((s) => s.views);
  const home = homeView();
  const back = home && (picked !== home.row || !view) ? home : null;
  const goBack = () => {
    if (back) pickAgent(back.row, { view: back.view.id });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape" || e.defaultPrevented || !back || isPopupOpen()) return;
    if (e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
    // A popup of the page is drawn elsewhere in the document, and its keys still come by here.
    if (!(e.target instanceof Element) || !e.currentTarget.contains(e.target) || e.target.closest(KEEPS_ESCAPE)) return;
    e.preventDefault();
    e.stopPropagation();
    goBack();
    // The page that had the keyboard goes behind: it is with the one that comes, not nowhere.
    requestAnimationFrame(() => {
      const at = document.activeElement;
      if (!at || at === document.body || at.checkVisibility?.() === false) maybeEditorService()?.focus?.();
    });
  };
  // The page decides, not what is picked: every page of a source has the same row over it.
  const Bar = useAgentPlace((s) => s.sources.find((o) => o.takes(input) && o.barOf?.(input)))?.barOf?.(input);
  const ownViews = useAgentPlace((s) => s.sources.some((o) => o.takes(input) && o.drawsViews?.(input)));
  return (
    <div className={styles.frame} data-agents-tab={picked ?? ""} onKeyDown={onKeyDown}>
      {Bar && !ownViews && createElement(Bar, { input, slot: setBar })}
      {!Bar && !ownViews && (
        <div className={styles.bar} role="toolbar" aria-label={tx("Views")}>
          {back && (
            <Button
              size="small"
              variant="secondary"
              icon="chevron-left"
              className={styles.back}
              onClick={goBack}
              {...tooltipAttrs(
                back.view.title === t("factory.board") ? tx("Back to the Board") : tx`Back to ${back.view.title}`,
                "Esc",
                true,
              )}
            >
              {back.view.title}
            </Button>
          )}
          {views.length > 0 && (view || picked !== home?.row) && (
            <SegmentedControl
              aria-label={tx("What to look at")}
              value={view?.id ?? ""}
              options={views.map((v) => ({ value: v.id, label: v.title }))}
              onChange={(id) => showAgentView(picked!, id)}
            />
          )}
          {!view && <span className={styles.page}>{ownTitle(input)}</span>}
          <div ref={setBar} className={styles.own} />
          {picked !== null && Tools && view && <Tools row={picked} input={input} />}
        </div>
      )}
      <div className={styles.view}>
        <AgentsBarProvider value={bar}>{children}</AgentsBarProvider>
      </div>
    </div>
  );
}
