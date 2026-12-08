/**
 * The title bar's run popover (opened from the run widget while an app answers): what's running,
 * with each app's URL and its settings as one row of icon chips, then the other configurations.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import clsx from "clsx";
import { Icon, IconButton, Menu, Popup, T, type MenuItem } from "@/ui";
import { executeAction, getAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { RunConfig } from "@/platform/ipc";
import { shortcutLabel } from "@/platform/keymap";
import { toolWindowService } from "@/workbench/contributions";
import { runAgent } from "./agentRuns";
import { configIcon } from "./configs";
import { openUrl } from "./navigate";
import {
  CURRENT_FILE,
  isLive,
  rerunSession,
  runtime,
  selectConfig,
  stopSession,
  useRun,
  type RunSession,
} from "./store";
import {
  appUrlOf,
  dotnetLaunchProfile,
  launchProfileNames,
  OPENS_IN_CHOICES,
  opensIn,
  useWebApps,
  type OpensIn,
  type WebApp,
} from "./webApp";
import styles from "./RunPopover.module.css";

/** At most this many overlapping status dots in the widget; the popover lists every run. */
export const MAX_WIDGET_DOTS = 3;
/** The popover lists at most this many other configurations; the chooser has them all. */
const MAX_OTHER_CONFIGS = 8;

/** A run's colour: the agent's that started it, amber for tests, green for apps. */
export function runDotColor(session: RunSession): string {
  const agent = runAgent(session.config);
  if (agent) return agent.color;
  return session.config.isTest ? "var(--warning)" : "var(--success)";
}

/** Live runs the user started (not commit checks), apps that answer first, then by start. */
export function popoverSessions(sessions: readonly RunSession[], apps: Readonly<Record<string, WebApp>>): RunSession[] {
  const answered = (s: RunSession) => (apps[s.id]?.answered ? 0 : 1);
  return sessions
    .filter((s) => isLive(s) && !s.backgroundCheck)
    .sort((a, b) => answered(a) - answered(b) || a.startedAt - b.startedAt);
}

/** Overlapping status dots, one per run in its colour. */
export function RunDots({ sessions }: { sessions: readonly RunSession[] }) {
  return (
    <span className={styles.dots} aria-hidden="true">
      {sessions.slice(0, MAX_WIDGET_DOTS).map((s, i) => (
        <span
          key={s.id}
          className={styles.dot}
          style={
            {
              "--run-dot": runDotColor(s),
              zIndex: MAX_WIDGET_DOTS - i,
            } as CSSProperties
          }
        />
      ))}
    </span>
  );
}

function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function useUptime() {
  const tx = useTx();
  return (ms: number) => {
    const minutes = Math.max(0, Math.floor(ms / 60_000));
    if (minutes < 1) return tx("just started");
    if (minutes < 60) return tx`${minutes} min`;
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest ? tx`${hours} h ${rest} min` : tx`${hours} h`;
  };
}

/** Opens `url` in the IDE browser, or the system browser when there is none. */
function openApp(url: string, configId: string) {
  if (getAction("browser.openUrl")) {
    void executeAction("browser.openUrl", {
      url,
      reuse: true,
      source: "run",
      runConfigId: configId,
    });
  } else void openUrl(url);
}

function showConsole(sessionId: string) {
  useRun.setState({ activeSession: sessionId });
  try {
    toolWindowService().show("run", true);
  } catch {
    /* no workbench (tests) */
  }
}

export function RunPopover({ anchor, onClose }: { anchor: RefObject<HTMLElement | null>; onClose: () => void }) {
  const tx = useTx();
  const sessions = useRun((s) => s.sessions);
  const configs = useRun((s) => s.configs);
  const pinned = useRun((s) => s.pinned);
  const recent = useRun((s) => s.recent);
  const apps = useWebApps((s) => s.apps);
  // Test progress lives in the runtimes; a version bump re-renders the rows.
  useRun((s) => s.versions);
  const now = useMinuteClock();
  const running = popoverSessions(sessions, apps);
  const runningIds = new Set(running.map((s) => s.config.id));
  const rank = (c: RunConfig) => {
    const p = pinned.indexOf(c.id);
    if (p >= 0) return p;
    const r = recent.indexOf(c.id);
    return r >= 0 ? 100 + r : 1000;
  };
  const others = configs
    .filter((c) => c.id !== CURRENT_FILE && !runningIds.has(c.id))
    .map((c, i) => ({ c, i }))
    .sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i)
    .slice(0, MAX_OTHER_CONFIGS)
    .map(({ c }) => c);

  return (
    <Popup
      open
      anchor={anchor}
      onClose={onClose}
      placement="bottom-end"
      role="dialog"
      aria-label={tx("Running and configurations")}
      className={styles.popover}
      trapFocus
    >
      <div className={styles.caption}>{tx`Running · ${running.length}`}</div>
      {running.map((s, i) => {
        const app = apps[s.id];
        if (app?.url) return <AppCard key={s.id} session={s} app={app} soft={i === 0} now={now} onClose={onClose} />;
        if (s.config.isTest) return <TestRow key={s.id} session={s} />;
        return <PlainRow key={s.id} session={s} now={now} />;
      })}
      <div className={styles.separator} role="separator" />
      <div className={styles.caption}>
        <T>Configurations</T>
      </div>
      {others.map((c) => (
        <ConfigRow key={c.id} config={c} onClose={onClose} />
      ))}
      <button
        type="button"
        className={clsx(styles.row, styles.edit)}
        onClick={() => {
          onClose();
          void executeAction("run.editConfigs");
        }}
      >
        <T>Edit Configurations…</T>
        <span className={styles.shortcut}>{shortcutLabel("run.editConfigs")}</span>
      </button>
    </Popup>
  );
}

function RunButtons({ session, restart = true }: { session: RunSession; restart?: boolean }) {
  return (
    <>
      {restart && (
        <IconButton
          icon="rerun"
          size="small"
          iconSize={14}
          title="Restart"
          shortcut={shortcutLabel("run.run")}
          disabled={session.status === "stopping"}
          onClick={() => rerunSession(session.id)}
        />
      )}
      <IconButton
        icon="stop"
        size="small"
        iconSize={14}
        title="Stop"
        shortcut={shortcutLabel("run.stop")}
        onClick={() => void stopSession(session.id)}
      />
    </>
  );
}

function AppCard({
  session,
  app,
  soft,
  now,
  onClose,
}: {
  session: RunSession;
  app: WebApp;
  soft: boolean;
  now: number;
  onClose: () => void;
}) {
  const uptime = useUptime();
  const url = app.url!;
  return (
    <div className={clsx(styles.card, soft && styles.soft)}>
      <div className={styles.head}>
        <span
          className={clsx(styles.statusDot, app.answered && styles.live)}
          style={{ "--run-dot": runDotColor(session) } as CSSProperties}
          aria-hidden="true"
        />
        <span className={styles.name} title={session.config.name}>
          {session.config.name}
        </span>
        <span className={styles.meta}>{uptime(now - session.startedAt)}</span>
        <RunButtons session={session} />
      </div>
      <button
        type="button"
        className={styles.url}
        title={url}
        onClick={() => {
          onClose();
          openApp(url, session.config.id);
        }}
      >
        {url}
      </button>
      <SettingChips session={session} url={url} onClose={onClose} />
    </div>
  );
}

const OPENS_IN_LABEL: Record<OpensIn, string> = {
  ide: "IDE browser",
  system: "System browser",
  none: "Don't open",
};
const OPENS_IN_CHOICE: Record<OpensIn, string> = {
  ide: "OpenIDEA browser",
  system: "System browser",
  none: "Don't open",
};
const OPENS_IN_TOOLTIP: Record<OpensIn, string> = {
  ide: "Opens in the OpenIDEA browser — change",
  system: "Opens in the system browser — change",
  none: "Doesn't open after launch — change",
};

/**
 * One row of icon chips, each changing its setting on the spot. It never wraps: when the labels
 * don't fit (a long translation, a narrow window) they collapse to their icons.
 */
function SettingChips({ session, url, onClose }: { session: RunSession; url: string; onClose: () => void }) {
  const tx = useTx();
  const config = useRun((s) => s.configs.find((c) => c.id === session.config.id)) ?? session.config;
  const rowRef = useRef<HTMLDivElement>(null);
  const opensInRef = useRef<HTMLButtonElement>(null);
  const profileRef = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<"opensIn" | "profile" | null>(null);
  const compact = useCollapsedLabels(rowRef);
  const where = opensIn(config);
  const profiles = launchProfileNames(session.config);
  const profile = session.config.params?.launchProfile ?? "";
  const secure = /^https:/i.test(url);
  const siteData = !!getAction("browser.showSiteData");

  const opensInItems: MenuItem[] = [
    { kind: "header", label: "After launch, open the URL in" },
    ...OPENS_IN_CHOICES.map((choice): MenuItem => ({
      label: OPENS_IN_CHOICE[choice],
      checked: choice === where,
      run: () =>
        void executeAction("run.setOpensIn", {
          configId: config.id,
          opensIn: choice,
        }),
    })),
  ];
  const profileItems: MenuItem[] = [
    { kind: "header", label: "Launch profile · restarts the app" },
    ...profiles.map((name): MenuItem => ({
      label: name,
      verbatim: true,
      checked: name === profile,
      hint: dotnetLaunchProfile({
        ...session.config.params,
        launchProfile: name,
      }).applicationUrl,
      run: () =>
        void executeAction("run.switchLaunchProfile", {
          sessionId: session.id,
          profile: name,
        }),
    })),
  ];

  return (
    <div ref={rowRef} className={clsx(styles.chips, compact && styles.compact)}>
      <button
        ref={opensInRef}
        type="button"
        className={styles.chip}
        title={tx(OPENS_IN_TOOLTIP[where])}
        aria-label={tx(OPENS_IN_TOOLTIP[where])}
        aria-haspopup="menu"
        aria-expanded={menu === "opensIn"}
        onClick={() => setMenu((m) => (m === "opensIn" ? null : "opensIn"))}
      >
        <Icon name="web" size={12} />
        <span className={styles.chipLabel}>{tx(OPENS_IN_LABEL[where])}</span>
      </button>
      {profile && profiles.length > 0 && (
        <button
          ref={profileRef}
          type="button"
          className={styles.chip}
          title={tx`Launch profile ${profile} — change`}
          aria-label={tx`Launch profile ${profile} — change`}
          aria-haspopup="menu"
          aria-expanded={menu === "profile"}
          onClick={() => setMenu((m) => (m === "profile" ? null : "profile"))}
        >
          <Icon name={secure ? "lock" : "unlock"} size={12} />
          <span className={styles.chipLabel}>{profile}</span>
        </button>
      )}
      {siteData && (
        <button
          type="button"
          className={styles.chip}
          title={tx("Cookies and storage are kept for this project only — manage")}
          aria-label={tx("Cookies and storage are kept for this project only — manage")}
          onClick={() => {
            onClose();
            void executeAction("browser.showSiteData");
          }}
        >
          <Icon name="cookie" size={12} />
          <span className={styles.chipLabel}>
            <T>This project</T>
          </span>
        </button>
      )}
      <button
        type="button"
        className={styles.chip}
        title={tx("Server log")}
        aria-label={tx("Server log")}
        onClick={() => {
          onClose();
          showConsole(session.id);
        }}
      >
        <Icon name="text-lines" size={12} />
        <span className={styles.chipLabel}>
          <T>Log</T>
        </span>
      </button>
      <Menu
        open={menu === "opensIn"}
        anchor={opensInRef}
        items={opensInItems}
        placement="bottom-start"
        onClose={() => setMenu(null)}
      />
      <Menu
        open={menu === "profile"}
        anchor={profileRef}
        items={profileItems}
        placement="bottom-start"
        onClose={() => setMenu(null)}
      />
    </div>
  );
}

/**
 * Whether the chips' labels must collapse to icons: the row is narrower than it is with labels.
 * The width with labels is measured while they show, and kept while they're collapsed.
 */
function useCollapsedLabels(ref: RefObject<HTMLElement | null>): boolean {
  const [compact, setCompact] = useState(false);
  const fullWidth = useRef(0);
  const compactRef = useRef(false);
  useLayoutEffect(() => {
    const row = ref.current;
    if (!row || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      if (!compactRef.current) fullWidth.current = row.scrollWidth;
      const next = row.clientWidth > 0 && row.clientWidth < fullWidth.current;
      if (next !== compactRef.current) {
        compactRef.current = next;
        setCompact(next);
      }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [ref]);
  return compact;
}

function TestRow({ session }: { session: RunSession }) {
  const tx = useTx();
  const counts = runtime(session.id)?.tests?.counts();
  const done = counts ? counts.passed + counts.failed + counts.skipped : 0;
  const total = counts?.total ?? 0;
  const failed = counts?.failed ?? 0;
  const progress = total ? Math.min(1, done / total) : 0;
  return (
    <div className={styles.card}>
      <div className={styles.head}>
        <span
          className={styles.statusDot}
          style={{ "--run-dot": runDotColor(session) } as CSSProperties}
          aria-hidden="true"
        />
        <span className={styles.name} title={session.config.name}>
          {session.config.name}
        </span>
        <span className={styles.meta}>
          {total > 0 && `${done} / ${total}`}
          {failed > 0 && (
            <>
              {" · "}
              <span className={styles.failed}>{tx`${failed} failed`}</span>
            </>
          )}
        </span>
        <RunButtons session={session} restart={false} />
      </div>
      <div
        className={styles.bar}
        role="progressbar"
        aria-label={tx("Test progress")}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
      >
        <span
          className={styles.barFill}
          style={
            {
              width: `${progress * 100}%`,
              "--run-dot": runDotColor(session),
            } as CSSProperties
          }
        />
      </div>
    </div>
  );
}

function PlainRow({ session, now }: { session: RunSession; now: number }) {
  const uptime = useUptime();
  return (
    <div className={styles.card}>
      <div className={styles.head}>
        <span
          className={styles.statusDot}
          style={{ "--run-dot": runDotColor(session) } as CSSProperties}
          aria-hidden="true"
        />
        <span className={styles.name} title={session.config.name}>
          {session.config.name}
        </span>
        <span className={styles.meta}>{uptime(now - session.startedAt)}</span>
        <RunButtons session={session} />
      </div>
    </div>
  );
}

function ConfigRow({ config, onClose }: { config: RunConfig; onClose: () => void }) {
  const tx = useTx();
  const url = appUrlOf(config);
  return (
    <div className={styles.configRow}>
      <button
        type="button"
        className={styles.row}
        title={url ?? undefined}
        onClick={() => {
          onClose();
          selectConfig(config.id);
        }}
      >
        <Icon name={configIcon(config)} size={14} />
        <span className={styles.name}>{config.name}</span>
        {url && <Icon name="web" size={12} className={styles.globe} label={tx("Opens a URL")} />}
      </button>
      <IconButton
        icon="run"
        size="small"
        iconSize={14}
        className={styles.rowAction}
        title={tx`Run '${config.name}'`}
        onClick={() => {
          onClose();
          void executeAction("run.runConfig", config.id);
        }}
      />
    </div>
  );
}
