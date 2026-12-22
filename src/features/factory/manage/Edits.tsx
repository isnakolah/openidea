/** The owner's own edits: those in a task's worktree, and those that belong to no task yet. */
import { useEffect, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, ManualEdit, Message, TaskCard, TaskDetail } from "@/platform/ipc";
import { Button, EmptyState, Select, Spinner, T } from "@/ui";
import { maybeEditorService } from "@/workbench/contributions";
import { isOpenHere } from "@/workbench/switchCheckout";
import { factoryClient } from "../client";
import { when } from "../shared/format";
import { personLabel, Tag, TaskRef } from "../shared/ui";
import { act, loadTask, useFactory } from "../store";
import { DiffText, filesOf, LinkButton, Problem, Section } from "./parts";
import { change } from "./state";
import styles from "./manage.module.css";

const name = (path: string) => path.split("/").at(-1) ?? path;

/** The Lead writes the title and the checks; until then the files name it. */
export const taskFor = (edit: ManualEdit, title: string) => ({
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

type Read = { text?: string; error?: string } | null;

/** The diff of an edit, read again whenever `version` says it grew. */
function useEditDiff(id: string, version: string): Read {
  const [read, setRead] = useState<Read>(null);
  useEffect(() => {
    let left = false;
    factoryClient()
      .editDiff(id)
      .then(
        (text) => !left && setRead({ text }),
        (e: unknown) => !left && setRead({ error: e instanceof Error ? e.message : String(e) }),
      );
    return () => void (left = true);
  }, [id, version]);
  return read;
}

function EditDiff({ read, folder }: { read: Read; folder: string | null }) {
  const tx = useTx();
  if (!read) return <Spinner size={14} />;
  if (read.error !== undefined) return <Problem>{read.error}</Problem>;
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
export const editOf = (m: Message): string | null =>
  m.kind === "manualEdit" && m.id.startsWith("edit-") ? m.id.slice("edit-".length) : null;

/** An edit made in a task's own worktree: it belongs to the task, and the team is told. */
function TaskEdit({ message, id, detail }: { message: Message; id: string; detail: TaskDetail }) {
  const tx = useTx();
  const read = useEditDiff(id, String(useFactory((s) => s.factory?.revision)));
  const [given, setGiven] = useState(false);
  const { card, workspace } = detail;
  const folder = workspace.state === "ready" ? workspace.path : null;
  const files = filesOf(read?.text ?? "");
  const sum = (of: "added" | "removed") => files.reduce((n, f) => n + f[of], 0);
  // The IDE's Rollback puts back what Git knows; a new file has nothing to go back to.
  const changed = files.filter((f) => !f.created);
  const here = folder !== null && isOpenHere(folder);
  const told = message.deliveries[0]?.to;
  const names = files.map((f) => name(f.path)).join(", ");
  const count = files.length === 1 ? tx("1 file") : tx`${files.length} files`;
  const giveBack = async () => {
    const sent = await act({
      type: "post",
      task: card.id,
      text: `@${told} ${tx`You may change my lines in ${names} again.`}`,
      replyTo: null,
      proof: [],
      pin: null,
    });
    if (sent) setGiven(true);
  };
  return (
    <Section
      title={message.round === null ? tx`Your edits on #${card.id}` : tx`Your edits in round ${message.round}`}
      note={files.length ? `${count}, +${sum("added")} −${sum("removed")} · ${when(message.atMs)}` : when(message.atMs)}
      action={
        files.length > 0 &&
        folder !== null &&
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
        ))
      }
    >
      <p className={styles.muted}>
        <TaskRef id={card.id} title={card.title} /> ·{" "}
        {tx("They belong to this task because you made them in its worktree.")}
      </p>
      <EditDiff read={read} folder={folder} />
      {here && changed.length < files.length && (
        <p className={styles.muted}>
          <T>Undoing leaves the files you made new. Delete those yourself.</T>
        </p>
      )}
      {files.length > 0 && told && (
        <div className={styles.box}>
          <b>{files.length === 1 ? tx`${names} is yours` : tx`${names} are yours`}</b>
          <div className={styles.answers}>
            <span className={styles.muted}>
              {tx`${personLabel(told)} was told of your lines. Give them back when the team may change them.`}
            </span>
            <span className={styles.grow} />
            {given ? (
              <span className={styles.muted} role="status">
                <T>Said in the task's conversation.</T>
              </span>
            ) : (
              <Button size="small" variant="primary" onClick={() => void giveBack()}>
                Give It Back
              </Button>
            )}
          </div>
        </div>
      )}
    </Section>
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

interface EditProps {
  edit: ManualEdit;
  factory: FactorySnapshot;
  onLeave: () => void;
}

function Edit({ edit, factory, onLeave }: EditProps) {
  const tx = useTx();
  const read = useEditDiff(edit.id, `${edit.atMs}:${edit.added}:${edit.removed}`);
  const [busy, setBusy] = useState(false);
  const suggested = factory.cards.find((c) => c.id === edit.suggestion);
  const open = factory.cards.filter((c) => c.state !== "done" && c.id !== suggested?.id);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    await work().finally(() => setBusy(false));
  };
  const attach = (task: number) => run(() => change({ type: "assignEdit", edit: edit.id, task }));
  const makeTask = () =>
    run(async () => {
      const files = edit.files.map(name).join(", ");
      const made = await act({ type: "addTask", task: taskFor(edit, tx`Finish your edit of ${files}`) });
      if (made?.task == null) return;
      if (await change({ type: "assignEdit", edit: edit.id, task: made.task }))
        await executeAction("factory.task.open", { task: made.task });
    });
  const count = edit.files.length === 1 ? tx("1 file") : tx`${edit.files.length} files`;
  return (
    <Section title={count} note={`+${edit.added} −${edit.removed} · ${when(edit.atMs)} · ${name(edit.worktree)}`}>
      <EditDiff read={read} folder={edit.worktree} />
      <b>{tx("Where does this edit belong?")}</b>
      <div className={styles.choices}>
        {suggested && (
          <>
            <Button variant="primary" disabled={busy} onClick={() => void attach(suggested.id)}>
              {tx`Attach to #${suggested.id}`}
            </Button>
            <span className={styles.muted}>
              {tx("Suggested, because it works on the same files:")}{" "}
              <TaskRef id={suggested.id} title={suggested.title} />
            </span>
          </>
        )}
        <Select
          aria-label="Attach to another task"
          placeholder={suggested ? "Another task…" : "Attach to a task…"}
          value={null}
          disabled={busy || open.length === 0}
          options={open.map((c) => ({ value: String(c.id), label: `#${c.id} ${c.title}`, verbatim: true }))}
          onChange={(id) => void attach(Number(id))}
        />
        <span className={styles.muted}>{tx("The people on that task are told, and keep your lines.")}</span>
        <Button disabled={busy} onClick={() => void makeTask()}>
          Make It a Task
        </Button>
        <span className={styles.muted}>{tx("A small task for these files. The Lead adds its checks.")}</span>
        <Button disabled={busy} onClick={onLeave}>
          Leave It
        </Button>
        <span className={styles.muted}>{tx("Stays a draft, in no task.")}</span>
      </div>
    </Section>
  );
}

/** A draft that was given to a task: the lines are where they were made, the task takes them over. */
function Attached({ edit, card }: { edit: ManualEdit; card: TaskCard }) {
  const tx = useTx();
  const read = useEditDiff(edit.id, `${edit.added} ${edit.removed}`);
  const count = edit.files.length === 1 ? tx("1 file") : tx`${edit.files.length} files`;
  return (
    <Section
      title={tx`Your edits on #${card.id}`}
      note={`${count}, +${edit.added} −${edit.removed} · ${when(edit.atMs)}`}
    >
      <p className={styles.muted}>
        <TaskRef id={card.id} title={card.title} /> · {tx("You attached them to this task.")}
      </p>
      <EditDiff read={read} folder={edit.worktree} />
    </Section>
  );
}

export function EditsSection({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const openTask = useFactory((s) => s.openTask ?? s.selected);
  const details = useFactory((s) => s.details);
  const [left, setLeft] = useState(readLeft);
  useEffect(() => {
    // A task that can't be read has nothing to show here.
    if (openTask !== null && !details.has(openTask)) loadTask(openTask).catch(() => undefined);
  }, [openTask, details]);
  const leave = (ids: string[]) => {
    // Only drafts that still exist are remembered.
    const kept = ids.filter((id) => factory.unassigned.some((e) => e.id === id));
    localStorage.setItem(LEFT, JSON.stringify(kept));
    setLeft(kept);
  };
  const own = [...details.values()].flatMap((detail) =>
    detail.card.state === "done"
      ? []
      : detail.messages.flatMap((message) => {
          const id = editOf(message);
          return id === null ? [] : [{ id, message, detail }];
        }),
  );
  own.sort((a, b) => b.message.atMs - a.message.atMs);
  const attached = [...details.values()].flatMap((detail) =>
    detail.card.state === "done"
      ? []
      : detail.edits.filter((edit) => !own.some((o) => o.id === edit.id)).map((edit) => ({ edit, card: detail.card })),
  );
  const drafts = factory.unassigned;
  if (drafts.length === 0 && own.length === 0 && attached.length === 0)
    return (
      <EmptyState title="Every edit of yours belongs to a task">
        <T>Files you change in a task's worktree belong to that task. Edits elsewhere are listed here.</T>
      </EmptyState>
    );
  const asked = drafts.filter((e) => !left.includes(e.id));
  const quiet = drafts.filter((e) => left.includes(e.id));
  return (
    <div className={styles.pane}>
      {own.map((e) => (
        <TaskEdit key={e.id} {...e} />
      ))}
      {attached.map((e) => (
        <Attached key={e.edit.id} {...e} />
      ))}
      {drafts.length > 0 && (
        <p className={styles.muted}>
          <Tag tone="quiet">Draft</Tag> {tx("These edits are in no task. No agent was told of them.")}{" "}
          <LinkButton onClick={() => void executeAction("vcs.commit")}>{tx("Show all changes")}</LinkButton>
        </p>
      )}
      {asked.map((e) => (
        <Edit key={e.id} edit={e} factory={factory} onLeave={() => leave([...left, e.id])} />
      ))}
      {quiet.length > 0 && (
        <Section title="Left as drafts">
          <ul className={styles.rows}>
            {quiet.map((e) => (
              <li key={e.id}>
                <span className={styles.stack}>{e.files.join(", ")}</span>
                <Button size="small" onClick={() => leave(left.filter((id) => id !== e.id))}>
                  Decide Now
                </Button>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
