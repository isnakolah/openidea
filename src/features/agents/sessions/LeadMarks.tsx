/**
 * The two marks of who leads, at the start of the step line under the work: the agent's logo and the user's initial. The one in front, bigger,
 * leads; close together, the user is with the agent; apart, they look elsewhere and the number says
 * how many steps the agent is ahead. Pressing a mark gives it the lead, or goes back to the agent.
 */
import clsx from "clsx";
import { useEffect, useState } from "react";
import type { AgentTask } from "@/bindings";
import { commands } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { call } from "@/platform/ipc";
import { shortcutLabel } from "@/platform/keymap";
import { useProject } from "@/platform/project";
import { useYours } from "@/platform/yours";
import { Icon, tooltipAttrs } from "@/ui";
import { isFollowing } from "../follow/followState";
import { useFollow } from "../follow/followStore";
import { goBack, stepsAhead } from "../follow/pacer";
import { handBack, takeLead } from "../lead";
import { isBusy } from "../model";
import { canPause, usePause } from "../pause";
import { agentIcon, useAgents } from "../store";
import { pendingRequest } from "../workItems";
import { useAwaiting } from "./attention";
import styles from "./LeadMarks.module.css";

/** The first letter of the name the user commits with; empty until it is known. */
function useInitial(): string {
  const root = useProject((s) => s.project?.root ?? null);
  const [initial, setInitial] = useState("");
  useEffect(() => {
    let live = true;
    void call(commands.vcsConfigGet(root, "user.name")).then(
      (name) => live && setInitial([...(name?.trim() ?? "")][0]?.toUpperCase() ?? ""),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [root]);
  return initial;
}

export function LeadMarks({ task }: { task: AgentTask }) {
  const tx = useTx();
  const initial = useInitial();
  const icon = useAgents((s) => agentIcon(task.provider, s.providers));
  const asks = useAgents((s) => !!pendingRequest(s.entries.get(task.id)));
  const awaits = useAwaiting(task.id);
  const pause = usePause((s) => s.states.get(task.id));
  const followed = useFollow((s) => s.task === task.id);
  const away = useFollow((s) => s.task === task.id && !isFollowing(s.follow));
  const ahead = useFollow((s) => (s.task === task.id ? stepsAhead(s) : 0));
  const yours = useYours((s) => s.items.findLast((i) => i.task === task.id));
  const working = isBusy(task.status);
  const leads = !working ? "nobody" : pause?.paused ? "you" : "agent";
  // It stopped at something the user has: a file they work in, or what it prepared for them.
  const waits = leads === "agent" && (!!pause?.held?.yours || !!awaits);

  const agentLabel =
    leads === "you"
      ? tx("Hand Back the Lead")
      : pause?.held?.yours && yours
        ? tx`Claude waits for ${yours.label}. Give It Back`
        : away
          ? ahead > 0
            ? tx`Go to Claude, ${ahead} steps ahead`
            : tx("Go to Claude")
          : leads === "agent"
            ? tx("Claude leads and you are with it")
            : tx("Claude has finished");
  const youLabel =
    leads === "you" ? tx("You have the lead") : asks ? tx("Claude asks you to step in") : tx("Take the Lead");
  const canLead = working && canPause(task);

  const onAgent = () => {
    if (leads === "you") return void handBack(task.id);
    if (pause?.held?.yours && yours) return yours.giveBack();
    if (followed) goBack();
  };
  return (
    <span className={clsx(styles.marks, away && styles.apart)} data-leads={leads} data-testid="lead-marks">
      <button
        type="button"
        className={styles.agent}
        aria-label={agentLabel}
        {...tooltipAttrs(agentLabel, leads === "you" ? shortcutLabel("agents.togglePause") : undefined)}
        onClick={onAgent}
      >
        <span className={styles.disc}>
          <Icon name={icon} size={leads === "you" ? 10 : 14} />
        </span>
        {waits && <span className={styles.dot} aria-hidden="true" />}
      </button>
      {away && ahead > 0 && (
        <span className={styles.ahead} aria-hidden="true">
          +{Math.min(ahead, 99)}
        </span>
      )}
      <button
        type="button"
        className={styles.you}
        aria-label={youLabel}
        aria-disabled={!canLead || leads === "you"}
        {...tooltipAttrs(youLabel, shortcutLabel("agents.togglePause"))}
        onClick={() => {
          if (canLead && leads === "agent") void takeLead(task.id);
        }}
      >
        <span className={styles.disc}>{initial || <Icon name="api-person" size={12} />}</span>
        {asks && leads === "agent" && <span className={styles.dot} aria-hidden="true" />}
      </button>
    </span>
  );
}
