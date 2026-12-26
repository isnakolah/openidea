/** The checks of a task: its tests as the Run tool window shows a run, and what they covered of its change. */
import clsx from "clsx";
import { useEffect, useMemo } from "react";
import { executeAction } from "@/platform/actions";
import { t, useTx } from "@/platform/i18n";
import type { TaskDetail } from "@/platform/ipc";
import { shortcutLabel } from "@/platform/keymap";
import { useProject } from "@/platform/project";
import { IconButton, MotionGroup, Spinner, Toolbar, tooltipAttrs } from "@/ui";
import { recordedTests } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { useSaySeen } from "../place/seen";
import { clock, whenShort } from "../shared/format";
import { useLeft } from "../shared/left";
import { useFactory } from "../store";
import { useChecksView } from "./checksActions";
import {
  addedTests,
  canRunAgain,
  checksNow,
  countOf,
  filesOf,
  firstRow,
  readRun,
  rowForCheck,
  rowsOf,
  rowWith,
  runsOf,
  tallyOf,
  whoIn,
  type ReadRun,
} from "./checksModel";
import { coverageOf, percentOf } from "./coverage";
import { CoveragePane } from "./CoveragePane";
import { currentCandidate } from "./places";
import { readProof, useRead } from "./proof";
import { parsePatch } from "./patch";
import { useElsewhereRoot } from "./commit/tops";
import { RowPane } from "./RowPane";
import { useTaskSubViewAt } from "./taskViews";
import { TestsTree } from "./TestsTree";
import { took } from "./took";
import styles from "./checks.module.css";

const NO_RUNS: ReadonlyMap<string, ReadRun> = new Map();

/** The test runs the checks have as proof, read as the test tree reads one. */
function useRuns(detail: TaskDetail): { runs: ReadonlyMap<string, ReadRun>; reading: boolean } {
  const digests = runsOf(detail);
  const reader = recordedTests();
  const read = useRead(digests.length && reader ? digests.join(" ") : null, async () => {
    const logs = detail.checks.flatMap((c) => c.proof);
    const found = await Promise.all(
      digests.map(async (digest) => {
        const proof = logs.find((p) => p.digest === digest)!;
        // One that can't be read still stands in its check, where it says why.
        const text = await readProof(digest).then(
          (d) => d.text,
          () => null,
        );
        return text === null ? null : readRun(proof, text, reader!);
      }),
    );
    return new Map(found.flatMap((r) => (r ? [[r.proof.digest, r] as const] : [])));
  });
  return read.state === "ready"
    ? { runs: read.data, reading: false }
    : { runs: NO_RUNS, reading: read.state === "loading" && digests.length > 0 && reader !== null };
}

/** Tells the tests the newest candidate adds, once its change is read. */
function useAdded(detail: TaskDetail) {
  const candidate = currentCandidate(detail);
  const task = detail.card.id;
  const read = useRead(candidate ? `${task}:${candidate.letter}:${candidate.commit}` : null, () =>
    factoryClient().candidateDiff(task, candidate!.letter, null),
  );
  const patch = read.state === "ready" ? read.data : "";
  return useMemo(() => addedTests(parsePatch(patch)), [patch]);
}

/** What the newest candidate's checks covered; `data` is `null` when none of them left a report. */
function useCovered(detail: TaskDetail) {
  const letter = currentCandidate(detail)?.letter ?? null;
  const latest = Math.max(0, ...detail.checks.map((c) => c.atMs ?? 0));
  const read = useRead(letter && `${detail.card.id}:${letter}:${latest}`, () =>
    factoryClient().coverage(detail.card.id, letter!),
  );
  const data = read.state === "ready" ? read.data : null;
  const covered = useMemo(() => data && coverageOf(data), [data]);
  return { letter, read, data, covered };
}

function Segment({
  label,
  count,
  bad,
  on,
  onPick,
}: {
  label: string;
  count: string | null;
  bad?: boolean;
  on: boolean;
  onPick: () => void;
}) {
  return (
    <button type="button" className={styles.segment} aria-pressed={on} onClick={onPick}>
      {label}
      {count !== null && <span className={clsx(bad && styles.bad)}>{count}</span>}
    </button>
  );
}

export function ChecksPage({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const task = detail.card.id;
  const factory = useFactory((s) => s.factory);
  const project = useProject((s) => s.project?.root ?? "");
  const { mode, passed: showPassed } = useChecksView();
  const at = useTaskSubViewAt(task);
  const place = `checks:${factory?.projectId ?? ""}:${task}`;
  const [picked, setPicked] = useLeft<{ check: string } | { row: string } | null>(`${place}:picked`, null);
  /** The row beside the list; a row that only holds more of them leaves it as it was. */
  const [beside, setBeside] = useLeft<string | null>(`${place}:beside`, null);
  const { runs, reading } = useRuns(detail);
  const { letter, read, data, covered } = useCovered(detail);
  const folder = data?.folder;
  // Before its worktree is there, a task in another repository has its files in that repository.
  const home = useElsewhereRoot(detail) ?? project;
  const files = useMemo(() => filesOf(detail, home, folder), [detail, home, folder]);

  // Opened from a check or a run: that one is shown.
  const [opened, setOpened] = useLeft<typeof at>(`${place}:opened`, null);
  if (opened !== at) {
    setOpened(at);
    if (at?.check) setPicked({ check: at.check });
  }
  useEffect(() => {
    if (at?.check) useChecksView.setState({ mode: "tests" });
  }, [at]);

  const added = useAdded(detail);
  const all = useMemo(() => rowsOf(detail, runs, { added }), [detail, runs, added]);
  const rows = useMemo(
    () => (showPassed ? all : rowsOf(detail, runs, { added, passed: false })),
    [all, detail, runs, added, showPassed],
  );
  // What was asked for shows even while what passed is left out of the list.
  const chosen = picked && ("check" in picked ? rowForCheck(all, picked.check) : rowWith(all, picked.row));
  const selected = chosen ?? firstRow(rows);
  const shown = selected?.kind === "more" ? (beside && rowWith(all, beside)) || firstRow(rows) : selected;

  const tests = countOf(all);
  const spent = [...runs.values()].reduce((sum, r) => sum + (r.recorded.durationMs ?? 0), 0);
  const checks = tallyOf(detail);
  // Some runners name only what failed, and count the rest.
  const most = [...runs.values()]
    .map(({ recorded: { passed, failed } }) => ({ passed, failed, total: passed + failed }))
    .reduce((a, b) => (b.total > a.total ? b : a), tests);
  const counted = most.total > 0 ? most : checks;
  const failed = Math.max(tests.failed, checks.failed);
  const latest = checksNow(detail)
    .filter((c) => c.state !== "notRun" && c.check.by && c.check.atMs)
    .reduce<{ by: string; atMs: number } | null>(
      (last, { check }) => (last && last.atMs >= check.atMs! ? last : { by: check.by!, atMs: check.atMs! }),
      null,
    );
  const percent = covered && percentOf(covered.covered, covered.lines);
  const wholePercent = covered && percentOf(covered.whole.covered, covered.whole.total);
  const again = canRunAgain(detail, factory);
  const notNow = tx("Checks run again while the newest candidate is being tested");
  const coverage = mode === "coverage";
  useSaySeen(`task:${task}:checks`, tx(coverage ? "Coverage" : "Tests"));

  return (
    <div className={styles.view} data-factory-checks={task}>
      <Toolbar aria-label="Checks" className={styles.toolbar}>
        <Segment
          label={tx("Tests")}
          count={
            failed ? t("factory.check.failedCount", { count: failed }) : counted.total ? String(counted.total) : null
          }
          bad={failed > 0}
          on={!coverage}
          onPick={() => useChecksView.setState({ mode: "tests" })}
        />
        <Segment
          label={tx("Coverage")}
          count={percent === null ? null : `${percent}%`}
          on={coverage}
          onPick={() => useChecksView.setState({ mode: "coverage" })}
        />
        <span className={styles.separator} />
        <IconButton
          icon="rerun"
          title={again ? tx("Rerun") : notNow}
          aria-label={tx("Rerun")}
          shortcut={shortcutLabel("run.rerun")}
          disabled={!again}
          onClick={() => void executeAction("factory.checks.rerun", { task })}
        />
        <IconButton
          icon="rerun"
          tone="danger"
          title={again ? tx("Rerun Failed Tests") : notNow}
          aria-label={tx("Rerun Failed Tests")}
          shortcut={shortcutLabel("run.rerunFailed")}
          disabled={!again || checks.failed === 0}
          onClick={() => void executeAction("factory.checks.rerunFailed", { task })}
        />
        {!coverage && (
          <IconButton
            icon="test-show-passed"
            title="Show Passed"
            pressed={showPassed}
            onClick={() => useChecksView.setState({ passed: !showPassed })}
          />
        )}
        <span className={styles.space} />
        {coverage ? (
          covered && (
            <>
              <span className={styles.sum}>
                {percent === null
                  ? tx("No changed line is in the report")
                  : covered.branchesMissed === 0
                    ? tx`${percent}% of changed lines`
                    : covered.branchesMissed === 1
                      ? tx`${percent}% of changed lines, 1 branch missed`
                      : tx`${percent}% of changed lines, ${covered.branchesMissed} branches missed`}
              </span>
              {wholePercent !== null && <span className={styles.by}>{tx`whole project ${wholePercent}%`}</span>}
            </>
          )
        ) : (
          <>
            <span className={clsx(styles.sum, failed > 0 && styles.bad)} role="status">
              {failed > 0
                ? tx`${counted.passed} passed, ${failed} failed`
                : counted.passed > 0 && tx`${counted.passed} passed`}
            </span>
            {latest && (
              <span className={styles.by} {...tooltipAttrs(whenShort(latest.atMs), undefined, true)}>
                {[whoIn(detail, latest.by), clock(latest.atMs), spent > 0 && took(spent)]
                  .filter(Boolean)
                  .join(t("factory.comma"))}
              </span>
            )}
          </>
        )}
      </Toolbar>
      {coverage ? (
        <CoveragePane task={task} letter={letter} read={read} data={data} covered={covered} files={files} />
      ) : !detail.checks.length ? (
        <p className={styles.empty}>{tx("This task has no checks yet")}</p>
      ) : reading ? (
        <div className={styles.waiting}>
          <Spinner size={18} />
        </div>
      ) : (
        <MotionGroup
          className={styles.body}
          when={checksNow(detail)
            .map(({ check, state }) => `${check.id} ${state}`)
            .join("\n")}
        >
          <TestsTree
            rows={rows}
            selected={selected?.key ?? null}
            files={files}
            onPick={(row) => {
              setPicked({ row: row.key });
              if (row.kind === "more") setBeside(shown?.key ?? null);
            }}
          />
          {shown && shown.kind !== "more" && (
            <RowPane key={shown.key} detail={detail} row={shown} runs={runs} files={files} />
          )}
        </MotionGroup>
      )}
    </div>
  );
}
