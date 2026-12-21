import { useRef } from "react";
import clsx from "clsx";
import {
  BarButton,
  Icon,
  IconButton,
  ToolbarGroup,
  ToolbarGroupDivider,
  ToolbarGroupName,
  toolbarGroupChevron,
} from "@/ui";
import { executeAction, getAction } from "@/platform/actions";
import { useContextKeys } from "@/platform/context";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { basename, useProject } from "@/platform/project";
import { useContributions, useDebugRunSessions, useWebRunConfigs } from "@/workbench/contributions";
import { ErrorBoundary } from "@/workbench/ErrorBoundary";
import { kindLabel } from "./configs";
import { startedByAgent } from "./agentConfig";
import { runAgent } from "./agentRuns";
import { cmakeConfigName, cmakeDebugUnavailable } from "./cmake";
import { AndroidVariantChooser } from "./AndroidVariantChooser";
import { currentFlutterDevice, useFlutterDevices } from "@/workbench/flutterDevices";
import { CMakeProfileChooser } from "./CMakeProfileChooser";
import { FlutterDeviceChooser } from "./FlutterDeviceChooser";
import { IosSimulatorChooser } from "./IosSimulatorChooser";
import { DeviceChooser } from "./DeviceChooser";
import { useRemoteLabel } from "./remote";
import { CURRENT_FILE, useRun, isLive, type RunSession } from "./store";
import { compoundTargets, selectedTarget } from "./sessionTargets";
import { isDebugOnly } from "./types";
import { openUrl } from "./navigate";
import { showRunConsole, startedByText, usePendingLaunches, useRunProcesses } from "./processes";
import { RunMark, type RunPhase } from "./RunMark";
import { hostOf, portOf, useWebApps } from "./webApp";
import { RunningItem } from "./RunningItem";
import { useShownConfigId } from "./top";
import styles from "./RunControl.module.css";

/** A new tab of the IDE browser on `url`, or the system browser when there is none. */
function openInNewTab(url: string) {
  if (getAction("browser.openUrl")) {
    void executeAction("browser.openUrl", { url, reuse: false, focus: true, source: "user" });
  } else void openUrl(url, { outside: true });
}

/** The run `configId` ended with, when it ended badly; stopping it isn't a failure. */
function failedRun(sessions: readonly RunSession[], configId: string | null): RunSession | null {
  const last = sessions
    .filter((s) => s.config.id === configId && !s.backgroundCheck)
    .reduce<RunSession | null>((a, s) => (!a || s.startedAt > a.startedAt ? s : a), null);
  if (!last || isLive(last) || last.stopped) return null;
  return last.status === "failed" || !!last.exitCode ? last : null;
}

/** Something to act on beside the name: a port to open, an exit code to see the log of, a pause. */
interface Slot {
  text: string;
  port?: boolean;
  tone: "link" | "warning" | "danger";
  tooltip: string;
  onClick: () => void;
}

/**
 * Title bar: one control, one width in every state. It shows the configuration on top: the selected
 * one, or whatever started running after it (`top.ts`). The mark before its name says what it is
 * doing; a short slot appears only when there is something to act on, in Build's place; Run, Debug
 * and Stop never move. The count of other processes sits just before it, outside that width.
 */
export function RunWidget() {
  const tx = useTx();
  const label = useRemoteLabel();
  const configs = useRun((s) => s.configs);
  // What the control shows and acts on: the selection, or what started running after it was picked.
  const shownId = useShownConfigId();
  const sessions = useRun((s) => s.sessions);
  const chooserOpen = useRun((s) => s.chooserOpen);
  const topTurn = useRun((s) => s.topTurn);
  const selected = configs.find((c) => c.id === shownId);
  const selectedName = selected ? cmakeConfigName(selected, tx) : "";
  const currentFile = shownId === CURRENT_FILE;
  // Remote JVM Debug and the like: only Debug applies, as in IDEA.
  const debugOnly = !!selected && isDebugOnly(selected);
  const running = sessions.filter((s) => isLive(s));
  const debug = useDebugRunSessions((s) => s.sessions);
  const compoundRunning = compoundTargets(selected, running, debug);
  // A Flutter configuration's target is its instance on the toolbar's device.
  useFlutterDevices((s) => (selected?.kind === "flutter" ? currentFlutterDevice(s)?.id : null));
  const target = selectedTarget(shownId, running, debug, selected);
  const { active, debugging, starting, stopping, launch } = useLaunchFeedback(shownId, target, compoundRunning);
  const building = useContextKeys((s) => !!s["build.running"]);
  const processCount = useRunProcesses().length;
  // The shown configuration's process an agent started (`execute_run_configuration`).
  const agentSession = running
    .filter((s) => s.config.id === shownId && startedByAgent(s.config))
    .sort((a, b) => b.startedAt - a.startedAt)[0];
  const web = useWebRunConfigs((s) => s.configs.find((c) => c.id === shownId));
  const checkout = useProject((s) => (s.project ? basename(s.project.root) : ""));
  // A Run session's app is tracked until it answers; a debug session's is not.
  const apps = useWebApps((s) => s.apps);
  const ownApps = Object.values(apps).filter((a) => a.configId === shownId);
  const answers = ownApps.length === 0 || ownApps.some((a) => a.answered);
  const failed = active || starting ? null : failedRun(sessions, shownId);
  // Items that sit in this group (Build): first among the buttons, giving their place to the slot.
  const grouped = useContributions((s) => s.titleItems);
  const inGroup = [...grouped.values()].filter((i) => i.group === "run").sort((a, b) => a.priority - b.priority);

  const phase: RunPhase = starting
    ? "starting"
    : stopping
      ? "stopping"
      : target?.paused
        ? "paused"
        : active
          ? "running"
          : failed
            ? "failed"
            : "idle";
  const name = selected
    ? label({ name: selectedName, target: selected.target })
    : tx(currentFile ? "Current File" : "Select Configuration");
  const host = web ? hostOf(web.url) : "";
  // The kind and a passing state are for the tooltip: the mark already says it runs.
  const tooltip = [
    !selected
      ? tx("Run/Debug Configurations")
      : !web
        ? name
        : phase !== "running"
          ? tx`${selectedName} server on ${host}. Click to switch run configuration`
          : checkout
            ? tx`${selectedName} server, running in ${checkout} on ${host}. Click to switch run configuration`
            : tx`${selectedName} server, running on ${host}. Click to switch run configuration`,
    selected && !web && tx(kindLabel(selected.kind)),
    phase === "starting" ? (building ? tx("Building…") : tx("Starting…")) : phase === "stopping" && tx("Stopping…"),
    agentSession && startedByText(agentSession),
  ]
    .filter(Boolean)
    .join(" · ");

  const slot = ((): Slot | null => {
    if (phase === "paused")
      return {
        text: tx("Paused"),
        tone: "warning",
        tooltip: `${tx("Paused")} · ${tx("Show Execution Point")}`,
        onClick: () => void executeAction("debug.showExecutionPoint"),
      };
    if (failed) {
      const code = failed.exitCode;
      const text = code && !failed.config.isTest ? tx`Exit ${code}` : tx("Failed");
      return {
        text,
        tone: "danger",
        tooltip: `${text} · ${tx("Show Log")}`,
        onClick: () => showRunConsole(failed.id),
      };
    }
    // An app shows its address once it answers; until then there is nothing to open.
    if (web && phase === "running" && answers) {
      const port = portOf(web.url);
      return {
        text: port ? `:${port}` : host,
        port: !!port,
        tone: "link",
        tooltip: tx`Open ${host} in a new tab`,
        onClick: () => openInNewTab(web.url),
      };
    }
    return null;
  })();

  const locked = phase === "starting" || phase === "stopping";
  // As in IDEA, Run starts another instance of a configuration that allows several.
  const rerun = active && !locked && !selected?.allowParallel;
  const stopAll = () => {
    if (compoundRunning.length) compoundRunning.forEach((s) => s.stop());
    else if (target) target.stop();
    // Only the build the launch waits for exists so far.
    else if (building) void executeAction("build.stop");
  };
  const stoppable = active || (starting && building);
  const subject = selected?.name ?? target?.name ?? "";

  return (
    <>
      <CMakeProfileChooser />
      <AndroidVariantChooser />
      <FlutterDeviceChooser />
      <IosSimulatorChooser />
      <DeviceChooser config={selected} />
      {/* Before the control, so its coming and going never moves Run, Debug or Stop. */}
      <RunningItem />
      <ToolbarGroup
        aria-label="Run"
        className={styles.control}
        data-run-control=""
        data-run-phase={phase}
        data-slot={slot ? "" : undefined}
      >
        <BarButton
          variant="title"
          className={styles.chooser}
          tooltip={tooltip}
          aria-label={tooltip}
          shortcut={shortcutLabel("run.chooseConfig")}
          aria-haspopup="dialog"
          aria-expanded={chooserOpen}
          data-run-chooser=""
          data-toolbar-icon-dropdown=""
          onClick={() => void executeAction("run.chooseConfig", "select")}
        >
          <RunMark
            phase={phase}
            color={agentSession && runAgent(agentSession.config)?.color}
            agent={!!agentSession && !debugging}
          />
          <ToolbarGroupName>{name}</ToolbarGroupName>
          <Icon name="chevron-down" size={12} className={clsx(styles.chevron, toolbarGroupChevron)} />
        </BarButton>
        {slot && (
          <BarButton
            variant="title"
            className={styles.slot}
            tooltip={slot.tooltip}
            aria-label={slot.tooltip}
            data-run-slot={phase}
            data-tone={slot.tone}
            onClick={slot.onClick}
          >
            <span className={clsx(styles.slotText, slot.port && styles.port)}>{slot.text}</span>
          </BarButton>
        )}
        <ToolbarGroupDivider />
        {!slot &&
          inGroup.map((item) => (
            <span key={item.id} className={styles.grouped} data-title-item={item.id}>
              <ErrorBoundary name={`title item ${item.id}`}>
                <item.component />
              </ErrorBoundary>
            </span>
          ))}
        {phase === "paused" ? (
          <IconButton
            icon="resume"
            size="large"
            className={styles.button}
            title="Resume Program"
            shortcut={shortcutLabel("debug.resume")}
            onClick={() => target?.resume()}
          />
        ) : rerun ? (
          <IconButton
            icon={debugging ? "restart-debug" : "rerun"}
            size="large"
            className={styles.button}
            title={tx`Rerun '${subject}'`}
            shortcut={shortcutLabel("run.run")}
            disabled={!!target && !target.rerun}
            onClick={() => void launch("run.run")}
          />
        ) : (
          <IconButton
            icon="run"
            size="large"
            className={clsx(styles.button, styles.run)}
            title={
              selected
                ? debugOnly
                  ? tx`'${selected.name}' can only be debugged`
                  : tx`Run '${selectedName}'`
                : currentFile
                  ? "Run Current File"
                  : "Run"
            }
            shortcut={shortcutLabel("run.run")}
            disabled={locked || (!selected && !currentFile) || debugOnly}
            onClick={() => void launch("run.run")}
          />
        )}
        <IconButton
          icon="debug"
          size="large"
          className={styles.button}
          title={selected ? tx`Debug '${selectedName}'` : currentFile ? "Debug Current File" : "Debug"}
          shortcut={shortcutLabel("run.debug")}
          pressed={active && debugging ? true : undefined}
          disabled={locked || (!selected && !currentFile) || (!!selected && cmakeDebugUnavailable(selected))}
          onClick={() => void launch("run.debug")}
        />
        {phase === "stopping" ? (
          // Until the process exits, the button kills it on the next click (IDEA's Stop turns into Kill process).
          <button
            type="button"
            className={clsx(styles.button, styles.kill)}
            title={tx`Kill process`}
            aria-label={tx`Kill process`}
            onClick={stopAll}
          >
            <Icon name="stop" size={16} />
          </button>
        ) : (
          <IconButton
            icon="stop"
            size="large"
            className={clsx(styles.button, styles.stop)}
            title={stoppable ? tx`Stop '${subject}'` : "Stop"}
            // With others running the shortcut lists them all instead.
            shortcut={processCount <= 1 ? shortcutLabel("run.stop") : undefined}
            disabled={!stoppable}
            onClick={stopAll}
          />
        )}
        {phase === "starting" && <span className={styles.progress} aria-hidden="true" />}
        {/* Something that started came to the top: a ring, once (remounted for each change). */}
        {topTurn > 0 && <span key={topTurn} className={styles.flash} aria-hidden="true" />}
      </ToolbarGroup>
    </>
  );
}

/** Acknowledges widget clicks before a session exists; session state covers other entry points. */
function useLaunchFeedback(
  selectedId: string | null,
  target: ReturnType<typeof selectedTarget>,
  compoundRunning: ReturnType<typeof compoundTargets>,
) {
  const launching = useRef(new Set<string | null>());
  const pending = usePendingLaunches((s) => s.pending.find((l) => l.configId === selectedId));
  const debugging = pending ? pending.debug : !!target?.debug;
  const stopping = target?.status === "stopping" || compoundRunning.some((session) => session.status === "stopping");
  const starting =
    !stopping &&
    (!!pending || target?.status === "starting" || compoundRunning.some((session) => session.status === "starting"));
  const launch = async (action: "run.run" | "run.debug") => {
    if (launching.current.has(selectedId)) return;
    launching.current.add(selectedId);
    const entry = { configId: selectedId, debug: action === "run.debug" };
    usePendingLaunches.setState((s) => ({ pending: [...s.pending, entry] }));
    try {
      await executeAction(action, "widget");
    } finally {
      launching.current.delete(selectedId);
      usePendingLaunches.setState((s) => ({ pending: s.pending.filter((l) => l !== entry) }));
    }
  };
  return { active: !!target || compoundRunning.length > 0, debugging, starting, stopping, launch };
}
