import { useRef } from "react";
import clsx from "clsx";
import { BarButton, Icon, IconButton, ToolbarGroup, ToolbarGroupDivider, ToolbarGroupName } from "@/ui";
import { executeAction, getAction } from "@/platform/actions";
import { useContextKeys } from "@/platform/context";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { basename, useProject } from "@/platform/project";
import { useDebugRunSessions, useWebRunConfigs } from "@/workbench/contributions";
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
import styles from "./RunControl.module.css";

/** A new tab of the IDE browser on `url`, or the system browser when there is none. */
function openInNewTab(url: string) {
  if (getAction("browser.openUrl")) {
    void executeAction("browser.openUrl", { url, reuse: false, focus: true, source: "user" });
  } else void openUrl(url);
}

/** The run `configId` ended with, when it ended badly; stopping it isn't a failure. */
function failedRun(sessions: readonly RunSession[], configId: string | null): RunSession | null {
  const last = sessions
    .filter((s) => s.config.id === configId && !s.backgroundCheck)
    .reduce<RunSession | null>((a, s) => (!a || s.startedAt > a.startedAt ? s : a), null);
  if (!last || isLive(last) || last.stopped) return null;
  return last.status === "failed" || !!last.exitCode ? last : null;
}

/** What the status slot shows, and what clicking it does. */
interface Slot {
  text: string;
  port?: boolean;
  tone?: "link" | "warning" | "danger";
  tooltip: string;
  onClick?: () => void;
}

/**
 * Title bar: one control for the selected configuration. Its name opens the chooser, the slot after
 * it says what the configuration is doing (its port, "Starting…", an exit code), and Run, Debug and
 * Stop keep their places whatever the state. Nothing in it changes width. Other processes are
 * `RunningItem`'s.
 */
export function RunWidget() {
  const tx = useTx();
  const label = useRemoteLabel();
  const configs = useRun((s) => s.configs);
  const selectedId = useRun((s) => s.selectedId);
  const sessions = useRun((s) => s.sessions);
  const chooserOpen = useRun((s) => s.chooserOpen);
  const selected = configs.find((c) => c.id === selectedId);
  const selectedName = selected ? cmakeConfigName(selected, tx) : "";
  const currentFile = selectedId === CURRENT_FILE;
  // Remote JVM Debug and the like: only Debug applies, as in IDEA.
  const debugOnly = !!selected && isDebugOnly(selected);
  const running = sessions.filter((s) => isLive(s));
  const debug = useDebugRunSessions((s) => s.sessions);
  const compoundRunning = compoundTargets(selected, running, debug);
  // A Flutter configuration's target is its instance on the toolbar's device.
  useFlutterDevices((s) => (selected?.kind === "flutter" ? currentFlutterDevice(s)?.id : null));
  const target = selectedTarget(selectedId, running, debug, selected);
  const { active, debugging, starting, stopping, launch } = useLaunchFeedback(selectedId, target, compoundRunning);
  const building = useContextKeys((s) => !!s["build.running"]);
  const processCount = useRunProcesses().length;
  // The selected configuration's process an agent started (`execute_run_configuration`).
  const agentSession = running
    .filter((s) => s.config.id === selectedId && startedByAgent(s.config))
    .sort((a, b) => b.startedAt - a.startedAt)[0];
  const web = useWebRunConfigs((s) => s.configs.find((c) => c.id === selectedId));
  const checkout = useProject((s) => (s.project ? basename(s.project.root) : ""));
  // A Run session's app is tracked until it answers; a debug session's is not.
  const apps = useWebApps((s) => s.apps);
  const ownApps = Object.values(apps).filter((a) => a.configId === selectedId);
  const answers = ownApps.length === 0 || ownApps.some((a) => a.answered);
  const failed = active || starting ? null : failedRun(sessions, selectedId);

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
    agentSession && startedByText(agentSession),
  ]
    .filter(Boolean)
    .join(" · ");

  const slot = ((): Slot => {
    if (phase === "starting") {
      const text = building ? tx("Building…") : tx("Starting…");
      return { text, tooltip: text };
    }
    if (phase === "stopping") return { text: tx("Stopping…"), tooltip: tx("Stopping…") };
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
    const port = web ? portOf(web.url) : "";
    if (web && phase === "running")
      return {
        text: port ? `:${port}` : host,
        port: !!port,
        tone: answers ? "link" : undefined,
        tooltip: tx`Open ${host} in a new tab`,
        onClick: answers ? () => openInNewTab(web.url) : undefined,
      };
    if (web) return { text: port ? `:${port}` : host, port: !!port, tooltip: host };
    if (phase === "running") return { text: tx("Running"), tooltip: tx("Running") };
    const kind = selected ? tx(kindLabel(selected.kind)) : "";
    return { text: kind, tooltip: kind };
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
      <ToolbarGroup aria-label="Run" data-run-control="">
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
          <Icon name="chevron-down" size={12} className={styles.chevron} />
        </BarButton>
        <BarButton
          variant="title"
          className={styles.slot}
          tooltip={slot.tooltip}
          // The text is the state; the tooltip says what a click does with it.
          aria-label={slot.onClick ? slot.tooltip : slot.text}
          data-run-slot={phase}
          data-tone={slot.tone}
          disabled={!slot.onClick}
          onClick={slot.onClick}
        >
          <span className={clsx(styles.slotText, slot.port && styles.port)} data-toolbar-label="fixed">
            {slot.text}
          </span>
        </BarButton>
        <ToolbarGroupDivider />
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
