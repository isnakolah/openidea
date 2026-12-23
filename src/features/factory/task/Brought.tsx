/** What a message of the activity brought, in a glance: how it was worked on, the change itself, and the checks. */
import clsx from "clsx";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { previewColors } from "@/editor/lineTokens";
import { executeAction } from "@/platform/actions";
import { t, useTx } from "@/platform/i18n";
import type { Candidate, Message, Proof, TaskCheck, TaskDetail } from "@/platform/ipc";
import { basename } from "@/platform/project";
import { fileIconName, Icon, tooltipAttrs } from "@/ui";
import { tokenSpans, type SourceToken } from "@/ui/tokenSpans";
import { factoryClient } from "../client";
import { duration } from "../shared/format";
import { MessageText } from "../shared/Message";
import { proofFailed, proofInFull, proofName, proofResult } from "../shared/proof-name";
import styles from "./Brought.module.css";
import { parsePatch, type PatchFile, type PatchLine } from "./patch";
import { beforeIt, checkState } from "./places";
import { useRead } from "./proof";
import { snippetOf } from "./snippet";
import { openTaskSubView } from "./taskViews";

/** The candidate a message handed over first; whoever passes it on writes a handoff too. */
export const madeBy = (detail: TaskDetail, m: Message): Candidate | undefined =>
  detail.candidates.find(
    (c) =>
      c.letter === m.candidate &&
      detail.messages.find((o) => o.kind === "handoff" && o.candidate === c.letter && o.author === c.by)?.id === m.id,
  );

// ------------------------------------------------------------------------------------- how it was worked on

interface Step {
  key: string;
  verb: string;
  text: string;
  full?: string;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "Worked 26 min, edited 2 files, ran 311 tests", which opens to what was done. */
export function WorkFold({ message: m, files }: { message: Message; files: readonly PatchFile[] }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const { trail } = m;
  const steps: Step[] = [
    ...files.map((f) => ({ key: `f:${f.path}`, verb: tx("Edit"), text: basename(f.path), full: f.path })),
    ...m.proof
      .filter((p) => p.kind === "log")
      .map((p) => ({
        key: `p:${p.digest}`,
        verb: tx("Run"),
        text: [proofName(p), proofResult(p)].filter(Boolean).join(t("factory.comma")),
        full: proofInFull(p),
      })),
  ];
  const summary =
    trail?.summary ||
    (trail?.durationMs != null
      ? tx`Worked ${duration(trail.durationMs)}`
      : files.length === 1
        ? tx("Edited 1 file")
        : files.length > 1 && tx`Edited ${files.length} files`);
  if (!summary) return null;
  return (
    <div className={styles.work}>
      <button type="button" className={styles.fold} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="chevron-right" size={12} />
        {capital(summary)}
      </button>
      {open && (
        <ul>
          {steps.map((s) => (
            <li key={s.key} {...tooltipAttrs(s.full, undefined, true)}>
              <b>{s.verb}</b>
              <span>{s.text}</span>
            </li>
          ))}
          {trail && (
            <li>
              <button
                type="button"
                className={styles.link}
                onClick={() => void executeAction("agents.openTaskInEditor", trail.session)}
              >
                {tx("Open the Whole Session")}
              </button>
            </li>
          )}
          {!steps.length && !trail && <li>{tx("Nothing more was recorded.")}</li>}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------- the change

type Colors = ((from: number, to: number) => SourceToken[]) | null;

function Lines({ lines, path }: { lines: readonly PatchLine[]; path: string }) {
  const tx = useTx();
  const { text, starts } = useMemo(() => {
    const starts: number[] = [];
    let next = 0;
    for (const l of lines) {
      starts.push(next);
      next += l.text.length + 1;
    }
    return { text: lines.map((l) => l.text).join("\n"), starts };
  }, [lines]);
  const [colors, setColors] = useState<{ text: string; colors: Colors } | null>(null);
  useEffect(() => {
    let live = true;
    void previewColors(text, path).then((c) => live && setColors({ text, colors: c }));
    return () => {
      live = false;
    };
  }, [text, path]);
  const known = colors?.text === text ? colors.colors : null;
  return lines.map((l, i) => {
    const start = starts[i]!;
    const end = start + l.text.length;
    return (
      // oxlint-disable-next-line react/no-array-index-key -- lines repeat; their place is their identity
      <div key={i} className={clsx(styles.codeLine, styles[l.kind])}>
        <span className={styles.number}>{l.after ?? l.before}</span>
        <span className={styles.sign} aria-label={l.kind === "same" ? undefined : tx(l.kind)}>
          {l.kind === "added" ? "+" : l.kind === "removed" ? "−" : ""}
        </span>
        <code>{known ? tokenSpans(text, start, end, known(start, end), `${i}:`) : l.text}</code>
      </div>
    );
  });
}

/** A few lines of what was built, which open it in Changes. */
function Diff({ detail, made, files }: { detail: TaskDetail; made: Candidate; files: readonly PatchFile[] | null }) {
  const tx = useTx();
  const shown = useMemo(() => (files ? snippetOf(files) : null), [files]);
  const path = shown?.file.path;
  const letter = detail.card.candidate === made.letter ? {} : { letter: made.letter };
  const open = () =>
    void openTaskSubView(detail.card.id, "changes", {
      ...(path && { path }),
      line: shown?.line ?? undefined,
      ...letter,
    });
  const others = made.files - 1;
  const tip = !path
    ? tx("Open in the diff viewer")
    : others < 1
      ? tx`${path}. Open in the diff viewer`
      : others === 1
        ? tx`${path} and 1 more file. Open in the diff viewer`
        : tx`${path} and ${others} more files. Open in the diff viewer`;
  return (
    <section className={styles.diff} aria-label={path ?? tx("What was changed")} data-diff={made.letter}>
      <button type="button" className={styles.diffHead} onClick={open} {...tooltipAttrs(tip, undefined, true)}>
        {path ? (
          <>
            <Icon name={fileIconName(basename(path), path)} size={14} />
            <span className={styles.name}>{basename(path)}</span>
          </>
        ) : (
          <span className={styles.count}>{made.files === 1 ? tx("1 file") : tx`${made.files} files`}</span>
        )}
        <span className={styles.grow} />
        <span className={styles.added}>+{shown?.file.added ?? made.added}</span>
        <span className={styles.gone}>−{shown?.file.removed ?? made.removed}</span>
        <Icon name="maximize" size={14} />
      </button>
      {shown && (
        <div className={styles.code}>
          <div>
            <Lines lines={shown.lines} path={shown.file.path} />
          </div>
        </div>
      )}
    </section>
  );
}

/** What was done for candidate `made` and its first lines. The numbers show until the change was read. */
export function Made({ detail, message, made }: { detail: TaskDetail; message: Message; made: Candidate }) {
  const task = detail.card.id;
  const against = beforeIt(detail, made)?.letter ?? null;
  const read = useRead(`${task}:${made.commit}:${against ?? ""}`, async () =>
    parsePatch(await factoryClient().candidateDiff(task, made.letter, against)),
  );
  const files = read.state === "ready" ? read.data : null;
  return (
    <>
      <WorkFold message={message} files={files ?? []} />
      <Diff detail={detail} made={made} files={files} />
    </>
  );
}

// ------------------------------------------------------------------------------------- the checks

function Run({
  title,
  state,
  good,
  tip,
  onOpen,
  children,
}: {
  title: string;
  state: string;
  good: boolean;
  tip?: string;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <section className={clsx(styles.run, !good && styles.runFailed)} aria-label={`${title}, ${state}`} data-run>
      <button type="button" onClick={onOpen} {...tooltipAttrs(tip, undefined, true)}>
        <Icon name={good ? "test-passed" : "problems"} size={14} className={good ? undefined : styles.wrong} />
        <b>{title}</b>
        <span className={good ? styles.good : styles.bad}>{state}</span>
        <span className={styles.grow} />
        <Icon name="chevron-right" size={12} />
      </button>
      {children}
    </section>
  );
}

/** Opens the recorded evidence of one line. */
function ProofRow({ proof }: { proof: Proof }) {
  const result = proofResult(proof);
  return (
    <button
      type="button"
      className={styles.fact}
      disabled={!proof.available}
      onClick={() => void executeAction("factory.task.proof", { proof })}
      {...tooltipAttrs(proofInFull(proof), undefined, true)}
    >
      <span>{proofName(proof)}</span>
      <code className={clsx(proofFailed(proof) && styles.bad)}>{result}</code>
    </button>
  );
}

/** The flow that shows a failed check: it ran on that candidate and stopped at a step, counted from 1. */
function stoppedIn(detail: TaskDetail, check: TaskCheck): { title: string; step: number } | null {
  for (const { title, checks, steps, run } of detail.flows ?? []) {
    const step = steps.findIndex((s) => s.state === "failed") + 1;
    if (step && checks.includes(check.id) && run?.candidate === check.candidate && !run.stale) return { title, step };
  }
  return null;
}

/** A check that failed: the flow that shows it, what should have happened and what did. */
function FailedCheck({
  detail,
  check: c,
  proof,
  onOpen,
}: {
  detail: TaskDetail;
  check: TaskCheck;
  proof: readonly Proof[];
  onOpen: () => void;
}) {
  const tx = useTx();
  const stopped = stoppedIn(detail, c);
  return (
    <Run
      title={stopped?.title || c.text}
      state={stopped ? tx`Failed at step ${stopped.step}` : tx("Failed")}
      good={false}
      tip={stopped ? c.text : undefined}
      onOpen={onOpen}
    >
      {c.expected && (
        <div className={styles.fact}>
          <span>{tx("Expected")}</span>
          <code className={styles.good}>
            <MessageText text={c.expected} />
          </code>
        </div>
      )}
      {c.note && (
        <div className={styles.fact}>
          <span>{tx("Actual")}</span>
          <code className={styles.bad}>
            <MessageText text={c.note} />
          </code>
        </div>
      )}
      {(c.proof.length ? c.proof : proof).slice(0, 1).map((p) => (
        <ProofRow key={p.digest} proof={p} />
      ))}
    </Run>
  );
}

const FAILED_SHOWN = 2;
const PROOF_SHOWN = 4;

/** The checks whose last run is what `m` tells: none for an earlier run of the same candidate. */
export function checkedIn(detail: TaskDetail, m: Message): TaskCheck[] {
  if (m.kind !== "result" || m.candidate === null) return [];
  const last = detail.messages.findLast((o) => o.kind === "result" && o.candidate === m.candidate);
  return last?.id === m.id ? detail.checks.filter((c) => c.candidate === m.candidate) : [];
}

export function Checked({ detail, message: m }: { detail: TaskDetail; message: Message }) {
  const tx = useTx();
  const task = detail.card.id;
  const letter = m.candidate ?? undefined;
  const checks = checkedIn(detail, m);
  const failed = checks.filter((c) => checkState(c, letter) === "failed");
  const passed = checks.filter((c) => checkState(c, letter) === "passed").length;
  const open = (check?: string) => void openTaskSubView(task, "checks", check ? { check } : undefined);
  const proof = m.proof.slice(0, PROOF_SHOWN);
  if (failed.length)
    return (
      <>
        {failed.slice(0, FAILED_SHOWN).map((c) => (
          <FailedCheck key={c.id} detail={detail} check={c} proof={proof} onOpen={() => open(c.id)} />
        ))}
        {failed.length > FAILED_SHOWN && (
          <button type="button" className={styles.link} onClick={() => open()}>
            {tx`Show all ${failed.length} failed checks`}
          </button>
        )}
      </>
    );
  return (
    <Run
      title={tx("Checks")}
      state={tx`${passed} of ${checks.length} passed`}
      good={passed === checks.length}
      onOpen={() => open()}
    >
      {proof.map((p) => (
        <ProofRow key={p.digest} proof={p} />
      ))}
    </Run>
  );
}
