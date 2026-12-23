/** The IDE's diff viewer as the Changes view of a task uses it, for the files of a try and for those of a sheet. */
import { lazy, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { diffInput, diffInputAtCaret, withChain, type DiffData, type DiffSide } from "@/features/vcs/diffInput";
import { loadDiffOptions } from "@/features/vcs/diffOptions";
import { tx, useTx } from "@/platform/i18n";
import type { TaskDetail } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Icon, IconButton, Spinner, tooltipAttrs } from "@/ui";
import { useLineCoverage } from "@/workbench/contributions";
import styles from "../changes.module.css";
import { changesThreads } from "../changesThreads";
import { toggleComments, toggleCoverage, useChangesView, type ChangesPlace } from "../changesView";
import type { PatchFile } from "../patch";
import page from "../task.module.css";

const DiffEditor = lazy(() => import("@/features/vcs/DiffEditor").then((m) => ({ default: m.DiffEditor })));

/** One side of a comparison: a candidate, the commit the work started from, or the files as they are now. */
export interface Side {
  commit: string;
  label: string;
  badge?: string;
  /** What the files hold that are in no commit yet, by path. */
  now?: ReadonlyMap<string, string>;
}

/** The whole file on both sides, for the IDE's diff viewer. */
export function diffOf(file: PatchFile, from: Side, to: Side, root: string): DiffData {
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

export const Reading = () => (
  <div className={page.waiting}>
    <Spinner size={16} />
  </div>
);

/** Narrower than this, two panes leave no line readable: the difference reads in one. */
const TWO_PANES = 640;

export function useNarrow() {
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

interface ItemsDiffProps {
  detail: TaskDetail;
  /** The try it shows; empty for work that is not handed over. */
  letter: string;
  items: readonly DiffData[];
  /** Which of `items` is shown. */
  index: number;
  /** The files whose lines were commented on, as the change names them. */
  files: readonly string[];
  /** The shown file, as the change names it. */
  file: string | undefined;
  /** The folder that holds the shown files, when they are the newest. */
  checkout: string | null;
  place: ChangesPlace;
  onShow: (index: number, reveal: DiffData["reveal"]) => void;
  narrow: boolean;
  options?: ReactNode;
  /** Said in the toolbar instead of "1/8 files". */
  counter?: string;
}

/** The changed files in the IDE's diff viewer, with what was said about their lines. */
export function ItemsDiff(props: ItemsDiffProps) {
  const { detail, letter, items, index, files, file, checkout, place, onShow, narrow, options, counter } = props;
  const { line, reveal, turn, back } = place;
  const input = useMemo(() => {
    const data = {
      ...withChain(items, index),
      // The choice of two panes is kept for when they fit.
      mode: narrow ? "unified" : loadDiffOptions().mode,
    } satisfies DiffData;
    if (back) return diffInputAtCaret(diffInput(data));
    // `reveal` beside a line also puts the keyboard there.
    return diffInput(line ? { ...data, line: line - 1, reveal: "first" } : { ...data, reveal });
  }, [items, index, reveal, line, back, narrow]);

  return (
    <DiffEditor
      key={turn}
      input={input}
      // A file that was only renamed, or that is no text, is a part of the change too.
      skipUnchangedFiles={false}
      counterText={counter}
      onNeighbour={(next) => {
        const to = diffInput(next).key;
        onShow(
          items.findIndex((d) => diffInput(d).key === to),
          next.reveal,
        );
      }}
      toolbarOptions={<LineToggles detail={detail} letter={letter} files={files} file={file} checkout={checkout} />}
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
        data-gives-way=""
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
