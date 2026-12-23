/** What a message of the activity brought: how it was worked on, and chips that open the change and the checks. */
import clsx from "clsx";
import { useId, useMemo, useState } from "react";
import { executeAction } from "@/platform/actions";
import { t, useTx } from "@/platform/i18n";
import type { Candidate, Message, TaskCheck, TaskDetail } from "@/platform/ipc";
import { basename } from "@/platform/project";
import { fileIconName, Icon, tooltipAttrs } from "@/ui";
import { Fold } from "@/ui/motion";
import { factoryClient } from "../client";
import { duration } from "../shared/format";
import { worded } from "../shared/hostWords";
import { proofInFull, proofName, proofResult } from "../shared/proof-name";
import styles from "./Brought.module.css";
import { parsePatch, type PatchFile } from "./patch";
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
function WorkFold({ message: m, files }: { message: Message; files: readonly PatchFile[] }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const id = useId();
  const { trail } = m;
  const steps: Step[] = [
    ...files.map((f) => ({ key: `f:${f.path}`, verb: tx("Edit"), text: basename(f.path), full: f.path })),
    ...m.proof
      .filter((p) => p.kind === "log")
      .map((p) => ({
        key: `p:${p.digest}`,
        verb: tx("Run"),
        text: [worded(proofName(p)), worded(proofResult(p))].filter(Boolean).join(t("factory.comma")),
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
      <button
        type="button"
        className={styles.fold}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <Icon name="chevron-right" size={12} />
        {capital(summary)}
      </button>
      <Fold open={open} id={id}>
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
      </Fold>
    </div>
  );
}

// ------------------------------------------------------------------------------------- the results

interface ChipProps {
  icon: string;
  label: string;
  /** Beside the name: "+4 −1", "step 4 failed". */
  note?: string;
  bad?: boolean;
  /** All of what is shortened; already translated. */
  tip?: string;
  onOpen: () => void;
}

/** A result in one line; it opens the view that has all of it. */
function Chip({ icon, label, note, bad, tip, onOpen }: ChipProps) {
  return (
    <button type="button" className={styles.chip} onClick={onOpen} {...tooltipAttrs(tip, undefined, true)}>
      <Icon name={icon} size={14} />
      <span>{label}</span>
      {note && <small className={clsx(bad && styles.bad)}>{note}</small>}
    </button>
  );
}

const sizeOf = (added: number, removed: number) => `+${added} −${removed}`;

/** What was done for candidate `made`. The numbers show until the change was read. */
export function Made({ detail, message, made }: { detail: TaskDetail; message: Message; made: Candidate }) {
  const tx = useTx();
  const task = detail.card.id;
  const against = beforeIt(detail, made)?.letter ?? null;
  const read = useRead(`${task}:${made.commit}:${against ?? ""}`, async () =>
    parsePatch(await factoryClient().candidateDiff(task, made.letter, against)),
  );
  const files = read.state === "ready" ? read.data : null;
  const start = useMemo(() => (files ? snippetOf(files) : null), [files]);
  const letter = detail.card.candidate === made.letter ? {} : { letter: made.letter };
  const open = (at: { path?: string; line?: number } = {}) =>
    void openTaskSubView(task, "changes", { ...at, ...letter });
  const others = made.files - 1;
  return (
    <>
      <WorkFold message={message} files={files ?? []} />
      <div className={styles.chips} data-diff={made.letter} data-mo-late="">
        {start ? (
          <>
            <Chip
              icon={fileIconName(basename(start.file.path), start.file.path)}
              label={basename(start.file.path)}
              note={sizeOf(start.file.added, start.file.removed)}
              tip={tx`${start.file.path}. Open in Changes`}
              onOpen={() => open({ path: start.file.path, line: start.line ?? undefined })}
            />
            {others > 0 && (
              <Chip
                icon="diff"
                label={others === 1 ? tx("1 more file") : tx`${others} more files`}
                tip={tx("Open in Changes")}
                onOpen={() => open()}
              />
            )}
          </>
        ) : (
          <Chip
            icon="diff"
            label={made.files === 1 ? tx("1 file") : tx`${made.files} files`}
            note={sizeOf(made.added, made.removed)}
            tip={tx("Open in Changes")}
            onOpen={() => open()}
          />
        )}
      </div>
    </>
  );
}

/** The flow that shows a failed check: it ran on that candidate and stopped at a step, counted from 0. */
function stoppedIn(detail: TaskDetail, check: TaskCheck): { file: string; title: string; step: number } | null {
  for (const { file, title, checks, steps, run } of detail.flows ?? []) {
    const step = steps.findIndex((s) => s.state === "failed");
    if (step >= 0 && checks.includes(check.id) && run?.candidate === check.candidate && !run.stale)
      return { file, title, step };
  }
  return null;
}

/** A check that failed: the step of the flow that shows it, else the check itself. */
function FailedCheck({ detail, check: c }: { detail: TaskDetail; check: TaskCheck }) {
  const tx = useTx();
  const task = detail.card.id;
  const stopped = stoppedIn(detail, c);
  if (!stopped)
    return (
      <Chip
        icon="problems"
        label={c.text}
        note={tx("Failed")}
        bad
        tip={c.text}
        onOpen={() => void openTaskSubView(task, "checks", { check: c.id })}
      />
    );
  const { file, title, step } = stopped;
  return (
    <Chip
      icon="api-flow"
      label={title || c.text}
      note={tx`step ${step + 1} failed`}
      bad
      tip={c.text}
      onOpen={() => void openTaskSubView(task, "flows", { path: file, check: c.id, step })}
    />
  );
}

const FAILED_SHOWN = 2;

/** The checks whose last run is what `m` tells: none for an earlier run of the same candidate. */
export function checkedIn(detail: TaskDetail, m: Message): TaskCheck[] {
  if (m.kind !== "result" || m.candidate === null) return [];
  const last = detail.messages.findLast((o) => o.kind === "result" && o.candidate === m.candidate);
  return last?.id === m.id ? detail.checks.filter((c) => c.candidate === m.candidate) : [];
}

export const failedIn = (checks: readonly TaskCheck[], m: Message): TaskCheck[] =>
  checks.filter((c) => checkState(c, m.candidate ?? undefined) === "failed");

export function Checked({ detail, message: m }: { detail: TaskDetail; message: Message }) {
  const tx = useTx();
  const checks = checkedIn(detail, m);
  const failed = failedIn(checks, m);
  const passed = checks.filter((c) => checkState(c, m.candidate ?? undefined) === "passed").length;
  const all = () => void openTaskSubView(detail.card.id, "checks");
  if (!failed.length)
    return (
      <Chip
        icon={passed === checks.length ? "test-passed" : "list"}
        label={tx("Checks")}
        note={tx`${passed} of ${checks.length} passed`}
        tip={tx("Open in Checks")}
        onOpen={all}
      />
    );
  return (
    <>
      {failed.slice(0, FAILED_SHOWN).map((c) => (
        <FailedCheck key={c.id} detail={detail} check={c} />
      ))}
      {failed.length > FAILED_SHOWN && (
        <button type="button" className={styles.link} onClick={all}>
          {tx`Show all ${failed.length} failed checks`}
        </button>
      )}
    </>
  );
}

/** How many files the Committer says it left out. */
export const leftOutIn = (m: Message): number =>
  /^Committer(?:-\d+)?$/.test(m.author) ? Number(/^Left out (\d+) files?\b/.exec(m.text)?.[1] ?? 0) : 0;

export function LeftOut({ task, count }: { task: number; count: number }) {
  const tx = useTx();
  return (
    <Chip
      icon="diff"
      label={tx("Left out")}
      note={count === 1 ? tx("1 file") : tx`${count} files`}
      tip={tx("Open in Changes")}
      onOpen={() => void openTaskSubView(task, "changes")}
    />
  );
}
