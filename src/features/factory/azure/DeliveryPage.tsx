/**
 * A task's Delivery tab: from the merge on, where its change runs in each environment, the approvals
 * that hold it, the runs that carried it, and a word from the Lead when it fails somewhere.
 */
import clsx from "clsx";
import { useEffect, useId, useState, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { AdoRun, AdoTimelineRecord, TaskDetail } from "@/platform/ipc";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { Button, tooltipAttrs } from "@/ui";
import { clockOrDay, useNow } from "../shared/format";
import { nameOf } from "../shared/names";
import { ado } from "./api";
import { furthestEnv, mergedPullRequest, type Delivery, type DeliveryRun, type EnvDelivery } from "./delivery";
import { refreshDeliveries, useDelivery, useDeliveryReady } from "./deliveryStore";
import { openAzure, showRun } from "./open";
import { ApprovalRow } from "./parts/Approval";
import { EnvChip, envTone } from "./parts/EnvSwitch";
import { InLink } from "./parts/InLink";
import { LeadNote } from "./parts/LeadNote";
import { Mark, runState, azStateWord } from "./parts/Mark";
import { pickEnv, useAzure, waitingApprovals } from "./store";
import { jobsOf, msOf, recordState, shortCommit, took } from "./timeline";
import styles from "./delivery.module.css";

const MERGED = "merged";

export function DeliveryPage({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const ready = useDeliveryReady();
  const pr = ready ? mergedPullRequest(detail.card) : null;
  const read = useDelivery(pr);
  if (!ready)
    return (
      <div className={styles.page}>
        <p className={styles.say}>
          {tx(
            "Delivery shows where a merged change runs in Azure. It needs the Azure view's settings and the [azure_devops] section of .openidea/workflow.toml.",
          )}
        </p>
      </div>
    );
  if (!pr)
    return (
      <div className={styles.page}>
        <p className={styles.say}>{tx("It shows where the change runs once its pull request is merged.")}</p>
      </div>
    );
  const delivery = read?.delivery ?? null;
  return (
    <div className={styles.page}>
      {read?.error && (
        <p className={styles.problem} role="status">
          {tx`Azure DevOps could not be read: ${read.error}`}
        </p>
      )}
      {!delivery ? (
        <p className={styles.say} role="status">
          {tx("Reading where it runs…")}
        </p>
      ) : (
        <Body detail={detail} pr={pr.id} mergeCommit={pr.mergeCommit} delivery={delivery} busy={!!read?.busy} />
      )}
    </div>
  );
}

interface BodyProps {
  detail: TaskDetail;
  pr: number;
  mergeCommit: string | null;
  delivery: Delivery;
  busy: boolean;
}

function Body({ detail, pr, mergeCommit, delivery, busy }: BodyProps) {
  const tx = useTx();
  const failing = delivery.envs.find((e) => e.state === "failing") ?? null;
  return (
    <>
      <Where detail={detail} pr={pr} mergeCommit={mergeCommit} delivery={delivery} busy={busy} />
      {failing && <Failing detail={detail} env={failing} />}
      <Gates delivery={delivery} />
      <Runs pr={pr} delivery={delivery} />
      <p className={styles.foot}>{tx("Runs and logs open in Pipelines, environments in the Azure view.")}</p>
    </>
  );
}

function Where({ detail, pr, mergeCommit, delivery, busy }: BodyProps) {
  const tx = useTx();
  const [picked, setPicked] = useState<string | null>(null);
  const shown = picked ?? furthestEnv(delivery)?.name ?? MERGED;
  const { card } = detail;
  const merged = card.state === "done" && card.sinceMs > 0 ? clockOrDay(card.sinceMs) : null;
  const env = delivery.envs.find((e) => e.name === shown) ?? null;
  const heading = useId();
  return (
    <section className={styles.panel} aria-labelledby={heading}>
      <header className={styles.panelHead}>
        <h2 id={heading}>{tx("Where it runs")}</h2>
        <span className={styles.sub}>{tx("From the merge on, in promotion order. Pick a stage.")}</span>
        <span className={styles.grow} />
        <Button size="small" icon="refresh" disabled={busy} onClick={refreshDeliveries}>
          Read Again
        </Button>
      </header>
      {!delivery.runs.length && <p className={styles.say}>{tx`No run on main comes from pull request ${pr} yet`}</p>}
      <div className={styles.stages} role="group" aria-label={tx("Stages")}>
        <button
          type="button"
          className={styles.stage}
          aria-pressed={shown === MERGED}
          onClick={() => setPicked(MERGED)}
        >
          <span className={styles.stageHead}>
            <b>{tx("Merged")}</b>
            <Mark state="healthy" iconOnly size={12} label={tx("Merged")} />
            {merged && <time className={styles.time}>{merged}</time>}
          </span>
          <span className={styles.stageMain}>{tx`Pull request ${pr}`}</span>
          {mergeCommit && <span className={styles.stageMeta}>{tx`main at ${shortCommit(mergeCommit)}`}</span>}
        </button>
        {delivery.envs.map((e, i) => {
          const at = msOf(e.at);
          return (
            <button
              key={e.name}
              type="button"
              className={styles.stage}
              data-state={e.state}
              aria-pressed={shown === e.name}
              onClick={() => setPicked(e.name)}
            >
              <span className={styles.stageHead}>
                <EnvChip label={e.label} tone={envTone(i, e.prod)} />
                <Mark state={e.state} iconOnly size={12} label={azStateWord(e.state)} />
                {at !== null && <time className={styles.time}>{clockOrDay(at)}</time>}
              </span>
              <span className={styles.stageMain}>{azStateWord(e.state)}</span>
              <span className={styles.stageMeta}>
                {e.run ? `${e.run.definitionName} #${e.run.id}` : tx("No run deploys it here yet")}
              </span>
            </button>
          );
        })}
      </div>
      {env ? (
        <EnvDetail env={env} delivery={delivery} />
      ) : (
        <MergedDetail detail={detail} pr={pr} mergeCommit={mergeCommit} delivery={delivery} />
      )}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

function MergedDetail({ detail, pr, mergeCommit, delivery }: Omit<BodyProps, "busy">) {
  const tx = useTx();
  const { card } = detail;
  return (
    <div className={styles.detail}>
      <dl className={styles.facts}>
        <Fact label={tx("Pull request")}>{tx`Pull request ${pr}`}</Fact>
        {mergeCommit && <Fact label={tx("Commit")}>{tx`main at ${shortCommit(mergeCommit)}`}</Fact>}
        {card.checksTotal > 0 && (
          <Fact label={tx("Checks")}>{tx`${card.checksPassed} of ${card.checksTotal} checks pass`}</Fact>
        )}
        <Fact label={tx("Runs")}>
          {delivery.runs.length === 1 ? tx("1 run on main") : tx`${delivery.runs.length} runs on main`}
        </Fact>
      </dl>
    </div>
  );
}

function EnvDetail({ env, delivery }: { env: EnvDelivery; delivery: Delivery }) {
  const tx = useTx();
  const now = useNow(15_000);
  const at = msOf(env.at);
  const run = env.run;
  const records: readonly AdoTimelineRecord[] = delivery.runs.find((r) => r.run.id === run?.id)?.records ?? [];
  const jobs = env.stage ? jobsOf(records, env.stage.id) : [];
  return (
    <div className={styles.detail}>
      <dl className={styles.facts}>
        <Fact label={tx("State")}>
          <Mark state={env.state} size={12} />
        </Fact>
        {at !== null && <Fact label={tx("Since")}>{clockOrDay(at)}</Fact>}
        {run && (
          <Fact label={tx("Run")}>
            <InLink onOpen={() => void showRun(run.id)} opens={tx`Opens run ${run.id} in Pipelines`}>
              {`${run.definitionName} #${run.id}`}
            </InLink>
          </Fact>
        )}
        {env.stage && <Fact label={tx("Pipeline stage")}>{env.stage.name}</Fact>}
        {env.issues.length > 0 && (
          <Fact label={tx("Failed")}>
            <span className={styles.issues}>
              {env.issues.map((issue) => (
                <code key={issue}>{issue}</code>
              ))}
            </span>
          </Fact>
        )}
      </dl>
      <div className={styles.side}>
        {jobs.length > 0 && (
          <>
            <span className={styles.sideTitle}>{tx("Jobs of the stage")}</span>
            <ul className={styles.jobs}>
              {jobs.map((job) => {
                const state = recordState(job, records);
                const time = took(job.startedAt, job.finishedAt, now);
                return (
                  <li key={job.id}>
                    <Mark state={state} iconOnly size={12} label={azStateWord(state)} />
                    <span className={styles.jobName}>{job.name}</span>
                    {time && <span className={styles.took}>{time}</span>}
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <span className={styles.actions}>
          {run && (
            <Button size="small" onClick={() => void showRun(run.id)}>
              Open the Run
            </Button>
          )}
          <Button
            size="small"
            onClick={() => {
              pickEnv(env.name);
              void openAzure({ tab: "environments" });
            }}
            {...tooltipAttrs(tx`Every app in ${env.label}, live`, undefined, true)}
          >
            {tx`Open ${env.label} in Environments`}
          </Button>
        </span>
      </div>
    </div>
  );
}

/** The Lead's word on the first environment where it fails, with the way to ask it more. */
function Failing({ detail, env }: { detail: TaskDetail; env: EnvDelivery }) {
  const tx = useTx();
  const ref = nameOf(detail.card);
  const at = msOf(env.at);
  const run = env.run;
  const where = run ? `${run.definitionName} #${run.id}` : (env.stage?.name ?? "");
  const time = at === null ? "" : clockOrDay(at);
  const said = time ? tx`${where} failed in ${env.label} at ${time}.` : tx`${where} failed in ${env.label}.`;
  const about = tx`${ref} in ${env.label}`;
  return (
    <LeadNote
      about={about}
      quote={{ label: about, text: [said, ...env.issues].join("\n"), task: detail.card.id }}
      actions={
        run && (
          <Button size="small" onClick={() => void showRun(run.id)}>
            Open the Run
          </Button>
        )
      }
    >
      {said}
      {env.issues[0] && (
        <>
          {" "}
          {tx("Azure DevOps says:")} <code>{env.issues[0]}</code>
        </>
      )}
    </LeadNote>
  );
}

function Gates({ delivery }: { delivery: Delivery }) {
  const tx = useTx();
  const all = useAzure((s) => s.approvals.value);
  const heading = useId();
  const ids = new Set(delivery.runs.map((r) => r.run.id));
  const gates = [
    ...delivery.envs.flatMap((e) => e.gates),
    ...waitingApprovals(all).filter((a) => a.runId !== null && ids.has(a.runId)),
  ].filter((a, i, list) => list.findIndex((b) => b.id === a.id) === i);
  if (!gates.length) return null;
  return (
    <section className={styles.panel} aria-labelledby={heading}>
      <header className={styles.panelHead}>
        <h2 id={heading}>{tx("Gates")}</h2>
        <span className={styles.sub}>{tx("What a person must approve before it goes on")}</span>
      </header>
      {gates.map((a) => (
        <ApprovalRow key={a.id} approval={a} onRun={(run) => void showRun(run)} />
      ))}
    </section>
  );
}

/** The validation runs of the pull request: its `refs/pull/{n}/merge` branch. */
function usePullRequestRuns(pr: number): AdoRun[] {
  const devops = useProjectWorkflow((s) => s.workflow?.azureDevops ?? null);
  const [runs, setRuns] = useState<AdoRun[]>([]);
  const org = devops?.org;
  const project = devops?.project;
  useEffect(() => {
    if (!org || !project) return;
    let live = true;
    ado
      .runs(org, project, 20, `refs/pull/${pr}/merge`)
      .then((found) => live && setRuns(found))
      .catch(() => live && setRuns([]));
    return () => {
      live = false;
    };
  }, [org, project, pr]);
  return runs;
}

function Runs({ pr, delivery }: { pr: number; delivery: Delivery }) {
  const tx = useTx();
  const now = useNow(15_000);
  const checked = usePullRequestRuns(pr);
  const heading = useId();
  const rows: DeliveryRun[] = [
    ...delivery.runs,
    ...checked
      .filter((run) => !delivery.runs.some((r) => r.run.id === run.id))
      .map((run): DeliveryRun => ({ run, stages: [], records: [], unread: true })),
  ];
  if (!rows.length) return null;
  return (
    <section className={styles.panel} aria-labelledby={heading}>
      <header className={styles.panelHead}>
        <h2 id={heading}>{tx("Runs for this ticket")}</h2>
        <span className={styles.sub}>
          {tx("The runs on main its merge started, and the checks of its pull request")}
        </span>
      </header>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">{tx("Run")}</th>
            <th scope="col">{tx("Pipeline")}</th>
            <th scope="col">{tx("From")}</th>
            <th scope="col">{tx("Stages")}</th>
            <th scope="col">{tx("Took")}</th>
            <th scope="col">{tx("When")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ run, stages }) => {
            const state = runState(run);
            const queued = msOf(run.queuedAt);
            const from =
              run.prId !== null && run.sourceBranch.startsWith("refs/pull/")
                ? tx`Pull request ${run.prId}`
                : `${run.sourceBranch} @ ${shortCommit(run.sourceVersion)}`;
            return (
              <tr key={run.id}>
                <th scope="row">
                  <InLink onOpen={() => void showRun(run.id)} opens={tx`Opens run ${run.id} in Pipelines`}>
                    {`#${run.id}`}
                  </InLink>
                </th>
                <td>
                  <span className={styles.cell}>
                    <Mark state={state} iconOnly size={12} label={azStateWord(state)} />
                    <span className={styles.clip}>{run.definitionName}</span>
                  </span>
                </td>
                <td className={clsx(styles.muted, styles.clip)}>{from}</td>
                <td>
                  <span className={styles.cell}>
                    {stages.map((s) => (
                      <Mark
                        key={s.record.id}
                        state={s.state}
                        iconOnly
                        size={12}
                        label={tx`${s.record.name}: ${azStateWord(s.state)}`}
                      />
                    ))}
                  </span>
                </td>
                <td className={styles.muted}>{took(run.startedAt, run.finishedAt, now) ?? ""}</td>
                <td className={styles.muted}>{queued !== null ? clockOrDay(queued) : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
