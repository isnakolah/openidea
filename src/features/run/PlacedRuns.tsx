/** "Running" in the chooser of a project with a factory: the runs of every place, and what waits for room. */
import { useEffect, useRef } from "react";
import clsx from "clsx";
import { executeAction, getAction } from "@/platform/actions";
import { useFormFactor } from "@/platform/formFactor";
import { tx, useT, useTx } from "@/platform/i18n";
import type { RunConfig } from "@/platform/ipc";
import { CountText, Icon, IconButton, mo, MotionGroup, T, tooltipAttrs, type MenuItem } from "@/ui";
import { useRowHeight } from "@/ui/density";
import { toolWindowService } from "@/workbench/contributions";
import { cmakeDebugUnavailable } from "./cmake";
import { handOverOf, ownerText, type PlacedSession } from "./owner";
import { yourRuns, type PlacedRun } from "./placed";
import { openApp, processMenu, useTestCounts } from "./ProcessRow";
import { showRunConsole, type RunProcess } from "./processes";
import { RunFace } from "./RunFace";
import { debugSession } from "./store";
import controlStyles from "./RunControl.module.css";
import styles from "./Run.module.css";

/** The output of a run, or the debugger of one that has no console of its own. */
export function showOutput({ session, debug }: RunProcess) {
  if (session) showRunConsole(session.id);
  else if (debug) toolWindowService().show("debug", true);
}

const addressOf = ({ process, port }: PlacedRun): string | null =>
  process?.url && process.answered ? process.url : port !== null ? `http://localhost:${port}` : null;

/** A task's app opens in its Browser view, any other in the IDE's browser. */
function openInBrowser(run: PlacedRun, url: string) {
  const task = run.place?.task ?? null;
  if (task !== null && getAction("factory.browser.open")) void executeAction("factory.browser.open", { task });
  else openApp(url, run.configId);
}

const startNow = ({ waiting }: PlacedRun) =>
  void executeAction("factory.starts.now", { id: waiting?.id, name: waiting?.name });

/** The ⋯ menu of a run: what to do with it, whose it is, and what its configuration offers today. */
export function placedMenu(
  run: PlacedRun,
  config: RunConfig | undefined,
  onClose: () => void,
  own: MenuItem[],
): MenuItem[] {
  const { process, place } = run;
  const leave = (then: () => void) => () => {
    onClose();
    then();
  };
  const items: MenuItem[] = [];
  const goTo: MenuItem[] =
    place && place.task !== null
      ? [
          {
            label: tx`Go to ${place.ref}`,
            run: leave(() => void executeAction("factory.task.open", { task: place.task })),
          },
        ]
      : [];
  if (run.waits) {
    if (run.waiting?.id) items.push({ label: "Start Now", icon: "run", run: () => startNow(run) });
    items.push({ label: "Show Limits", run: leave(() => void executeAction("factory.limits.open")) }, ...goTo);
    if (process) items.push({ kind: "separator" }, { label: "Do Not Start", icon: "stop", run: process.stop });
    return items;
  }
  if (!process) return items;
  const { session } = process;
  const url = addressOf(run);
  if (url) items.push({ label: "Open in Browser", icon: "web", run: leave(() => openInBrowser(run, url)) });
  if (session || process.debug)
    items.push({ label: "Show Console", icon: "text-lines", run: leave(() => showOutput(process)) });
  if (process.rerun)
    items.push({
      label: "Rerun",
      icon: process.debug ? "restart-debug" : "rerun",
      disabled: process.status === "stopping",
      run: leave(process.rerun),
    });
  if (process.debug) items.push({ label: "Debug", icon: "debug", checked: true, disabled: true });
  else if (session && !(config && cmakeDebugUnavailable(config)))
    items.push({ label: "Debug", icon: "debug", run: leave(() => debugSession(session.id)) });
  const handOver = session ? handOverOf(session as PlacedSession) : null;
  if (handOver || goTo.length) items.push({ kind: "separator" });
  if (handOver) items.push({ label: handOver.menuLabel, hint: handOver.hint, run: handOver.run });
  items.push(...goTo, { kind: "separator" });
  items.push({ label: process.status === "stopping" ? "Kill process" : "Stop", icon: "stop", run: process.stop });
  const today = processMenu(process, config, onClose, own, true);
  return today.length ? [...items, { kind: "separator" }, ...today] : items;
}

/** "now", "12 min", "3 h": short enough for its column. */
function timeText(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return tx("now");
  return minutes < 60 ? tx`${minutes} min` : tx`${Math.floor(minutes / 60)} h`;
}

function Tests({ sessionId }: { sessionId: string }) {
  const t = useT();
  const tx = useTx();
  const counts = useTestCounts(sessionId);
  if (!counts) return null;
  return (
    <span className={styles.runNote}>
      <CountText value={t("run.tests.done", { done: counts.done, total: counts.total })} />
      {counts.failed > 0 && (
        <span className={controlStyles.failedCount}>
          <CountText value={tx`${counts.failed} failed`} />
        </span>
      )}
    </span>
  );
}

function Note({ run, onClose }: { run: PlacedRun; onClose: () => void }) {
  const tx = useTx();
  const url = addressOf(run);
  const session = run.process?.session;
  if (run.waits)
    return run.waiting?.id ? (
      <button
        type="button"
        className={styles.runLink}
        tabIndex={-1}
        onClick={(e) => {
          e.stopPropagation();
          startNow(run);
        }}
        {...tooltipAttrs(tx("Go past the limit this once"), undefined, true)}
      >
        <T>Start Now</T>
      </button>
    ) : null;
  if (session?.config.isTest) return <Tests sessionId={session.id} />;
  if (!url) return null;
  const host = url.replace(/^\w+:\/\//, "").replace(/\/.*$/, "");
  const port = /:\d+$/.exec(host)?.[0];
  const label = tx`Open ${host} in the Browser`;
  return (
    <button
      type="button"
      className={clsx(styles.runLink, styles.mono)}
      aria-label={label}
      tabIndex={-1}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
        openInBrowser(run, url);
      }}
      {...tooltipAttrs(label, undefined, true)}
    >
      {port ?? host}
    </button>
  );
}

interface RowProps {
  run: PlacedRun;
  now: number;
  /** The title bar shows it. */
  shown: boolean;
  active: boolean;
  onClose: () => void;
  onMore: (run: PlacedRun, row: Element) => void;
}

function RunRow({ run, now, shown, active, onClose, onMore }: RowProps) {
  const tx = useTx();
  const { process, place, waits } = run;
  const startedAt = process?.startedAt ?? null;
  const time = waits ? tx("waits") : startedAt === null ? "" : timeText(now - startedAt);
  const stop = waits
    ? tx`Do Not Start ${run.name}`
    : process?.status === "stopping"
      ? tx("Kill process")
      : run.ref
        ? tx`Stop ${run.name} in ${run.ref}`
        : tx`Stop '${run.name}'`;
  return (
    <>
      <RunFace owner={run.owner} />
      <span
        className={clsx(styles.runPlace, !place?.isProject && styles.mono, run.here && styles.runHere)}
        {...tooltipAttrs(place && !place.isProject ? `${place.ref} ${place.title}` : run.ref, undefined, true)}
      >
        {run.ref}
      </span>
      <span
        className={clsx(styles.runName, shown && styles.runShown)}
        title={startedAt === null || waits ? run.name : `${run.name}. ${ownerText(run.owner, startedAt, now)}`}
      >
        {run.name}
      </span>
      {process?.debug && <Icon name="debug" size={14} label={tx("Debug")} className={styles.runBug} />}
      <span className={styles.runEnd}>
        <Note run={run} onClose={onClose} />
      </span>
      <span className={styles.runTime}>
        <CountText value={time} />
      </span>
      <span className={styles.runActions}>
        {process ? (
          <IconButton
            icon="stop"
            iconSize={14}
            className={styles.runStop}
            title={stop}
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              process.stop();
            }}
          />
        ) : (
          <span className={styles.runNoStop} />
        )}
        <IconButton
          icon="more-horizontal"
          iconSize={14}
          title="More Actions"
          aria-haspopup="menu"
          data-chooser-more={active ? "" : undefined}
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            onMore(run, e.currentTarget.closest("[role='option']") ?? e.currentTarget);
          }}
        />
      </span>
    </>
  );
}

interface PlacedRunsProps {
  runs: readonly PlacedRun[];
  /** Why something waits; `null` while nothing does. */
  why: string | null;
  now: number;
  shownId: string | null;
  /** The row the keyboard is on; -1 when it is in the list below. */
  active: number;
  /** Before it is known what waits, nothing arrives. */
  settled: boolean;
  onActive: (index: number) => void;
  onActivate: (run: PlacedRun) => void;
  onMore: (run: PlacedRun, row: Element) => void;
  onClose: () => void;
}

export function PlacedRuns(props: PlacedRunsProps) {
  const { runs, why, now, shownId, active, settled, onActive, onActivate, onMore, onClose } = props;
  const tx = useTx();
  const phone = useFormFactor((s) => s.formFactor === "phone");
  const rowHeight = useRowHeight(28);
  const list = useRef<HTMLDivElement>(null);
  const activeKey = runs[active]?.key;
  useEffect(() => {
    if (activeKey) list.current?.querySelector("[data-lead]")?.scrollIntoView?.({ block: "nearest" });
  }, [activeKey]);
  const yours = yourRuns(runs);
  const waits = runs.some((r) => r.waits);
  const title = waits ? tx("Running and waiting") : tx("Running");
  return (
    <div ref={list} className={styles.runs}>
      <div className={styles.runsHead}>
        <span>{title}</span>
        {yours.length > 1 && (
          <button type="button" className={controlStyles.stopAll} onClick={() => yours.forEach((p) => p.stop())}>
            <T>Stop All of Yours</T>
          </button>
        )}
      </div>
      {waits && why && (
        <div className={styles.runsWhy} role="status">
          <Icon name="hourglass" size={14} className={styles.runsWhyIcon} />
          <span className={styles.runsWhyText} title={why}>
            {why}
          </span>
          <button
            type="button"
            className={styles.runLink}
            onClick={() => {
              onClose();
              void executeAction("factory.limits.open");
            }}
          >
            <T>Limits</T>
          </button>
        </div>
      )}
      <MotionGroup when={runs.map((r) => r.key).join("\n")} off={!settled}>
        <div role="listbox" aria-label={title} tabIndex={-1}>
          {runs.map((run, i) => (
            <div
              key={run.key}
              role="option"
              aria-selected={i === active}
              data-lead={i === active || undefined}
              className={clsx(styles.run, i === active && styles.runActive)}
              style={{ height: rowHeight }}
              onPointerMove={!phone && i !== active ? () => onActive(i) : undefined}
              // The search keeps the keyboard.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onActivate(run)}
              {...mo(`run:${run.key}`, "row", { trace: true })}
            >
              <RunRow
                run={run}
                now={now}
                shown={run.here && run.configId !== null && run.configId === shownId}
                active={i === active}
                onClose={onClose}
                onMore={onMore}
              />
            </div>
          ))}
        </div>
      </MotionGroup>
    </div>
  );
}
