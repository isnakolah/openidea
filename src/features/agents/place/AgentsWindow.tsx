/**
 * The Agents window: everyone who works in one list, and under it the conversation with the one
 * picked. Picking is looking: it changes the conversation and what the one tab shows, nothing else.
 */
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { Button, EmptyState, Icon, Popup, SearchField, SegmentedControl, Spinner, type TreeHandle } from "@/ui";
import { PaneShownProvider } from "@/ui/paneShown";
import {
  agentRecipients,
  agentSourceOf,
  foldAgents,
  maybeEditorService,
  pickAgent,
  showAgentSide,
  useAgentPlace,
  useAgentRows,
  usePickedAgent,
  writeToAgent,
  type AgentRow,
  type AgentSide,
  type EditorInput,
} from "@/workbench/contributions";
import { ToolWindowHeader, useInToolWindow, useOwnToolWindowHeader } from "@/workbench/toolwindows/ToolWindows";
import { useAutomationsSync } from "../automationsModel";
import { activateExternalSession, useExternalRows } from "../sessions/externalSessions";
import { useWorkStatusSync } from "../sessions/sessionsState";
import { showImportSessions, useAgents } from "../store";
import { useWorkItems } from "../workItemState";
import { AgentList, FinishedLine, shownRows } from "./AgentList";
import { AgentRowBody } from "./AgentRowBody";
import { isExternalRow } from "./keys";
import { NewMessage } from "./NewMessage";
import { externalNow } from "./ownSource";
import { closeAgentSearch, matchingRows, useAgentsWindow } from "./windowState";
import styles from "./AgentsWindow.module.css";

/** Below this the list folds by itself: a conversation needs the room more. */
const SHORT = 560;
/** Conversations kept as they are, so that going back to one is immediate. */
const KEPT = 3;

const CONVERSATION = "conversation";

function useActiveInput(): EditorInput | null {
  return useSyncExternalStore(
    useCallback((changed) => maybeEditorService()?.onActiveInputChange?.(changed) ?? (() => {}), []),
    () => maybeEditorService()?.activeInput?.() ?? null,
  );
}

/** Whether the window is too short for a list and a conversation; false until it is measured. */
function useShort() {
  const ref = useRef<HTMLDivElement>(null);
  const [short, setShort] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const seen = new ResizeObserver(([entry]) => {
      const height = entry?.contentRect.height ?? 0;
      // A hidden window measures nothing.
      if (height > 0) setShort(height < SHORT);
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return { ref, short };
}

/** The keyboard goes to the message box of the conversation, or to what it asks. */
function focusConversation(root: HTMLElement | null) {
  const pane = root?.querySelector<HTMLElement>("[data-agents-conversation]:not([aria-hidden])");
  const target =
    pane?.querySelector<HTMLElement>("[data-autofocus]") ??
    pane?.querySelector<HTMLElement>('.cm-content[contenteditable="true"], textarea:not(:disabled)') ??
    pane?.querySelector<HTMLElement>("button:not(:disabled)");
  target?.focus();
}

function Title({ folded, onFold }: { folded: boolean; onFold: (folded: boolean) => void }) {
  const tx = useTx();
  return (
    <button
      type="button"
      className={styles.windowTitle}
      aria-expanded={!folded}
      title={folded ? tx("Show the whole list") : tx("Fold the list to one row")}
      onClick={() => onFold(!folded)}
    >
      <span>{tx("Agents")}</span>
      <Icon name={folded ? "chevron-right" : "chevron-down"} size={12} />
    </button>
  );
}

/** Folded: the picked row, which opens the whole list over the conversation, and what needs you. */
function FoldedList({
  rows,
  picked,
  onOpen,
}: {
  rows: readonly AgentRow[];
  picked: string | null;
  onOpen: (key: string) => void;
}) {
  const tx = useTx();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const finished = useAgentPlace((s) => s.finished);
  const at = rows.findIndex((r) => r.key === picked);
  const row = rows[at];
  const needs = rows.filter((r) => r.group === "needs" && r.key !== picked);
  return (
    <div className={styles.folded}>
      <button
        ref={anchor}
        type="button"
        className={clsx(styles.foldedRow, row && styles.current)}
        aria-current={row ? "true" : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={tx("Choose another conversation")}
        onClick={() => setOpen((o) => !o)}
      >
        {row ? (
          <AgentRowBody
            row={row}
            end={
              <span className={styles.position}>
                {tx`${at + 1} of ${rows.length}`}
                <Icon name="chevron-down" size={12} />
              </span>
            }
          />
        ) : (
          <span className={styles.none}>
            <span>{tx("Choose a conversation")}</span>
            <span className={styles.position}>
              {rows.length}
              <Icon name="chevron-down" size={12} />
            </span>
          </span>
        )}
      </button>
      {needs.map((r) => (
        <button
          key={r.key}
          type="button"
          className={clsx(styles.foldedRow, styles.asks)}
          onClick={() => pickAgent(r.key)}
        >
          <AgentRowBody row={r} />
        </button>
      ))}
      <Popup
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="bottom-start"
        matchWidth
        aria-label={tx("Conversations")}
        className={styles.popup}
      >
        <AgentList
          rows={shownRows(rows, finished, picked)}
          picked={picked}
          autoFocus
          onPick={(key) => pickAgent(key)}
          onOpen={(key) => {
            setOpen(false);
            onOpen(key);
          }}
        />
        <FinishedLine rows={rows} />
      </Popup>
    </div>
  );
}

const useNoCount = () => 0;

/** Which of the two is under the list: the conversation, or what belongs to the page in the tab. */
function SideSwitch({ side, shown }: { side: AgentSide; shown: boolean }) {
  const tx = useTx();
  const useCount = side.useCount ?? useNoCount;
  const count = useCount();
  return (
    <SegmentedControl
      aria-label="What the lower part shows"
      value={shown ? side.id : CONVERSATION}
      options={[
        { value: CONVERSATION, label: "Lead" },
        { value: side.id, label: count ? `${tx(side.title)} ${count}` : side.title },
      ]}
      onChange={(value) => showAgentSide(value === CONVERSATION ? null : side.id)}
    />
  );
}

/** One row's conversation, or the side page that is over it. */
function Conversation({
  rowKey,
  row,
  shown,
  side,
}: {
  rowKey: string;
  row: AgentRow | undefined;
  shown: boolean;
  side: AgentSide | null;
}) {
  const tx = useTx();
  const over = useAgentPlace((s) => side !== null && s.side === side.id);
  const source = agentSourceOf(rowKey);
  if (!source) return null;
  const title = row?.title ?? source.tabTitle(rowKey);
  const { Conversation: Page, Tools } = source;
  const SidePage = over && side ? side.component : null;
  const SideTools = over && side ? side.Tools : undefined;
  return (
    <PaneShownProvider value={shown}>
      <section
        className={clsx(styles.conversation, !shown && styles.behind)}
        aria-label={title}
        aria-hidden={shown ? undefined : true}
        inert={!shown}
        data-agents-conversation={rowKey}
      >
        <div className={styles.title}>
          {side ? (
            <SideSwitch key={side.id} side={side} shown={over} />
          ) : (
            <h3 className={styles.name} title={title}>
              {title}
            </h3>
          )}
          <span className={styles.tools}>
            {SidePage ? SideTools && <SideTools /> : Tools && <Tools row={rowKey} />}
          </span>
        </div>
        <PaneShownProvider value={!SidePage}>
          <div className={clsx(styles.body, SidePage && styles.behind)} inert={!!SidePage}>
            <Page row={rowKey} />
          </div>
        </PaneShownProvider>
        {SidePage && (
          <div className={styles.body} role="region" aria-label={side ? tx(side.title) : undefined}>
            <SidePage />
          </div>
        )}
      </section>
    </PaneShownProvider>
  );
}

/** Nothing is picked: what there is to do, without taking the keyboard. */
function NothingPicked({ rows }: { rows: readonly AgentRow[] }) {
  const loaded = useAgents((s) => s.loaded);
  const error = useAgents((s) => s.error);
  if (error) return <EmptyState title="Cannot load agent tasks">{error}</EmptyState>;
  if (!loaded)
    return (
      <EmptyState>
        <Spinner size={16} />
      </EmptyState>
    );
  return (
    <EmptyState
      title={rows.length ? "Pick a conversation above, or start one" : "Nobody works here yet"}
      actions={
        <>
          {agentRecipients().length > 0 && (
            <Button size="small" onClick={() => writeToAgent()}>
              New…
            </Button>
          )}
          <Button size="small" variant="ghost" onClick={showImportSessions}>
            Import Sessions…
          </Button>
        </>
      }
    />
  );
}

/** The conversations that stay mounted: the last ones shown, for as long as they are listed. */
function useKept(shown: string | null, rows: readonly AgentRow[]): string[] {
  const [recent, setRecent] = useState<readonly string[]>([]);
  if (shown !== null && recent[0] !== shown)
    setRecent([shown, ...recent.filter((key) => key !== shown)].slice(0, KEPT));
  // In an order of their own: a pane that moved in the document would lose its scroll position.
  return useMemo(
    () => recent.filter((key) => key === shown || rows.some((r) => r.key === key)).sort(),
    [recent, shown, rows],
  );
}

export function AgentsWindow() {
  useAutomationsSync();
  useWorkStatusSync();
  useExternalRows("");
  const tx = useTx();
  const framed = useInToolWindow();
  useOwnToolWindowHeader(true);
  const { ref, short } = useShort();
  const rows = useAgentRows();
  const items = useWorkItems();
  const picked = usePickedAgent();
  const writing = useAgentPlace((s) => s.writing !== null);
  const remembered = useAgentPlace((s) => s.folded);
  const finished = useAgentPlace((s) => s.finished);
  const sides = useAgentPlace((s) => s.sides);
  const active = useActiveInput();
  const side = active ? (sides.find((s) => s.covers(active)) ?? null) : null;
  const { searching, query } = useAgentsWindow();
  const list = useRef<TreeHandle>(null);

  // A window that got short folds the list without changing what was chosen for a tall one.
  const [openedShort, setOpenedShort] = useState(false);
  if (openedShort && !short) setOpenedShort(false);
  const folded = !searching && (short ? !openedShort : remembered);
  const fold = (next: boolean) => {
    if (searching) closeAgentSearch();
    if (short) setOpenedShort(!next);
    else foldAgents(next);
  };

  const current = writing ? null : picked;
  // The list answers at once; a long conversation follows when it is ready.
  const shown = useDeferredValue(picked);
  const kept = useKept(shown, rows);
  const typed = query.trim() !== "";
  const listed = useMemo(
    () => (typed ? matchingRows(rows, query, items) : shownRows(rows, finished, picked)),
    [typed, rows, query, items, finished, picked],
  );

  const wantsFocus = useRef(false);
  useEffect(() => {
    if (!wantsFocus.current || shown !== picked) return;
    wantsFocus.current = false;
    focusConversation(ref.current);
  });
  // The box of a new message is gone with its keyboard: the conversation behind it goes on.
  const wasWriting = useRef(writing);
  useEffect(() => {
    if (wasWriting.current && !writing && document.activeElement === document.body) focusConversation(ref.current);
    wasWriting.current = writing;
  }, [writing]);
  const open = (key: string) => {
    if (isExternalRow(key)) {
      const row = externalNow().find((r) => r.id === key);
      if (row) void activateExternalSession(row, useProject.getState().project?.root);
      return;
    }
    if (key !== picked || writing) pickAgent(key);
    if (shown === key && !writing) focusConversation(ref.current);
    else wantsFocus.current = true;
  };

  const title = <Title folded={folded} onFold={fold} />;
  return (
    <div ref={ref} className={styles.window} data-agents-window="">
      {framed ? <ToolWindowHeader title={false}>{title}</ToolWindowHeader> : title}
      {searching && (
        <SearchField
          className={styles.search}
          value={query}
          onChange={(value) => useAgentsWindow.setState({ query: value })}
          placeholder={tx("Find a conversation")}
          aria-label={tx("Find a conversation")}
          autoFocus
          onKeyDown={(e) => {
            const step = { ArrowDown: 1, ArrowUp: -1 }[e.key] as 1 | -1 | undefined;
            if (e.key === "Escape") closeAgentSearch();
            else if (step) list.current?.moveSelection(step);
            else if (e.key === "Enter") {
              const key = listed.some((r) => r.key === current) ? current : listed[0]?.key;
              if (!key) return;
              closeAgentSearch();
              open(key);
            } else return;
            e.preventDefault();
            e.stopPropagation();
          }}
        />
      )}
      {folded ? (
        rows.length > 0 && <FoldedList rows={rows} picked={current} onOpen={open} />
      ) : (
        <div className={styles.listArea}>
          {listed.length > 0 ? (
            <AgentList rows={listed} picked={current} handleRef={list} onPick={(key) => pickAgent(key)} onOpen={open} />
          ) : (
            typed && (
              <p className={styles.noMatch} role="status">
                {tx("No matching sessions")}
              </p>
            )
          )}
          {!typed && <FinishedLine rows={rows} />}
        </div>
      )}
      <div className={clsx(styles.lower, rows.length > 0 && styles.divided)}>
        {writing && <NewMessage />}
        {kept.map((key) => (
          <Conversation
            key={key}
            rowKey={key}
            row={rows.find((r) => r.key === key)}
            shown={!writing && key === shown}
            side={key === shown ? side : null}
          />
        ))}
        {!writing && picked === null && <NothingPicked rows={rows} />}
      </div>
    </div>
  );
}
