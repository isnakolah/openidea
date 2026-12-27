/**
 * Azure DevOps pipelines, native: the approvals that wait, the runs of the workflow's project with
 * filters, and a picked run's stages, jobs and steps with the log of the step.
 */
import clsx from "clsx";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { AdoRun, AdoTimelineRecord } from "@/platform/ipc";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { Button, SearchField, Select, Spinner, tooltipAttrs } from "@/ui";
import { usePaneShown } from "@/workbench/contributions";
import { clockOrDay, useNow } from "../../shared/format";
import { ado, readError } from "../api";
import { pickInPipelines, usePicked } from "../open";
import { adoOps } from "../ops/api";
import { Attempts } from "../ops/Attempts";
import { PagedLog } from "../ops/PagedLog";
import { RunActions, RunPipeline, StageRetry } from "../ops/RunActions";
import { ApprovalRow } from "../parts/Approval";
import { Mark, runState, azStateWord, worst, type AzState } from "../parts/Mark";
import { tabTitle, useAzure, waitingApprovals } from "../store";
import { jobsOf, msOf, recordState, shortCommit, stagesOf, tasksOf, took } from "../timeline";
import styles from "./pipelines.module.css";

type Branch = "all" | "main" | "pullRequests";
/** The branch runs deliver from, named as it is. */
const MAIN = "main";

const RUNS = 50;
/** The list is read again this often while it shows; a running run's timeline more often. */
const RUNS_MS = 30_000;
const TIMELINE_MS = 15_000;

interface Devops {
  org: string;
  project: string;
}

interface Answer<T> {
  key: string;
  tick: number;
  value: T | null;
  error: string | null;
}

/** Reads `read` when `key` changes, when asked `again`, and every `everyMs` while `live`; the last good value stays. */
function useReading<T>(key: string | null, read: () => Promise<T>, everyMs: number, live: boolean) {
  const [tick, setTick] = useState(0);
  const [answer, setAnswer] = useState<Answer<T> | null>(null);
  const reader = useRef(read);
  useLayoutEffect(() => {
    reader.current = read;
  });
  const again = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    if (key === null) return;
    let current = true;
    reader.current().then(
      (value) => current && setAnswer({ key, tick, value, error: null }),
      (e: unknown) =>
        current && setAnswer((was) => ({ key, tick, value: was?.key === key ? was.value : null, error: readError(e) })),
    );
    return () => {
      current = false;
    };
  }, [key, tick]);
  useEffect(() => {
    if (key === null || !live) return;
    const timer = setInterval(again, everyMs);
    return () => clearInterval(timer);
  }, [key, live, everyMs, again]);
  // What was read for another run or filter is not shown under this one.
  const mine = answer !== null && answer.key === key ? answer : null;
  return { value: mine?.value ?? null, error: mine?.error ?? null, busy: mine?.tick !== tick, again };
}

export function PipelinesPage() {
  const tx = useTx();
  const devops = useProjectWorkflow((s) => s.workflow?.azureDevops ?? null);
  return (
    <section className={styles.page} aria-label={tabTitle("pipelines")}>
      {devops ? (
        <Pipelines devops={devops} />
      ) : (
        <p className={styles.say}>
          {tx(
            "Pipelines come from Azure DevOps, through the [azure_devops] section of .openidea/workflow.toml. This project has none.",
          )}
        </p>
      )}
    </section>
  );
}

function Pipelines({ devops }: { devops: Devops }) {
  const tx = useTx();
  const shown = usePaneShown();
  const paused = useAzure((s) => s.paused);
  const approvals = waitingApprovals(useAzure((s) => s.approvals.value));
  const { run: picked, definition } = usePicked();
  const [branch, setBranch] = useState<Branch>("all");
  const [text, setText] = useState("");
  const [find, setFind] = useState("");
  const key = `${devops.org}/${devops.project}/${branch}`;
  const runs = useReading(
    key,
    () => ado.runs(devops.org, devops.project, RUNS, branch === "main" ? MAIN : null),
    RUNS_MS,
    shown && !paused,
  );
  const all = useMemo(
    () => (runs.value ?? []).filter((r) => branch !== "pullRequests" || r.prId !== null),
    [runs.value, branch],
  );
  const definitions = useMemo(() => definitionsOf(all), [all]);
  const filtered = useMemo(() => {
    const words = text.trim().toLowerCase();
    return all.filter(
      (r) =>
        (definition === null || r.definitionId === definition) &&
        (!words ||
          [r.definitionName, r.number, r.sourceBranch, r.requestedFor, String(r.id), r.prId ? String(r.prId) : ""]
            .join(" ")
            .toLowerCase()
            .includes(words)),
    );
  }, [all, definition, text]);
  const lookFor = find.trim().toLowerCase();
  const listed = lookFor ? definitions.filter((d) => d.name.toLowerCase().includes(lookFor)) : definitions;
  const run = picked === null ? null : (all.find((r) => r.id === picked) ?? null);
  const pipeline = definition === null ? null : (definitions.find((d) => d.id === definition) ?? null);
  return (
    <>
      {approvals.length > 0 && (
        <section className={styles.panel} aria-label={tx("Approvals that wait")}>
          <h2 className={styles.heading}>
            {approvals.length === 1 ? tx("One approval waits for you") : tx`${approvals.length} approvals wait for you`}
          </h2>
          {approvals.map((a) => (
            <ApprovalRow key={a.id} approval={a} onRun={(id) => pickInPipelines({ run: id })} />
          ))}
        </section>
      )}
      <div className={styles.split}>
        <aside className={styles.pipelines} aria-label={tx("Pipelines")}>
          <SearchField
            value={find}
            onChange={setFind}
            placeholder={tx("Filter pipelines")}
            aria-label={tx("Filter pipelines")}
          />
          <div className={styles.pipelineList} role="group" aria-label={tx("Pipelines")}>
            <button
              type="button"
              className={styles.pipeline}
              aria-pressed={definition === null}
              onClick={() => pickInPipelines({ definition: null })}
            >
              <span className={styles.pipelineName}>{tx("All pipelines")}</span>
              <span className={styles.note}>{all.length}</span>
            </button>
            {listed.map((d) => (
              <button
                key={d.id}
                type="button"
                className={styles.pipeline}
                aria-pressed={definition === d.id}
                aria-label={tx`${d.name}: ${azStateWord(d.state)}`}
                onClick={() => pickInPipelines({ definition: definition === d.id ? null : d.id })}
                {...tooltipAttrs(d.name, undefined, true)}
              >
                <Mark state={d.state} iconOnly size={12} tip={null} label="" />
                <span className={styles.pipelineName}>{d.name}</span>
                <span className={styles.note}>{d.at === null ? "" : clockOrDay(d.at)}</span>
              </button>
            ))}
          </div>
        </aside>
        <div className={styles.main}>
          <div className={styles.filters}>
            <Select<Branch>
              value={branch}
              onChange={setBranch}
              aria-label={tx("Branch")}
              options={[
                { value: "all", label: "All branches" },
                { value: "main", label: MAIN, verbatim: true },
                { value: "pullRequests", label: "Pull requests" },
              ]}
            />
            <SearchField
              className={styles.find}
              value={text}
              onChange={setText}
              placeholder={tx("Filter runs")}
              aria-label={tx("Filter runs")}
            />
            <span className={styles.grow} />
            {runs.busy && <Spinner size={14} />}
            {pipeline && (
              <RunPipeline
                key={pipeline.id}
                devops={devops}
                pipeline={pipeline}
                branch={branch === "main" ? MAIN : (newestBranch(all, pipeline.id) ?? MAIN)}
                onDone={runs.again}
              />
            )}
            <Button size="small" icon="refresh" disabled={runs.busy} onClick={runs.again}>
              Read Again
            </Button>
          </div>
          {runs.error && (
            <p className={styles.problem} role="status">
              {tx`Azure DevOps could not be read: ${runs.error}`}
            </p>
          )}
          <RunList runs={filtered} picked={picked} reading={runs.value === null && runs.busy} />
          {picked !== null && <RunPanel key={picked} devops={devops} id={picked} run={run} onChanged={runs.again} />}
        </div>
      </div>
    </>
  );
}

interface Definition {
  id: number;
  name: string;
  state: AzState;
  /** When its newest run was queued. */
  at: number | null;
}

/** The branch the newest run of pipeline `id` came from, pull requests aside. */
function newestBranch(runs: readonly AdoRun[], id: number): string | null {
  return runs.find((r) => r.definitionId === id && !r.sourceBranch.startsWith("refs/pull/"))?.sourceBranch ?? null;
}

/** The pipelines of `runs`, by name, each with the state of its newest run. */
function definitionsOf(runs: readonly AdoRun[]): Definition[] {
  const seen = new Map<number, Definition>();
  for (const r of runs) {
    const at = msOf(r.queuedAt);
    const was = seen.get(r.definitionId);
    if (!was || (at ?? 0) > (was.at ?? 0))
      seen.set(r.definitionId, { id: r.definitionId, name: r.definitionName, state: runState(r), at });
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function RunList({ runs, picked, reading }: { runs: readonly AdoRun[]; picked: number | null; reading: boolean }) {
  const tx = useTx();
  const now = useNow(15_000);
  if (reading)
    return (
      <p className={styles.say} role="status">
        {tx("Reading the runs…")}
      </p>
    );
  if (!runs.length) return <p className={styles.say}>{tx("No run matches.")}</p>;
  return (
    <div className={styles.tableFrame}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col" className={styles.colRun}>
              {tx("Run")}
            </th>
            <th scope="col">{tx("Pipeline")}</th>
            <th scope="col">{tx("From")}</th>
            <th scope="col" className={styles.colWho}>
              {tx("Requested by")}
            </th>
            <th scope="col" className={styles.colTime}>
              {tx("Took")}
            </th>
            <th scope="col" className={styles.colTime}>
              {tx("When")}
            </th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => {
            const state = runState(r);
            const queued = msOf(r.queuedAt);
            const from =
              r.sourceBranch.startsWith("refs/pull/") && r.prId !== null
                ? tx`Pull request ${r.prId}`
                : `${r.sourceBranch} @ ${shortCommit(r.sourceVersion)}`;
            return (
              <tr key={r.id} aria-current={r.id === picked ? "true" : undefined}>
                <th scope="row">
                  <button
                    type="button"
                    className={styles.runButton}
                    aria-pressed={r.id === picked}
                    aria-label={tx`Run ${r.id} of ${r.definitionName}: ${azStateWord(state)}`}
                    onClick={() => pickInPipelines({ run: r.id === picked ? null : r.id })}
                  >
                    <Mark state={state} iconOnly size={12} tip={null} label="" />
                    {`#${r.id}`}
                  </button>
                </th>
                <td className={styles.clip} {...tooltipAttrs(r.number, undefined, true)}>
                  {r.definitionName}
                </td>
                <td className={clsx(styles.clip, styles.muted)}>{from}</td>
                <td className={clsx(styles.clip, styles.muted, styles.colWho)}>{r.requestedFor}</td>
                <td className={clsx(styles.muted, styles.colTime)}>{took(r.startedAt, r.finishedAt, now) ?? ""}</td>
                <td className={clsx(styles.muted, styles.colTime)}>{queued === null ? "" : clockOrDay(queued)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const live = (run: AdoRun | null) => !run || run.status !== "completed";

/** The record to open first: what failed, else what runs, else the last one. */
function firstOf(records: readonly AdoTimelineRecord[], all: readonly AdoTimelineRecord[]): AdoTimelineRecord | null {
  const states = records.map((r) => recordState(r, all));
  const at = (state: AzState) => states.indexOf(state);
  const index = [at("failing"), at("waits"), at("deploying")].find((i) => i >= 0) ?? records.length - 1;
  return records[index] ?? null;
}

function RunPanel({
  devops,
  id,
  run,
  onChanged,
}: {
  devops: Devops;
  id: number;
  run: AdoRun | null;
  onChanged: () => void;
}) {
  const tx = useTx();
  const shown = usePaneShown();
  const paused = useAzure((s) => s.paused);
  const now = useNow(15_000);
  const timeline = useReading(
    `${devops.org}/${devops.project}/${id}`,
    () => ado.runTimeline(devops.org, devops.project, id),
    TIMELINE_MS,
    shown && !paused && live(run),
  );
  const records = useMemo(() => timeline.value ?? [], [timeline.value]);
  const stages = useMemo(() => stagesOf(records), [records]);
  // Earlier attempts change only when a stage or job is run again: read once, and again as the run goes on.
  const attempts = useReading(
    `${devops.org}/${devops.project}/${id}/attempts`,
    () => adoOps.attempts(devops.org, devops.project, id),
    TIMELINE_MS * 4,
    shown && !paused && live(run),
  );
  const [job, setJob] = useState<string | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const jobs = useMemo(() => stages.flatMap((s) => jobsOf(records, s.id)), [stages, records]);
  const openJob = (job && jobs.find((j) => j.id === job)) || firstOf(jobs, records);
  const steps = openJob ? tasksOf(records, openJob.id) : [];
  const openStep = (step && steps.find((s) => s.id === step)) || (steps.length ? firstOf(steps, records) : null);
  const logOf = openStep?.logId != null ? openStep : openJob?.logId != null ? openJob : null;
  const title = run ? `${run.definitionName} #${run.id}` : `#${id}`;
  const state: AzState = run ? runState(run) : worst(stages.map((s) => recordState(s, records)));
  return (
    <section className={styles.panel} aria-label={tx`Run ${title}`}>
      <header className={styles.runHead}>
        <Mark state={state} size={12} />
        <h2 className={styles.heading}>{title}</h2>
        {run && (
          <span className={styles.meta}>
            {[
              run.prId !== null
                ? tx`Pull request ${run.prId}`
                : `${run.sourceBranch} @ ${shortCommit(run.sourceVersion)}`,
              run.number,
              run.requestedFor,
              took(run.startedAt, run.finishedAt, now),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
        <span className={styles.grow} />
        {timeline.busy && <Spinner size={14} />}
        {run && (
          <RunActions
            devops={devops}
            run={run}
            stages={stages}
            onDone={() => {
              onChanged();
              timeline.again();
            }}
          />
        )}
      </header>
      {timeline.error && (
        <p className={styles.problem} role="status">
          {tx`Its timeline could not be read: ${timeline.error}`}
        </p>
      )}
      {!stages.length && !timeline.error && (
        <p className={styles.say}>{timeline.busy ? tx("Reading the run…") : tx("The run has no stages yet.")}</p>
      )}
      {stages.length > 0 && (
        <div className={styles.stages}>
          {stages.map((stage) => {
            const stageState = recordState(stage, records);
            const time = took(stage.startedAt, stage.finishedAt, now);
            return (
              <div key={stage.id} className={styles.stage} data-state={stageState}>
                <span className={styles.stageHead}>
                  <Mark state={stageState} iconOnly size={12} label={azStateWord(stageState)} />
                  <b className={styles.clip}>{stage.name}</b>
                  {time && <span className={styles.note}>{time}</span>}
                  {run && (
                    <StageRetry
                      devops={devops}
                      run={run}
                      stage={stage}
                      className={styles.stageRetry}
                      onDone={() => {
                        onChanged();
                        timeline.again();
                        attempts.again();
                      }}
                    />
                  )}
                </span>
                <div role="group" aria-label={tx`Jobs of ${stage.name}`} className={styles.jobList}>
                  {jobsOf(records, stage.id).map((j) => {
                    const jobState = recordState(j, records);
                    const jobTime = took(j.startedAt, j.finishedAt, now);
                    return (
                      <button
                        key={j.id}
                        type="button"
                        className={styles.job}
                        aria-pressed={openJob?.id === j.id}
                        aria-label={tx`${j.name}: ${azStateWord(jobState)}`}
                        onClick={() => {
                          setJob(j.id);
                          setStep(null);
                        }}
                      >
                        <Mark state={jobState} iconOnly size={12} tip={null} label="" />
                        <span className={styles.clip}>{j.name}</span>
                        {jobTime && <span className={styles.note}>{jobTime}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {attempts.value && <Attempts attempts={attempts.value} />}
      {openJob && (
        <div className={styles.jobPanel}>
          <div role="group" aria-label={tx`Steps of ${openJob.name}`} className={styles.steps}>
            {steps.map((s) => {
              const stepState = recordState(s, records);
              const stepTime = took(s.startedAt, s.finishedAt, now);
              return (
                <button
                  key={s.id}
                  type="button"
                  className={styles.step}
                  aria-pressed={openStep?.id === s.id}
                  aria-label={tx`${s.name}: ${azStateWord(stepState)}`}
                  onClick={() => setStep(s.id)}
                >
                  <Mark state={stepState} iconOnly size={12} tip={null} label="" />
                  <span className={styles.clip}>{s.name}</span>
                  {stepTime && <span className={styles.note}>{stepTime}</span>}
                </button>
              );
            })}
            {!steps.length && <p className={styles.say}>{tx("No steps yet.")}</p>}
          </div>
          <div className={styles.log}>
            {logOf && logOf.logId != null ? (
              <PagedLog
                org={devops.org}
                project={devops.project}
                run={id}
                logId={logOf.logId}
                name={logOf.name}
                running={live(run)}
              />
            ) : (
              <p className={styles.say}>{tx("This step has no log yet.")}</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
