/** What was changed, against where it started or against an earlier try. */
import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import { diffInput, withChain, type DiffData, type DiffSide } from "@/features/vcs/diffInput";
import { useTx } from "@/platform/i18n";
import { isTauri, type Candidate, type Grant, type Round, type TaskDetail } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { useProject } from "@/platform/project";
import { hasInvokeRoute } from "@/platform/tauriCore";
import { Button, Icon, IconButton, Select, Spinner, tooltipAttrs } from "@/ui";
import { editorService, useLineCoverage } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { clock } from "../shared/format";
import { CodeText } from "../shared/ui";
import { useFactory } from "../store";
import { CHANGES_CONTEXT, type ChangesContext } from "./changesDiff";
import { changesThreads, fileNamed } from "./changesThreads";
import { toggleComments, toggleCoverage, useChangesView } from "./changesView";
import { currentCandidate, inFolder, waitingDecision } from "./places";
import { parsePatch, type PatchFile } from "./patch";
import { PatchView } from "./PatchView";
import { useRead } from "./proof";
import { useTaskSubViewAt } from "./taskViews";
import styles from "./changes.module.css";
import page from "./task.module.css";

const DiffEditor = lazy(() => import("@/features/vcs/DiffEditor").then((m) => ({ default: m.DiffEditor })));

/** One side of a comparison: a candidate, or the commit the work started from. */
interface Side {
  commit: string;
  label: string;
  badge?: string;
}

/** The whole file on both sides, for the IDE's diff viewer. */
function diffOf(file: PatchFile, from: Side, to: Side, root: string): DiffData {
  const path = `${root}/${file.path}`;
  const absent = (label: string): DiffSide => ({ type: "text", text: "", label, absent: true });
  return {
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
    right:
      file.state === "deleted"
        ? absent(to.label)
        : { type: "rev", rev: to.commit, label: to.label, ...(to.badge ? { badge: to.badge } : {}) },
    title: `${file.path.split("/").pop()} (${from.label} ↔ ${to.label})`,
    stat: { added: file.added, removed: file.removed },
  };
}

function openDiff(file: PatchFile, from: Side, to: Side, root: string) {
  const data = diffOf(file, from, to, root);
  void editorService().openInput(
    { kind: "diff", key: `factory.diff:${from.commit}:${to.commit}:${file.path}`, path: data.path, data },
    { focus: true },
  );
}

function FileChange({ file, from, to, open: first }: { file: PatchFile; from: Side | null; to: Side; open: boolean }) {
  const [open, setOpen] = useState(first);
  const root = useProject((s) => s.project?.root);
  return (
    <section className={page.fileChange}>
      <header>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
          <code>{file.from ? `${file.from} → ${file.path}` : file.path}</code>
          <span className={page.passed}>+{file.added}</span>
          <span className={page.failed}>−{file.removed}</span>
        </button>
        {from && root && isTauri() && !file.binary && (
          <Button size="small" variant="ghost" onClick={() => openDiff(file, from, to, root)}>
            Open in the Diff Editor
          </Button>
        )}
      </header>
      {open && (
        <div className={page.fileBody}>
          <PatchView file={file} />
        </div>
      )}
    </section>
  );
}

const Reading = () => (
  <div className={page.waiting}>
    <Spinner size={16} />
  </div>
);

/** Whether a changed file is, or was, in the file or folder that `target` names. */
const isWithin = (f: PatchFile, target: string) =>
  inFolder(f.path, target) || (f.from !== null && inFolder(f.from, target));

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
    return only ? all.filter((f) => isWithin(f, only)) : all;
  }, [read, only]);
  if (read.state === "loading") return <Reading />;
  if (read.state === "failed") return <p className={page.quiet}>{tx`Can't read the changes: ${read.why}`}</p>;
  if (!files.length || !to)
    return (
      <p className={page.quiet}>{only ? tx`${only} is the same in both.` : tx("Nothing changed between them.")}</p>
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

/** Before anything was handed over: the change a question proposes, if one waits. */
function SoFar({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const all = useFactory((s) => s.factory?.decisions);
  const diff = waitingDecision(detail, all ?? [])?.diff;
  const files = useMemo(() => (diff ? parsePatch(diff) : []), [diff]);
  if (!files.length) return <p className={page.lost}>{tx("What changes shows here once it is built.")}</p>;
  return (
    <div className={page.document}>
      <h1>{tx("The proposed change")}</h1>
      <p className={page.quiet}>{tx("Nothing is changed until you answer.")}</p>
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

/** The file in the viewer, and where in it. */
interface Shown {
  index: number;
  reveal?: DiffData["reveal"];
  /** 1-based. */
  line?: number;
  /** Counts what a link asked for: asking twice for a line goes there twice. */
  turn: number;
}

interface FilesDiffProps {
  detail: TaskDetail;
  candidate: Candidate;
  files: readonly PatchFile[];
  from: Side;
  to: Side;
  root: string;
  options?: ReactNode;
}

/** The changed files in the IDE's diff viewer, with what was said about their lines. */
function FilesDiff({ detail, candidate, files, from, to, root, options }: FilesDiffProps) {
  const task = detail.card.id;
  const { letter } = candidate;
  const names = useMemo(() => files.map((f) => f.path), [files]);
  const checkout = to.badge ? detail.workspace.path : null;
  const items = useMemo(
    () =>
      files.map((file) => {
        const { path } = file;
        const context: ChangesContext = { kind: CHANGES_CONTEXT, task, letter, path, files: names, checkout };
        return {
          ...diffOf(
            file,
            { commit: from.commit, label: from.label },
            { commit: to.commit, label: to.label, badge: to.badge },
            root,
          ),
          context,
          embedded: true,
        };
      }),
    [files, names, task, letter, checkout, root, from.commit, from.label, to.commit, to.label, to.badge],
  );

  const at = useTaskSubViewAt(task);
  const [asked, setAsked] = useState<typeof at>(null);
  const [shown, setShown] = useState<Shown>({ index: 0, turn: 0 });
  if (at !== asked) {
    setAsked(at);
    const path = at?.path ? fileNamed(at.path, names) : null;
    if (path !== null) setShown({ index: names.indexOf(path), line: at?.line, turn: shown.turn + 1 });
  }
  const { index, reveal, line, turn } = shown;
  const input = useMemo(() => {
    const data = withChain(items, Math.min(index, items.length - 1));
    // `reveal` beside a line also puts the keyboard there.
    return diffInput(line ? { ...data, line: line - 1, reveal: "first" } : { ...data, reveal });
  }, [items, index, reveal, line]);

  return (
    <DiffEditor
      key={turn}
      input={input}
      onNeighbour={(next) =>
        setShown((s) => ({ index: items.findIndex((d) => d.path === next.path), reveal: next.reveal, turn: s.turn }))
      }
      toolbarOptions={<LineToggles detail={detail} letter={letter} files={names} checkout={checkout} />}
      toolbarStatus={<PullRequestChip detail={detail} />}
      toolbarActions={options}
    />
  );
}

/** What is shown on the lines: coverage, and what was said about them. */
function LineToggles({
  detail,
  letter,
  files,
  checkout,
}: {
  detail: TaskDetail;
  letter: string;
  files: readonly string[];
  checkout: string | null;
}) {
  const tx = useTx();
  const { comments, coverage } = useChangesView();
  const members = useFactory((s) => s.factory?.members);
  const count = useMemo(() => changesThreads(detail, letter, files, members).length, [detail, letter, files, members]);
  const coverageOf = useLineCoverage((s) => s.of);
  const measured = !!coverageOf && !!checkout && files.some((f) => coverageOf(`${checkout}/${f}`));
  return (
    <>
      <IconButton
        icon="toolwindow-coverage"
        title={measured ? tx("Show Coverage") : tx("Show Coverage: run the tests with coverage in the worktree first")}
        size="small"
        pressed={coverage && measured}
        disabled={!measured}
        onClick={toggleCoverage}
      />
      <button
        type="button"
        className={styles.comments}
        aria-label={tx("Show Comments")}
        aria-pressed={comments}
        onClick={toggleComments}
        {...tooltipAttrs(
          count > 0
            ? tx`Show Comments: ${count} in these changes, from the team and the pull request`
            : tx("Show Comments"),
          undefined,
          true,
        )}
      >
        <Icon name="toolwindow-comments" size={16} />
        {count > 0 && <span>{count}</span>}
      </button>
    </>
  );
}

function PullRequestChip({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const pr = detail.card.pullRequest;
  if (!pr) return null;
  const tip =
    pr.state === "merged"
      ? tx`Pull request ${pr.id}, merged. Its comments are shown on their lines here`
      : pr.state === "abandoned"
        ? tx`Pull request ${pr.id}, abandoned. Its comments are shown on their lines here`
        : tx`Pull request ${pr.id}, open. Its comments are shown on their lines here`;
  return (
    <button
      type="button"
      className={styles.pullRequest}
      aria-label={tx`Pull request ${pr.id}`}
      disabled={!pr.url}
      onClick={() => pr.url && void openExternalUrl(pr.url)}
      {...tooltipAttrs(tip, undefined, true)}
    >
      <span className={styles.pullRequestIcon}>
        <Icon name="toolwindow-pull-requests" size={14} />
      </span>
      <code>{pr.id}</code>
    </button>
  );
}

/** Which grant the shown edits were made under. */
function GrantLine({ grant, letter }: { grant: Grant; letter?: string }) {
  const tx = useTx();
  const who = grant.answeredBy === "You" ? tx("you") : tx("the Lead");
  const { endedMs, state } = grant;
  const end =
    endedMs === null ? grant.until : state === "revoked" ? tx`revoked ${clock(endedMs)}` : tx`ended ${clock(endedMs)}`;
  return (
    <div className={styles.about}>
      <code>{grant.target}</code>
      <span>{tx`Edited under a grant from ${who} · ${end}`}</span>
      {letter && <span>{tx`Try ${letter}`}</span>}
    </div>
  );
}

/** What the round changed, in the team's words. */
function RoundLines({ round }: { round: Round }) {
  return (
    <div className={styles.about}>
      <ul>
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
    </div>
  );
}

function CandidateChanges({
  detail,
  candidate,
  against: asked,
  grant,
}: {
  detail: TaskDetail;
  candidate: Candidate;
  against: string | null;
  grant?: Grant;
}) {
  const tx = useTx();
  const root = useProject((s) => s.project?.root);
  const [against, setAgainst] = useState(asked);
  const { card, candidates, workspace } = detail;
  const { letter } = candidate;
  const read = useRead(`${card.id}:${letter}:${against ?? ""}`, () =>
    factoryClient().candidateDiff(card.id, letter, against),
  );
  const only = grant?.target;
  const files = useMemo(
    () => (read.state === "ready" ? parsePatch(read.data).filter((f) => !only || isWithin(f, only)) : []),
    [read, only],
  );
  const other = candidates.find((c) => c.letter === against);
  const earlier = candidates.filter((c) => c.round < candidate.round);
  const start = candidate.base
    ? { commit: candidate.base, label: card.pullRequest?.target ?? tx("Where it started") }
    : null;
  const from = other ? { commit: other.commit, label: tx`Try ${other.letter}` } : against === null ? start : null;
  const named = candidate.branch || tx`Try ${letter}`;
  const to: Side = {
    commit: candidate.commit,
    label: candidate.branch && candidates.length > 1 ? `${letter} · ${named}` : named,
    // The task's own checkout stands on its newest candidate.
    badge: workspace.state === "ready" && candidate === currentCandidate(detail) ? tx("worktree") : undefined,
  };
  const compare = !grant && earlier.length > 0 && (
    <Select
      aria-label={tx("Compare with")}
      value={against ?? ""}
      options={[
        { value: "", label: tx("Where it started") },
        ...earlier.map((c) => ({ value: c.letter, label: tx`Try ${c.letter}` })),
      ]}
      onChange={(v) => setAgainst(v || null)}
    />
  );
  const round = against ? detail.rounds.find((r) => r.number === candidate.round) : undefined;
  const whole = files.length > 0 && from && root && (isTauri() || hasInvokeRoute());
  return (
    <div className={styles.view}>
      {grant && <GrantLine grant={grant} letter={letter} />}
      {round && round.changed.length > 0 && <RoundLines round={round} />}
      {read.state === "loading" ? (
        <Reading />
      ) : whole ? (
        <Suspense fallback={<Reading />}>
          <FilesDiff
            key={`${letter}:${against ?? ""}`}
            detail={detail}
            candidate={candidate}
            files={files}
            from={from}
            to={to}
            root={root}
            options={compare}
          />
        </Suspense>
      ) : (
        <div className={page.document}>
          {compare && <div>{compare}</div>}
          <PatchFiles detail={detail} letter={letter} against={against} only={only} />
        </div>
      )}
    </div>
  );
}

export function ChangesPage({ detail, letter, against, grant: id }: ChangesPageProps) {
  const tx = useTx();
  const grant = detail.grants.find((g) => g.id === id);
  const candidate =
    detail.candidates.find((c) => c.letter === letter) ?? (grant ? undefined : currentCandidate(detail));
  if (candidate)
    return (
      <CandidateChanges
        key={`${candidate.letter}:${against ?? ""}:${id ?? ""}`}
        detail={detail}
        candidate={candidate}
        against={against}
        grant={grant}
      />
    );
  if (!grant) return <SoFar detail={detail} />;
  return (
    <div className={styles.view}>
      <GrantLine grant={grant} />
      <p className={page.lost}>{tx("What was changed there shows here once it is built.")}</p>
    </div>
  );
}
