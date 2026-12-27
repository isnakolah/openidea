/**
 * Work › Azure: the project's system as it runs in Azure. Its tabs (System, Environments, Pipelines,
 * Alerts, Access, Cost, and Settings behind the gear) show a page of `pages/` by the store's route;
 * before it can, it says what is missing: the Azure CLI, a sign-in, or the project's Azure settings.
 */
import clsx from "clsx";
import { useRef, type KeyboardEvent } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { usePlatform } from "@/platform/platformInfo";
import { useProject } from "@/platform/project";
import { Button, CountText, IconButton, Spinner, tooltipAttrs } from "@/ui";
import { usePaneShown } from "@/workbench/contributions";
import { useKeyboardFromTab } from "../shared/pageFocus";
import { useNow } from "../shared/format";
import { FactoryRow, Note } from "../shared/ui";
import { AccessPage } from "./pages/AccessPage";
import { AlertsPage } from "./pages/AlertsPage";
import { AppPage } from "./pages/AppPage";
import { BusPage } from "./pages/BusPage";
import { ConfigPage } from "./pages/ConfigPage";
import { CostPage } from "./pages/CostPage";
import { EnvironmentsPage } from "./pages/EnvironmentsPage";
import { PipelinesPage } from "./pages/PipelinesPage";
import { PostgresPage } from "./pages/PostgresPage";
import { RegistryPage } from "./pages/RegistryPage";
import { RedisPage } from "./resources/RedisPage";
import { StoragePage } from "./resources/StoragePage";
import { SettingsPage } from "./pages/SettingsPage";
import { SystemPage } from "./pages/SystemPage";
import { TracePage } from "./pages/TracePage";
import { IncidentBanner } from "./incident/IncidentBanner";
import { IncidentPage } from "./incident/IncidentPage";
import { LocalPage } from "./local/LocalPage";
import {
  AZURE_TABS,
  firing,
  go,
  phaseOf,
  refreshAzure,
  refreshOverview,
  refreshStatus,
  tabOfRoute,
  tabTitle,
  togglePause,
  useAzure,
  useWantOverview,
  waitingApprovals,
  type AzurePhase,
  type AzureRoute,
} from "./store";
import styles from "./azure.module.css";

const pad = (n: number) => String(n).padStart(2, "0");

/** "10:58:04". */
export function clockSeconds(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function AzureView() {
  const page = useRef<HTMLDivElement>(null);
  const shown = usePaneShown();
  useWantOverview("view", shown);
  useKeyboardFromTab(page);
  const phase = useAzure(phaseOf);
  const route = useAzure((s) => s.route);
  // The first run's way in: Settings, before there is anything else to show.
  const settingUp = phase === "firstRun" && "tab" in route && route.tab === "settings";
  return (
    <div ref={page} className={styles.view}>
      <FactoryRow left={null} right={<AccountLine />} />
      {phase === "ready" || settingUp ? (
        <>
          <TabsRow ready={phase === "ready"} />
          {phase === "ready" && <IncidentBanner />}
          <ReadProblem />
          <div className={styles.scroller}>
            <Page route={route} />
          </div>
        </>
      ) : (
        <Outside phase={phase} />
      )}
    </div>
  );
}

/** Over the page, beside the views of Work: who is signed in, to how many subscriptions. */
function AccountLine() {
  const tx = useTx();
  const status = useAzure((s) => s.status);
  if (status?.kind !== "signedIn") return null;
  const count = status.subscriptions.length;
  const { user, subscriptionName } = status.account;
  return (
    <span className={styles.account} {...tooltipAttrs(`${user} · ${subscriptionName}`, undefined, true)}>
      {count === 1
        ? tx("One subscription · signed in with the Azure CLI")
        : tx`${count} subscriptions · signed in with the Azure CLI`}
    </span>
  );
}

function TabsRow({ ready }: { ready: boolean }) {
  const tx = useTx();
  const route = useAzure((s) => s.route);
  const trail = useAzure((s) => s.trail);
  const fires = useAzure((s) => firing(s.alerts.value).length);
  const waits = useAzure((s) => waitingApprovals(s.approvals.value).length);
  const nav = useRef<HTMLElement>(null);
  const marked = tabOfRoute(route, trail);
  const focusable = marked === "settings" ? "system" : marked;
  const badge = (tab: string): { count: number; tip?: string } => {
    if (tab === "pipelines" && waits > 0)
      return {
        count: waits,
        tip: waits === 1 ? tx("One approval waits for you") : tx`${waits} approvals wait for you`,
      };
    if (tab === "alerts" && fires > 0)
      return { count: fires, tip: fires === 1 ? tx("One alert fires") : tx`${fires} alerts fire` };
    return { count: 0 };
  };
  const move = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || !ready) return;
    const at = AZURE_TABS.indexOf(focusable as (typeof AZURE_TABS)[number]);
    const steps: Record<string, number> = {
      ArrowRight: at + 1,
      ArrowLeft: at - 1,
      Home: 0,
      End: AZURE_TABS.length - 1,
    };
    const next = AZURE_TABS[steps[e.key] ?? -1];
    if (!next) return;
    e.preventDefault();
    go({ tab: next });
    nav.current?.querySelector<HTMLElement>(`[data-azure-tab="${next}"]`)?.focus();
  };
  return (
    <div className={styles.tabsRow}>
      <nav ref={nav} aria-label={tx("Azure views")} className={styles.tabs} onKeyDown={move}>
        {AZURE_TABS.map((tab) => {
          const { count, tip } = badge(tab);
          const title = tabTitle(tab);
          return (
            <button
              key={tab}
              type="button"
              data-azure-tab={tab}
              className={styles.tab}
              disabled={!ready}
              tabIndex={tab === focusable ? 0 : -1}
              aria-current={tab === marked ? "page" : undefined}
              aria-label={tip ? tx`${title}. ${tip}` : undefined}
              data-page-first={tab === marked ? "" : undefined}
              onClick={() => go({ tab })}
            >
              {title}
              {count > 0 && (
                <span className={styles.badge} {...tooltipAttrs(tip, undefined, true)}>
                  <CountText value={count} />
                </span>
              )}
            </button>
          );
        })}
      </nav>
      <span className={styles.spacer} />
      {ready && <LiveClock />}
      {ready && <PauseButton />}
      <IconButton
        icon="settings"
        title="Azure Settings"
        pressed={marked === "settings"}
        data-tooltip-focus=""
        data-page-first={marked === "settings" ? "" : undefined}
        onClick={() => go({ tab: "settings" })}
      />
    </div>
  );
}

/** The time the view shows: it goes on while Azure is read, and stands still while paused. */
function LiveClock() {
  const tx = useTx();
  const shown = usePaneShown();
  const paused = useAzure((s) => s.paused);
  const pausedAt = useAzure((s) => s.pausedAt);
  const at = useAzure((s) => s.overview.at);
  const ticking = useNow(paused || !shown ? 3_600_000 : 1000);
  const time = paused && pausedAt !== null ? pausedAt : ticking;
  const tip = at === null ? tx("Azure was not read yet") : tx`Read at ${clockSeconds(at)}`;
  return (
    <span className={styles.live} {...tooltipAttrs(tip, undefined, true)}>
      <i className={clsx(styles.liveDot, !paused && styles.liveOn)} aria-hidden="true" />
      <time className={styles.clock} dateTime={new Date(time).toISOString()}>
        {clockSeconds(time)}
      </time>
      <span className={styles.liveWord}>{paused ? tx("paused") : tx("live")}</span>
    </span>
  );
}

function PauseButton() {
  const tx = useTx();
  const paused = useAzure((s) => s.paused);
  return (
    <Button
      size="small"
      aria-pressed={paused}
      onClick={togglePause}
      data-tooltip-focus=""
      {...tooltipAttrs(
        paused ? tx("Reads Azure again, and the clock goes on") : tx("Stops reading Azure and the clock"),
        undefined,
        true,
      )}
    >
      {paused ? "Resume" : "Pause"}
    </Button>
  );
}

/** The overview could not be read: what is shown is as it was. */
function ReadProblem() {
  const tx = useTx();
  const error = useAzure((s) => s.overview.error);
  const busy = useAzure((s) => s.overview.busy);
  if (!error) return null;
  return (
    <Note
      tone="warning"
      action={
        <Button size="small" disabled={busy} onClick={() => void refreshOverview()}>
          Try Again
        </Button>
      }
    >
      {tx`Azure could not be read: ${error}`}
    </Note>
  );
}

function Page({ route }: { route: AzureRoute }) {
  if ("tab" in route) {
    switch (route.tab) {
      case "system":
        return <SystemPage />;
      case "environments":
        return <EnvironmentsPage />;
      case "pipelines":
        return <PipelinesPage />;
      case "alerts":
        return <AlertsPage />;
      case "access":
        return <AccessPage />;
      case "cost":
        return <CostPage />;
      case "settings":
        return <SettingsPage />;
    }
  }
  if (route.page === "trace") return <TracePage route={route} />;
  if (route.page === "incident") return <IncidentPage route={route} />;
  if (route.page === "local") return <LocalPage route={route} />;
  switch (route.page) {
    case "app":
      return <AppPage route={route} />;
    case "config":
      return <ConfigPage route={route} />;
    case "bus":
      return <BusPage route={route} />;
    case "postgres":
      return <PostgresPage route={route} />;
    case "registry":
      return <RegistryPage route={route} />;
    case "redis":
      return <RedisPage route={route} />;
    case "storage":
      return <StoragePage route={route} />;
  }
}

/** How to install the Azure CLI, by the system the IDE runs on. */
const INSTALL: Readonly<Record<string, { program: string; args: string[]; line: string }>> = {
  macos: { program: "brew", args: ["install", "azure-cli"], line: "brew install azure-cli" },
  windows: {
    program: "winget",
    args: ["install", "--exact", "--id", "Microsoft.AzureCLI"],
    line: "winget install --exact --id Microsoft.AzureCLI",
  },
  linux: {
    program: "sh",
    args: ["-c", "curl -sL https://aka.ms/InstallAzureCLIDeb | sudo bash"],
    line: "curl -sL https://aka.ms/InstallAzureCLIDeb | sudo bash",
  },
};

const inTerminal = (program: string, args: string[], name: string) =>
  void executeAction("terminal.runCommand", {
    program,
    args,
    name,
    cwd: useProject.getState().project?.root,
    keepOpen: true,
  });

/** Why there is nothing to show yet, and the way to what is missing. */
function Outside({ phase }: { phase: AzurePhase }) {
  const tx = useTx();
  const os = usePlatform((s) => s.os);
  const status = useAzure((s) => s.status);
  const problem = useAzure((s) => s.problem);
  const tenant = useAzure((s) => s.config?.tenant ?? null);
  switch (phase) {
    case "reading":
      return (
        <div className={styles.outside} role="status">
          <Spinner />
          <p>{tx("Reading Azure…")}</p>
        </div>
      );
    case "problem":
      return (
        <div className={styles.outside}>
          <b>{tx("Azure could not be read")}</b>
          <p className={styles.problem}>{problem}</p>
          <div>
            <Button variant="primary" onClick={() => void refreshAzure()}>
              Try Again
            </Button>
          </div>
        </div>
      );
    case "missing": {
      const install = INSTALL[os];
      return (
        <div className={styles.outside}>
          <b>{tx("The Azure CLI is not installed")}</b>
          <p>{tx("The Azure view reads Azure with the az command, as you. Install it, then check again.")}</p>
          {install && <code className={styles.command}>{install.line}</code>}
          <div>
            {install && (
              <Button
                variant="primary"
                icon="terminal"
                onClick={() => inTerminal(install.program, install.args, "Azure CLI")}
              >
                Install in the Terminal
              </Button>
            )}
            <Button onClick={() => void refreshStatus()}>Check Again</Button>
          </div>
        </div>
      );
    }
    case "signedOut": {
      const args = tenant ? ["login", "--tenant", tenant] : ["login"];
      return (
        <div className={styles.outside}>
          <b>{tx("Sign in to Azure")}</b>
          <p>{tx("Run az login in the terminal and sign in. The view shows Azure as soon as you are.")}</p>
          {status?.kind === "notSignedIn" && status.message && <p className={styles.said}>{status.message}</p>}
          <code className={styles.command}>{["az", ...args].join(" ")}</code>
          <div>
            <Button variant="primary" icon="terminal" onClick={() => inTerminal("az", args, "az login")}>
              Run az login in the Terminal
            </Button>
            <Button onClick={() => void refreshStatus()}>Check Again</Button>
          </div>
        </div>
      );
    }
    case "firstRun":
      return (
        <div className={styles.outside}>
          <b>{tx("Set up the Azure view")}</b>
          <p>
            {tx(
              "Choose the subscription and the resource groups of each environment. They are kept in .openidea/azure.toml, in the project.",
            )}
          </p>
          <div>
            <Button variant="primary" icon="settings" onClick={() => go({ tab: "settings" })}>
              Open Azure Settings
            </Button>
          </div>
        </div>
      );
    case "ready":
      return null;
  }
}
