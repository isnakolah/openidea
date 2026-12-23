/**
 * The one list of who works: in the Agents window, behind its folded row and under the title
 * bar's control. Moving through it picks, which is only looking: the keyboard stays in the list
 * until Enter goes to the conversation.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import clsx from "clsx";
import { T, Tree, showContextMenu, type TreeHandle } from "@/ui";
import { useTx } from "@/platform/i18n";
import type { AgentTask } from "@/bindings";
import { agentSourceOf, useAgentPlace, type AgentRow } from "@/workbench/contributions";
import { comparisonRowKey } from "../compareModel";
import { useAgents } from "../store";
import { taskMenu } from "../taskActions";
import { notifyTaskListSelectionChanged, setFocusedTaskList } from "../taskListFocus";
import { AgentRowBody } from "./AgentRowBody";
import { batchOfRow, sessionOfRow } from "./keys";
import styles from "./AgentList.module.css";

/** A row and the pixel between two of them. */
export const ROW_PITCH = 29;
const ROW_COUNT_VAR = "--agent-rows";

/** What a shortcut acts on (Delete, Archive): the selected sessions and comparisons. */
const sessionKeys = (selected: ReadonlySet<string>) =>
  [...selected].flatMap((key) => {
    const batch = batchOfRow(key);
    const id = batch === null ? sessionOfRow(key) : comparisonRowKey("agents", batch);
    return id === null ? [] : [id];
  });

const keyOf = (row: AgentRow) => row.key;
const titleOf = (row: AgentRow) => row.title;
const NOTHING: ReadonlySet<string> = new Set();

/**
 * The rows listed under another one. A row that needs you is not among them: it stands on its own,
 * on top, while the one it belongs to goes on below.
 */
function nestedRows(rows: readonly AgentRow[]): Map<string, AgentRow[]> {
  const groups = new Map(rows.map((r) => [r.key, r.group]));
  const under = new Map<string, AgentRow[]>();
  for (const row of rows)
    if (row.parent !== undefined && groups.get(row.parent) === row.group)
      under.set(row.parent, [...(under.get(row.parent) ?? []), row]);
  return under;
}

export interface AgentListProps {
  rows: readonly AgentRow[];
  picked: string | null;
  /** Without it, moving through the list only marks a row. */
  onPick?: (key: string) => void;
  /** Enter or a double-click. */
  onOpen?: (key: string) => void;
  /** One click opens. */
  clickOpens?: boolean;
  /** For a field above the list that moves through it. */
  handleRef?: RefObject<TreeHandle | null>;
  autoFocus?: boolean;
}

export function AgentList({ rows, picked, onPick, onOpen, clickOpens, handleRef, autoFocus }: AgentListProps) {
  const tx = useTx();
  const own = useRef<TreeHandle>(null);
  const handle = handleRef ?? own;
  const box = useRef<HTMLDivElement>(null);
  const { roots, children, parents, nested } = useMemo(() => {
    const under = nestedRows(rows);
    const inside = new Set([...under.values()].flat());
    return {
      roots: rows.filter((r) => !inside.has(r)),
      children: under,
      parents: new Set(under.keys()),
      nested: inside,
    };
  }, [rows]);
  // The pick, or the several rows chosen for one command.
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => (picked === null ? NOTHING : new Set([picked])));
  const [followed, setFollowed] = useState(picked);
  if (followed !== picked) {
    setFollowed(picked);
    if (picked === null || !selected.has(picked) || selected.size > 1)
      setSelected(picked === null ? NOTHING : new Set([picked]));
  }
  const current = useRef(selected);
  useEffect(() => {
    current.current = selected;
    notifyTaskListSelectionChanged();
  }, [selected]);
  useEffect(() => () => setFocusedTaskList(null), []);
  // A pick from elsewhere (a page, a notification) is where the arrows go on from.
  const following = useRef(false);
  useEffect(() => {
    if (picked === null || box.current?.contains(document.activeElement)) return;
    following.current = true;
    handle.current?.reveal(picked);
    following.current = false;
  }, [picked, handle]);

  const openMenu = (key: string, keys: ReadonlySet<string>, at: { clientX: number; clientY: number }) => {
    const { tasks } = useAgents.getState();
    const many =
      keys.size > 1
        ? [...keys].map((k) => tasks.get(sessionOfRow(k) ?? "")).filter((t): t is AgentTask => t !== undefined)
        : [];
    const items = many.length > 1 ? taskMenu(many) : (agentSourceOf(key)?.menu?.(key) ?? []);
    if (items.length) showContextMenu(at, items);
  };

  return (
    <div
      ref={box}
      className={styles.list}
      style={{ [ROW_COUNT_VAR]: rows.length } as CSSProperties}
      onFocus={() => setFocusedTaskList(() => sessionKeys(current.current))}
      onBlur={(e) => {
        if (!(e.relatedTarget instanceof Element && e.currentTarget.contains(e.relatedTarget)))
          setFocusedTaskList(null);
      }}
      onClick={(e) => {
        if (!clickOpens || e.shiftKey || e.metaKey || e.ctrlKey || !(e.target instanceof Element)) return;
        const key = e.target.closest('[role="treeitem"]')?.getAttribute("data-tree-key");
        if (key) onOpen?.(key);
      }}
      // The context-menu key / Shift+F10 opens the menu of the row the list is on.
      onKeyDown={(e) => {
        if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
        const row = e.currentTarget.querySelector('[role="treeitem"][aria-selected="true"]');
        const key = row?.getAttribute("data-tree-key");
        if (!row || !key) return;
        e.preventDefault();
        const r = row.getBoundingClientRect();
        openMenu(key, selected, { clientX: r.left + 24, clientY: r.bottom });
      }}
    >
      <Tree<AgentRow>
        aria-label={tx("Conversations")}
        handleRef={handle}
        autoFocus={autoFocus}
        roots={roots}
        getKey={keyOf}
        getLabel={titleOf}
        getChildren={(row) => children.get(row.key)}
        isExpandable={(row) => parents.has(row.key)}
        // What works under a row is always listed: folding is for the list as a whole.
        expanded={parents}
        activateExpandable
        rowHeight={ROW_PITCH}
        indent={0}
        selected={selected}
        rowClassName={(row) => clsx(styles.row, row.mark === "asks" && styles.asks, nested.has(row) && styles.child)}
        getTooltip={(row) => (row.note ? `${row.title} · ${row.note}` : row.title)}
        onSelectionChange={(keys, lead, reason) => {
          setSelected(keys);
          if (!following.current && reason !== "contextMenu" && keys.size === 1 && lead) onPick?.(lead.key);
        }}
        onActivate={(row) => onOpen?.(row.key)}
        onContextMenu={(row, keys, e) => {
          if (row) openMenu(row.key, keys, e);
        }}
        renderNode={(row, state) => <AgentRowBody row={row} matches={state.matches} />}
      />
    </div>
  );
}

/** The rows a list shows: the finished ones only when asked for, or when one of them is picked. */
export function shownRows(rows: readonly AgentRow[], finished: boolean, picked: string | null): readonly AgentRow[] {
  if (finished) return rows;
  const parent = rows.find((r) => r.key === picked)?.parent;
  return rows.filter((r) => r.group !== "finished" || r.key === picked || r.key === parent);
}

/** "6 finished · Show", under the list. */
export function FinishedLine({ rows }: { rows: readonly AgentRow[] }) {
  const tx = useTx();
  const finished = useAgentPlace((s) => s.finished);
  const nested = nestedRows(rows);
  const count = rows.filter((r) => r.group === "finished" && !nested.get(r.parent ?? "")?.includes(r)).length;
  if (!count) return null;
  return (
    <div className={styles.finished}>
      <span>{tx`${count} finished`}</span>
      <button
        type="button"
        className={styles.link}
        aria-expanded={finished}
        onClick={() => useAgentPlace.setState({ finished: !finished })}
      >
        <T>{finished ? "Hide" : "Show"}</T>
      </button>
    </div>
  );
}
