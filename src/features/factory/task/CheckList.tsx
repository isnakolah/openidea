/** The acceptance criteria: each with how it stands; opened, what every agent did for it. */
import clsx from "clsx";
import { useId, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { CheckState, FactorySnapshot, JiraIssue, TaskCheck, TaskDetail } from "@/platform/ipc";
import { CountText, Fold, Icon, mo, MotionGroup, Spinner, tooltipAttrs } from "@/ui";
import { clock } from "../shared/format";
import { worded } from "../shared/hostWords";
import { closedOnWord } from "../shared/onWord";
import { RoleFace } from "../shared/RoleFace";
import { CodeText } from "../shared/ui";
import { useFactory } from "../store";
import { useKnownTicket } from "./jira";
import { keyOf, type PageOf } from "./pageOf";
import { DesignLine, useStoryWindow } from "./DesignLine";
import { didFor, expectedOf, facesOf, worksOf, type Did } from "./standing";
import { openTaskSubView, useTaskSubViews, type TaskSubView, type TaskSubViewEntry } from "./taskViews";
import { criteriaOf } from "./ticketModel";
import styles from "./checkList.module.css";

const NOBODY: Pick<FactorySnapshot, "members"> = { members: [] };

function StateIcon({ state }: { state: CheckState }) {
  const tx = useTx();
  switch (state) {
    case "running":
      return <Spinner size={14} />;
    case "passed":
      return <Icon name="check" size={16} className={styles.passed} label={tx("Passed")} />;
    case "failed":
      return <Icon name="problems" size={16} className={styles.wrong} label={tx("Failed")} />;
    case "noRunner":
      return <Icon name="warning" size={16} className={styles.warned} label={tx("It can't be tried here")} />;
    case "notRun":
      return <Icon name="step-pending" size={16} className={styles.pending} label={tx("Not run")} />;
  }
}

/** Where a line leads, when there is something to see there. */
function placeOf(
  { opens }: Did,
  task: number,
  views: readonly TaskSubViewEntry[],
): { tip: string; open: () => Promise<unknown> } | null {
  const has = (id: TaskSubView) => views.some((v) => v.id === id);
  if (!opens) return null;
  if ("proof" in opens)
    return { tip: "Opens the proof", open: () => executeAction("factory.task.proof", { proof: opens.proof }) };
  if ("candidate" in opens)
    return has("changes")
      ? {
          tip: "Opens Changes",
          open: () => openTaskSubView(task, "changes", { letter: opens.candidate, against: null }),
        }
      : null;
  const { check, flow } = opens;
  if (flow && has("flows"))
    return { tip: "Opens the flow", open: () => openTaskSubView(task, "flows", { check, ...flow }) };
  return has("checks") ? { tip: "Opens Checks", open: () => openTaskSubView(task, "checks", { check }) } : null;
}

function Line({ did, task }: { did: Did; task: number }) {
  const tx = useTx();
  const place = placeOf(did, task, useTaskSubViews());
  const text = (
    <>
      <RoleFace role={did.role} size={16} />
      <span className={styles.text}>
        <CodeText>{did.text}</CodeText>
      </span>
      {did.atMs !== null && <time>{clock(did.atMs)}</time>}
    </>
  );
  return (
    <li>
      {place ? (
        <button type="button" onClick={() => void place.open()} {...tooltipAttrs(tx(place.tip), undefined, true)}>
          {text}
        </button>
      ) : (
        <div>{text}</div>
      )}
    </li>
  );
}

/** What led to a failed result, when more than the building of it was recorded: closed until somebody asks. */
function Before({ did, task }: { did: readonly Did[]; task: number }) {
  const tx = useTx();
  const id = useId();
  const [open, setOpen] = useState(false);
  if (did.every((d) => d.key === "built")) return null;
  return (
    <div className={styles.before}>
      <button type="button" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
        {open ? tx("Hide what was done") : tx("Show what each agent did")}
      </button>
      <Fold open={open} id={id}>
        <ul className={styles.did}>
          {did.map((d) => (
            <Line key={d.key} did={d} task={task} />
          ))}
        </ul>
      </Fold>
    </div>
  );
}

function Added() {
  const tx = useTx();
  return (
    <span className={styles.added} {...tooltipAttrs("Not in the ticket. The Lead added it to the plan")}>
      {tx("added by the Lead")}
    </span>
  );
}

function Row({
  check,
  state,
  detail,
  factory,
  added,
}: {
  check: TaskCheck;
  state: CheckState;
  detail: TaskDetail;
  factory: Pick<FactorySnapshot, "members">;
  added: boolean;
}) {
  const tx = useTx();
  const id = useId();
  const did = didFor(check, detail, factory);
  // One that went wrong says why without being opened, until the person closes it.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = did.length > 0 && (chosen ?? (state === "failed" || state === "noRunner"));
  const last = did.at(-1);
  // One that failed says what came and what should have; the way there is behind it.
  const told = state === "failed" ? did.slice(-1) : did;
  const expected = state === "failed" ? expectedOf(check) : null;
  const tip = !did.length
    ? tx("Nothing done for it yet")
    : open
      ? tx("Hide what was done")
      : tx("Show what each agent did");
  return (
    <li data-check={state} {...mo(`criterion:${check.id}`, "row", { trace: true })}>
      <button
        type="button"
        className={clsx(styles.row, open && styles.open)}
        aria-expanded={did.length ? open : undefined}
        aria-controls={open ? id : undefined}
        aria-disabled={!did.length || undefined}
        onClick={() => did.length && setChosen(!open)}
        {...tooltipAttrs(tip, undefined, true)}
      >
        <span className={styles.mark} {...mo(`criterion:mark:${check.id}`, undefined, { value: state })}>
          <StateIcon state={state} />
        </span>
        <span className={styles.text}>
          <CodeText>{check.text}</CodeText>
        </span>
        {added && <Added />}
        {!open && last && (
          <>
            <span className={styles.faces}>
              {facesOf(did).map((role) => (
                <RoleFace key={role} role={role} size={16} />
              ))}
            </span>
            <time>{last.atMs !== null && clock(last.atMs)}</time>
          </>
        )}
      </button>
      <Fold open={open} id={id}>
        <ul className={styles.did}>
          {told.map((d) => (
            <Line key={d.key} did={d} task={detail.card.id} />
          ))}
          {expected && (
            <li>
              <div className={styles.expected}>
                <span className={styles.text}>
                  <CodeText>{tx`Expected: ${expected}`}</CodeText>
                </span>
              </div>
            </li>
          )}
        </ul>
        {state === "failed" && <Before did={did.slice(0, -1)} task={detail.card.id} />}
      </Fold>
    </li>
  );
}

/**
 * The criteria the Lead added to those of the ticket. The two are matched by their words, so nothing is said while a
 * criterion of the ticket has no match: the Lead may only have worded it differently.
 */
function addedTo(issue: JiraIssue | null, detail: TaskDetail): ReadonlySet<string> {
  if (!issue?.acceptance.length || criteriaOf(issue, detail).matched < issue.acceptance.length) return new Set();
  const own = detail.checks.filter(
    (check) => !check.fromComment && !criteriaOf(issue, { ...detail, checks: [check] }).matched,
  );
  return new Set(own.map((check) => check.id));
}

/** What Jira asks for, before the team has any part in it. */
function TicketCriteria({ issue, mine }: { issue: JiraIssue; mine: boolean }) {
  const tx = useTx();
  return (
    <section className={styles.checks} aria-label={tx("Acceptance criteria")}>
      <header>
        <h2>{tx("Acceptance criteria")}</h2>
        {mine && <small>{tx("They become the task's checks")}</small>}
      </header>
      <ul className={styles.list}>
        {issue.acceptance.map((text, i) => (
          // oxlint-disable-next-line react/no-array-index-key -- two criteria can say the same
          <li key={i}>
            <div className={clsx(styles.row, styles.open)} {...tooltipAttrs("Not started")}>
              <span className={styles.mark}>
                <Icon name="step-pending" size={16} className={styles.pending} label={tx("Not started")} />
              </span>
              <span className={styles.text}>
                <CodeText>{text}</CodeText>
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TaskCriteria({ detail, issue }: { detail: TaskDetail; issue: JiraIssue | null }) {
  const tx = useTx();
  const factory = useFactory((s) => s.factory) ?? NOBODY;
  const works = worksOf(detail);
  const designs = useStoryWindow(detail);
  if (!works.length)
    return (
      designs.node && (
        <section className={styles.checks} aria-label={tx("Designs")}>
          <header>
            <h2>{tx("Designs")}</h2>
          </header>
          {designs.node}
        </section>
      )
    );
  const added = addedTo(issue, detail);
  const total = works.length;
  const passed = works.filter((w) => w.state === "passed").length;
  const failed = works.filter((w) => w.state === "failed").length;
  // What could not be run on the merged result. It counts for nothing, so it is never silent.
  const unchecked = detail.landing?.unchecked ?? [];
  const again = detail.landing?.suitePassed ?? null;
  const all = detail.landing?.suiteTotal ?? again;
  const title = closedOnWord(detail.card)
    ? tx("Checks")
    : detail.card.state === "done"
      ? tx("What works now")
      : tx("Acceptance criteria");
  return (
    <MotionGroup when={works.map(({ check, state }) => `${check.id} ${state}`).join("\n")}>
      <section className={styles.checks} aria-label={title}>
        <header>
          <h2>{title}</h2>
          <small className={failed ? styles.failed : undefined}>
            <CountText
              value={failed ? tx`${passed} of ${total} pass, ${failed} failed` : tx`${passed} of ${total} pass`}
            />
          </small>
        </header>
        {designs.node}
        <ul className={styles.list}>
          {works.map(({ check, state }) => {
            const design = detail.story?.designs.find((d) => d.check === check.id && d.task === detail.card.id);
            return design ? (
              <DesignLine
                key={check.id}
                design={design}
                state={state}
                mark={<StateIcon state={state} />}
                view={designs}
              />
            ) : (
              <Row
                key={check.id}
                check={check}
                state={state}
                detail={detail}
                factory={factory}
                added={added.has(check.id)}
              />
            );
          })}
        </ul>
        {unchecked.map(({ what, why }) => (
          <p key={what} className={styles.unchecked}>
            <Icon name="warning" size={16} className={styles.warned} />
            <span>
              {tx`Not checked after the merge: ${what}`}
              <small>{worded(why)}</small>
            </span>
          </p>
        ))}
        {again !== null && <p>{tx`Tried again with everything else: ${again} of ${all} passed`}</p>}
      </section>
    </MotionGroup>
  );
}

export function CheckList({ page }: { page: PageOf }) {
  const known = useKnownTicket(keyOf(page) ?? "");
  if (page.kind !== "ticket") return <TaskCriteria key={page.detail.card.id} detail={page.detail} issue={known} />;
  const issue = page.dossier?.issue ?? known;
  if (!issue?.acceptance.length) return null;
  return <TicketCriteria issue={issue} mine={page.card?.mirror?.kind === "assigned"} />;
}
