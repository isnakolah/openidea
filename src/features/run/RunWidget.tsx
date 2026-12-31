import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import {
  BarButton,
  Icon,
  IconButton,
  mo,
  MotionGroup,
  ToolbarGroup,
  ToolbarGroupDivider,
  ToolbarGroupName,
  toolbarGroupChevron,
  tooltipAttrs,
} from "@/ui";
import { executeAction, getAction } from "@/platform/actions";
import { useContextKeys } from "@/platform/context";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { basename, useProject } from "@/platform/project";
import { placeOfRoot, useDebugRunSessions, useWebRunConfigs, useWorkPlaces } from "@/workbench/contributions";
import { configIcon, kindLabel, moduleSuffixes } from "./configs";
import { startedByAgent } from "./agentConfig";
import { runAgent } from "./agentRuns";
import { cmakeConfigName, cmakeDebugUnavailable } from "./cmake";
import { currentFlutterDevice, useFlutterDevices } from "@/workbench/flutterDevices";
import { useRemoteLabel } from "./remote";
import { ownerOf, starterOf } from "./owner";
import {
  agoText,
  buildAt,
  inPlaceText,
  placeName,
  placeOfConfig,
  startedText,
  stopText,
  useHostRuns,
  worktreeAt,
  type Place,
} from "./places";
import { CURRENT_FILE, useRun, isLive, placeOfSession, stopWithoutTab, type RunSession } from "./store";
import { compoundTargets, selectedTarget } from "./sessionTargets";
import { isDebugOnly } from "./types";
import { openUrl } from "./navigate";
import {
  doNotStart,
  isWaiting,
  sayStopped,
  showRunConsole,
  startedByText,
  usePendingLaunches,
  useRunProcesses,
} from "./processes";
import { KindMark, markOf, type RunPhase } from "./RunMark";
import { hostOf, portOf, useWebApps } from "./webApp";
import { refOfPlace } from "./placed";
import { awayRuns, useShownRun } from "./top";
import styles from "./RunControl.module.css";

/** A new tab of the IDE browser on `url`, or the system browser when there is none. */
function openInNewTab(url: string) {
  if (getAction("browser.openUrl")) {
    void executeAction("browser.openUrl", { url, reuse: false, focus: true, source: "user" });
  } else void openUrl(url, { outside: true });
}

/** A task's app opens in its Browser view, any other in a tab of the IDE's browser. */
function openApp(url: string, place: Place) {
  const task = place === null ? null : (placeOfRoot(place)?.task ?? null);
  if (task !== null && getAction("factory.browser.open")) void executeAction("factory.browser.open", { task });
  else openInNewTab(url);
}

/** The run `configId` ended with, when it ended badly; stopping it isn't a failure. */
function failedRun(sessions: readonly RunSession[], configId: string | null): RunSession | null {
  const last = sessions
    .filter((s) => s.config.id === configId && !s.backgroundCheck)
    .reduce<RunSession | null>((a, s) => (!a || s.startedAt > a.startedAt ? s : a), null);
  if (!last || isLive(last) || last.stopped) return null;
  return last.status === "failed" || !!last.exitCode ? last : null;
}

/** Something to act on beside the name: a port to open, a pause. */
interface Slot {
  text: string;
  port?: boolean;
  tone: "link" | "warning";
  tooltip: string;
  onClick: () => void;
}

/**
 * Title bar: one control, one width in every state. It shows the configuration on top: the selected
 * one, or whatever started running after it (`top.ts`). Its icon says what it is doing, with a small
 * x once it failed; a short slot appears only when there is something to act on. Stop is there only
 * with something to stop, before Run and Debug, which never move.
 * With a factory it is about one place, the open tab's, and the mark says whose run it is.
 */
export function RunWidget() {
  const tx = useTx();
  const label = useRemoteLabel();
  const configs = useRun((s) => s.configs);
  // What the control shows and acts on: the selection, or what started running after it was picked.
  const { id: shownId, place, run: picked } = useShownRun();
  const factory = useWorkPlaces((s) => s.factory);
  useWorkPlaces((s) => s.places); // The name of the place.
  const where = placeName(place);
  const allSessions = useRun((s) => s.sessions);
  // Of several runs of the configuration, everything here is about the one that was picked.
  const pickedRun = picked !== null && !picked.startsWith("debug:");
  const isOther = (key: string) => pickedRun && key !== picked;
  const sessions = allSessions.filter(
    (s) => placeOfSession(s) === place && !(s.config.id === shownId && isOther(`run:${s.id}`)),
  );
  const hosts = useHostRuns((s) => s.runs);
  const chooserOpen = useRun((s) => s.chooserOpen);
  const topTurn = useRun((s) => s.topTurn);
  const selected = configs.find((c) => c.id === shownId);
  const selectedName = selected ? cmakeConfigName(selected, tx) + moduleSuffixes(configs)(selected) : "";
  const currentFile = shownId === CURRENT_FILE;
  // Remote JVM Debug and the like: only Debug applies, as in IDEA.
  const debugOnly = !!selected && isDebugOnly(selected);
  const running = sessions.filter((s) => isLive(s));
  const debug = useDebugRunSessions((s) => s.sessions).filter((s) => placeOfConfig(s.config) === place);
  const debugPort = useDebugRunSessions(
    (s) =>
      s.serviceSessions.find(
        (d) => d.config.id === shownId && d.status !== "terminated" && placeOfConfig(d.config) === place,
      )?.httpPort,
  );
  const compoundRunning = compoundTargets(selected, running, debug);
  // A Flutter configuration's target is its instance on the toolbar's device.
  useFlutterDevices((s) => (selected?.kind === "flutter" ? currentFlutterDevice(s)?.id : null));
  // A run of the host that no tab here shows: another window's, or an agent's from before this one opened.
  const away = awayRuns(hosts, allSessions).find(
    (r) => r.configId === shownId && worktreeAt(r.root) === place && !isOther(`away:${r.id}`),
  );
  const target =
    (picked?.startsWith("away:") ? null : selectedTarget(shownId, running, debug, selected, picked)) ??
    (away && !compoundRunning.length
      ? {
          key: `away:${away.id}`,
          name: away.name,
          startedAt: away.startedMs ?? 0,
          debug: false,
          paused: false,
          status: "running" as const,
          rerun: () => void executeAction("run.run", "widget"),
          stop: () => void stopWithoutTab(away.id),
          resume: () => {},
        }
      : null);
  const { active, debugging, starting, stopping, builds, launch } = useLaunchFeedback(
    shownId,
    place,
    target,
    compoundRunning,
  );
  const buildRuns = useContextKeys((s) => !!s["build.running"]);
  const building = buildRuns || builds;
  const waiting = running.find((s) => s.config.id === shownId && isWaiting(s, hosts));
  const session = running
    .filter((s) => s.config.id === shownId && !s.backgroundCheck)
    .sort((a, b) => b.startedAt - a.startedAt)[0];
  const owner = away && !session ? (away.owner ?? ownerOf(undefined)) : ownerOf(session);
  const now = useClock(factory && !!target);
  const processCount = useRunProcesses().length;
  // The shown configuration's process an agent started (`execute_run_configuration`).
  const agentSession = running
    .filter((s) => s.config.id === shownId && startedByAgent(s.config))
    .sort((a, b) => b.startedAt - a.startedAt)[0];
  // The address of a configuration is that of the project's own run.
  const web = useWebRunConfigs((s) => (place === null ? s.configs.find((c) => c.id === shownId) : undefined));
  const checkout = useProject((s) => (s.project ? basename(s.project.root) : ""));
  // A Run session's app is tracked until it answers; a debug session's is not.
  const apps = useWebApps((s) => s.apps);
  const ownApps = Object.entries(apps)
    .filter(([id, a]) => a.configId === shownId && a.place === place && !isOther(`run:${id}`))
    .map(([, a]) => a);
  const answers = ownApps.length === 0 || ownApps.some((a) => a.answered);
  const failed = active || starting ? null : failedRun(sessions, shownId);

  const phase: RunPhase = starting
    ? waiting && target?.status === "starting"
      ? "waiting"
      : "starting"
    : stopping
      ? "stopping"
      : target?.paused
        ? "paused"
        : active
          ? "running"
          : failed
            ? "failed"
            : "idle";
  // Said beside the name, and with it where the title bar is too narrow for that.
  const failure = failed && (failed.exitCode && !failed.config.isTest ? tx`Exit ${failed.exitCode}` : tx("Failed"));
  // What runs has its name, whether or not its configuration is in the list (yet).
  const named = selected
    ? label({ name: selectedName, target: selected.target })
    : currentFile
      ? tx("Current File")
      : target?.name;
  const name = named ?? tx("Select Configuration");
  // A run of another place says which, or it reads as one of the place that is named beside it.
  const here = useRun((s) => s.place);
  const elsewhere = factory && place !== here ? refOfPlace(place) : null;
  const host = web ? hostOf(web.url) : "";
  // The kind and a passing state are for the tooltip: the mark already says it runs.
  const plainTooltip = [
    named === undefined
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
    phase === "paused" && tx("Paused"),
    failure,
    agentSession && startedByText(agentSession),
  ]
    .filter(Boolean)
    .join(" · ");

  const who = starterOf(owner);
  const placeTooltip = (() => {
    if (named === undefined) return tx("Run/Debug Configurations");
    if (phase === "starting" && building) return tx`${name} in ${where}, starts when it is built`;
    if (phase === "waiting") return tx`${name} in ${where}, waits for memory`;
    if ((phase === "running" || phase === "paused") && target) {
      const started = startedText(name, where, owner, who, agoText(Math.max(0, now - target.startedAt)));
      return phase === "paused" ? `${started} · ${tx("Paused")}` : started;
    }
    const state = phase === "starting" ? tx("Starting…") : phase === "stopping" ? tx("Stopping…") : failure;
    return [inPlaceText(name, where), state].filter(Boolean).join(" · ");
  })();
  const tooltip = factory ? placeTooltip : plainTooltip;

  const slot = ((): Slot | null => {
    if (phase === "waiting")
      return {
        text: tx("Waits"),
        tone: "warning",
        tooltip: tx("Memory is at its limit. It starts by itself when there is room"),
        onClick: () => void executeAction("run.chooseConfig", "runs"),
      };
    if (phase === "paused")
      return {
        text: tx("Paused"),
        tone: "warning",
        tooltip: `${tx("Paused")} · ${tx("Show Execution Point")}`,
        onClick: () => void executeAction("debug.showExecutionPoint"),
      };
    const served =
      factory && phase === "running" ? (session?.port ?? away?.port ?? session?.httpPort ?? debugPort) : null;
    if (served) {
      const address = `localhost:${served}`;
      return {
        text: `:${served}`,
        port: true,
        tone: "link",
        tooltip: tx`Open ${address} in the Browser`,
        onClick: () => openApp(`http://${address}`, place),
      };
    }
    // An app shows its address once it answers; until then there is nothing to open.
    const url = place === null ? answers && web?.url : ownApps.find((a) => a.answered)?.url;
    if (url && phase === "running") {
      const [port, at] = [portOf(url), hostOf(url)];
      return {
        text: port ? `:${port}` : at,
        port: !!port,
        tone: "link",
        tooltip: factory ? tx`Open ${at} in the Browser` : tx`Open ${at} in a new tab`,
        onClick: () => (place === null ? openInNewTab(url) : openApp(url, place)),
      };
    }
    return null;
  })();

  const locked = phase === "starting" || phase === "waiting" || phase === "stopping";
  // As in IDEA, Run starts another instance of a configuration that allows several.
  const rerun = active && !locked && !selected?.allowParallel;
  const stopAll = () => {
    if (waiting && phase === "waiting") return doNotStart(waiting);
    if (active && phase !== "stopping") sayStopped(subject, place, owner);
    if (compoundRunning.length) compoundRunning.forEach((s) => s.stop());
    else if (target) target.stop();
    // Only the build the launch waits for exists so far.
    else if (building) void executeAction("build.stop", factory ? buildAt(place) : undefined);
  };
  const stoppable = active || (starting && building);
  const subject = selected?.name ?? target?.name ?? "";
  const stops = stoppable || phase === "waiting" || phase === "stopping";
  const mark = markOf(phase, owner);
  const icon = selected ? configIcon(selected) : currentFile ? "file" : "file-config";
  // Titles: the action's name, and with a factory where it acts.
  const runTitle = selected
    ? debugOnly
      ? tx`'${selected.name}' can only be debugged`
      : factory
        ? tx`Run ${name} in ${where}`
        : tx`Run '${selectedName}'`
    : currentFile
      ? "Run Current File"
      : "Run";
  const debugTitle = selected
    ? factory
      ? tx`Debug ${name} in ${where}`
      : tx`Debug '${selectedName}'`
    : currentFile
      ? "Debug Current File"
      : "Debug";
  const stopTitle = !factory
    ? tx`Stop '${subject}'`
    : phase === "waiting"
      ? tx`Do Not Start ${name}`
      : active
        ? stopText(name, where, owner, who)
        : tx("Stop the build");

  const chooser = (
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
      {factory ? (
        <>
          <span className={styles.markBox} {...mo("run-mark", "fade", { value: mark })}>
            <KindMark phase={phase} icon={icon} owner={owner} />
          </span>
          {elsewhere && (
            <span className={styles.elsewhere} data-run-elsewhere="">
              {elsewhere}
            </span>
          )}
          <span className={styles.placeName} data-toolbar-label="" {...mo("run-name", "fade", { value: name })}>
            {name}
          </span>
        </>
      ) : (
        <>
          <KindMark
            phase={phase}
            icon={icon}
            color={agentSession && runAgent(agentSession.config)?.color}
            agent={!!agentSession && !debugging}
          />
          <ToolbarGroupName>{name}</ToolbarGroupName>
        </>
      )}
      <Icon name="chevron-down" size={12} className={clsx(styles.chevron, toolbarGroupChevron)} />
    </BarButton>
  );

  return (
    <ToolbarGroup
      aria-label="Run"
      className={styles.control}
      data-run-control=""
      data-run-phase={phase}
      data-slot={slot ? "" : undefined}
      data-stop={stops ? "" : undefined}
      data-place={factory ? "" : undefined}
    >
      {factory ? (
        <MotionGroup when={[name, mark, elsewhere]} className={styles.placed}>
          {chooser}
        </MotionGroup>
      ) : (
        chooser
      )}
      {failed && failure && (
        <button
          type="button"
          className={styles.log}
          aria-label={`${failure} · ${tx("Show Log")}`}
          data-run-failure=""
          {...tooltipAttrs(`${failure} · ${tx("Show Log")}`)}
          onClick={() => showRunConsole(failed.id)}
        />
      )}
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
      {factory && !slot && <span className={styles.noSlot} data-run-no-slot="" />}
      {factory && !stops && <span className={styles.noStop} />}
      <ToolbarGroupDivider />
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
      ) : stops ? (
        <IconButton
          icon="stop"
          size="large"
          className={clsx(styles.button, styles.stop)}
          title={stopTitle}
          // With others running the shortcut lists them all instead.
          shortcut={processCount <= 1 ? shortcutLabel("run.stop") : undefined}
          onClick={stopAll}
        />
      ) : null}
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
          title={factory ? tx`Rerun ${name} in ${where}` : tx`Rerun '${subject}'`}
          shortcut={shortcutLabel("run.run")}
          disabled={!!target && !target.rerun}
          onClick={() => void launch("run.run")}
        />
      ) : (
        <IconButton
          icon="run"
          size="large"
          className={clsx(styles.button, styles.run)}
          title={runTitle}
          shortcut={shortcutLabel("run.run")}
          disabled={locked || (!selected && !currentFile) || debugOnly}
          onClick={() => void launch("run.run")}
        />
      )}
      <IconButton
        icon="debug"
        size="large"
        className={styles.button}
        title={debugTitle}
        shortcut={shortcutLabel("run.debug")}
        pressed={active && debugging ? true : undefined}
        disabled={locked || (!selected && !currentFile) || (!!selected && cmakeDebugUnavailable(selected))}
        onClick={() => void launch("run.debug")}
      />
      {phase === "starting" && <span className={styles.progress} aria-hidden="true" />}
      {/* Something that started came to the top: a ring, once (remounted for each change). */}
      {topTurn > 0 && <span key={topTurn} className={styles.flash} aria-hidden="true" />}
    </ToolbarGroup>
  );
}

/** Now, told again each half minute while something says how long it has been running. */
function useClock(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    // oxlint-disable-next-line react/set-state-in-effect -- the clock catches up at once when it starts again
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

/** Acknowledges widget clicks before a session exists; session state covers other entry points. */
function useLaunchFeedback(
  selectedId: string | null,
  place: Place,
  target: ReturnType<typeof selectedTarget>,
  compoundRunning: ReturnType<typeof compoundTargets>,
) {
  const launching = useRef(new Set<string>());
  const own = usePendingLaunches((s) => s.pending).filter(
    (l) => l.configId === selectedId && (l.place ?? null) === place,
  );
  const pending = own[0];
  const debugging = pending ? pending.debug : !!target?.debug;
  const stopping = target?.status === "stopping" || compoundRunning.some((session) => session.status === "stopping");
  const starting =
    !stopping &&
    (!!pending || target?.status === "starting" || compoundRunning.some((session) => session.status === "starting"));
  const launch = async (action: "run.run" | "run.debug") => {
    const key = JSON.stringify([selectedId, place]);
    if (launching.current.has(key)) return;
    launching.current.add(key);
    const entry = { configId: selectedId, debug: action === "run.debug", ...(place === null ? {} : { place }) };
    usePendingLaunches.setState((s) => ({ pending: [...s.pending, entry] }));
    try {
      await executeAction(action, "widget");
    } finally {
      launching.current.delete(key);
      usePendingLaunches.setState((s) => ({ pending: s.pending.filter((l) => l !== entry) }));
    }
  };
  const active = !!target || compoundRunning.length > 0;
  return { active, debugging, starting, stopping, builds: own.some((l) => l.builds), launch };
}
