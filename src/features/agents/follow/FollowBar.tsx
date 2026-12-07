/**
 * The Follow mode bar above the active editor: what the followed agent does now and Pause;
 * once the user took over, where the agent is and Resume Following; when it is done, what
 * it changed and Review.
 */
import type { CSSProperties } from "react";
import type { AgentEntry } from "@/bindings";
import { useEditorRegistry } from "@/editor/api";
import { useTx } from "@/platform/i18n";
import { Button, Icon, IconButton } from "@/ui";
import { editorService, type EditorBanner } from "@/workbench/contributions";
import { CHANGES_KIND, changesKey } from "../model";
import { agentIcon, useAgents } from "../store";
import { ACTIVITY_STATUS, activityOf } from "../workingStatus";
import { isFollowing } from "./followState";
import { pauseFollow, resumeFollow, setFollowView, useFollow } from "./followStore";
import {
  agentColor,
  fileName,
  isEditTool,
  isReadTool,
  lastEditLocation,
  lastTurn,
  toolRunning,
  toolTarget,
  turnSummary,
} from "./model";
import styles from "./FollowBar.module.css";

const NO_ENTRIES: AgentEntry[] = [];

type BarState = "following" | "paused" | "done";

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
    return !!entries && lastEditLocation(entries) !== null;
  });
  if (!task || path !== activePath) return null;
  // Nothing to follow yet (the agent thinks, reads or runs commands): no bar over the user's editor.
  if (!changed) return null;
  if (active) return following ? "following" : "paused";
  return worked && status === "ready" && dismissedDone !== `${task}:${updated ?? 0}` ? "done" : null;
}

/** `registerEditorBanner`'s answer: the bar shows on the active editor only. */
export function useFollowBanner(path: string): EditorBanner | null {
  const state = useBarState(path);
  return state ? { text: state } : null;
}

/** The live activity of the turn: "Editing Foo.cs", "Reading Bar.cs", or the working status. */
function useActivity(entries: readonly AgentEntry[], waiting: boolean): string {
  const tx = useTx();
  if (waiting) return tx("Waiting for your answer");
  const turn = lastTurn(entries);
  const last = turn.at(-1);
  if (last?.type === "tool" && toolRunning(last)) {
    const target = toolTarget(last);
    if (target && isEditTool(last)) return tx`Editing ${fileName(target.path)}`;
    if (target && isReadTool(last)) return tx`Reading ${fileName(target.path)}`;
  }
  return tx(ACTIVITY_STATUS[activityOf(turn) ?? "working"]);
}

export function FollowBar({ path }: { path: string; banner: EditorBanner }) {
  const tx = useTx();
  const state = useBarState(path);
  const taskId = useFollow((s) => s.task);
  const pausedByUser = useFollow((s) => s.follow.mode === "paused" && s.follow.by === "user");
  const view = useFollow((s) => s.view);
  const task = useAgents((s) => (taskId ? s.tasks.get(taskId) : undefined));
  const entries = useAgents((s) => (taskId ? s.entries.get(taskId) : undefined)) ?? NO_ENTRIES;
  const agent = useAgents((s) =>
    task ? (s.providers.find((p) => p.id === task.provider)?.name ?? task.provider) : "",
  );
  const activity = useActivity(entries, task?.status === "needsInput");
  if (!state || !task) return null;
  const style = { "--agent-color": agentColor(task.provider) } as CSSProperties;

  if (state === "done") {
    const { files, added, removed } = turnSummary(entries);
    const count = files === 1 ? tx("1 file") : tx`${files} files`;
    return (
      <div className={styles.bar} style={style} role="status">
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
    const where = lastEditLocation(entries);
    const location = where ? `${fileName(where.path)}${where.line !== null ? `:${where.line + 1}` : ""}` : null;
    return (
      <div className={`${styles.bar} ${styles.paused}`} style={style} role="status">
        <Icon name="pause" size={14} className={styles.pausedIcon} />
        <strong className={styles.title}>{pausedByUser ? tx("Following paused") : tx("Paused, you're editing")}</strong>
        {where && location && (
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
            {tx`${agent} last changed ${location}`}
          </button>
        )}
        <span className={styles.spacer} />
        <div className={styles.actions}>
          <Button size="small" variant="primary" onClick={resumeFollow}>
            Resume Following
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.bar} style={style} role="status">
      <Icon name={agentIcon(task.provider)} size={14} className={styles.icon} />
      <strong className={styles.title}>{tx`Following ${agent}`}</strong>
      <span className={styles.activity} aria-live="off">
        {activity}
      </span>
      <span className={styles.spacer} />
      <span className={styles.hint}>{tx("Type or click to take over")}</span>
      <div className={styles.actions}>
        <Button
          size="small"
          variant="ghost"
          title={view === "diff" ? tx("Show each change in the file") : tx("Show each change as a diff")}
          onClick={() => setFollowView(view === "diff" ? "editor" : "diff")}
        >
          {view === "diff" ? tx("Show in Editor") : tx("Show as Diff")}
        </Button>
        <Button size="small" onClick={() => pauseFollow()}>
          Pause
        </Button>
      </div>
    </div>
  );
}
