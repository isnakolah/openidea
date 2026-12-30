/** The steps of a project's workflow: as a list with ticks in a dialog, and as a grid on the Team page. */
import clsx from "clsx";
import { useId, type ReactNode } from "react";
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
  stepsTold,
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
function agentsSaid(delegation: Delegation): string {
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

interface ChangeProps {
  facts: WorkflowFacts;
  onChange: (delegation: Delegation) => void;
}

/** Quick or With Checks; neither for steps of their own. */
function Way({ facts: { delegation }, onChange }: ChangeProps) {
  const chosen = chosenOf(delegation);
  return (
    <SegmentedControl<TaskWay>
      className={styles.way}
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
  );
}

interface TickProps extends ChangeProps {
  step: WorkflowStep;
  className?: string;
  /** Has the id `noteId` on what is said beside the name. */
  children: ReactNode;
  noteId: string;
}

/** The box of a step with all that is said of it; why it can't be changed is read out too. */
function Tick({ facts: { delegation }, onChange, step, className, noteId, children }: TickProps) {
  const { id, name, on, fixed } = step;
  return (
    <>
      <Checkbox
        className={className}
        checked={on}
        disabled={fixed !== null}
        aria-label={name}
        aria-describedby={fixed ? `${noteId} ${noteId}-fixed` : noteId}
        label={children}
        onChange={(to) => onChange(withStep(delegation, id, to))}
      />
      {fixed && (
        <span id={`${noteId}-fixed`} hidden>
          {fixed}
        </span>
      )}
    </>
  );
}

const whyOf = ({ fixed }: WorkflowStep) => tooltipAttrs(fixed ?? undefined, undefined, true);
/** Of the notes only the one about the suite has a command in it. */
const commandIn = ({ id }: WorkflowStep, { tests }: WorkflowFacts) => (id === "suite" ? tests : null);

/** All the steps to be changed, one in a line: in a dialog. */
export function WorkflowSteps({ facts, onChange }: ChangeProps) {
  const tx = useTx();
  const id = useId();
  return (
    <>
      <div className={styles.head}>
        <Way facts={facts} onChange={onChange} />
        <span className={styles.agents} role="status">
          {agentsSaid(facts.delegation)}
        </span>
      </div>
      <ul className={styles.steps} aria-label={tx("Workflow")}>
        {stepsOf(facts).map((step) => {
          const noteId = `${id}${step.id}`;
          const words = (
            <span className={styles.words}>
              <Who step={step.id} />
              <b>{step.name}</b>
              {step.id !== "lands" && <Note id={noteId} note={step.note} tests={commandIn(step, facts)} />}
            </span>
          );
          return (
            <li key={step.id} data-step={step.id} className={clsx(!step.on && styles.out)} {...whyOf(step)}>
              {step.tick ? (
                <Tick facts={facts} onChange={onChange} step={step} className={styles.tick} noteId={noteId}>
                  {words}
                </Tick>
              ) : (
                <>
                  <span className={styles.noBox} />
                  {words}
                </>
              )}
              {step.id === "lands" && <Landing facts={facts} onChange={onChange} />}
            </li>
          );
        })}
      </ul>
    </>
  );
}

interface TeamWorkflowProps {
  facts: WorkflowFacts;
  /** `null`: it only shows. */
  onChange: ((delegation: Delegation) => void) | null;
}

/** For the head of the part: which way a task goes, and how many agents it takes. */
export function WorkflowWay({ facts, onChange }: TeamWorkflowProps) {
  const tx = useTx();
  const way = chosenOf(facts.delegation);
  return (
    <>
      {onChange ? (
        <Way facts={facts} onChange={onChange} />
      ) : (
        <span>{tx(way === "quick" ? "Quick" : way ? "With Checks" : "Your own steps")}</span>
      )}
      <span className={styles.agents} role={onChange ? "status" : undefined}>
        {agentsSaid(facts.delegation)}
      </span>
    </>
  );
}

/** Every step in its place, also those left out. A field takes the place of what it changes, so that nothing moves. */
export function WorkflowGrid({ facts, onChange }: TeamWorkflowProps) {
  const tx = useTx();
  const id = useId();
  return (
    <ol className={styles.grid} aria-label={tx("Workflow")}>
      {stepsTold(facts).map((step) => {
        const noteId = `${id}${step.id}`;
        const lands = step.id === "lands";
        const ticked = onChange !== null && step.tick;
        const words = (
          <>
            <b>{step.name}</b>
            {lands && onChange ? (
              <Landing facts={facts} onChange={onChange} />
            ) : (
              <Note id={noteId} note={step.note} tests={commandIn(step, facts)} />
            )}
            {!step.on && !ticked && <span className={styles.unseen}>{tx("Off")}</span>}
          </>
        );
        return (
          <li
            key={step.id}
            data-step={step.id}
            data-off={step.on ? undefined : ""}
            {...(ticked ? whyOf(step) : lands && !onChange && tooltipAttrs(step.note, undefined, true))}
          >
            {ticked ? (
              <Tick facts={facts} onChange={onChange} step={step} className={styles.press} noteId={noteId}>
                {words}
              </Tick>
            ) : (
              <div className={styles.press}>
                <Who step={step.id} />
                {words}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
