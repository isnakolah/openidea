/** What was changed, against where it started or against an earlier try. */
import { useMemo, useState } from "react";
import { useTx } from "@/platform/i18n";
import { isTauri, type Grant, type TaskDetail } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { Button, Icon, SegmentedControl, Spinner } from "@/ui";
import { editorService } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { clock } from "../shared/format";
import { CodeText } from "../shared/ui";
import { useFactory } from "../store";
import { currentCandidate, inFolder, waitingDecision } from "./places";
import { parsePatch, type PatchFile } from "./patch";
import { PatchView } from "./PatchView";
import { useRead } from "./proof";
import { openTaskSubView } from "./taskViews";
import styles from "./task.module.css";

/** One side of a comparison: a candidate, or the commit the work started from. */
interface Side {
  commit: string;
  label: string;
}

/** The whole file on both sides, in the editor's own diff. */
function openDiff(file: PatchFile, from: Side, to: Side, root: string) {
  const path = `${root}/${file.path}`;
  const absent = (label: string) => ({ type: "text", text: "", label, absent: true });
  void editorService().openInput(
    {
      kind: "diff",
      key: `factory.diff:${from.commit}:${to.commit}:${file.path}`,
      path,
      data: {
        path,
        left:
          file.state === "added"
            ? absent(from.label)
            : {
                type: "rev",
                rev: from.commit,
                label: from.label,
                ...(file.from ? { path: `${root}/${file.from}` } : {}),
              },
        right: file.state === "deleted" ? absent(to.label) : { type: "rev", rev: to.commit, label: to.label },
        title: `${file.path.split("/").pop()} (${from.label} ↔ ${to.label})`,
      },
    },
    { focus: true },
  );
}

function FileChange({ file, from, to, open: first }: { file: PatchFile; from: Side | null; to: Side; open: boolean }) {
  const [open, setOpen] = useState(first);
  const root = useProject((s) => s.project?.root);
  return (
    <section className={styles.fileChange}>
      <header>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
          <code>{file.from ? `${file.from} → ${file.path}` : file.path}</code>
          <span className={styles.passed}>+{file.added}</span>
          <span className={styles.failed}>−{file.removed}</span>
        </button>
        {from && root && isTauri() && !file.binary && (
          <Button size="small" variant="ghost" onClick={() => openDiff(file, from, to, root)}>
            Open in the Diff Editor
          </Button>
        )}
      </header>
      {open && (
        <div className={styles.fileBody}>
          <PatchView file={file} />
        </div>
      )}
    </section>
  );
}

/** Files opened at once; the others open one by one. */
const OPEN_FILES = 12;

interface PatchFilesProps {
  detail: TaskDetail;
  letter: string;
  against: string | null;
  /** Only the files' names and counts, until one is opened. */
  folded?: boolean;
  /** Only the file or folder this names. */
  only?: string;
}

export function PatchFiles({ detail, letter, against, folded, only }: PatchFilesProps) {
  const tx = useTx();
  const to = detail.candidates.find((c) => c.letter === letter);
  const other = detail.candidates.find((c) => c.letter === against);
  const read = useRead(`${detail.card.id}:${letter}:${against ?? ""}`, () =>
    factoryClient().candidateDiff(detail.card.id, letter, against),
  );
  const files = useMemo(() => {
    const all = read.state === "ready" ? parsePatch(read.data) : [];
    return only ? all.filter((f) => inFolder(f.path, only) || (!!f.from && inFolder(f.from, only))) : all;
  }, [read, only]);
  if (read.state === "loading")
    return (
      <div className={styles.waiting}>
        <Spinner size={16} />
      </div>
    );
  if (read.state === "failed") return <p className={styles.quiet}>{tx`Can't read the changes: ${read.why}`}</p>;
  if (!files.length || !to)
    return (
      <p className={styles.quiet}>{only ? tx`${only} is the same in both.` : tx("Nothing changed between them.")}</p>
    );
  // Without another candidate the patch is against the commit the work started from.
  const start = to.base ? { commit: to.base, label: tx("Where it started") } : null;
  const from = other ? { commit: other.commit, label: other.letter } : against === null ? start : null;
  return files.map((f, i) => (
    <FileChange
      key={f.path}
      file={f}
      from={from}
      to={{ commit: to.commit, label: letter }}
      open={!folded && i < OPEN_FILES}
    />
  ));
}

/** Only what was edited under one access the Lead gave. */
function GrantChanges({ detail, grant, letter, against }: { grant: Grant } & Omit<ChangesPageProps, "grant">) {
  const tx = useTx();
  const who = grant.answeredBy === "You" ? tx("you") : tx("the Lead");
  const { endedMs, state } = grant;
  const end =
    endedMs === null ? grant.until : state === "revoked" ? tx`revoked ${clock(endedMs)}` : tx`ended ${clock(endedMs)}`;
  return (
    <div className={styles.document}>
      <h1>{grant.target}</h1>
      <div className={styles.tags}>
        <span>{tx`Edited under a grant from ${who} · ${end}`}</span>
        {letter && <span>{tx`Try ${letter}`}</span>}
      </div>
      {letter ? (
        <PatchFiles detail={detail} letter={letter} against={against} only={grant.target} />
      ) : (
        <p className={styles.quiet}>{tx("What was changed there shows here once it is built.")}</p>
      )}
    </div>
  );
}

/** Before anything was handed over: the change a question proposes, if one waits. */
function SoFar({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const all = useFactory((s) => s.factory?.decisions);
  const diff = waitingDecision(detail, all ?? [])?.diff;
  const files = useMemo(() => (diff ? parsePatch(diff) : []), [diff]);
  if (!files.length) return <p className={styles.lost}>{tx("What changes shows here once it is built.")}</p>;
  return (
    <div className={styles.document}>
      <h1>{tx("The proposed change")}</h1>
      <p className={styles.quiet}>{tx("Nothing is changed until you answer.")}</p>
      {files.map((f) => (
        <FileChange key={f.path} file={f} from={null} to={{ commit: "", label: tx("Proposed") }} open />
      ))}
    </div>
  );
}

interface ChangesPageProps {
  detail: TaskDetail;
  letter?: string;
  against: string | null;
  /** The access whose changes alone are shown. */
  grant?: string;
}

export function ChangesPage({ detail, letter, against, grant: id }: ChangesPageProps) {
  const tx = useTx();
  const grant = detail.grants.find((g) => g.id === id);
  if (grant) return <GrantChanges detail={detail} grant={grant} letter={letter} against={against} />;
  const to = detail.candidates.find((c) => c.letter === letter) ?? currentCandidate(detail);
  if (!to) return <SoFar detail={detail} />;
  const earlier = detail.candidates.filter((c) => c.round < to.round);
  const round = detail.rounds.find((r) => r.number === to.round);
  return (
    <div className={styles.document}>
      <h1>{against ? tx`What changed from try ${against} to ${to.letter}` : tx("What changed")}</h1>
      <div className={styles.tags}>
        <code>{to.commit.slice(0, 7)}</code>
        {earlier.length > 0 && (
          <SegmentedControl
            aria-label={tx("Compare with")}
            value={against ?? ""}
            options={[
              { value: "", label: tx("Where it started") },
              ...earlier.map((c) => ({ value: c.letter, label: tx`Try ${c.letter}` })),
            ]}
            onChange={(v) =>
              void openTaskSubView(detail.card.id, "changes", { letter: to.letter, against: v || null })
            }
          />
        )}
      </div>
      {against && round && round.changed.length > 0 && (
        <ul className={styles.changedLines}>
          {round.changed.map((c) => (
            <li key={c.what}>
              <span>
                <CodeText>{c.what}</CodeText>
              </span>
              {c.before !== null && <del>{c.before}</del>}
              {c.after !== null && <ins>{c.after}</ins>}
            </li>
          ))}
        </ul>
      )}
      <PatchFiles detail={detail} letter={to.letter} against={against} />
    </div>
  );
}
