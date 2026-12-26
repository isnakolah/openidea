/** The files of a hand-over in groups: what waits, the commits with their messages, what is added and what is left out. */
import clsx from "clsx";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { setContext } from "@/platform/context";
import { useTx } from "@/platform/i18n";
import type { CommitFileState, CommitSheet, SheetCommit } from "@/platform/ipc";
import { shortcutLabel } from "@/platform/keymap";
import { Icon, IconButton, Input, tooltipAttrs } from "@/ui";
import { CountText, mo, MotionGroup } from "@/ui/motion";
import { toggleByDirectory } from "../changesView";
import { PUSHED } from "./moves";
import { reasonOf, shortWhy } from "./reasons";
import { fileOf, folderOf, type SheetRow } from "./sheet";
import { LIST_CONTEXT } from "./shownFile";
import styles from "./sheet.module.css";

const rowKey = ({ path, commit }: Pick<SheetRow, "path" | "commit">) => `${commit ?? ""}:${path}`;

interface SheetListProps {
  sheet: CommitSheet;
  /** `rowsOf(sheet)`. */
  rows: readonly SheetRow[];
  /** Under their folders: `rows` are in that order then. */
  byDirectory: boolean;
  /** Which of `rows` the diff shows. */
  current: number;
  onShow: (index: number) => void;
  /** What a row can do now; without them it has no button. */
  canLeaveOut: (row: SheetRow) => boolean;
  canInclude: (row: SheetRow) => boolean;
  onLeaveOut: (index: number) => void;
  onInclude: (index: number) => void;
  canEdit: (commit: SheetCommit) => boolean;
  /** The commit whose message is being edited. */
  editing: string | null;
  /** `byKey`: a key ended it, so the row gets the keyboard back. */
  onEdit: (commit: string | null, byKey?: boolean) => void;
  onMessage: (commit: SheetCommit, subject: string) => void;
  /** Counts what took the keyboard from its row: it then goes to the shown one. */
  refocus: number;
}

const COLOR: Record<CommitFileState, string | undefined> = {
  added: styles.added,
  modified: styles.modified,
  renamed: styles.modified,
  deleted: styles.deleted,
};

const isRow = (el: Element | null) => !!el?.hasAttribute("data-row");

/** Where `key` leads from row `at`. */
function targetOf(key: string, at: number, count: number): number | null {
  switch (key) {
    case "ArrowDown":
      return Math.min(at + 1, count - 1);
    case "ArrowUp":
      return Math.max(at - 1, 0);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

export function SheetList(props: SheetListProps) {
  const { sheet, rows, byDirectory, current, onShow, canLeaveOut, canInclude, onLeaveOut, onInclude } = props;
  const { canEdit, editing, onEdit, onMessage, refocus } = props;
  const tx = useTx();
  const list = useRef<HTMLElement>(null);
  /** A row has the keyboard, or had it when it went away. */
  const hasKeys = useRef(false);
  const shown = rows[current];

  const rowAt = (index: number) => list.current?.querySelectorAll<HTMLElement>("[data-row]")[index];
  const shownKey = shown && rowKey(shown);
  useLayoutEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }, [shownKey, shown?.group]);
  useLayoutEffect(() => {
    if (!refocus) return;
    const { activeElement, body } = list.current!.ownerDocument;
    // Whoever went on to another place meanwhile stays there. What holds the list has the keyboard only because
    // the row that had it went away.
    const isLost = !activeElement || activeElement === body || activeElement.contains(list.current);
    if (!isLost && !list.current!.parentElement!.contains(activeElement)) return;
    list.current!.querySelector<HTMLElement>('[aria-current="true"]')?.focus({ preventScroll: true });
  }, [refocus]);
  // Also after each change: a row that goes away with the keyboard on it says nothing.
  useLayoutEffect(() => {
    const { ownerDocument: page } = list.current!;
    // The commits are written anew after the move: the row may go only then, and take the keyboard with it.
    if (hasKeys.current && (!page.activeElement || page.activeElement.contains(list.current)))
      list.current!.querySelector<HTMLElement>('[aria-current="true"]')?.focus({ preventScroll: true });
    const { activeElement } = page;
    setContext(LIST_CONTEXT, isRow(activeElement) && list.current!.contains(activeElement));
  });
  useEffect(() => () => setContext(LIST_CONTEXT, false), []);

  const onKey = (e: KeyboardEvent, index: number) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const to = targetOf(e.key, index, rows.length);
    if (to === null) return;
    rowAt(to)?.focus({ preventScroll: true });
    e.preventDefault();
    e.stopPropagation();
  };

  const seen = new Set<string>();
  const drawn = rows.map((row, index) => {
    // A file can be in two commits: the first one is what moves.
    const name = seen.has(row.path) ? `file:${rowKey(row)}` : `file:${row.path}`;
    seen.add(row.path);
    return (
      <Row
        key={rowKey(row)}
        name={name}
        row={row}
        sheet={sheet}
        shown={index === current}
        onShow={() => onShow(index)}
        onKeyDown={(e) => onKey(e, index)}
        onLeaveOut={canLeaveOut(row) ? () => onLeaveOut(index) : undefined}
        onInclude={canInclude(row) ? () => onInclude(index) : undefined}
      />
    );
  });
  const of = (group: SheetRow["group"], commit: string | null = null) =>
    drawn.flatMap((row, i) =>
      rows[i]!.group === group && rows[i]!.commit === commit ? [{ row, path: rows[i]!.path }] : [],
    );
  /** The rows of one list, under their folders when it is asked. */
  const listOf = (items: ReturnType<typeof of>, label?: string, className?: string): ReactNode => {
    if (!byDirectory)
      return (
        <div role="list" aria-label={label} className={className}>
          {items.map((i) => i.row)}
        </div>
      );
    const folders: { folder: string; rows: ReactNode[] }[] = [];
    for (const { row, path } of items) {
      const folder = folderOf(path);
      if (folders.at(-1)?.folder !== folder) folders.push({ folder, rows: [] });
      folders.at(-1)!.rows.push(row);
    }
    return (
      <div role="group" aria-label={label} className={className}>
        {folders.map(({ folder, rows: inside }) => (
          <div key={folder} role="list" aria-label={folder || tx("Top folder")}>
            {folder && (
              <div className={styles.folder} aria-hidden>
                <Icon name="folder" size={14} />
                <span>{folder}</span>
              </div>
            )}
            {inside}
          </div>
        ))}
      </div>
    );
  };
  const count = (group: SheetRow["group"]) => rows.filter((r) => r.group === group).length;
  const [sorting, waits, adding, left] = [of("sorting"), of("waits"), of("adding"), of("left")];
  const grouping = (
    <IconButton
      className={styles.grouping}
      icon="folder"
      size="small"
      title={tx("Group by Directory")}
      shortcut={shortcutLabel("factory.changes.groupByDirectory")}
      pressed={byDirectory}
      onClick={toggleByDirectory}
    />
  );

  return (
    <section
      ref={list}
      className={styles.list}
      aria-label={tx("Changed files")}
      onFocus={(e) => {
        hasKeys.current = isRow(e.target);
        setContext(LIST_CONTEXT, hasKeys.current);
      }}
      onBlur={() => {
        hasKeys.current = false;
        setContext(LIST_CONTEXT, false);
      }}
    >
      <MotionGroup when={JSON.stringify([rows.map((r) => [rowKey(r), r.group]), sheet.commits.map((c) => c.subject)])}>
        {sorting.length > 0 && (
          <>
            <Head title={tx("Sorting")} count={count("sorting")} action={grouping} />
            {listOf(sorting)}
          </>
        )}
        {waits.length > 0 && (
          <div className={styles.waiting}>
            <Head title={tx("Waits for you")} />
            {listOf(waits)}
          </div>
        )}
        {sheet.state !== "sorting" && sheet.commits.length > 0 && (
          <>
            <Head title={tx("Commits")} count={sheet.commits.length} action={grouping} />
            {sheet.commits.map((c, i) => (
              // oxlint-disable-next-line react/no-array-index-key -- another message is another id for the same commit
              <div key={i} className={styles.commit}>
                <Message
                  commit={c}
                  at={i + 1}
                  canEdit={canEdit(c)}
                  pushed={sheet.pushed || c.pushed}
                  editing={editing === c.commit}
                  onEdit={() => onEdit(c.commit)}
                  onDone={(subject, byKey) => {
                    onEdit(null, byKey);
                    if (subject) onMessage(c, subject);
                  }}
                />
                {listOf(of("commit", c.commit), c.subject)}
              </div>
            ))}
          </>
        )}
        {adding.length > 0 && listOf(adding, undefined, styles.adding)}
        {left.length > 0 && (
          <div className={styles.left}>
            <Head title={tx("Left out")} count={count("left")} />
            {listOf(left)}
          </div>
        )}
      </MotionGroup>
    </section>
  );
}

function Head({ title, count, action }: { title: string; count?: number; action?: ReactNode }) {
  return (
    <div className={styles.head}>
      <h2>{title}</h2>
      {count !== undefined && <CountText value={count} />}
      {action}
    </div>
  );
}

interface RowProps {
  /** For the motion: the file keeps it wherever it goes. */
  name: string;
  row: SheetRow;
  sheet: CommitSheet;
  shown: boolean;
  onShow: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
  onLeaveOut?: () => void;
  onInclude?: () => void;
}

function Row({ name, row, sheet, shown, onShow, onKeyDown, onLeaveOut, onInclude }: RowProps) {
  const tx = useTx();
  const reason = reasonOf(row);
  const why = shortWhy(row);
  const file = row.group === "commit" || row.group === "adding" ? fileOf(sheet, row) : undefined;
  return (
    <div
      role="listitem"
      className={clsx(styles.row, shown && styles.shown)}
      {...mo(name, "row", { list: `${row.group}:${row.commit ?? ""}` })}
    >
      <button
        type="button"
        data-row=""
        data-tooltip-focus=""
        aria-current={shown}
        tabIndex={shown ? 0 : -1}
        // The keys act on the shown file, so the one with the keyboard is always that.
        onFocus={shown ? undefined : onShow}
        onClick={onShow}
        onKeyDown={onKeyDown}
        {...tooltipAttrs(why ? `${row.path}: ${why}` : row.path, undefined, true)}
      >
        <span
          className={styles.icon}
          data-tone={reason?.tone}
          role={reason ? "img" : undefined}
          aria-label={reason ? tx(reason.tooltip) : undefined}
          aria-hidden={reason ? undefined : true}
          {...tooltipAttrs(reason ? tx(reason.tooltip) : undefined, undefined, true)}
        >
          {reason && <Icon name={reason.icon} size={14} />}
        </span>
        <span className={clsx(styles.name, COLOR[row.state])}>{row.name}</span>
        {why && <span className={styles.why}>{why}</span>}
      </button>
      {file && (
        <span className={styles.stat}>
          +{file.added}
          {file.removed > 0 && ` −${file.removed}`}
        </span>
      )}
      {(onLeaveOut || onInclude) && (
        <IconButton
          className={styles.act}
          icon={onLeaveOut ? "minus" : "plus"}
          title={onLeaveOut ? tx`Leave Out ${row.name}` : tx`Include ${row.name}`}
          shortcut={shortcutLabel(onLeaveOut ? "factory.changes.leaveOut" : "factory.changes.include")}
          size="small"
          iconSize={14}
          // The key does the same on the row itself.
          tabIndex={-1}
          onClick={onLeaveOut ?? onInclude}
        />
      )}
    </div>
  );
}

interface MessageProps {
  commit: SheetCommit;
  /** Which commit it is, from 1. */
  at: number;
  canEdit: boolean;
  pushed: boolean;
  editing: boolean;
  onEdit: () => void;
  /** With the new words, or `null` when the old ones stay. */
  onDone: (subject: string | null, byKey: boolean) => void;
}

function Message({ commit, at, canEdit, pushed, editing, onEdit, onDone }: MessageProps) {
  const tx = useTx();
  const { subject } = commit;
  if (editing && canEdit) return <MessageField subject={subject} onDone={onDone} />;
  return (
    <div className={styles.message}>
      <span className={styles.icon} data-tone="muted" aria-hidden="true">
        <Icon name="commit" size={14} />
      </span>
      <span
        className={styles.subject}
        onDoubleClick={canEdit ? onEdit : undefined}
        {...tooltipAttrs(pushed ? `${subject}\n${tx(PUSHED)}` : subject, undefined, true)}
      >
        {subject}
      </span>
      {canEdit && (
        <IconButton
          className={styles.act}
          icon="edit"
          title="Edit Message"
          aria-label={tx`Edit the Message of Commit ${at}`}
          shortcut={shortcutLabel("factory.changes.editMessage")}
          size="small"
          iconSize={14}
          tabIndex={-1}
          onClick={onEdit}
        />
      )}
    </div>
  );
}

function MessageField({ subject, onDone }: Pick<MessageProps, "onDone"> & { subject: string }) {
  const tx = useTx();
  const [empty, setEmpty] = useState(false);
  const [text, setText] = useState(subject);
  /** Leaving the field saves, also when a key has already ended the edit. */
  const done = useRef(false);
  const end = (said: string | null, byKey: boolean) => {
    if (done.current) return;
    done.current = true;
    const words = said?.trim();
    onDone(words && words !== subject ? words : null, byKey);
  };
  return (
    <>
      <Input
        autoFocus
        autoSelect
        invalid={empty}
        aria-describedby={empty ? "commit-message-empty" : undefined}
        className={styles.field}
        aria-label="Commit message"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setEmpty(false);
        }}
        onBlur={() => end(text, false)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.key === "Enter" && !text.trim()) setEmpty(true);
          else end(e.key === "Enter" ? text : null, true);
        }}
      />
      {empty && (
        <p id="commit-message-empty" role="alert" className={styles.empty}>
          {tx("A message can't be empty.")}
        </p>
      )}
    </>
  );
}
