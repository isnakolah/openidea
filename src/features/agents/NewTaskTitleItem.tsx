import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { BarButton, Icon, IconButton, Spinner, lazyComponent } from "@/ui";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { useChromeIconSize } from "@/ui/density";
import { providerIcon } from "./model";
import { loadEntries, refreshChanges, useAgents } from "./store";
import {
  readyTasks,
  runningTasks,
  waitingTasks,
  widgetKey,
  widgetLabel,
  widgetState,
  type WidgetState,
} from "./agentWidget";
import { useThrottled } from "./widgetThrottle";
import { closeWidgetPopups, newTask, registerWidget, toggleActivity, useWidgetPopups } from "./widgetPopups";
import { openChat, openRequest, openReview } from "./widgetActions";
import { ActivityCard } from "./ActivityCard";
import styles from "./NewTaskTitleItem.module.css";

const Launcher = lazyComponent(() => import("./Launcher").then((m) => m.Launcher));

const HOVER_OPEN_MS = 600;
const HOVER_CLOSE_MS = 300;

const agentName = (id: string) => useAgents.getState().providers.find((p) => p.id === id)?.name ?? id;

/** Loads what the label needs: the requests of waiting tasks, the newest running task's steps, a ready task's diff. */
function useWidgetData(state: WidgetState) {
  const tasks = useAgents((s) => s.tasks);
  const waiting = waitingTasks({ tasks: tasks.values(), entries: new Map() })
    .slice(0, 3)
    .map((t) => t.id);
  const newest = runningTasks(tasks.values())[0]?.id;
  const conversations = [...waiting, ...(newest ? [newest] : [])].join("\n");
  useEffect(() => {
    const s = useAgents.getState();
    for (const id of conversations ? conversations.split("\n") : []) {
      if (!s.entries.has(id) && !s.entryLoads.has(id)) void loadEntries(id).catch(() => {});
    }
  }, [conversations]);
  const ready = state.kind === "ready" ? state.task.id : null;
  useEffect(() => {
    if (ready && !useAgents.getState().changes.has(ready)) void refreshChanges(ready).catch(() => {});
  }, [ready]);
}

function StateIcon({ state, size }: { state: WidgetState; size: number }) {
  const selected = useAgents((s) => s.providers.find((p) => p.id === s.draft.provider) ?? s.providers[0]);
  switch (state.kind) {
    case "needs":
      return <Icon name="warning" size={size} className={styles.icon} />;
    case "failed":
      return <Icon name={state.limited ? "clock" : "error"} size={size} className={styles.icon} />;
    case "ready":
      return <Icon name="success" size={size} className={styles.icon} />;
    case "working":
      return <Spinner size={Math.max(10, size - 4)} />;
    case "quiet":
      return <Icon name={selected ? providerIcon(selected.id, selected.base) : "toolwindow-agents"} size={size} />;
  }
}

/** What the widget shows, with the counts it announces. */
interface LiveState {
  state: WidgetState;
  waiting: number;
  ready: number;
}

function readLive(): LiveState {
  const s = useAgents.getState();
  const input = {
    tasks: [...s.tasks.values()],
    unread: s.unread,
    entries: s.entries,
    changes: s.changes,
    awaitingCommit: s.awaitingCommit,
    awaitingPush: s.awaitingPush,
  };
  return { state: widgetState(input), waiting: waitingTasks(input).length, ready: readyTasks(input).length };
}

const liveKey = (live: LiveState) => `${widgetKey(live.state)}|${live.waiting}|${live.ready}`;

/** The widget's state, rendered again only when what it shows changes, not on every streamed token. */
function useWidgetState(): LiveState {
  const [live, setLive] = useState(readLive);
  useEffect(() => {
    const update = () => {
      const next = readLive();
      setLive((prev) => (liveKey(prev) === liveKey(next) ? prev : next));
    };
    update();
    return useAgents.subscribe(update);
  }, []);
  return live;
}

/**
 * Main toolbar: the agent widget. Its label is the most urgent agent event and a click does
 * that thing; ▾ (or resting on it) shows the activity card; + opens the New Task launcher.
 */
export function NewTaskTitleItem() {
  const tx = useTx();
  const iconSize = useChromeIconSize();
  const selectedName = useAgents(
    (s) => (s.providers.find((p) => p.id === s.draft.provider) ?? s.providers[0])?.name ?? null,
  );
  const live = useWidgetState();
  useWidgetData(live.state);
  const { state, waiting, ready } = useThrottled(live, liveKey);
  const label = widgetLabel(state, tx, agentName, selectedName);
  const { launcher, card } = useWidgetPopups();
  const root = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  const hoverOpen = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hoverClose = useRef<ReturnType<typeof setTimeout>>(undefined);
  const quiet = state.kind === "quiet";
  const counts = { waiting, ready };

  useEffect(() => registerWidget(() => !!root.current && root.current.getClientRects().length > 0), []);
  useEffect(
    () => () => {
      clearTimeout(hoverOpen.current);
      clearTimeout(hoverClose.current);
    },
    [],
  );

  const run = () => {
    // Clicked again, the popup it opened closes.
    if (state.kind === "working" && card === "click") return closeWidgetPopups();
    if (state.kind === "quiet" && launcher) return closeWidgetPopups();
    closeWidgetPopups();
    switch (state.kind) {
      case "needs":
        // A prepared commit is made in the Commit window, not in the chat.
        return state.request === "commit" ? void executeAction("vcs.commit") : openRequest(state.task.id);
      case "failed":
        return openChat(state.task.id);
      case "ready":
        return state.changed ? openReview(state.task.id) : openChat(state.task.id);
      case "working":
        return toggleActivity();
      case "quiet":
        return newTask();
    }
  };

  const hover = (inside: boolean) => {
    clearTimeout(hoverOpen.current);
    clearTimeout(hoverClose.current);
    const popups = useWidgetPopups.getState();
    if (inside) {
      if (!quiet && !popups.card && !popups.launcher)
        hoverOpen.current = setTimeout(() => {
          if (!useWidgetPopups.getState().launcher) useWidgetPopups.setState({ card: "hover" });
        }, HOVER_OPEN_MS);
    } else if (popups.card === "hover") {
      hoverClose.current = setTimeout(() => {
        if (useWidgetPopups.getState().card === "hover") useWidgetPopups.setState({ card: false });
      }, HOVER_CLOSE_MS);
    }
  };

  // The screen reader hears the counts with the sentence.
  const announced = [
    label.sentence,
    !quiet && counts.waiting > 1 && state.kind !== "needs" ? tx`${counts.waiting} waiting on you` : null,
    !quiet && counts.ready > 0 && state.kind !== "ready" ? tx`${counts.ready} ready to review` : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <div
      ref={root}
      className={clsx(styles.root, styles[state.kind])}
      onMouseEnter={() => hover(true)}
      onMouseLeave={() => hover(false)}
    >
      <BarButton
        ref={main}
        variant="title"
        className={styles.main}
        tooltip={label.sentence}
        aria-label={announced}
        shortcut={quiet ? shortcutLabel("agents.newTask") : undefined}
        aria-haspopup={state.kind === "working" || quiet ? "dialog" : undefined}
        aria-expanded={state.kind === "working" ? card !== false : quiet ? launcher : undefined}
        onClick={run}
      >
        <StateIcon state={state} size={iconSize} />
        <span key={widgetKey(state)} className={styles.label} data-toolbar-label="">
          <span className={styles.verb}>{label.verb}</span>
          {label.item && <span className={styles.item}>{label.item}</span>}
          {label.badge && <span className={styles.badge}>{label.badge}</span>}
        </span>
      </BarButton>
      {!quiet && (
        <IconButton
          icon="chevron-down"
          iconSize={12}
          className={styles.chevron}
          title="Agent Activity"
          shortcut={shortcutLabel("agents.openActivity")}
          aria-haspopup="dialog"
          aria-expanded={card !== false}
          onClick={toggleActivity}
        />
      )}
      {!quiet && (
        <IconButton
          icon="plus"
          className={styles.plus}
          title="New Task"
          shortcut={shortcutLabel("agents.newTask")}
          aria-haspopup="dialog"
          aria-expanded={launcher}
          onClick={() => (launcher ? closeWidgetPopups() : newTask())}
        />
      )}
      {card !== false && (
        <ActivityCard
          anchor={root}
          focus={card === "click"}
          onHover={hover}
          onClose={(reason) => {
            useWidgetPopups.setState({ card: false });
            if (reason === "escape") requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
          }}
        />
      )}
      {launcher && <Launcher onClose={() => useWidgetPopups.setState({ launcher: false })} />}
    </div>
  );
}
