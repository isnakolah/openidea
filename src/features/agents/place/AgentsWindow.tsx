/**
 * The Agents window: everyone who works in one list, and under it the conversation with the one
 * picked. Picking is looking: it changes the conversation and what the one tab shows, nothing else.
 * A source with one conversation for all it has (`AgentWhole`) takes the window for it: the list then
 * opens from the header.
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
  type RefObject,
} from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { Button, EmptyState, Icon, Popup, SearchField, SegmentedControl, Spinner, Tabs, type TreeHandle } from "@/ui";
import { PaneShownProvider } from "@/ui/paneShown";
import {
  agentRecipients,
  agentSourceOf,
  conversationRow,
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
  type AgentWhole,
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
import { closeTab, withShown } from "./openTabs";
import { externalNow } from "./ownSource";
import { closeAgentSearch, matchingRows, openAgentSearch, useAgentsWindow } from "./windowState";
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

/** Every conversation, over the window: opened from its folded list or its header. */
function ListPopup({
  open,
  anchor,
  rows,
  picked,
  whole = false,
  onClose,
  onOpen,
}: {
  open: boolean;
  anchor: RefObject<HTMLButtonElement | null>;
  rows: readonly AgentRow[];
  picked: string | null;
  /** The header's own buttons are the source's: these are here. */
  whole?: boolean;
  onClose: () => void;
  onOpen: (key: string) => void;
}) {
  const tx = useTx();
  const finished = useAgentPlace((s) => s.finished);
  return (
    <Popup
      open={open}
      onClose={onClose}
      anchor={anchor}
      placement="bottom-start"
      matchWidth={!whole}
      aria-label={tx("Conversations")}
      className={clsx(styles.popup, whole && styles.wide)}
    >
      <AgentList
        rows={shownRows(rows, finished, picked)}
        picked={picked}
        autoFocus
        // Here a row is a page to go to: moving over it opens nothing.
        clickOpens={whole}
        onPick={whole ? undefined : pickAgent}
        onOpen={(key) => {
          onClose();
          onOpen(key);
        }}
      />
      <FinishedLine rows={rows} />
      {whole && (
        <div className={styles.popupTools}>
          <Button
            size="small"
            variant="ghost"
            icon="plus"
            onClick={() => {
              onClose();
              writeToAgent();
            }}
          >
            New…
          </Button>
          <Button
            size="small"
            variant="ghost"
            icon="search"
            onClick={() => {
              onClose();
              openAgentSearch();
            }}
          >
            Find a conversation
          </Button>
        </div>
      )}
    </Popup>
  );
}

/** The header of a source with one conversation; the others are a click away. */
function WholeTitle({
  whole,
  rows,
  picked,
  onOpen,
}: {
  whole: AgentWhole;
  rows: readonly AgentRow[];
  picked: string | null;
  onOpen: (key: string) => void;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={clsx(styles.windowTitle, styles.wholeTitle)}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <whole.Title />
        <Icon name="chevron-down" size={12} className={styles.chevron} />
      </button>
      <ListPopup
        whole
        open={open}
        anchor={anchor}
        rows={rows}
        picked={picked}
        onClose={() => setOpen(false)}
        onOpen={onOpen}
      />
    </>
  );
}

/** A row that asks for the person, whatever else is picked. */
function AskingRow({ row }: { row: AgentRow }) {
  return (
    <button type="button" className={clsx(styles.foldedRow, styles.asks)} onClick={() => pickAgent(row.key)}>
      <AgentRowBody row={row} />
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
        <AskingRow key={r.key} row={r} />
      ))}
      <ListPopup
        open={open}
        anchor={anchor}
        rows={rows}
        picked={picked}
        onClose={() => setOpen(false)}
        onOpen={onOpen}
      />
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
  titled,
}: {
  rowKey: string;
  row: AgentRow | undefined;
  shown: boolean;
  side: AgentSide | null;
  /** False: the window's header says whose it is and has its tools. */
  titled: boolean;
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
        {(titled || side) && (
          <div className={styles.title}>
            {side ? (
              <SideSwitch key={side.id} side={side} shown={over} />
            ) : (
              <h3 className={styles.name} title={title}>
                {title}
              </h3>
            )}
            <span className={styles.tools}>
              {SidePage ? SideTools && <SideTools /> : titled && Tools && <Tools row={rowKey} />}
            </span>
          </div>
        )}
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

/** The conversations open as tabs, and closing one; the shown one is added when it is new. */
function useOpenTabs(shown: string | null, rows: readonly AgentRow[]): [string[], (key: string) => void] {
  const [tabs, setTabs] = useState<readonly string[]>([]);
  const next = withShown(tabs, shown, (key) => rows.some((r) => r.key === key));
  if (next.length !== tabs.length || next.some((key, i) => key !== tabs[i])) setTabs(next);
  const close = (key: string) => {
    const closed = closeTab(next, key, shown);
    setTabs(closed.tabs);
    if (closed.next !== null) pickAgent(closed.next);
  };
  return [next, close];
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
  const whole = searching ? undefined : agentSourceOf(current)?.whole;
  // The list answers at once; a long conversation follows when it is ready.
  const shown = conversationRow(useDeferredValue(picked));
  const kept = useKept(shown, rows);
  const [tabs, closeConversation] = useOpenTabs(writing ? null : conversationRow(picked), rows);
  const typed = query.trim() !== "";
  const listed = useMemo(
    () => (typed ? matchingRows(rows, query, items) : shownRows(rows, finished, picked)),
    [typed, rows, query, items, finished, picked],
  );

  const wantsFocus = useRef(false);
  useEffect(() => {
    if (!wantsFocus.current || shown !== conversationRow(picked)) return;
    wantsFocus.current = false;
    focusConversation(ref.current);
  });
  // The box of a new message is gone with its keyboard: the conversation behind it goes on.
  const wasWriting = useRef(writing);
  useEffect(() => {
    if (wasWriting.current && !writing && document.activeElement === document.body) focusConversation(ref.current);
    wasWriting.current = writing;
  }, [writing, ref]);
  const open = (key: string) => {
    if (isExternalRow(key)) {
      const row = externalNow().find((r) => r.id === key);
      if (row) void activateExternalSession(row, useProject.getState().project?.root);
      return;
    }
    if (key !== picked || writing) pickAgent(key);
    if (shown === conversationRow(key) && !writing) focusConversation(ref.current);
    else wantsFocus.current = true;
  };

  const title = whole ? (
    <WholeTitle whole={whole} rows={rows} picked={current} onOpen={open} />
  ) : (
    <Title folded={folded} onFold={fold} />
  );
  // The source's own are in its conversation.
  const asking = whole ? rows.filter((r) => r.group === "needs" && agentSourceOf(r.key)?.whole !== whole) : [];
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
      {whole ? (
        asking.length > 0 && (
          <div className={styles.folded}>
            {asking.map((r) => (
              <AskingRow key={r.key} row={r} />
            ))}
          </div>
        )
      ) : folded ? (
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
      {!whole && !writing && tabs.length > 1 && (
        <Tabs
          variant="compact"
          className={styles.tabs}
          aria-label={tx("Open conversations")}
          items={tabs.map((key) => ({
            id: key,
            label: rows.find((r) => r.key === key)?.title ?? agentSourceOf(key)?.tabTitle(key) ?? key,
            verbatim: true,
            closable: true,
          }))}
          activeId={conversationRow(picked)}
          onSelect={open}
          onClose={closeConversation}
        />
      )}
      <div className={clsx(styles.lower, (whole ? asking.length > 0 : rows.length > 0) && styles.divided)}>
        {writing && <NewMessage />}
        {kept.map((key) => (
          <Conversation
            key={key}
            rowKey={key}
            row={rows.find((r) => r.key === key)}
            shown={!writing && key === shown}
            side={key === shown ? side : null}
            titled={!whole}
          />
        ))}
        {!writing && picked === null && <NothingPicked rows={rows} />}
      </div>
    </div>
  );
}
