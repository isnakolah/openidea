/** Versions to go back to, and the workspaces of finished tasks: what was cleaned up and what was kept. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { t, useTx } from "@/platform/i18n";
import type { FactoryRestorePreview, FactorySnapshot, PullRequest, ResumeReport, Version } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, Checkbox, Dialog, EmptyState, Icon, Spinner, T, tooltipAttrs } from "@/ui";
import { factoryClient } from "../client";
import { bytes, clock, clockOrDay, restartedName, when } from "../shared/format";
import { worded } from "../shared/hostWords";
import { useTaskName, withNames } from "../shared/names";
import { LinkedText } from "../shared/ui";
import { loadTask, recreateWorkspace, useFactory } from "../store";
import { registerSection } from "./FactoryView";
import { Facts, GridTable, Lines, PageHead, Problem, Section } from "./parts";
import { Cell, Entry, keepFocus, landOn, OfFactory, Part, TaskLink, useOpened } from "./records";
import { change, useManage, useSection } from "./state";
import { Receipt } from "./Usage";
import styles from "./manage.module.css";
import own from "./records.module.css";

function Workspace({ task }: { task: number }) {
  const tx = useTx();
  const name = useTaskName(task);
  const detail = useFactory((s) => s.details.get(task));
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  useEffect(() => {
    if (!useFactory.getState().details.has(task)) loadTask(task).catch(() => setState("failed"));
  }, [task]);
  if (!detail)
    return state === "failed" ? <Problem>{tx("This task could not be read")}</Problem> : <Spinner size={14} />;
  const { workspace: w, cleanup, card } = detail;
  const recreate = async () => {
    if (state === "busy") return;
    setState("busy");
    const done = await recreateWorkspace(task).catch(() => false);
    setState(done ? "idle" : "failed");
  };
  return (
    <div className={styles.workspace}>
      {w.state === "ready" && (
        <Section title={tx`Workspace of ${name}`}>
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
                <span>{withNames(worded(w.note))}</span>
              </span>
              <div className={styles.answers}>
                <Button
                  size="small"
                  variant="primary"
                  aria-disabled={state === "busy" || undefined}
                  onClick={(e) => void keepFocus(e.currentTarget, recreate)}
                >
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
                ? withNames(worded(w.note))
                : tx("Its worktree can't be opened.")}
          </span>
          <div className={styles.answers}>
            <Button
              size="small"
              variant="primary"
              aria-disabled={state === "busy" || undefined}
              onClick={(e) => void keepFocus(e.currentTarget, recreate)}
            >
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
    <Part title="Earlier cleanups">
      <GridTable
        label="Earlier cleanups"
        columns="112px minmax(0, 1fr) 80px"
        head={[
          "When",
          "What",
          <span key="freed" data-end="">
            {tx("Freed")}
          </span>,
        ]}
      >
        {all.map((r) => (
          <div role="row" key={`${r.atMs}:${r.text}`}>
            <Cell tone="muted">{when(r.atMs)}</Cell>
            <Cell>
              <LinkedText>{r.text}</LinkedText>
            </Cell>
            <Cell end>{r.bytes !== null && bytes(r.bytes)}</Cell>
          </div>
        ))}
      </GridTable>
    </Part>
  );
}

/** What the last restart of the factory's computer did; the host keeps it until it is dismissed. */
function Restarted({ report, host }: { report: ResumeReport; host: string }) {
  const tx = useTx();
  const going = report.tasks.length - report.held.length;
  return (
    <Part title={tx`${host} restarted at ${clock(report.upMs)}`}>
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
    </Part>
  );
}

/** The number of a version's pull request; opens it where it is. */
function Request({ id, url }: { id: number; url: string | null }) {
  const tx = useTx();
  if (!url) return <code className={own.secondary}>{id}</code>;
  return (
    <button
      type="button"
      className={own.request}
      aria-label={tx`Open PR ${id} in the browser`}
      {...tooltipAttrs(tx`Open PR ${id} in the browser`, undefined, true)}
      onClick={() => void openExternalUrl(url)}
    >
      {id}
    </button>
  );
}

interface RowProps {
  version: Version;
  pullRequest: PullRequest | null;
  /** Some version came by a pull request, so there is a column for them. */
  requests: boolean;
  open: boolean;
  onToggle: () => void;
}

function Row({ version: v, pullRequest, requests, open, onToggle }: RowProps) {
  const tx = useTx();
  const { number: version, task } = v;
  const title = withNames(worded(v.title));
  const facts: [string, ReactNode][] = [
    ["When", when(v.atMs)],
    ["Commit", <code key="commit">{v.commit.slice(0, 7)}</code>],
  ];
  if (pullRequest) facts.push(["Pull request", <Request key="pr" id={pullRequest.id} url={pullRequest.url} />]);
  if (v.restores !== null) facts.push(["Brings back", tx`Version ${v.restores}`]);
  if (v.neededBy.length > 0)
    facts.push(["Needed by", v.neededBy.map((n) => tx`Version ${n}`).join(t("factory.listComma"))]);
  return (
    <Entry
      id={String(version)}
      name={tx`Version ${version}`}
      open={open}
      onToggle={onToggle}
      tip={when(v.atMs)}
      cells={
        <>
          <Cell col="version" tone="strong">{tx`Version ${version}`}</Cell>
          <Cell col="task">{task === null ? title : <TaskLink id={task} title={title} />}</Cell>
          {requests && (
            <Cell col="request">{pullRequest && <Request id={pullRequest.id} url={pullRequest.url} />}</Cell>
          )}
          <Cell col="when" tone="muted" tooltip={when(v.atMs)}>
            {clockOrDay(v.atMs)}
          </Cell>
          <Cell col="act" act>
            {v.current ? (
              <span className={own.current}>{tx("Current")}</span>
            ) : (
              <Button
                size="small"
                className={own.small}
                aria-label={tx`Restore Version ${version}`}
                onClick={() => useManage.setState({ restore: version })}
              >
                Restore…
              </Button>
            )}
          </Cell>
        </>
      }
    >
      <Facts rows={facts} />
      {task !== null && <Workspace task={task} />}
    </Entry>
  );
}

export function VersionsSection({ factory }: { factory: FactorySnapshot }) {
  const table = useRef<HTMLDivElement>(null);
  const { opened, toggle, show } = useOpened<number>();
  const versions = [...factory.versions].sort((a, b) => b.number - a.number);
  const cards = new Map([...factory.cards, ...factory.setAside].map((c) => [c.id, c]));
  const requestOf = (v: Version) => (v.task === null ? null : (cards.get(v.task)?.pullRequest ?? null));
  const requests = versions.some((v) => requestOf(v) !== null);
  /** The task whose workspace somebody asked for, and the row that has it. */
  const asked = useSection((s) => (s.part === "workspace" ? s.of : null));
  const [taken, setTaken] = useState<typeof asked>(null);
  const wanted = asked === null ? undefined : versions.find((v) => v.task === asked)?.number;
  if (asked !== taken) {
    setTaken(asked);
    if (wanted !== undefined) show(wanted);
  }
  useEffect(() => {
    if (asked === null) return;
    useSection.setState({ part: null, of: null });
    if (wanted !== undefined) landOn(table.current, String(wanted));
  }, [asked, wanted]);
  return (
    <div className={own.records} data-records="">
      <PageHead title="Versions" fact="Each finished task makes one you can go back to" />
      {versions.length > 0 ? (
        <div ref={table}>
          <GridTable
            label="Versions"
            className={requests ? own.versions : own.landed}
            names={["version", "task", ...(requests ? ["request"] : []), "when", "act", "open"]}
            columns={`76px minmax(0, 1fr) ${requests ? "86px " : ""}80px 84px 20px`}
            head={["Version", "Task", ...(requests ? ["Pull request"] : []), "When", "", ""]}
          >
            {versions.map((v) => (
              <Row
                key={v.number}
                version={v}
                pullRequest={requestOf(v)}
                requests={requests}
                open={opened.has(v.number)}
                onToggle={() => toggle(v.number)}
              />
            ))}
          </GridTable>
        </div>
      ) : (
        <EmptyState title="No version yet">
          <T>Each finished task makes a version you can return to.</T>
        </EmptyState>
      )}
      {factory.resumed && <Restarted report={factory.resumed} host={restartedName(factory.host)} />}
      <Cleanups factory={factory} />
    </div>
  );
}

export const registerVersions = () =>
  registerSection("versions", {
    render: () => <OfFactory>{(factory) => <VersionsSection factory={factory} />}</OfFactory>,
  });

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
    if (busy) return;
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
          disabled: !preview || (lasting.length > 0 && !read),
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
                <Lines icon="warning" items={lasting.map((text) => withNames(worded(text)))} />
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
