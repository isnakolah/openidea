/** The owner's own edits: the ones that belong to no task yet, with the question where they go, and those on a task. */
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { executeAction } from "@/platform/actions";
import { tx, useTx } from "@/platform/i18n";
import type { FactorySnapshot, ManualEdit, Message, TaskDetail } from "@/platform/ipc";
import { Button, EmptyState, Fold, IconButton, Menu, mo, MotionGroup, Spinner, T, tooltipAttrs } from "@/ui";
import { maybeEditorService } from "@/workbench/contributions";
import { isOpenHere } from "@/workbench/switchCheckout";
import { factoryClient } from "../client";
import { clockOrDay, when } from "../shared/format";
import { nameOf, taskName, taskTitle } from "../shared/names";
import { personLabel } from "../shared/ui";
import { act, loadTask, useFactory } from "../store";
import { registerSection } from "./FactoryView";
import { useOnce } from "./once";
import { DiffText, filesOf, GridTable, LinkButton, PageHead, Problem } from "./parts";
import { Cell, Entry, keepFocus, OfFactory, Part, TaskLink, tell, useOpened } from "./records";
import { keyTip } from "./rowKeys";
import { change } from "./state";
import styles from "./manage.module.css";
import own from "./records.module.css";

const name = (path: string) => path.split("/").at(-1) ?? path;

/** The Lead writes the title and the checks; until then the files name it. */
const taskFor = (edit: ManualEdit, title: string) => ({
  title,
  goal: title,
  size: "small" as const,
  priority: "normal" as const,
  checks: [],
  includes: edit.files,
  excludes: [],
  mayTouch: edit.files,
  after: [],
  parent: null,
  fromMessage: null,
});

const filesIn = (n: number) => (n === 1 ? tx("1 file") : tx`${n} files`);
const linesIn = (added: number, removed: number) => `+${added} −${removed}`;

type Read = { text?: string; error?: string } | null;

/** The diff of an edit once it is `wanted`, read again whenever `version` says it grew. */
function useEditDiff(id: string, version: string, wanted: boolean): Read {
  const [read, setRead] = useState<Read>(null);
  useEffect(() => {
    if (!wanted) return;
    let left = false;
    factoryClient()
      .editDiff(id)
      .then(
        (text) => !left && setRead({ text }),
        (e: unknown) => !left && setRead({ error: e instanceof Error ? e.message : String(e) }),
      );
    return () => void (left = true);
  }, [id, version, wanted]);
  return read;
}

function EditDiff({ read, folder }: { read: Read; folder: string | null }) {
  const tx = useTx();
  if (!read) return <Spinner size={14} />;
  if (read.error !== undefined) return <Problem>{tx(read.error)}</Problem>;
  return read.text ? (
    <DiffText
      text={read.text}
      label={tx("What you changed")}
      onOpen={folder === null ? undefined : (path) => void maybeEditorService()?.openFile(`${folder}/${path}`)}
    />
  ) : (
    <p className={styles.muted}>
      <T>The files are as they were before this edit.</T>
    </p>
  );
}

/** The host names the message about an edit in a task's worktree after the edit. */
const editOf = (m: Message): string | null =>
  m.kind === "manualEdit" && m.id.startsWith("edit-") ? m.id.slice("edit-".length) : null;

interface OwnEdit {
  id: string;
  /** What the record has of it; an older one only told the task. */
  edit: ManualEdit | null;
  /** Set for an edit made in the task's own worktree: the team was told with it. */
  message: Message | null;
  detail: TaskDetail;
}

/** Every edit that is on a task whose work goes on, newest first. */
function editsOnTasks(details: Iterable<TaskDetail>, drafts: readonly ManualEdit[]): OwnEdit[] {
  const open = [...details].filter((d) => d.card.state !== "done");
  const elsewhere = new Set([...drafts, ...open.flatMap((d) => d.edits)].map((e) => e.id));
  const found = open.flatMap((detail): OwnEdit[] => {
    const told = new Map(detail.messages.map((m) => [editOf(m), m]));
    const recorded = detail.edits
      .filter((edit) => !drafts.some((d) => d.id === edit.id))
      .map((edit) => ({ id: edit.id, edit, message: told.get(edit.id) ?? null, detail }));
    const only = [...told].flatMap(([id, message]): OwnEdit[] =>
      // One that was given to another task meanwhile is on that one.
      id === null || elsewhere.has(id) ? [] : [{ id, edit: null, message, detail }],
    );
    return [...recorded, ...only];
  });
  const at = (e: OwnEdit) => e.edit?.atMs ?? e.message?.atMs ?? 0;
  return found.sort((a, b) => at(b) - at(a));
}

function OnTask({ item, open, onToggle }: { item: OwnEdit; open: boolean; onToggle: () => void }) {
  const tx = useTx();
  const { id, edit, message, detail } = item;
  const { card, workspace } = detail;
  const revision = useFactory((s) => s.factory?.revision);
  // Without a record of it only the diff knows how much it is.
  const read = useEditDiff(id, `${revision}:${edit?.atMs}:${edit?.added}:${edit?.removed}`, open || edit === null);
  const [said, setSaid] = useState(false);
  const inside = message !== null;
  const folder = inside ? (workspace.state === "ready" ? workspace.path : null) : (edit?.worktree ?? null);
  const files = filesOf(read?.text ?? "");
  const paths = edit?.files ?? files.map((f) => f.path);
  const sum = (of: "added" | "removed") => edit?.[of] ?? files.reduce((n, f) => n + f[of], 0);
  const atMs = edit?.atMs ?? message?.atMs ?? 0;
  // The IDE's Rollback puts back what Git knows; a new file has nothing to go back to.
  const changed = files.filter((f) => !f.created);
  const here = folder !== null && isOpenHere(folder);
  const told = message?.deliveries[0]?.to;
  const names = paths.map(name).join(", ");
  const words = `@${told} ${tx`You may change my lines in ${names} again.`}`;
  // Going on with the edit makes the lines the person's again.
  const given = said || detail.messages.some((m) => m.author === "You" && m.atMs >= atMs && m.text === words);
  const who = told && personLabel(told);
  const note = !inside
    ? tx("You attached them to this task.")
    : given && who
      ? tx`Given back to ${who}`
      : told
        ? tx("You own these lines until you give them back")
        : tx("You made them in its worktree");
  const giveBack = async () => {
    const sent = await act({ type: "post", task: card.id, text: words, replyTo: null, proof: [], pin: null });
    if (sent) setSaid(true);
  };
  return (
    <Entry
      id={id}
      name={tx`your edits on ${nameOf(card)}`}
      open={open}
      onToggle={onToggle}
      tip={when(atMs)}
      motion={mo(`edit:${id}`, "row", { list: "tasks", trace: true })}
      cells={
        <>
          <Cell col="task">
            <TaskLink id={card.id} title={card.title} />
          </Cell>
          <Cell col="files">{paths.length > 0 && filesIn(paths.length)}</Cell>
          <Cell col="lines">{paths.length > 0 && linesIn(sum("added"), sum("removed"))}</Cell>
          <Cell col="when" tone="muted" tooltip={when(atMs)}>
            {clockOrDay(atMs)}
          </Cell>
          <Cell col="note" tone="secondary">
            {note}
          </Cell>
        </>
      }
    >
      <p className={styles.muted}>
        {when(atMs)}
        {". "}
        {inside ? tx("They belong to this task because you made them in its worktree.") : note}
        {message?.round != null && ` ${tx`That was in round ${message.round}.`}`}
      </p>
      <EditDiff read={read} folder={folder} />
      {inside && here && changed.length < files.length && (
        <p className={styles.muted}>
          <T>Undoing leaves the files you made new. Delete those yourself.</T>
        </p>
      )}
      {inside && files.length > 0 && (told || folder !== null) && (
        <div className={styles.answers}>
          {told &&
            (given ? (
              <span className={styles.muted} role="status">
                <T>Said in the task's conversation.</T>
              </span>
            ) : (
              <Button
                size="small"
                variant="primary"
                title="The team was told of your lines. Give them back when the team may change them."
                onClick={(e) => void keepFocus(e.currentTarget, giveBack)}
              >
                Give It Back
              </Button>
            ))}
          {folder !== null &&
            (here ? (
              <Button
                size="small"
                variant="ghost"
                disabled={changed.length === 0}
                onClick={() =>
                  void executeAction(
                    "vcs.rollback",
                    changed.map((f) => `${folder}/${f.path}`),
                  )
                }
              >
                Undo These Edits…
              </Button>
            ) : (
              <Button
                size="small"
                variant="ghost"
                title="They can be undone in the task's worktree"
                onClick={() => void executeAction("factory.task.open", { task: card.id })}
              >
                Open the Worktree
              </Button>
            ))}
        </div>
      )}
    </Entry>
  );
}

const LEFT = "openidea.factory.editsLeft";
const readLeft = (): string[] => {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(LEFT) ?? "[]");
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

/** Names shown beside the question; the changes behind it have them all. */
const NAMES = 8;

interface QuestionProps {
  edit: ManualEdit;
  factory: FactorySnapshot;
  onAttach: (task: number) => Promise<unknown>;
  onMakeTask: () => Promise<unknown>;
  onLeave: () => void;
}

function Question({ edit, factory, onAttach, onMakeTask, onLeave }: QuestionProps) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const { busy, once } = useOnce();
  const other = useRef<HTMLButtonElement>(null);
  const read = useEditDiff(edit.id, `${edit.atMs}:${edit.added}:${edit.removed}`, open);
  const suggested = factory.cards.find((c) => c.id === edit.suggestion);
  const tasks = factory.cards.filter((c) => c.state !== "done" && !c.mirror && !c.review && c.id !== suggested?.id);
  const pressed = (work: () => Promise<unknown>) => (e: MouseEvent<HTMLButtonElement>) =>
    void keepFocus(e.currentTarget, () => once(work));
  const files = filesIn(edit.files.length);
  const lines = linesIn(edit.added, edit.removed);
  const time = when(edit.atMs);
  const place = name(edit.worktree);
  const names = edit.files.map(name).join(", ");
  const more = edit.files.length - NAMES;
  const task = suggested && nameOf(suggested);
  return (
    <section
      className={own.question}
      aria-label={tx`Where does your edit of ${names} belong?`}
      {...mo(`edit:${edit.id}`, "row", { list: "asked" })}
    >
      <div className={own.line}>
        <strong className={own.words}>{tx("Where does this edit belong?")}</strong>
        <span className={own.about}>{tx`${files}, ${lines}, ${time} in ${place}`}</span>
        <IconButton
          icon="chevron-right"
          size="small"
          iconSize={12}
          className={own.toggle}
          title={tx`Details of ${names}`}
          {...keyTip([tx`Details of ${names}`, ...edit.files].join("\n"))}
          aria-description={edit.files.join("\n")}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        />
      </div>
      <div className={own.files}>
        {edit.files.slice(0, NAMES).map((path) => (
          <code key={path} {...tooltipAttrs(path, undefined, true)}>
            {name(path)}
          </code>
        ))}
        {more > 0 && tx`and ${more} more`}
        {suggested && (
          <span>
            <T>the same files as</T> <TaskLink id={suggested.id} title={suggested.title} />
          </span>
        )}
      </div>
      <Fold open={open} className={own.diff}>
        <p className={styles.muted}>
          <T>These edits are in no task. No agent was told of them.</T>
        </p>
        <EditDiff read={read} folder={edit.worktree} />
      </Fold>
      <div className={own.answers}>
        {suggested && (
          <Button
            size="small"
            variant="primary"
            aria-disabled={busy}
            title="The people on that task are told, and keep your lines."
            onClick={pressed(() => onAttach(suggested.id))}
          >
            {tx`Attach to ${task}`}
          </Button>
        )}
        <Button
          ref={other}
          size="small"
          aria-disabled={busy}
          disabled={tasks.length === 0}
          title="The people on that task are told, and keep your lines."
          aria-haspopup="menu"
          aria-expanded={choosing}
          onClick={() => !busy && setChoosing(!choosing)}
        >
          {suggested ? tx("Another Task…") : tx("Attach to a Task…")}
        </Button>
        <Menu
          open={choosing}
          onClose={() => setChoosing(false)}
          anchor={other}
          title="Attach to a Task"
          items={tasks.map((c) => ({
            id: String(c.id),
            label: taskTitle(c),
            verbatim: true,
            run: () => {
              if (other.current) void keepFocus(other.current, () => once(() => onAttach(c.id)));
            },
          }))}
        />
        <Button
          size="small"
          aria-disabled={busy}
          title="A small task for these files. The Lead adds its checks."
          onClick={pressed(onMakeTask)}
        >
          Make It a Task
        </Button>
        <Button
          size="small"
          variant="ghost"
          aria-disabled={busy}
          title="Stays a draft, in no task."
          onClick={(e) => !busy && void keepFocus(e.currentTarget, onLeave)}
        >
          Leave It
        </Button>
      </div>
    </section>
  );
}

function Draft({
  edit,
  open,
  onToggle,
  onDecide,
}: {
  edit: ManualEdit;
  open: boolean;
  onToggle: () => void;
  onDecide: () => void;
}) {
  const read = useEditDiff(edit.id, `${edit.atMs}:${edit.added}:${edit.removed}`, open);
  const names = edit.files.map(name).join(", ");
  return (
    <Entry
      id={edit.id}
      name={names}
      open={open}
      onToggle={onToggle}
      tip={[...edit.files, when(edit.atMs)].join("\n")}
      motion={mo(`edit:${edit.id}`, "row", { list: "left" })}
      cells={
        <>
          <Cell col="files" tooltip={edit.files.join("\n")}>
            <code>{names}</code>
          </Cell>
          <Cell col="lines">{linesIn(edit.added, edit.removed)}</Cell>
          <Cell col="when" tone="muted" tooltip={when(edit.atMs)}>
            {clockOrDay(edit.atMs)}
          </Cell>
          <Cell col="decide" act>
            <Button size="small" className={own.small} onClick={(e) => void keepFocus(e.currentTarget, onDecide)}>
              Decide Now
            </Button>
          </Cell>
        </>
      }
    >
      <EditDiff read={read} folder={edit.worktree} />
    </Entry>
  );
}

/** Reads the tasks an edit can be on, one after the other. True while some are still to come. */
function useOpenTasks(factory: FactorySnapshot): boolean {
  const details = useFactory((s) => s.details);
  const ids = factory.cards.filter((c) => c.state !== "done" && !c.mirror && !c.review).map((c) => c.id);
  const key = ids.join();
  const [finished, setFinished] = useState<string | null>(null);
  useEffect(() => {
    let left = false;
    const next = async ([id, ...rest]: number[]): Promise<void> => {
      if (left || id === undefined) return;
      // A task that can't be read has nothing to show here.
      if (!useFactory.getState().details.has(id)) await loadTask(id).catch(() => undefined);
      return next(rest);
    };
    void next(key.split(",").filter(Boolean).map(Number)).then(() => !left && setFinished(key));
    return () => void (left = true);
  }, [key]);
  return finished !== key && ids.some((id) => !details.has(id));
}

export function EditsSection({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const details = useFactory((s) => s.details);
  const reading = useOpenTasks(factory);
  const [left, setLeft] = useState(readLeft);
  const { opened, toggle } = useOpened<string>();
  /** Being given to a task: they stay where they are until that task has them, and then go there. */
  const [moving, setMoving] = useState<readonly ManualEdit[]>([]);
  const drafts = [
    ...factory.unassigned,
    ...moving.filter((edit) => !factory.unassigned.some((other) => other.id === edit.id)),
  ].sort((a, b) => b.atMs - a.atMs);
  const onTasks = editsOnTasks(details.values(), drafts);
  const asked = drafts.filter((e) => !left.includes(e.id));
  const quiet = drafts.filter((e) => left.includes(e.id));

  const leave = (next: (ids: string[]) => string[]) => {
    // Only drafts that still exist are remembered.
    const now = useFactory.getState().factory?.unassigned ?? [];
    const kept = next(readLeft()).filter((id) => now.some((e) => e.id === id));
    localStorage.setItem(LEFT, JSON.stringify(kept));
    setLeft(kept);
  };
  const leaveAlone = (edit: ManualEdit) => {
    leave((ids) => [...ids, edit.id]);
    tell(tx("It stays a draft, in no task."), () => leave((ids) => ids.filter((id) => id !== edit.id)));
  };
  const give = async (edit: ManualEdit, task: number): Promise<boolean> => {
    setMoving((all) => [...all, edit]);
    try {
      const done = await change({ type: "assignEdit", edit: edit.id, task });
      if (done) await loadTask(task).catch(() => undefined);
      return done;
    } finally {
      setMoving((all) => all.filter((e) => e.id !== edit.id));
    }
  };
  const attach = async (edit: ManualEdit, task: number) => {
    if (await give(edit, task)) tell(tx`Attached to ${taskName(task)}. Its people are told and keep your lines.`);
  };
  const makeTask = async (edit: ManualEdit) => {
    const files = edit.files.map(name).join(", ");
    const made = await act({ type: "addTask", task: taskFor(edit, tx`Finish your edit of ${files}`) });
    if (made?.task == null || !(await give(edit, made.task))) return;
    await executeAction("factory.task.open", { task: made.task });
    tell(tx("It is a task now. The Lead adds its checks."));
  };

  return (
    <MotionGroup when={[asked.map((e) => e.id).join(), quiet.map((e) => e.id).join()]} className={own.records}>
      <PageHead title="Your edits" fact="Files you change in a task's worktree belong to that task">
        {drafts.length > 0 && (
          <LinkButton onClick={() => void executeAction("vcs.commit")}>{tx("Show All Changes")}</LinkButton>
        )}
      </PageHead>
      {asked.map((edit) => (
        <Question
          key={edit.id}
          edit={edit}
          factory={factory}
          onAttach={(task) => attach(edit, task)}
          onMakeTask={() => makeTask(edit)}
          onLeave={() => leaveAlone(edit)}
        />
      ))}
      {onTasks.length > 0 && (
        <Part title="On a task">
          <GridTable
            label="Your edits on a task"
            className={own.own}
            names={["task", "files", "lines", "when", "note", "open"]}
            columns="minmax(0, 1fr) 52px 80px 72px minmax(0, 1.2fr) 20px"
            head={["Task", "Files", "Lines", "When", "", ""]}
          >
            {onTasks.map((item) => (
              <OnTask key={item.id} item={item} open={opened.has(item.id)} onToggle={() => toggle(item.id)} />
            ))}
          </GridTable>
        </Part>
      )}
      {quiet.length > 0 && (
        <Part title="Left as drafts">
          <GridTable
            label="Left as drafts"
            className={own.drafts}
            names={["files", "lines", "when", "decide", "open"]}
            columns="minmax(0, 1fr) 80px 72px 104px 20px"
            head={["Files", "Lines", "When", "", ""]}
          >
            {quiet.map((edit) => (
              <Draft
                key={edit.id}
                edit={edit}
                open={opened.has(edit.id)}
                onToggle={() => toggle(edit.id)}
                onDecide={() => leave((ids) => ids.filter((id) => id !== edit.id))}
              />
            ))}
          </GridTable>
        </Part>
      )}
      {drafts.length === 0 && onTasks.length === 0 && (
        <EmptyState title={reading ? "Reading the tasks…" : "Every edit of yours belongs to a task"}>
          {reading ? (
            <Spinner size={14} />
          ) : (
            <T>Files you change in a task's worktree belong to that task. Edits elsewhere are listed here.</T>
          )}
        </EmptyState>
      )}
    </MotionGroup>
  );
}

export const registerEdits = () =>
  registerSection("edits", {
    render: () => <OfFactory>{(factory) => <EditsSection factory={factory} />}</OfFactory>,
    count: ({ unassigned }) => (unassigned.length > 0 ? { n: unassigned.length, tone: "info" } : null),
  });
