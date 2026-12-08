/**
 * The Follow mode bar above the active editor: what the followed agent does now, where, its
 * changes of this turn to step through, and Take Over; once the user has control, where the
 * agent is and Follow Again; when it is done, what it changed and Review. All three keep one
 * height, so the code below never jumps.
 */
import type { CSSProperties } from "react";
import type { AgentEntry } from "@/bindings";
import { useEditorRegistry } from "@/editor/api";
import { useTx } from "@/platform/i18n";
import { Button, Icon, IconButton } from "@/ui";
import { editorService, type EditorBanner } from "@/workbench/contributions";
import { CHANGES_KIND, changesKey } from "../model";
import { canPause, setPaused, stepTask, usePause } from "../pause";
import { agentIcon, useAgents } from "../store";
import { ACTIVITY_STATUS, activityOf } from "../workingStatus";
import { isFollowing } from "./followState";
import { resumeFollow, setFollowView, useFollow } from "./followStore";
import {
  agentColor,
  changeIndex,
  isEditTool,
  isReadTool,
  lastEditLocation,
  lastTurn,
  locationLabel,
  runningCommand,
  fileName,
  toolRunning,
  toolTarget,
  turnChanges,
  turnSummary,
} from "./model";
import { takeOver } from "./navigate";
import styles from "./FollowBar.module.css";

const NO_ENTRIES: AgentEntry[] = [];

/** `held`: the user paused the session (Pause and Step); its next edit or command waits. */
type BarState = "following" | "paused" | "done" | "held";

/** The bar's state for the editor of `path`; null when it shows none. */
function useBarState(path: string): BarState | null {
  const activePath = useEditorRegistry((s) => s.active?.ctx.path ?? null);
  const task = useFollow((s) => s.task);
  const active = useFollow((s) => s.active);
  const worked = useFollow((s) => s.worked);
  const following = useFollow((s) => isFollowing(s.follow));
  const dismissedDone = useFollow((s) => s.dismissedDone);
  const status = useAgents((s) => (task ? s.tasks.get(task)?.status : undefined));
  const updated = useAgents((s) => (task ? s.tasks.get(task)?.updatedMs : undefined));
  const changed = useAgents((s) => {
    const entries = task ? s.entries.get(task) : undefined;
    return !!entries && (lastEditLocation(entries) !== null || runningCommand(entries) !== null);
  });
  const sessionPaused = usePause((s) => (task ? !!s.states.get(task)?.paused : false));
  if (!task || path !== activePath) return null;
  if (sessionPaused && active) return "held";
  // Nothing to follow yet (the agent thinks or reads): no bar over the user's editor.
  if (!changed) return null;
  if (active) return following ? "following" : "paused";
  return worked && status === "ready" && dismissedDone !== `${task}:${updated ?? 0}` ? "done" : null;
}

/** `registerEditorBanner`'s answer: the bar shows on the active editor only. */
export function useFollowBanner(path: string): EditorBanner | null {
  const state = useBarState(path);
  return state ? { text: state } : null;
}

/** The followed agent's latest change, with its line from the tool or from the caret an editor draws. */
function useAgentLocation(task: string | undefined, entries: readonly AgentEntry[]) {
  const where = lastEditLocation(entries);
  const caretLine = useFollow((s) =>
    where && task && s.caretLine?.path === where.path && s.caretLine.task === task ? s.caretLine.line : null,
  );
  return where ? { path: where.path, line: where.line ?? caretLine } : null;
}

/**
 * The live activity of the turn: "Editing Foo.cs:358", "Reading Bar.cs" or the working
 * status; `writing` when it names the latest change itself.
 */
function useActivity(
  entries: readonly AgentEntry[],
  waiting: boolean,
  where: { path: string; line: number | null } | null,
): { text: string; writing: boolean } {
  const tx = useTx();
  if (waiting) return { text: tx("Waiting for your answer"), writing: false };
  const turn = lastTurn(entries);
  const last = turn.at(-1);
  if (last?.type === "tool" && toolRunning(last)) {
    const target = toolTarget(last);
    if (target && isEditTool(last)) {
      const line = target.line ?? (where?.path === target.path ? where.line : null);
      return { text: tx`Editing ${locationLabel(target.path, line)}`, writing: true };
    }
    if (target && isReadTool(last)) return { text: tx`Reading ${fileName(target.path)}`, writing: false };
  }
  const command = runningCommand(entries);
  if (command) return { text: command.title, writing: false };
  return { text: tx(ACTIVITY_STATUS[activityOf(turn) ?? "working"]), writing: false };
}

/** "Change 2 of 5" between buttons that open the previous and next change of this turn. */
function ChangeStepper({ entries }: { entries: readonly AgentEntry[] }) {
  const tx = useTx();
  const at = useFollow((s) => s.changeAt);
  const changes = turnChanges(entries);
  const index = changeIndex(changes, at);
  if (index < 0) return null;
  return (
    <span className={styles.stepper} role="group" aria-label={tx("Agent changes")}>
      <IconButton icon="arrow-up" size="small" action="agents.followPreviousChange" disabled={index <= 0} />
      <span className={styles.count}>{tx`Change ${index + 1} of ${changes.length}`}</span>
      <IconButton
        icon="arrow-down"
        size="small"
        action="agents.followNextChange"
        disabled={index >= changes.length - 1}
      />
    </span>
  );
}

export function FollowBar({ path }: { path: string; banner: EditorBanner }) {
  const tx = useTx();
  const state = useBarState(path);
  const taskId = useFollow((s) => s.task);
  const view = useFollow((s) => s.view);
  const task = useAgents((s) => (taskId ? s.tasks.get(taskId) : undefined));
  const entries = useAgents((s) => (taskId ? s.entries.get(taskId) : undefined)) ?? NO_ENTRIES;
  const agent = useAgents((s) =>
    task ? (s.providers.find((p) => p.id === task.provider)?.name ?? task.provider) : "",
  );
  const where = useAgentLocation(task?.id, entries);
  const activity = useActivity(entries, task?.status === "needsInput", where);
  const held = usePause((s) => (taskId ? (s.states.get(taskId)?.held ?? null) : null));
  if (!state || !task) return null;
  const style = { "--agent-color": agentColor(task.provider) } as CSSProperties;

  if (state === "held") {
    return (
      <div key={state} className={styles.bar} style={style} role="status" data-testid="follow-paused-session">
        <Icon name="pause" size={14} className={styles.icon} />
        <strong className={styles.title}>{held ? tx("Paused before") : tx("Paused")}</strong>
        <span className={styles.activity} aria-live="polite" title={held?.title}>
          {held ? held.title : tx("The next edit or command waits")}
        </span>
        <span className={styles.spacer} />
        <div className={styles.actions}>
          <Button
            size="small"
            title={tx("Let this edit or command run, and hold the next one")}
            onClick={() => void stepTask(task.id)}
          >
            Step
          </Button>
          <Button
            size="small"
            variant="primary"
            title={tx("Let the agent go on without holding its edits and commands")}
            onClick={() => void setPaused(task.id, false)}
          >
            Resume
          </Button>
        </div>
      </div>
    );
  }

  if (state === "done") {
    const { files, added, removed } = turnSummary(entries);
    const count = files === 1 ? tx("1 file") : tx`${files} files`;
    return (
      <div key={state} className={styles.bar} style={style} role="status">
        <Icon name={agentIcon(task.provider)} size={14} className={styles.icon} />
        <strong className={styles.title}>{tx("Done")}</strong>
        {files > 0 && (
          <span className={styles.detail}>
            {count} <span className={styles.added}>+{added}</span> <span className={styles.removed}>−{removed}</span>
          </span>
        )}
        <span className={styles.spacer} />
        <div className={styles.actions}>
          <Button
            size="small"
            onClick={() =>
              void editorService().openInput(
                { kind: CHANGES_KIND, key: changesKey(task.id), data: { task: task.id } },
                { focus: true },
              )
            }
          >
            Review
          </Button>
          <IconButton
            icon="close"
            size="small"
            title="Dismiss"
            onClick={() => useFollow.setState({ dismissedDone: `${task.id}:${task.updatedMs ?? 0}` })}
          />
        </div>
      </div>
    );
  }

  if (state === "paused") {
    return (
      <div key={state} className={`${styles.bar} ${styles.paused}`} style={style} role="status">
        <Icon name="edit" size={14} className={styles.pausedIcon} />
        <strong className={styles.title}>{tx("You have control")}</strong>
        {where && (
          <button
            type="button"
            className={styles.link}
            title={where.path}
            onClick={() =>
              void editorService().openFile(where.path, {
                ...(where.line !== null ? { selection: { line: where.line, col: 0 } } : {}),
                focus: true,
              })
            }
          >
            {tx`${agent} last changed ${locationLabel(where.path, where.line)}`}
          </button>
        )}
        <ChangeStepper entries={entries} />
        <span className={styles.spacer} />
        <div className={styles.actions}>
          <Button
            size="small"
            variant="primary"
            title={tx("Show what the agent does again, from where it is now")}
            onClick={resumeFollow}
          >
            Follow Again
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div key={state} className={styles.bar} style={style} role="status">
      <Icon name={agentIcon(task.provider)} size={14} className={styles.icon} />
      <strong className={styles.title}>{tx`Following ${agent}`}</strong>
      <span className={styles.activity} aria-live="off">
        {activity.text}
      </span>
      {!activity.writing && where && (
        <span className={styles.location} title={where.path}>
          {locationLabel(where.path, where.line)}
        </span>
      )}
      <ChangeStepper entries={entries} />
      <span className={styles.spacer} />
      <div className={styles.actions}>
        <Button
          size="small"
          variant="ghost"
          title={view === "diff" ? tx("Show each change in the file") : tx("Show each change as a diff")}
          onClick={() => setFollowView(view === "diff" ? "editor" : "diff")}
        >
          {view === "diff" ? tx("Show in Editor") : tx("Show as Diff")}
        </Button>
        {canPause(task) && (
          <IconButton
            icon="pause"
            size="small"
            title={tx("Pause Agent")}
            onClick={() => void setPaused(task.id, true)}
          />
        )}
        <Button
          size="small"
          variant="primary"
          title={tx("Stop following and edit here; typing or clicking in the editor also takes over")}
          onClick={takeOver}
        >
          Take Over
        </Button>
      </div>
    </div>
  );
}
