/** Versions to go back to, and the workspaces of finished tasks: what was cleaned up and what was kept. */
import { useEffect, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactoryRestorePreview, FactorySnapshot, ResumeReport, Version } from "@/platform/ipc";
import { Button, Checkbox, Dialog, EmptyState, Icon, Spinner, T } from "@/ui";
import { factoryClient } from "../client";
import { bytes, clock, restartedName, when } from "../shared/format";
import { worded } from "../shared/hostWords";
import { LinkedText, Tag, TaskRef } from "../shared/ui";
import { loadTask, recreateWorkspace, useFactory } from "../store";
import { Lines, Problem, Section } from "./parts";
import { change, useManage } from "./state";
import { Receipt } from "./Usage";
import styles from "./manage.module.css";

function Workspace({ task }: { task: number }) {
  const tx = useTx();
  const detail = useFactory((s) => s.details.get(task));
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  useEffect(() => {
    if (!useFactory.getState().details.has(task)) loadTask(task).catch(() => setState("failed"));
  }, [task]);
  if (!detail)
    return state === "failed" ? <Problem>{tx("This task could not be read")}</Problem> : <Spinner size={14} />;
  const { workspace: w, cleanup, card } = detail;
  const recreate = async () => {
    setState("busy");
    const done = await recreateWorkspace(task).catch(() => false);
    setState(done ? "idle" : "failed");
  };
  return (
    <div className={styles.workspace}>
      {w.state === "ready" && (
        <Section title={tx`Workspace of #${task}`}>
          <Lines
            icon="check"
            items={[
              <span key="at">
                {card.version === null
                  ? tx("The task's files are checked out")
                  : tx`Version ${card.version} is checked out`}
                {w.path && <code>{w.path}</code>}
              </span>,
              ...(w.branch ? [<span key="b">{tx`Branch ${w.branch}`}</span>] : []),
              tx("Conversation, proof and transcripts in place, never removed"),
            ]}
          />
          {w.note && (
            <div className={styles.box} data-warning="">
              <span className={styles.withIcon}>
                <Icon name="warning" size={14} />
                <span>{worded(w.note)}</span>
              </span>
              <div className={styles.answers}>
                <Button size="small" variant="primary" disabled={state === "busy"} onClick={() => void recreate()}>
                  Try Again
                </Button>
              </div>
            </div>
          )}
          <div className={styles.answers}>
            <Button size="small" onClick={() => void executeAction("factory.task.open", { task })}>
              Open the Task
            </Button>
          </div>
        </Section>
      )}
      {(w.state === "reclaimed" || w.state === "unavailable") && (
        <div className={styles.box}>
          <span>
            {w.state === "reclaimed"
              ? tx("Its worktree was cleaned up. The version, conversation and proof were kept.")
              : w.note
                ? worded(w.note)
                : tx("Its worktree can't be opened.")}
          </span>
          <div className={styles.answers}>
            <Button size="small" variant="primary" disabled={state === "busy"} onClick={() => void recreate()}>
              Recreate the Workspace
            </Button>
            {state === "busy" && <Spinner size={14} />}
          </div>
        </div>
      )}
      {state === "failed" && <Problem>{tx("The workspace was not recreated. Nothing was changed.")}</Problem>}
      {cleanup && <Receipt receipt={cleanup} />}
      {w.state === "none" && !cleanup && (
        <p className={styles.muted}>
          <T>This task had no worktree of its own.</T>
        </p>
      )}
    </div>
  );
}

/** Every cleanup the record still has, newest first. */
function Cleanups({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const all = factory.usage.record.filter((r) => r.kind === "cleanup").sort((a, b) => b.atMs - a.atMs);
  if (all.length === 0) return null;
  return (
    <Section title="Earlier cleanups">
      <ul className={styles.rows}>
        {all.map((r) => (
          <li key={`${r.atMs}:${r.text}`}>
            <time>{when(r.atMs)}</time>
            <span className={styles.stack}>
              <span>
                <LinkedText>{r.text}</LinkedText>
              </span>
            </span>
            {r.bytes !== null && <span className={styles.muted}>{tx`${bytes(r.bytes)} freed`}</span>}
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** What the last restart of the factory's computer did; the host keeps it until it is dismissed. */
function Restarted({ report, host }: { report: ResumeReport; host: string }) {
  const tx = useTx();
  const going = report.tasks.length - report.held.length;
  return (
    <Section title={tx`${host} restarted at ${clock(report.upMs)}`}>
      <Lines
        icon="refresh"
        items={[
          ...(report.reason ? [worded(report.reason)] : []),
          going === 1 ? tx("1 task went on by itself.") : tx`${going} tasks went on by themselves.`,
          ...report.redone.map((text) => <LinkedText key={text}>{tx`Done again: ${worded(text)}`}</LinkedText>),
          ...report.kept.map((text) => <LinkedText key={text}>{tx`Kept: ${worded(text)}`}</LinkedText>),
          ...(report.held.length
            ? [<LinkedText key="held">{tx`Held: ${report.held.map((t) => `#${t}`).join(", ")}`}</LinkedText>]
            : []),
        ]}
      />
    </Section>
  );
}

export function VersionsSection({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const [shown, setShown] = useState<number | null>(takeAsked);
  const versions = [...factory.versions].sort((a, b) => b.number - a.number);
  if (versions.length === 0)
    return (
      <EmptyState title="No version yet">
        <T>Each finished task makes a version you can return to.</T>
      </EmptyState>
    );
  const chosen = versions.find((v) => v.task !== null && v.task === shown) ?? versions.find((v) => v.task !== null);
  return (
    <div className={styles.pane}>
      <div className={styles.two}>
        <div>
          <Section title="Versions">
            <ul className={styles.rows}>
              {versions.map((v) => (
                <li key={v.number} data-shown={v === chosen || undefined}>
                  <span className={styles.stack}>
                    <span>
                      <b>{tx`Version ${v.number}`}</b> {v.title} {v.current && <Tag tone="success">Current</Tag>}
                    </span>
                    <span className={styles.muted}>
                      {when(v.atMs)} · <code>{v.commit.slice(0, 7)}</code>
                      {v.restores !== null && ` · ${tx`brings back version ${v.restores}`}`}
                      {v.neededBy.length > 0 &&
                        ` · ${tx`needed by ${v.neededBy.map((n) => tx`version ${n}`).join(", ")}`}`}
                    </span>
                  </span>
                  {v.task !== null && (
                    <Button size="small" variant="ghost" aria-pressed={v === chosen} onClick={() => setShown(v.task)}>
                      Workspace
                    </Button>
                  )}
                  {!v.current && (
                    <Button size="small" onClick={() => useManage.setState({ restore: v.number })}>
                      Restore…
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </Section>
          {factory.resumed && <Restarted report={factory.resumed} host={restartedName(factory.host)} />}
          <Cleanups factory={factory} />
        </div>
        <div>
          {chosen?.task != null && (
            <>
              <p>
                <TaskRef id={chosen.task} title={chosen.title} />
              </p>
              <Workspace key={chosen.task} task={chosen.task} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** The task `factory.manage.versions` was asked for, taken once. */
let asked: number | null = null;
export const showWorkspaceOf = (task: number) => void (asked = task);
function takeAsked(): number | null {
  const task = asked;
  asked = null;
  return task;
}

const titleOf = (versions: readonly Version[], n: number) => versions.find((v) => v.number === n)?.title ?? "";

/** What a restore leaves out, before anything moves. */
export function RestoreDialog({ version, factory }: { version: number; factory: FactorySnapshot }) {
  const tx = useTx();
  const { revision } = factory;
  // Of one revision only: a version may have landed meanwhile, so a preview and "read" never outlive it.
  const [looked, setLooked] = useState<{ at: number; preview?: FactoryRestorePreview; error?: string } | null>(null);
  const [readAt, setReadAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const { preview = null, error = null } = looked?.at === revision ? looked : {};
  const read = readAt === revision;
  useEffect(() => {
    let left = false;
    factoryClient()
      .restorePreview(version)
      .then(
        (p) => !left && setLooked({ at: revision, preview: p }),
        (e: unknown) => !left && setLooked({ at: revision, error: e instanceof Error ? e.message : String(e) }),
      );
    return () => void (left = true);
  }, [version, revision]);
  const close = () => useManage.setState({ restore: null });
  const lasting = preview?.cannotUndo ?? [];
  const restore = async () => {
    setBusy(true);
    if (await change({ type: "restoreVersion", version }).catch(() => false)) close();
    else setBusy(false);
  };
  return (
    <Dialog
      open
      title={tx`Restore version ${version}?`}
      width={560}
      onClose={close}
      buttons={[
        { label: "Cancel", role: "cancel" },
        {
          label: tx`Restore Version ${version}`,
          role: "default",
          disabled: !preview || busy || (lasting.length > 0 && !read),
          onClick: () => void restore(),
        },
      ]}
    >
      <div className={styles.form}>
        <p>
          {tx`The product becomes what it was at version ${version}, ${titleOf(factory.versions, version)}. This makes a new version; every later one stays and can be restored too.`}
        </p>
        {error ? (
          <Problem>{error}</Problem>
        ) : !preview ? (
          <EmptyState title="Looking at what changes…">
            <Spinner size={14} />
          </EmptyState>
        ) : (
          <>
            <Section title="Leaves the product">
              {preview.leavesOut.length > 0 ? (
                <Lines
                  icon="undo"
                  items={preview.leavesOut.map((n) => tx`Version ${n}, ${titleOf(factory.versions, n)}`)}
                />
              ) : (
                <p className={styles.muted}>
                  <T>No later work is left out.</T>
                </p>
              )}
            </Section>
            <Section title="Files that change" note={String(preview.files.length)}>
              <ul className={styles.fileList} tabIndex={0} aria-label={tx("Files that change")}>
                {preview.files.map((f) => (
                  <li key={f}>
                    <code>{f}</code>
                  </li>
                ))}
              </ul>
            </Section>
            {lasting.length > 0 && (
              <Section title="Can't be undone by this">
                <Lines icon="warning" items={lasting} />
                <Checkbox
                  checked={read}
                  onChange={(on) => setReadAt(on ? revision : null)}
                  label="I have read what stays as it is"
                />
              </Section>
            )}
          </>
        )}
        <p className={styles.muted}>
          <T>Tasks at work keep going and are checked against the restored version before they land.</T>
        </p>
      </div>
    </Dialog>
  );
}
