/** A running process in the configuration chooser: state, address, Restart, Stop, and its settings under ⋮. */
import { useEffect, useState } from "react";
import { Icon, IconButton, type MenuItem } from "@/ui";
import { executeAction, getAction } from "@/platform/actions";
import { tx, useTx } from "@/platform/i18n";
import type { RunConfig } from "@/platform/ipc";
import { openUrl } from "./navigate";
import { showRunConsole, type RunProcess } from "./processes";
import { RunMark } from "./RunMark";
import { runtime, useRun } from "./store";
import {
  dotnetLaunchProfile,
  hostOf,
  launchProfileNames,
  OPENS_IN_CHOICES,
  opensIn,
  portOf,
  type OpensIn,
} from "./webApp";
import styles from "./RunControl.module.css";
import chooserStyles from "./Run.module.css";

export function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function uptime(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 1) return tx("just started");
  if (minutes < 60) return tx`${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? tx`${hours} h ${rest} min` : tx`${hours} h`;
}

/** Opens `url` in the IDE browser, or the system browser when there is none. */
export function openApp(url: string, runConfigId: string | null) {
  if (getAction("browser.openUrl")) {
    void executeAction("browser.openUrl", { url, reuse: true, source: "run", runConfigId });
  } else void openUrl(url, { outside: true });
}

const OPENS_IN_CHOICE: Record<OpensIn, string> = {
  ide: "OpenIDEA browser",
  system: "System browser",
  none: "Don't open",
};

/** The ⋮ menu: where the app opens, its launch profile, its log, then its configuration. */
export function processMenu(
  process: RunProcess,
  config: RunConfig | undefined,
  onClose: () => void,
  /** Edit and Pin, for a process its configuration started. */
  own: MenuItem[],
  /** Its console is in the menu already. */
  hasConsole = false,
): MenuItem[] {
  const { session, url } = process;
  const profile = session?.config.params?.launchProfile ?? "";
  const profiles = session && profile ? launchProfileNames(session.config) : [];
  const items: MenuItem[] = [];
  const leave = (then: () => void) => {
    onClose();
    then();
  };
  if (url && config) {
    const where = opensIn(config);
    items.push({
      label: "After launch, open the URL in",
      icon: "web",
      submenu: OPENS_IN_CHOICES.map((choice): MenuItem => ({
        label: OPENS_IN_CHOICE[choice],
        checked: choice === where,
        run: () => void executeAction("run.setOpensIn", { configId: config.id, opensIn: choice }),
      })),
    });
  }
  if (session && profiles.length > 0)
    items.push({
      label: "Launch profile · restarts the app",
      submenu: profiles.map((name): MenuItem => ({
        label: name,
        verbatim: true,
        checked: name === profile,
        hint: dotnetLaunchProfile({ ...session.config.params, launchProfile: name }).applicationUrl,
        run: () => void executeAction("run.switchLaunchProfile", { sessionId: session.id, profile: name }),
      })),
    });
  if (url && getAction("browser.showSiteData"))
    items.push({
      label: "Site data",
      icon: "cookie",
      run: () => leave(() => void executeAction("browser.showSiteData")),
    });
  if (session && !hasConsole)
    items.push({ label: "Show Log", icon: "text-lines", run: () => leave(() => showRunConsole(session.id)) });
  if (!config) return items;
  return items.length ? [...items, { kind: "separator" }, ...own] : own;
}

/** How far a test run is; `null` before it has tests. */
export function useTestCounts(sessionId: string): { done: number; failed: number; total: number } | null {
  // Progress lives in the runtime; a version bump says it moved.
  useRun((s) => s.versions);
  const counts = runtime(sessionId)?.tests?.counts();
  if (!counts?.total) return null;
  const { passed, failed, skipped, total } = counts;
  return { done: passed + failed + skipped, failed, total };
}

function TestCounts({ sessionId }: { sessionId: string }) {
  const tx = useTx();
  const counts = useTestCounts(sessionId);
  if (!counts) return null;
  const { done, failed, total } = counts;
  return (
    <span className={styles.meta}>
      {`${done} / ${total}`}
      {failed > 0 && (
        <>
          {" · "}
          <span className={styles.failedCount}>{tx`${failed} failed`}</span>
        </>
      )}
    </span>
  );
}

export function ProcessRow({
  process,
  now,
  selected,
  onClose,
  onMore,
}: {
  process: RunProcess;
  now: number;
  selected: boolean;
  onClose: () => void;
  /** Absent when the process has nothing to set (a build). */
  onMore?: (row: Element) => void;
}) {
  const tx = useTx();
  const { url, session } = process;
  const port = url ? portOf(url) : "";
  return (
    <span className={chooserStyles.chooserRow} title={process.startedBy ?? undefined}>
      <RunMark phase={process.status} color={process.color} agent={!!process.startedBy} />
      <span
        className={`${chooserStyles.chooserName} ${selected ? chooserStyles.chooserSelected : ""}`}
        title={process.name}
      >
        {process.name}
      </span>
      {process.debug && <Icon name="debug" size={13} label={tx("Debug")} />}
      {process.agent && <span className={styles.meta}>{process.agent}</span>}
      {session?.config.isTest ? (
        <TestCounts sessionId={session.id} />
      ) : (
        process.startedAt !== null && <span className={styles.meta}>{uptime(now - process.startedAt)}</span>
      )}
      {url && process.answered && (
        <button
          type="button"
          className={styles.link}
          title={tx`Open ${hostOf(url)}`}
          aria-label={tx`Open ${hostOf(url)}`}
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            onClose();
            openApp(url, process.configId);
          }}
        >
          {port ? `:${port}` : hostOf(url)}
        </button>
      )}
      <span className={chooserStyles.chooserActions}>
        {process.rerun && (
          <IconButton
            icon={process.debug ? "restart-debug" : "rerun"}
            size="small"
            iconSize={13}
            title={tx`Rerun '${process.name}'`}
            tabIndex={-1}
            disabled={process.status === "stopping"}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
              process.rerun?.();
            }}
          />
        )}
        <IconButton
          icon="stop"
          size="small"
          iconSize={13}
          className={styles.stop}
          title={process.status === "stopping" ? tx("Kill process") : tx`Stop '${process.name}'`}
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            process.stop();
          }}
        />
        {onMore && (
          <IconButton
            icon="more"
            size="small"
            iconSize={13}
            title={tx("More Actions")}
            data-chooser-more=""
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              onMore(e.currentTarget.closest("[role='option']") ?? e.currentTarget);
            }}
          />
        )}
      </span>
    </span>
  );
}
