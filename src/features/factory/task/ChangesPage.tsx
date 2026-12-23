/** What was changed, against where it started or against an earlier try. */
import clsx from "clsx";
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { diffInput, diffInputAtCaret, withChain, type DiffData, type DiffSide } from "@/features/vcs/diffInput";
import { loadDiffOptions } from "@/features/vcs/diffOptions";
import { tx, useTx } from "@/platform/i18n";
import { isTauri, type Candidate, type Grant, type Round, type TaskDetail } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { basename, useProject } from "@/platform/project";
import { hasInvokeRoute } from "@/platform/tauriCore";
import { Button, Icon, IconButton, Select, Spinner, tooltipAttrs } from "@/ui";
import { editorService, useLineCoverage } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { useSaySeen } from "../place/seen";
import { clock } from "../shared/format";
import { worded } from "../shared/hostWords";
import { CodeText } from "../shared/ui";
import { useFactory } from "../store";
import { CHANGES_CONTEXT, type ChangesContext } from "./changesDiff";
import { changesThreads, fileNamed } from "./changesThreads";
import { toggleComments, toggleCoverage, useChangesPlace, useChangesView, type ChangesPlace } from "./changesView";
import { currentCandidate, inFolder, waitingDecision } from "./places";
import { parsePatch, type PatchFile } from "./patch";
import { PatchView } from "./PatchView";
import { useRead } from "./proof";
import { useWork, type Work } from "./workSoFar";
import styles from "./changes.module.css";
import page from "./task.module.css";

const DiffEditor = lazy(() => import("@/features/vcs/DiffEditor").then((m) => ({ default: m.DiffEditor })));

/** One side of a comparison: a candidate, the commit the work started from, or the files as they are now. */
interface Side {
  commit: string;
  label: string;
  badge?: string;
  /** What the files hold that are in no commit yet, by path. */
  now?: ReadonlyMap<string, string>;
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
        ? absent(tx`${to.label} (deleted)`)
        : to.now?.has(file.path)
          ? { type: "text", text: to.now.get(file.path)!, label: to.label, labelDetail: to.badge }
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

interface FileChangeProps {
  file: PatchFile;
  from: Side | null;
  to: Side;
  open: boolean;
  /** A link asked for this file: it opens and comes into view, at `line` if it names one. */
  asked?: { line?: number; turn: number };
}

function FileChange({ file, from, to, open: first, asked }: FileChangeProps) {
  const [open, setOpen] = useState(first);
  const root = useProject((s) => s.project?.root);
  const section = useRef<HTMLElement>(null);
  const { line, turn } = asked ?? {};
  const [followed, setFollowed] = useState<number>();
  if (turn !== followed) {
    setFollowed(turn);
    if (turn !== undefined) setOpen(true);
  }
  useEffect(() => {
    if (turn === undefined) return;
    const at = line && section.current?.querySelector(`[data-line="${line}"]`);
    if (at) at.scrollIntoView({ block: "center" });
    else section.current?.scrollIntoView({ block: "start" });
  }, [turn, line]);
  return (
    <section ref={section} className={page.fileChange}>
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
          <PatchView file={file} asked={line} />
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
  /** The file a link asked for. */
  place?: Pick<ChangesPlace, "path" | "line" | "turn">;
}

export function PatchFiles({ detail, letter, against, folded, only, place }: PatchFilesProps) {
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
  const names = files.map((f) => f.path);
  const asked = place?.path && fileNamed(place.path, names);
  return files.map((f, i) => (
    <FileChange
      key={f.path}
      file={f}
      from={from}
      to={{ commit: to.commit, label: letter }}
      open={!folded && i < OPEN_FILES}
      asked={place && f.path === asked ? place : undefined}
    />
  ));
}

/** Nothing was handed over or worked on yet: the change a question proposes, if one waits. */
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

/** Narrower than this, two panes leave no line readable: the difference reads in one. */
const TWO_PANES = 640;

function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setNarrow(el.clientWidth > 0 && el.clientWidth < TWO_PANES);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, narrow] as const;
}

interface FilesDiffProps {
  detail: TaskDetail;
  /** The try it shows; empty for work that is not handed over. */
  letter: string;
  files: readonly PatchFile[];
  from: Side;
  to: Side;
  root: string;
  /** The folder that holds the shown files, when they are the newest. */
  checkout: string | null;
  place: ChangesPlace;
  go: (to: Partial<ChangesPlace>) => void;
  narrow: boolean;
  options?: ReactNode;
}

/** The changed files in the IDE's diff viewer, with what was said about their lines. */
function FilesDiff({ detail, letter, files, from, to, root, checkout, place, go, narrow, options }: FilesDiffProps) {
  const tx = useTx();
  const task = detail.card.id;
  const names = useMemo(() => files.map((f) => f.path), [files]);
  const items = useMemo(
    () =>
      files.map((file): DiffData => {
        const { path } = file;
        const context: ChangesContext = { kind: CHANGES_CONTEXT, task, letter, path, files: names, checkout };
        return {
          ...diffOf(
            file,
            { commit: from.commit, label: from.label },
            { commit: to.commit, label: to.label, badge: to.badge, now: to.now },
            root,
          ),
          ...(checkout ? { source: `${checkout}/${path}` } : {}),
          context,
          embedded: true,
          namesFile: true,
          pictures: true,
        };
      }),
    [files, names, task, letter, checkout, root, from.commit, from.label, to.commit, to.label, to.badge, to.now],
  );

  const { line, reveal, turn, back } = place;
  const named = place.path ? fileNamed(place.path, names) : null;
  const index = named === null ? 0 : names.indexOf(named);
  const file = names[index];
  useSaySeen(`task:${task}:changes`, file ? tx`Changes, ${basename(file)}` : null);
  const input = useMemo(() => {
    const data = {
      ...withChain(items, index),
      // The choice of two panes is kept for when they fit.
      mode: narrow ? "unified" : loadDiffOptions().mode,
    } satisfies DiffData;
    if (back) return diffInputAtCaret(diffInput(data));
    // `reveal` beside a line also puts the keyboard there.
    return diffInput(line && named ? { ...data, line: line - 1, reveal: "first" } : { ...data, reveal });
  }, [items, index, named, reveal, line, back, narrow]);

  return (
    <DiffEditor
      key={turn}
      input={input}
      // A file that was only renamed, or that is no text, is a part of the change too.
      skipUnchangedFiles={false}
      onNeighbour={(next) => go({ path: names[items.findIndex((d) => d.path === next.path)], reveal: next.reveal })}
      toolbarOptions={<LineToggles detail={detail} letter={letter} files={names} file={file} checkout={checkout} />}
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
  file,
  checkout,
}: {
  detail: TaskDetail;
  letter: string;
  files: readonly string[];
  /** The file that is shown. */
  file: string | undefined;
  checkout: string | null;
}) {
  const tx = useTx();
  const { comments, coverage } = useChangesView();
  const count = useMemo(() => changesThreads(detail, letter, files).length, [detail, letter, files]);
  const coverageOf = useLineCoverage((s) => s.of);
  const has = (f: string) => !!coverageOf && !!checkout && !!coverageOf(`${checkout}/${f}`);
  // The choice is for all the files, so it can be made beside one that has none.
  const measured = files.some(has);
  const coverageTitle = !measured
    ? tx("Show Coverage: run the tests with coverage in the worktree first")
    : file && has(file)
      ? tx("Show Coverage")
      : tx("Show Coverage: this file has none");
  return (
    <>
      <IconButton
        icon="toolwindow-coverage"
        title={coverageTitle}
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

/** Which grant the shown edits were made under, and the way to the rest. */
function GrantLine({ grant, letter, onAll }: { grant: Grant; letter?: string; onAll?: () => void }) {
  const tx = useTx();
  const who = grant.answeredBy === "You" ? tx("you") : tx("the Lead");
  const { endedMs, state } = grant;
  const end =
    endedMs === null
      ? worded(grant.until)
      : state === "revoked"
        ? tx`revoked ${clock(endedMs)}`
        : tx`ended ${clock(endedMs)}`;
  return (
    <div className={clsx(styles.about, styles.only)}>
      <code>{grant.target}</code>
      <span>{tx`Edited under a grant from ${who} · ${end}`}</span>
      {letter && <span>{tx`Try ${letter}`}</span>}
      {onAll && (
        <Button size="small" variant="ghost" onClick={onAll}>
          Show All Changes
        </Button>
      )}
    </div>
  );
}

/** An earlier try is shown: it says so, and leads to the one that counts. */
function EarlierLine({ candidate, onLatest }: { candidate: Candidate; onLatest: () => void }) {
  const tx = useTx();
  return (
    <div className={clsx(styles.about, styles.only)}>
      <span>{tx`Try ${candidate.letter}, handed over ${clock(candidate.atMs)}. A later one replaced it.`}</span>
      <Button size="small" variant="ghost" onClick={onLatest}>
        Show the Latest Try
      </Button>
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

interface CandidateChangesProps {
  detail: TaskDetail;
  candidate: Candidate;
  grant?: Grant;
  place: ChangesPlace;
  go: (to: Partial<ChangesPlace>) => void;
}

function CandidateChanges({ detail, candidate, grant, place, go }: CandidateChangesProps) {
  const tx = useTx();
  const root = useProject((s) => s.project?.root);
  const [view, narrow] = useNarrow();
  const { card, candidates, workspace } = detail;
  const { letter } = candidate;
  const { against } = place;
  const read = useRead(`${card.id}:${letter}:${against ?? ""}`, () =>
    factoryClient().candidateDiff(card.id, letter, against),
  );
  const only = grant?.target;
  const files = useMemo(
    () => (read.state === "ready" ? parsePatch(read.data).filter((f) => !only || isWithin(f, only)) : []),
    [read, only],
  );
  const current = currentCandidate(detail);
  const other = candidates.find((c) => c.letter === against);
  const earlier = candidates.filter((c) => c.round < candidate.round);
  // What it is compared with now is always among the choices.
  const choices = !other || earlier.includes(other) ? earlier : [...earlier, other];
  const start = candidate.base
    ? { commit: candidate.base, label: card.pullRequest?.target ?? tx("Where it started") }
    : null;
  const from = other ? { commit: other.commit, label: tx`Try ${other.letter}` } : against === null ? start : null;
  const named = candidate.branch || tx`Try ${letter}`;
  const to: Side = {
    commit: candidate.commit,
    label: candidate.branch && candidate !== current ? `${tx`Try ${letter}`} · ${named}` : named,
    // The task's own checkout stands on its newest candidate.
    badge: workspace.state === "ready" && candidate === current ? tx("worktree") : undefined,
  };
  const compare = !grant && choices.length > 0 && (
    <Select
      aria-label={tx("Compare with")}
      value={against ?? ""}
      options={[
        { value: "", label: tx("Where it started") },
        ...choices.map((c) => ({ value: c.letter, label: tx`Try ${c.letter}` })),
      ]}
      // The diff is read again under the list, so the keyboard goes on in it.
      onChange={(v) => go({ against: v || null, reveal: "first" })}
    />
  );
  const round = against ? detail.rounds.find((r) => r.number === candidate.round) : undefined;
  const whole = files.length > 0 && from && root && (isTauri() || hasInvokeRoute());
  return (
    <div ref={view} className={styles.view}>
      {grant && (
        <GrantLine
          grant={grant}
          letter={letter}
          onAll={() => go({ letter: undefined, against: null, grant: undefined, reveal: "first" })}
        />
      )}
      {!grant && candidate !== current && (
        <EarlierLine candidate={candidate} onLatest={() => go({ letter: undefined, against: null, reveal: "first" })} />
      )}
      {round && round.changed.length > 0 && <RoundLines round={round} />}
      {read.state === "loading" ? (
        <Reading />
      ) : whole ? (
        <Suspense fallback={<Reading />}>
          <FilesDiff
            detail={detail}
            letter={letter}
            files={files}
            from={from}
            to={to}
            root={root}
            checkout={to.badge ? workspace.path : null}
            place={place}
            go={go}
            narrow={narrow}
            options={compare}
          />
        </Suspense>
      ) : (
        <div className={page.document}>
          {compare && <div>{compare}</div>}
          <PatchFiles detail={detail} letter={letter} against={against} only={only} place={place} />
        </div>
      )}
    </div>
  );
}

/** What the changed files hold now. */
async function readNow(files: readonly PatchFile[], checkout: string): Promise<ReadonlyMap<string, string>> {
  const there = files.filter((f) => f.state !== "deleted");
  const texts = await Promise.all(there.map((f) => factoryClient().readFile(`${checkout}/${f.path}`)));
  return new Map(there.map((f, i) => [f.path, texts[i]!]));
}

interface WorkChangesProps {
  detail: TaskDetail;
  work: Work;
  place: ChangesPlace;
  go: (to: Partial<ChangesPlace>) => void;
}

/**
 * What is built so far, to read. It stays as it was when it was opened, so that no line moves under
 * the reader; what was written since is one press away.
 */
function WorkChanges({ detail, work: newest, place, go }: WorkChangesProps) {
  const tx = useTx();
  const root = useProject((s) => s.project?.root);
  const [work, setWork] = useState(newest);
  const [view, narrow] = useNarrow();
  const { card, workspace } = detail;
  const checkout = workspace.path!;
  const { files } = work;
  // Without the text of every file the patch alone is shown.
  const whole = root && (isTauri() || hasInvokeRoute()) && !files.some((f) => f.binary);
  const now = useRead(whole ? `${card.id}\n${work.diff}` : null, () => readNow(files, checkout));
  const target = card.pullRequest?.target;
  return (
    <div ref={view} className={styles.view}>
      <div className={clsx(styles.about, styles.only)}>
        <span>{tx("Not finished. This is what the worktree holds so far, and nothing of it was handed over.")}</span>
        {newest.diff !== work.diff && (
          <Button size="small" variant="ghost" onClick={() => setWork(newest)}>
            Show What Was Written Since
          </Button>
        )}
      </div>
      {whole && now.state === "loading" ? (
        <Reading />
      ) : whole && now.state === "ready" ? (
        <Suspense fallback={<Reading />}>
          <FilesDiff
            detail={detail}
            letter=""
            files={files}
            from={{ commit: work.base, label: target ?? tx("Where it started") }}
            to={{ commit: "", label: workspace.branch ?? tx("worktree"), badge: tx("not finished"), now: now.data }}
            root={root}
            checkout={checkout}
            place={place}
            go={go}
            narrow={narrow}
          />
        </Suspense>
      ) : (
        <div className={page.document}>
          {files.map((f, i) => (
            <FileChange
              key={f.path}
              file={f}
              from={null}
              to={{ commit: "", label: tx("not finished") }}
              open={i < OPEN_FILES}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function ChangesPage({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const work = useWork(detail);
  const current = currentCandidate(detail);
  const [place, go] = useChangesPlace(detail.card.id, current?.letter);
  const grant = detail.grants.find((g) => g.id === place.grant);
  const candidate = detail.candidates.find((c) => c.letter === place.letter) ?? (grant ? undefined : current);
  if (candidate) return <CandidateChanges detail={detail} candidate={candidate} grant={grant} place={place} go={go} />;
  if (!grant && work) return <WorkChanges detail={detail} work={work} place={place} go={go} />;
  if (!grant) return <SoFar detail={detail} />;
  return (
    <div className={styles.view}>
      <GrantLine grant={grant} />
      <p className={page.lost}>{tx("What was changed there shows here once it is built.")}</p>
    </div>
  );
}
