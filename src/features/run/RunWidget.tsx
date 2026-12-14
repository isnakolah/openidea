import { useRef, useState, type CSSProperties } from "react";
import clsx from "clsx";
import { BarButton, Chip, Icon, IconButton, Menu, Spinner, type MenuItem } from "@/ui";
import { executeAction, getAction } from "@/platform/actions";
import { useContextKeys } from "@/platform/context";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { basename, useProject } from "@/platform/project";
import { runExecutors, useRunExecutors, useDebugRunSessions, useWebRunConfigs } from "@/workbench/contributions";
import { configIcon } from "./configs";
import { agentTask, startedByAgent } from "./agentConfig";
import { runAgent } from "./agentRuns";
import { cmakeConfigName, cmakeDebugUnavailable } from "./cmake";
import { AndroidVariantChooser } from "./AndroidVariantChooser";
import { CMakeProfileChooser } from "./CMakeProfileChooser";
import { FlutterDeviceChooser } from "./FlutterDeviceChooser";
import { IosSimulatorChooser } from "./IosSimulatorChooser";
import { DeviceChooser } from "./DeviceChooser";
import { useRemoteLabel } from "./remote";
import { CURRENT_FILE, useRun, isLive } from "./store";
import { compoundTargets, selectedTarget } from "./sessionTargets";
import { isDebugOnly } from "./types";
import { openUrl } from "./navigate";
import { popoverSessions, RunDots, RunPopover } from "./RunPopover";
import { hostOf, portOf, useWebApps } from "./webApp";
import styles from "./Run.module.css";
import appStyles from "./RunPopover.module.css";
import { useChromeIconSize } from "@/ui/density";

/** A new tab of the IDE browser on `url`, or the system browser when there is none. */
function openInNewTab(url: string) {
  if (getAction("browser.openUrl")) {
    void executeAction("browser.openUrl", { url, reuse: false, focus: true, source: "user" });
  } else void openUrl(url);
}

/**
 * Title bar: configuration chooser, Run / Debug, and Rerun / Stop while running. A configuration
 * that serves a web app gets the dev server control instead: one group with its state, name and
 * port, and Open / Restart / Stop while it runs.
 */
export function RunWidget() {
  const iconSize = useChromeIconSize();
  const tx = useTx();
  const label = useRemoteLabel();
  const configs = useRun((s) => s.configs);
  const selectedId = useRun((s) => s.selectedId);
  const sessions = useRun((s) => s.sessions);
  const chooserOpen = useRun((s) => s.chooserOpen);
  const selected = configs.find((c) => c.id === selectedId);
  const selectedName = selected ? cmakeConfigName(selected, tx) : "";
  const debugUnavailable = !!selected && cmakeDebugUnavailable(selected);
  const currentFile = selectedId === CURRENT_FILE;
  // Remote JVM Debug and the like: only Debug applies, as in IDEA.
  const debugOnly = !!selected && isDebugOnly(selected);
  const running = sessions.filter((s) => isLive(s));
  const debug = useDebugRunSessions((s) => s.sessions);
  const compoundRunning = compoundTargets(selected, running, debug);
  const target = selectedTarget(selectedId, running, debug);
  const { active, debugging, showLoading, launch } = useLaunchFeedback(selectedId, target, compoundRunning);
  // The selected configuration's process an agent started (`execute_run_configuration`).
  const agentSession = running
    .filter((s) => s.config.id === selectedId && startedByAgent(s.config))
    .sort((a, b) => b.startedAt - a.startedAt)[0];
  const agent = agentSession ? runAgent(agentSession.config) : null;
  const agentTitle = agentSession && agentTask(agentSession.config)?.title;
  // A build (Build Project, or a CMake build configuration) runs in the Build window: Stop
  // reaches it too, as in CLion.
  const building = useContextKeys((s) => !!s["build.running"]);
  const count = running.length + debug.length + (building ? 1 : 0);
  const stopping = running.some((s) => s.status === "stopping") || debug.some((s) => s.status === "stopping");
  const stop = () => void executeAction("run.stop", "widget");
  const targetStopping =
    running.some((s) => s.status === "stopping" && s.config.id === selectedId) ||
    debug.some((s) => s.status === "stopping" && s.configId === selectedId);
  const stopName = compoundRunning.length
    ? selected?.name
    : (target?.name ?? running[0]?.config.name ?? debug[0]?.name ?? (building ? tx("Build") : undefined));
  const moreRef = useRef<HTMLButtonElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  // While an app answers, the chooser shows where it runs and opens the run popover; until then
  // (nothing running, or still starting) it is the configuration chooser.
  const apps = useWebApps((s) => s.apps);
  const liveRuns = popoverSessions(sessions, apps);
  const answered = liveRuns.filter((s) => apps[s.id]?.answered && apps[s.id]?.url);
  const mainApp = answered.find((s) => s.config.id === selectedId) ?? answered[0];
  const mainUrl = mainApp ? apps[mainApp.id]?.url : undefined;
  const appRef = useRef<HTMLButtonElement>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const appTooltip =
    liveRuns.length > 1
      ? tx`${liveRuns.length} running: ${liveRuns.map((s) => s.config.name).join(", ")}`
      : (mainApp?.config.name ?? "");
  const appLabel = mainUrl ? [appTooltip, hostOf(mainUrl)].join(" · ") : appTooltip;
  // The selected configuration serves a web app: the dev server control, running or not.
  const web = useWebRunConfigs((s) => s.configs.find((c) => c.id === selectedId));
  const checkout = useProject((s) => (s.project ? basename(s.project.root) : ""));
  const devServer =
    selected && web
      ? {
          name: label({ name: selectedName, target: selected.target }),
          url: web.url,
          host: hostOf(web.url),
          port: portOf(web.url),
        }
      : null;
  const devRunning = !!devServer && !!target && !showLoading;
  // A Run session's app is tracked until it answers; a debug session's is not.
  const devApps = Object.values(apps).filter((a) => a.configId === selectedId);
  const devAnswers = devApps.length === 0 || devApps.some((a) => a.answered);
  const devTooltip = !devServer
    ? ""
    : !devRunning
      ? tx`${selectedName} server on ${devServer.host}. Click to switch run configuration`
      : checkout
        ? tx`${selectedName} server, running in ${checkout} on ${devServer.host}. Click to switch run configuration`
        : tx`${selectedName} server, running on ${devServer.host}. Click to switch run configuration`;
  // Its own Stop is in the group; the title bar's Stop is then for the other processes.
  const othersStopping =
    running.some((s) => s.status === "stopping" && s.config.id !== selectedId) ||
    debug.some((s) => s.status === "stopping" && s.configId !== selectedId);
  const showStop = count > 0 && !(devRunning && count === 1);
  // In the group the buttons are smaller than the title bar's own.
  const launchIconSize = devServer ? 16 : iconSize;
  const executors = useRunExecutors((s) => s.executors);
  // IDEA: the selected configuration's other executors (Run with Coverage, Profile) come first.
  const executorItems: MenuItem[] = selected
    ? runExecutors(executors)
        .filter((e) => e.supports(selected))
        .map((e) => ({ kind: "action", action: e.action, label: e.label(selected.name), icon: e.icon }))
    : [];
  const moreItems: MenuItem[] = [
    ...executorItems,
    ...(executorItems.length ? [{ kind: "separator" } as const] : []),
    { kind: "action", action: "run.runContext" },
    { kind: "action", action: "run.debugContext" },
    { kind: "separator" },
    { kind: "action", action: "run.editConfigs" },
    { kind: "action", action: "run.reloadConfigs" },
  ];

  // Run / Debug, the spinner while the selection starts, or Rerun while it runs.
  const launchButtons = showLoading ? (
    <>
      {debugging && (
        <IconButton
          icon="run"
          size="large"
          iconSize={launchIconSize - 2}
          className={clsx(styles.widgetButton, styles.widgetRun)}
          title="Run"
          disabled
        />
      )}
      <span className={clsx(styles.widgetButton, styles.widgetLoading)}>
        <Spinner variant="spokes" size={launchIconSize - 2} label={tx("Starting…")} />
      </span>
      {!debugging && !debugUnavailable && (
        <IconButton
          icon="debug"
          size="large"
          iconSize={launchIconSize - 2}
          className={styles.widgetButton}
          title="Debug"
          disabled
        />
      )}
    </>
  ) : active && !selected?.allowParallel ? (
    <>
      {target?.paused && (
        <IconButton
          icon="resume"
          size="large"
          iconSize={launchIconSize}
          className={styles.widgetButton}
          title="Resume Program"
          shortcut={shortcutLabel("debug.resume")}
          onClick={() => target.resume()}
        />
      )}
      <IconButton
        icon={debugging ? "restart-debug-filled" : "rerun-filled"}
        size="large"
        iconSize={16}
        className={clsx(styles.widgetButton, styles.widgetFilled, styles.widgetFilledRun)}
        title={tx`Rerun '${selected?.name ?? target?.name ?? ""}'`}
        shortcut={shortcutLabel("run.run")}
        disabled={!!target && (!target.rerun || targetStopping)}
        onClick={() => void launch("run.run")}
      />
    </>
  ) : (
    <>
      <IconButton
        icon="run"
        size="large"
        iconSize={launchIconSize}
        className={clsx(styles.widgetButton, styles.widgetRun)}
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
        disabled={(!selected && !currentFile) || debugOnly}
        onClick={() => void launch("run.run")}
      />
      <IconButton
        icon="debug"
        size="large"
        iconSize={launchIconSize}
        className={styles.widgetButton}
        title={selected ? tx`Debug '${selectedName}'` : currentFile ? "Debug Current File" : "Debug"}
        shortcut={shortcutLabel("run.debug")}
        disabled={(!selected && !currentFile) || debugUnavailable}
        onClick={() => void launch("run.debug")}
      />
    </>
  );
  const killButton = (kill: () => void) => (
    // Between Stop and the exit: a spinner says the process is shutting down, and the
    // button kills it on the next click (IDEA's Stop turns into Kill process).
    <button
      type="button"
      className={clsx(styles.widgetButton, styles.widgetFilled, styles.widgetFilledStop, styles.widgetStopping)}
      title={tx`Kill process`}
      aria-label={tx`Kill process`}
      onClick={kill}
    >
      <Spinner size={14} />
    </button>
  );

  return (
    <div className={styles.widget}>
      <CMakeProfileChooser />
      <AndroidVariantChooser />
      <FlutterDeviceChooser />
      <IosSimulatorChooser />
      {devServer ? (
        <div role="group" aria-label={tx("Dev server")} className={styles.devServer} data-run-dev-server="">
          <BarButton
            variant="title"
            className={styles.devServerChooser}
            tooltip={devTooltip}
            shortcut={shortcutLabel("run.chooseConfig")}
            aria-label={devTooltip}
            aria-haspopup="listbox"
            aria-expanded={chooserOpen}
            data-run-chooser=""
            onClick={() => void executeAction("run.chooseConfig", "select")}
          >
            <span className={styles.devServerDot} data-running={devRunning ? "" : undefined} aria-hidden="true" />
            <span className={styles.devServerName} data-toolbar-label="">
              {devServer.name}
            </span>
            {devServer.port && (
              <span className={styles.devServerPort} data-toolbar-label="">
                {`:${devServer.port}`}
              </span>
            )}
            <Icon name="chevron-down" size={12} className={styles.devServerChevron} />
          </BarButton>
          <span className={styles.devServerDivider} aria-hidden="true" />
          {devRunning ? (
            <>
              <IconButton
                icon="web"
                size="large"
                iconSize={14}
                className={clsx(styles.widgetButton, styles.devServerOpen)}
                title={tx`Open ${devServer.host} in a new tab`}
                disabled={!devAnswers}
                onClick={() => openInNewTab(devServer.url)}
              />
              <IconButton
                icon="restart"
                size="large"
                iconSize={14}
                className={clsx(styles.widgetButton, styles.devServerRestart)}
                title="Restart dev server"
                shortcut={selected?.allowParallel ? undefined : shortcutLabel("run.run")}
                disabled={!target?.rerun || targetStopping}
                onClick={() => target?.rerun?.()}
              />
              {targetStopping ? (
                killButton(() => target?.stop())
              ) : (
                <IconButton
                  icon="stop-solid"
                  size="large"
                  iconSize={12}
                  className={clsx(styles.widgetButton, styles.devServerStop)}
                  title="Stop dev server"
                  shortcut={count === 1 ? shortcutLabel("run.stop") : undefined}
                  onClick={() => target?.stop()}
                />
              )}
            </>
          ) : (
            launchButtons
          )}
        </div>
      ) : mainApp && mainUrl ? (
        <BarButton
          ref={appRef}
          variant="title"
          className={styles.widgetChooser}
          tooltip={appTooltip}
          aria-label={appLabel}
          aria-haspopup="dialog"
          aria-expanded={popoverOpen}
          data-run-chooser=""
          data-run-app=""
          onClick={() => setPopoverOpen((v) => !v)}
        >
          <RunDots sessions={liveRuns} />
          <span className={appStyles.appUrl} data-toolbar-label="">
            {hostOf(mainUrl)}
          </span>
          <Icon name="web" size={12} className={appStyles.appGlobe} />
          <Icon name="chevron-down" size={16} className={styles.widgetChevron} />
        </BarButton>
      ) : (
        <BarButton
          variant="title"
          className={styles.widgetChooser}
          tooltip={tx("Run/Debug Configurations")}
          shortcut={shortcutLabel("run.chooseConfig")}
          aria-haspopup="listbox"
          aria-expanded={chooserOpen}
          data-run-chooser=""
          data-toolbar-icon-dropdown={selected ? "" : undefined}
          onClick={() => void executeAction("run.chooseConfig", "select")}
        >
          {selected && (
            // IDEA: the configuration's type icon, with a status dot on its top-right corner while active.
            <span className={styles.widgetConfigIcon}>
              <Icon name={configIcon(selected)} size={16} />
              {active && !showLoading && (
                <span
                  className={clsx(styles.widgetStatusDot, agent && !debugging && styles.widgetStatusPulse)}
                  aria-label={debugging ? "Debugging" : "Running"}
                  role="img"
                />
              )}
            </span>
          )}
          <span className={styles.widgetName} data-toolbar-label="">
            {selected
              ? label({ name: selectedName, target: selected.target })
              : tx(currentFile ? "Current File" : "Select Configuration")}
          </span>
          <Icon name="chevron-down" size={16} className={styles.widgetChevron} />
        </BarButton>
      )}
      {popoverOpen && mainApp && !devServer && <RunPopover anchor={appRef} onClose={() => setPopoverOpen(false)} />}
      {agent && (
        <span className={styles.widgetAgent} style={{ "--agent-color": agent.color } as CSSProperties}>
          <Chip
            icon={agent.icon}
            className={styles.widgetAgentChip}
            title={[agent.name ? tx`Started by ${agent.name}` : tx("Started by an agent"), agentTitle]
              .filter(Boolean)
              .join(" · ")}
          >
            {agent.name ? tx`started by ${agent.name}` : tx("started by an agent")}
          </Chip>
        </span>
      )}
      <DeviceChooser config={selected} />
      <span className={styles.widgetButtons}>
        {!devServer && launchButtons}
        {showStop &&
          ((devRunning ? othersStopping : stopping) ? (
            killButton(stop)
          ) : (
            // With several processes Stop lists them (IDEA); the badge says how many.
            <span className={styles.stopButton} data-run-stop="">
              <IconButton
                icon="stop-filled"
                size="large"
                iconSize={16}
                className={clsx(styles.widgetButton, styles.widgetFilled, styles.widgetFilledStop)}
                title={count === 1 ? tx`Stop '${stopName ?? ""}'` : tx`Stop (${count} running)`}
                shortcut={shortcutLabel("run.stop")}
                aria-haspopup={count > 1 ? "menu" : undefined}
                onClick={stop}
              />
              {count > 1 && (
                <span className={styles.stopCount} aria-hidden="true">
                  {count}
                </span>
              )}
            </span>
          ))}
        <IconButton
          ref={moreRef}
          icon="more"
          size="large"
          iconSize={iconSize}
          className={styles.widgetButton}
          title="More Actions"
          aria-haspopup="menu"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen((v) => !v)}
        />
        <Menu
          open={moreOpen}
          anchor={moreRef}
          items={moreItems}
          placement="bottom-end"
          onClose={() => setMoreOpen(false)}
        />
      </span>
    </div>
  );
}

/** Acknowledges widget clicks before a session exists; session state covers other entry points. */
function useLaunchFeedback(
  selectedId: string | null,
  target: ReturnType<typeof selectedTarget>,
  compoundRunning: ReturnType<typeof compoundTargets>,
) {
  const [pendingLaunches, setPendingLaunches] = useState<{ configId: string | null; debug: boolean }[]>([]);
  const launching = useRef(new Set<string | null>());
  const pending = pendingLaunches.find((launch) => launch.configId === selectedId);
  const debugging = pending ? pending.debug : !!target?.debug;
  const starting =
    !!pending || target?.status === "starting" || compoundRunning.some((session) => session.status === "starting");
  const stopping = target?.status === "stopping" || compoundRunning.some((session) => session.status === "stopping");
  const launch = async (action: "run.run" | "run.debug") => {
    if (launching.current.has(selectedId)) return;
    launching.current.add(selectedId);
    setPendingLaunches((pending) => [...pending, { configId: selectedId, debug: action === "run.debug" }]);
    try {
      await executeAction(action, "widget");
    } finally {
      launching.current.delete(selectedId);
      setPendingLaunches((pending) => pending.filter((launch) => launch.configId !== selectedId));
    }
  };
  const active = !!target || compoundRunning.length > 0;
  const showLoading = !stopping && starting;
  return { active, debugging, showLoading, launch };
}
