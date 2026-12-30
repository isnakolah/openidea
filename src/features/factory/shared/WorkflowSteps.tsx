/** The steps of a project's workflow: as a list with ticks where it is changed, and in a row where it is told. */
import clsx from "clsx";
import { Fragment, useId, type ReactNode } from "react";
import { tx as translate, useTx } from "@/platform/i18n";
import type { Delegation, Role, TaskWay } from "@/platform/ipc";
import { Checkbox, Icon, SegmentedControl, Select, tooltipAttrs, type IconName } from "@/ui";
import { RoleFace } from "./RoleFace";
import {
  agentsOf,
  chosenOf,
  goesOut,
  into,
  isQuick,
  stepsOf,
  stepsTaken,
  ticketNeeded,
  withLanding,
  withStep,
  withWay,
  type StepId,
  type WorkflowFacts,
  type WorkflowStep,
} from "./workflow";
import styles from "./WorkflowSteps.module.css";

/** Who does it, or what it is where nobody does. */
const WHO: Readonly<Record<StepId, { role: Role | "person" } | { icon: IconName }>> = {
  ask: { role: "person" },
  checks: { role: "lead" },
  build: { role: "builder" },
  commits: { role: "committer" },
  test: { role: "tester" },
  look: { role: "person" },
  suite: { icon: "test-passed" },
  lands: { icon: "git-merge" },
};

function Who({ step }: { step: StepId }) {
  const who = WHO[step];
  return (
    <span className={styles.who} aria-hidden="true">
      {"role" in who ? <RoleFace role={who.role} /> : <Icon name={who.icon} size={16} />}
    </span>
  );
}

/** The test command in the note is code. */
function Note({ id, note, tests }: { id?: string; note: string; tests: WorkflowFacts["tests"] }) {
  const at = tests ? note.indexOf(tests) : -1;
  return (
    <span id={id} className={styles.note}>
      {tests && at >= 0 ? (
        <>
          {note.slice(0, at)}
          <code>{tests}</code>
          {note.slice(at + tests.length)}
        </>
      ) : (
        note
      )}
    </span>
  );
}

/** "4 agents for a task". */
export function agentsSaid(delegation: Delegation): string {
  const count = agentsOf(delegation);
  return count === 1 ? translate("1 agent for a task") : translate`${count} agents for a task`;
}

function Landing({ facts, onChange }: { facts: WorkflowFacts; onChange: (to: Delegation) => void }) {
  const { delegation: d, canOpenPullRequests } = facts;
  const out = goesOut(d);
  const why = out
    ? undefined
    : !canOpenPullRequests
      ? translate("Pull requests are opened in Azure DevOps only")
      : isQuick(d)
        ? translate("Each task needs a ticket there. Choose With Checks first.")
        : undefined;
  const value = out ? "pullRequest" : "merge";
  return (
    <Select
      variant="chip"
      className={styles.lands}
      aria-label={translate("Where it lands")}
      value={value}
      options={[
        { value: "merge", label: translate`In ${d.branch}`, verbatim: true },
        {
          value: "pullRequest",
          label: translate`Pull request to ${into(d)}`,
          verbatim: true,
          disabled: why !== undefined,
          detail: why,
          verbatimDetail: true,
        },
      ]}
      onChange={(to) => {
        if (to !== value)
          onChange(withLanding(d, to === "merge" ? { type: "merge" } : { type: "pullRequest", target: null }));
      }}
    />
  );
}

interface WorkflowStepsProps {
  facts: WorkflowFacts;
  onChange: (delegation: Delegation) => void;
  /** Under the last step: more about where it lands. */
  children?: ReactNode;
}

/** All the steps, to be changed. */
export function WorkflowSteps({ facts, onChange, children }: WorkflowStepsProps) {
  const tx = useTx();
  const id = useId();
  const { delegation, tests } = facts;
  const chosen = chosenOf(delegation);
  const row = (step: WorkflowStep) => {
    const { name, note, fixed } = step;
    const noteId = `${id}${step.id}`;
    const words = (
      <span className={styles.words}>
        <Who step={step.id} />
        <b>{name}</b>
        {step.id !== "lands" && <Note id={noteId} note={note} tests={step.id === "suite" ? tests : null} />}
      </span>
    );
    return (
      <li
        key={step.id}
        data-step={step.id}
        className={clsx(!step.on && styles.out)}
        {...tooltipAttrs(fixed ?? undefined, undefined, true)}
      >
        {step.tick ? (
          <Checkbox
            className={styles.tick}
            checked={step.on}
            disabled={fixed !== null}
            aria-label={name}
            aria-describedby={fixed ? `${noteId} ${noteId}-fixed` : noteId}
            label={words}
            onChange={(on) => onChange(withStep(delegation, step.id, on))}
          />
        ) : (
          <>
            <span className={styles.noBox} />
            {words}
          </>
        )}
        {fixed && (
          <span id={`${noteId}-fixed`} hidden>
            {fixed}
          </span>
        )}
        {step.id === "lands" && <Landing facts={facts} onChange={onChange} />}
      </li>
    );
  };
  return (
    <>
      <div className={styles.head}>
        <SegmentedControl<TaskWay>
          aria-label="Workflow"
          value={chosen}
          options={[
            goesOut(delegation)
              ? { value: "quick", label: "Quick", disabled: true, detail: ticketNeeded() }
              : { value: "quick", label: "Quick" },
            { value: "withChecks", label: "With Checks" },
          ]}
          onChange={(way) => {
            if (way !== chosen) onChange(withWay(delegation, way));
          }}
        />
        <span className={styles.agents} role="status">
          {agentsSaid(delegation)}
        </span>
      </div>
      <ul className={styles.steps} aria-label={tx("Workflow")}>
        {stepsOf(facts).map(row)}
      </ul>
      {children}
    </>
  );
}

/** Only the steps a task takes, one after the other. */
export function WorkflowRow({ facts }: { facts: WorkflowFacts }) {
  const tx = useTx();
  return (
    <ol className={styles.flow} aria-label={tx("Workflow")}>
      {stepsTaken(facts).map(({ id, name, note }, i) => (
        <Fragment key={id}>
          {i > 0 && (
            <li className={styles.arrow} aria-hidden="true">
              <Icon name="arrow-right" size={14} />
            </li>
          )}
          <li className={styles.step} data-step={id}>
            <Who step={id} />
            <b>{name}</b>
            <Note note={note} tests={id === "suite" ? facts.tests : null} />
          </li>
        </Fragment>
      ))}
    </ol>
  );
}
