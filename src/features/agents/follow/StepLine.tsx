/**
 * The line under the work: who leads (the two marks; for a factory's task only that it is worked
 * on, never by whom), which step this is, what it does and why,
 * how far ahead the agent is, and the one button that goes on. One height in every state, and the
 * button never changes width.
 */
import { useRef, useState, type CSSProperties } from "react";
import clsx from "clsx";
import type { AgentTask } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { useYours, type YoursItem } from "@/platform/yours";
import { Button, Icon, IconButton, Menu, tooltipAttrs, type MenuItem } from "@/ui";
import { Spinner } from "@/ui/Spinner";
import { editorService } from "@/workbench/contributions";
import { handBack, takeLead } from "../lead";
import { CHANGES_KIND, changesKey } from "../model";
import { canPause, stepTask, usePause } from "../pause";
import { LeadMarks } from "../sessions/LeadMarks";
import { useAgents } from "../store";
import { isFollowing } from "./followState";
import {
  atLatest,
  goesAlong,
  isInPlace,
  readingLeft,
  setFollowPace,
  switchOff,
  useFollow,
  type FollowPace,
} from "./followStore";
import { askForStep, continueSteps, goBack, goToStep, skipToNow, stepsAhead, turnStep } from "./pacer";
import { fileName, toolTarget } from "./model";
import { PLACE_LABEL, placeInTurn, type Step } from "./steps";
import styles from "./StepLine.module.css";

/** What the line says and the button does; the first that applies. */
type LineState = "lead" | "yours" | "away" | "step";

interface Line {
  state: LineState;
  task: AgentTask;
  step: Step | undefined;
  yours: YoursItem | undefined;
}

const NO_YOURS: readonly YoursItem[] = [];

/** `inside`: the last row of the session's Live view, there for as long as it has done something or works. */
function useLine(inside: boolean): Line | null {
  const any = useFollow((s) => s.steps.length > 0);
  const open = useFollow((s) => s.open);
  const id = useFollow((s) => s.task);
  const following = useFollow((s) => isFollowing(s.follow));
  const step = useFollow((s) => s.steps.find((x) => x.id === s.at));
  const task = useAgents((s) => (id ? s.tasks.get(id) : undefined));
  const paused = usePause((s) => !!id && !!s.states.get(id)?.paused);
  const active = useFollow((s) => s.active);
  const items = useYours((s) => (s.items.length ? s.items : NO_YOURS));
  if (!task || (inside ? !any && !active : !open && !(paused && active))) return null;
  const yours = items.findLast((i) => i.task === id || i.task === null);
  const state = paused && active ? "lead" : yours && active ? "yours" : following ? "step" : "away";
  return { state, task, step, yours };
}

const PACES: { pace: FollowPace; label: string }[] = [
  { pace: "read", label: "When I’ve Had Time to Read" },
  { pace: "manual", label: "Only When I Press Next" },
  { pace: "live", label: "With Claude, as It Works" },
];

function reviewChanges(task: AgentTask) {
  void editorService().openInput(
    { kind: CHANGES_KIND, key: changesKey(task.id), data: { task: task.id } },
    { focus: true },
  );
  if (!isInPlace()) useFollow.setState({ open: false });
}

/** How far the agent is, in words. */
function useProgress(): string {
  const tx = useTx();
  const ahead = useFollow((s) => stepsAhead(s));
  const active = useFollow((s) => s.active);
  const running = useFollow((s) => !!s.steps.at(-1)?.running);
  const place = useFollow((s) => s.steps.at(-1)?.place);
  const awaits = useAgents((s) => {
    const { task } = useFollow.getState();
    return !!task && (s.awaitingCommit.has(task) || s.awaitingPush.has(task));
  });
  if (awaits && ahead === 0) return place === "push" ? tx("Waiting for you to push") : tx("Waiting for you to commit");
  if (!active) return ahead === 0 ? "" : ahead === 1 ? tx("Finished, 1 step left") : tx`Finished, ${ahead} steps left`;
  if (ahead === 0) return running ? tx("Working on this step") : tx("Working on the next step");
  return ahead === 1 ? tx("1 step ahead") : tx`${ahead} steps ahead`;
}

/** Whether a factory's task is worked on now. */
function WorkMark({ state }: { state: LineState }) {
  const tx = useTx();
  const active = useFollow((s) => s.active);
  return (
    <span className={styles.mark}>
      {!active ? (
        <Icon name="check" size={16} label={tx("Finished")} />
      ) : state === "lead" ? (
        <Icon name="pause" size={16} label={tx("Paused")} />
      ) : (
        <Spinner size={14} label={tx("Working…")} />
      )}
    </span>
  );
}

/** What is left of the reading time, as a hairline that runs down; nothing while the step holds. */
function ReadingTime() {
  const reading = useFollow((s) => s.reading);
  const shows = useFollow((s) => !s.held && s.pace === "read" && isFollowing(s.follow) && !atLatest(s));
  if (!reading || reading.since === null || !shows) return null;
  const left = readingLeft(reading);
  return (
    <span
      key={`${reading.id}:${reading.since}`}
      className={styles.reading}
      aria-hidden="true"
      style={{ "--from": left / reading.total, "--left": `${left}ms` } as CSSProperties}
    />
  );
}

/** The count, which opens the list of steps of this turn. */
function StepCount({ step }: { step: Step | undefined }) {
  const tx = useTx();
  const steps = useFollow((s) => s.steps);
  const [list, setList] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const turn = steps.at(-1)?.turn;
  const at = placeInTurn(steps, step?.id ?? null);
  const shown = at && step?.turn === turn ? at : { n: 0, of: steps.filter((s) => s.turn === turn).length };
  const items: MenuItem[] = steps
    .filter((s) => s.turn === (step?.turn ?? turn))
    .map((s) => ({
      id: s.id,
      label: s.title,
      verbatim: true,
      shortcut: tx(PLACE_LABEL[s.place]),
      current: s.id === step?.id,
      run: () => goToStep(s.id, true),
    }));
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={styles.count}
        aria-haspopup="menu"
        aria-expanded={list}
        {...tooltipAttrs(tx("Steps"))}
        onClick={() => setList(!list)}
      >
        {tx`${shown.n} of ${shown.of}`}
      </button>
      <Menu
        open={list}
        onClose={() => setList(false)}
        anchor={anchor}
        items={items}
        placement="top-start"
        aria-label="Steps"
      />
    </>
  );
}

function LineMenu({ task, inside }: { task: AgentTask; inside: boolean }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const pace = useFollow((s) => s.pace);
  const active = useFollow((s) => s.active);
  const paused = usePause((s) => !!s.states.get(task.id)?.paused);
  const items: MenuItem[] = [
    { kind: "header", label: "Go to the Next Step" },
    ...PACES.map((p) => ({ label: p.label, checked: p.pace === pace, run: () => setFollowPace(p.pace) })),
    { kind: "separator" },
    ...(active && !paused && canPause(task)
      ? [
          {
            label: "Take the Lead",
            shortcut: shortcutLabel("agents.togglePause"),
            run: () => void takeLead(task.id),
          },
        ]
      : []),
    { label: "Review Changes", run: () => reviewChanges(task) },
    ...(inside ? [] : [{ label: "Hide the Steps", run: () => useFollow.setState({ open: false }) }]),
  ];
  return (
    <>
      <IconButton
        ref={anchor}
        icon="chevron-down"
        size="small"
        title="How Steps Turn"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        items={items}
        placement="top-end"
        aria-label="How Steps Turn"
      />
    </>
  );
}

function Caption({ line }: { line: Line }) {
  const tx = useTx();
  const opened = useFollow((s) => s.opened);
  const { state, step, yours } = line;
  const working = useFollow((s) => s.active && atLatest(s));
  const held = usePause((s) => s.states.get(line.task.id)?.held);
  let title = step?.title ?? tx("Started working");
  let why = step?.why ?? "";
  if (state === "lead") {
    title = tx("You have the lead");
    why = held
      ? tx`Claude waits before: ${held.title}`
      : tx("Claude stops before its next step, and hears what you changed when you hand back.");
  } else if (state === "yours") {
    title = tx`${yours!.label} is yours`;
    why = tx("Claude works around it until you give it back.");
  } else if (state === "away") {
    title = opened ? tx`You opened ${opened}` : tx("You are looking around");
    why = step ? tx`Your place is kept: ${step.title}` : tx("Your place is kept.");
  } else if (!why && step?.place === "code" && step.path) {
    const file = fileName(step.path);
    const at = toolTarget(step.calls.at(-1)!)?.line ?? null;
    // The title made from the call names the file already.
    if (title.includes(file)) why = "";
    else if (!working) why = tx`Changed ${file}`;
    else why = at === null ? tx`Editing ${file}` : tx`Editing ${file}, line ${at + 1}`;
  }
  return (
    <div className={styles.caption} aria-live="polite">
      <span className={styles.title} {...tooltipAttrs(title, undefined, true)}>
        {title}
      </span>
      {why && (
        <span className={styles.why} {...tooltipAttrs(why, undefined, true)}>
          {why}
        </span>
      )}
    </div>
  );
}

function Controls({ line }: { line: Line }) {
  const { state, task, yours } = line;
  const progress = useProgress();
  const ahead = useFollow((s) => stepsAhead(s));
  const held = useFollow((s) => s.held);
  const byHand = useFollow((s) => s.pace === "manual" || !goesAlong(s));
  const active = useFollow((s) => s.active);
  if (state === "lead")
    return (
      <>
        <Button
          size="small"
          variant="ghost"
          title="Let Claude do one thing, then stop again"
          onClick={() => {
            askForStep();
            void stepTask(task.id);
          }}
        >
          One Step
        </Button>
        <Button size="small" variant="primary" className={styles.main} onClick={() => void handBack(task.id)}>
          Hand Back
        </Button>
      </>
    );
  const main =
    state === "yours" ? (
      <Button size="small" variant="primary" className={styles.main} onClick={yours!.giveBack}>
        Give It Back
      </Button>
    ) : state === "away" ? (
      <Button size="small" variant="primary" className={styles.main} onClick={goBack}>
        Go Back
      </Button>
    ) : ahead === 0 && !active ? (
      <Button size="small" className={styles.main} onClick={() => reviewChanges(task)}>
        Review Changes
      </Button>
    ) : byHand ? (
      <Button size="small" variant="primary" className={styles.main} disabled={ahead === 0} onClick={() => turnStep(1)}>
        Next Step
      </Button>
    ) : held ? (
      <Button size="small" variant="primary" className={styles.main} onClick={continueSteps}>
        Continue
      </Button>
    ) : (
      <Button size="small" className={styles.main} onClick={() => useFollow.setState({ held: true })}>
        Hold
      </Button>
    );
  return (
    <>
      <span className={styles.progress} role="status">
        {progress}
      </span>
      {state === "step" && ahead > 0 && (
        <Button size="small" variant="ghost" className={styles.skip} onClick={skipToNow}>
          Skip to Now
        </Button>
      )}
      {main}
    </>
  );
}

/** The line under the work area: gone while a Live view has the steps, which carries its own. */
export function StageLine() {
  return useFollow((s) => isInPlace(s)) ? null : <StepLine />;
}

export function StepLine({ inside = false }: { inside?: boolean }) {
  const tx = useTx();
  const line = useLine(inside);
  const first = useFollow((s) => !s.steps.length || s.at === null || s.steps[0]!.id === s.at);
  const latest = useFollow((s) => atLatest(s));
  const on = useFollow((s) => s.on);
  if (!line) return null;
  return (
    <section
      className={clsx(styles.line, inside && styles.inside)}
      aria-label={line.task.factory ? tx("Steps") : "Claude's steps"}
      data-testid="step-line"
      data-state={line.state}
    >
      <ReadingTime />
      {line.task.factory ? <WorkMark state={line.state} /> : <LeadMarks task={line.task} />}
      <span className={styles.turns}>
        <IconButton
          icon="chevron-left"
          title="Previous Step"
          shortcut={shortcutLabel("agents.followPreviousChange")}
          disabled={first}
          onClick={() => turnStep(-1)}
        />
        <IconButton
          icon="chevron-right"
          title="Next Step"
          shortcut={shortcutLabel("agents.followNextChange")}
          disabled={latest}
          onClick={() => turnStep(1)}
        />
      </span>
      {(line.step || !inside) && <StepCount step={line.step} />}
      <Caption line={line} />
      <Controls line={line} />
      <LineMenu task={line.task} inside={inside} />
      {on && !inside && (
        <IconButton
          icon="close"
          size="small"
          title="Stop Following"
          shortcut={shortcutLabel("agents.toggleFollow")}
          onClick={switchOff}
        />
      )}
    </section>
  );
}
