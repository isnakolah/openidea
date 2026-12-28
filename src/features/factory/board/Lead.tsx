/** The one conversation with the Lead, the same on every page: who it is with, the plan, what was said. */
import { useId } from "react";
import { create } from "zustand";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button, Icon, IconButton, tooltipAttrs } from "@/ui";
import { Fold } from "@/ui/motion";
import { notifications, usePaneShown } from "@/workbench/contributions";
import { useActiveInput } from "../place/context";
import { WorkTalk } from "../place/Conversation";
import { usePlanning } from "../place/planning";
import { makeTitle, useProjectName } from "../setup/page/names";
import { PlanLead } from "../setup/plan/PlanLead";
import { cancelReading } from "../setup/store";
import { FollowButton } from "../shared/FollowButton";
import { clock, dollars } from "../shared/format";
import { worded } from "../shared/hostWords";
import { plainNames } from "../shared/names";
import { FollowNamed } from "../shared/ui";
import { Unread } from "../shared/Unread";
import { useFactory } from "../store";
import { Inspecting } from "./Inspecting";
import { isFixed, lead, leadAway } from "./model";
import { PausedState, PauseTools } from "./Paused";
import { useAsLeadLine, usePaused } from "./pausedState";
import { RestartLead } from "./Restart";
import { BOARD } from "./tabs";
import { AwayRecap } from "./Update";
import { useWorkView } from "./workViews";
import styles from "./lead.module.css";

/** In the window's header. */
export function LeadTitle() {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const planning = usePlanning();
  const away = !!factory && leadAway(factory);
  const still = away || !!factory?.paused;
  const shown = usePaneShown();
  useAsLeadLine(shown);
  const said = usePaused(factory, shown);
  return (
    <span className={styles.who}>
      <i data-tone={still ? "warn" : "good"} aria-hidden="true" />
      <b>{tx("Lead")}</b>
      {planning ? (
        <small>{tx("only reads until you start")}</small>
      ) : (
        <>
          {(away || !said) && (
            <small
              {...tooltipAttrs(
                "One conversation for the whole board. It stays as it is when you change tab, task or worktree",
              )}
            >
              {away ? tx("not answering") : factory?.paused ? tx("paused") : tx("the whole board")}
            </small>
          )}
          {said && <PausedState said={said} />}
        </>
      )}
    </span>
  );
}

export function LeadHeader() {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const planning = usePlanning();
  const said = usePaused(factory, usePaneShown());
  if (planning) {
    const { reading } = planning;
    return (
      <IconButton
        icon="pause"
        title={reading ? "Stop Reading the Project" : "Pause the Factory"}
        onClick={() => {
          if (reading) return void cancelReading();
          notifications().notify({ level: "info", title: tx("Nobody works yet, so there is nothing to pause.") });
        }}
      />
    );
  }
  if (!factory || isFixed(factory)) return null;
  return (
    <>
      {lead(factory)?.state === "working" && <FollowButton to={{ lead: true }} called={tx("Lead")} />}
      <PauseTools paused={factory.paused} said={said} />
    </>
  );
}

/** Whether the plan's row is open: it stays as it is when the window is closed and opened. */
const usePlanLine = create<{ open: boolean }>(() => ({ open: false }));

/** Where the plan stands; opens to what was agreed. */
function PlanLine({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { open } = usePlanLine();
  const facts = useId();
  const { plan, stages } = factory;
  if (!plan.outcome) return null;
  const outcome = plainNames(plan.outcome);
  const now = stages.findIndex((s) => s.state === "now");
  const stage = now < 0 ? stages.filter((s) => s.state === "done").length : now + 1;
  const total = stages.length;
  const stands = total > 0 && stage > 0 ? tx`stage ${stage} of ${total}` : null;
  return (
    <>
      <button
        type="button"
        className={styles.plan}
        aria-expanded={open}
        aria-controls={open ? facts : undefined}
        onClick={() => usePlanLine.setState({ open: !open })}
      >
        <small>{tx("Plan")}</small>
        <span {...tooltipAttrs(stands ? `${outcome}\n${stands}` : outcome, undefined, true)}>{outcome}</span>
        {stands && <small data-plan-stage="">{stands}</small>}
        <Icon name="chevron-down" size={12} />
      </button>
      <Fold open={open} id={facts}>
        <PlanFacts factory={factory} />
      </Fold>
    </>
  );
}

function PlanFacts({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { plan, delegation, usage } = factory;
  const { spendUsd } = usage;
  const used = dollars(spendUsd.used);
  // A cost nobody reported is never counted as nothing.
  const spent = spendUsd.estimate ? tx`At least ${used}` : used;
  const limit = spendUsd.limit === null ? null : dollars(spendUsd.limit);
  const rows: [string, string][] = [
    [tx("Goal"), plan.summary],
    [tx("Only you"), delegation.alwaysAsk.map(worded).join(", ")],
    [tx("Spent"), limit === null ? tx`${spent} so far. No limit is set.` : tx`${spent} so far. The limit is ${limit}.`],
  ];
  return (
    <dl className={styles.planFacts}>
      {rows
        .filter(([, text]) => text)
        .map(([name, text]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{plainNames(text)}</dd>
          </div>
        ))}
    </dl>
  );
}

export function LeadPanel() {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const unread = useFactory((s) => s.unread !== null);
  const view = useWorkView();
  const onBoard = useActiveInput()?.kind === BOARD && view === "board";
  const planning = usePlanning();
  const project = useProjectName();
  if (planning) return <PlanLead setup={planning} />;
  if (!factory)
    return (
      <div className={styles.none}>
        {factory === undefined && unread && <Unread />}
        {factory === null && (
          <>
            <p>{tx("This project has no software factory.")}</p>
            <Button onClick={() => void executeAction("factory.setup.enable")}>
              {project ? makeTitle(project) : tx("Make This Project a Factory")}
            </Button>
          </>
        )}
      </div>
    );
  const { recap } = factory;
  if (factory.external === "inspect")
    return (
      <div className={styles.inspecting}>
        <Inspecting factory={factory} />
        <p className={styles.hint}>{tx("Another tool runs this project, so there is no Lead to write to.")}</p>
      </div>
    );
  const news =
    leadAway(factory) && !onBoard
      ? { atMs: lead(factory)?.sinceMs ?? Infinity, node: <LeadAway factory={factory} /> }
      : recap
        ? { atMs: recap.toMs, node: <AwayRecap factory={factory} recap={recap} /> }
        : undefined;
  const isNew = !factory.cards.length && !factory.leadTalk.length;
  return (
    <div className={styles.lead}>
      <PlanLine factory={factory} />
      <FollowNamed value={true}>
        <WorkTalk
          factory={factory}
          news={news}
          after={
            isNew && <p className={styles.empty}>{tx("Nothing is planned yet. Tell the Lead what you want built.")}</p>
          }
        />
      </FollowNamed>
    </div>
  );
}

/** The board says it by itself; anywhere else this is where to do something about it. */
function LeadAway({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { activity, sinceMs } = lead(factory)!;
  return (
    <section className={styles.away} aria-label={tx("The Lead is not answering")}>
      <header>
        <Icon name="hourglass" size={14} />
        <b>{tx("The Lead is not answering")}</b>
      </header>
      <p>
        {(activity && plainNames(worded(activity))) ||
          (sinceMs === null ? tx("It has not answered yet.") : tx`It has not answered since ${clock(sinceMs)}.`)}{" "}
        {tx("It is tried again by itself, so you can simply wait.")}
      </p>
      <p>{tx("Work that needs no decision goes on. Nothing new starts, and nobody decides in the Lead's place.")}</p>
      <RestartLead factory={factory} />
    </section>
  );
}
