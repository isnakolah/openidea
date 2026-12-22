/** What a session does now, whatever checkout it works in: its step in full, and the line that turns them. */
import type { AgentTask } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { Button, Icon, tooltipAttrs } from "@/ui";
import { usePaneShown } from "@/ui/paneShown";
import { AgentsBar } from "@/workbench/AgentsBar";
import type { EditorInput } from "@/workbench/contributions";
import { holdStep, taskStyle, useFollow } from "../follow/followStore";
import { StepLine } from "../follow/StepLine";
import { PLACE_LABEL, type Step } from "../follow/steps";
import { isBusy } from "../model";
import type { LiveData } from "./model";
import { placeName } from "./place";
import { useInPlace, useLastSaid, useSessionSteps, useShownAgents } from "./session";
import { StepBody } from "./StepBody";
import { StepWords } from "./StepWords";
import styles from "./Live.module.css";

/** Who works on a factory's task is the Lead's matter: only the person's own chats sign their caret. */
const writerOf = (task: AgentTask) => {
  if (task.factory) return { name: "", color: "var(--fg-strong)" };
  const { label, color } = taskStyle(task.id);
  return { name: label, color };
};

/** Before the first step: what the agent says it is about. */
function Quiet({ task }: { task: AgentTask }) {
  const tx = useTx();
  const said = useLastSaid(task.id);
  const load = useShownAgents((s) => s.entryLoads.get(task.id));
  const state = load?.error
    ? load.error
    : load
      ? tx("Loading…")
      : isBusy(task.status)
        ? tx("Reading the code…")
        : tx("Nothing has been done yet");
  return (
    <div className={styles.quiet} role="status">
      <p>{state}</p>
      {said && <p className={styles.said}>{said}</p>}
    </div>
  );
}

function Head({ step, root }: { step: Step; root: string }) {
  const tx = useTx();
  const { icon, name: own, whole } = placeName(step, root);
  const name = own ?? tx(PLACE_LABEL[step.place]);
  return (
    <header className={styles.head}>
      <Icon name={icon} size={16} />
      <span className={styles.name} {...tooltipAttrs(whole ?? undefined, undefined, true)}>
        {name}
      </span>
    </header>
  );
}

export function Live({ session }: { session: string }) {
  const tx = useTx();
  const shown = usePaneShown();
  const task = useShownAgents((s) => s.tasks.get(session));
  const { followed, at, newest, raise } = useInPlace(session, shown && !!task);
  const steps = useSessionSteps(session);
  // Its agent's name comes with the first look at the tasks.
  useFollow((s) => s.styles.get(session));
  if (!task)
    return (
      <div className={styles.live}>
        <div className={styles.quiet} role="status">
          <p>{tx("This session is no longer here")}</p>
        </div>
      </div>
    );
  const step = followed ? steps.find((s) => s.id === at) : steps.at(-1);
  const writer = isBusy(task.status) && newest ? writerOf(task) : null;
  return (
    <section
      className={styles.live}
      aria-label={task.factory ? tx("Live") : task.title}
      data-testid="session-live"
      data-session={session}
    >
      {step && (
        <AgentsBar>
          <Head step={step} root={task.cwd} />
        </AgentsBar>
      )}
      <div
        className={styles.body}
        onWheelCapture={followed ? holdStep : undefined}
        onPointerDownCapture={followed ? holdStep : undefined}
      >
        {step ? (
          <StepBody session={session} step={step} steps={steps} writer={writer} root={task.cwd} />
        ) : (
          <Quiet task={task} />
        )}
      </div>
      {followed ? (
        <StepLine inside />
      ) : (
        steps.length > 0 && (
          <footer className={styles.foot}>
            <StepWords steps={steps} />
            {/* Another view on screen turns the steps of its own session. */}
            <Button onClick={raise}>Turn the Steps Here</Button>
          </footer>
        )
      )}
    </section>
  );
}

/** Its own editor page (`LIVE_KIND`). */
export function LivePage({ input }: { input: EditorInput }) {
  const { session } = input.data as LiveData;
  return <Live key={session} session={session} />;
}
