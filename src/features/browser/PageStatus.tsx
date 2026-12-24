/**
 * What the page is doing, at the right of the address row: loading, ready and how long it took,
 * what it still waits for, or what went wrong and the one thing to do about it. Its width is the
 * pane's, never its text's, so nothing beside it moves.
 */
import { useEffect, useState, type ReactNode } from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { Button } from "@/ui";
import { useWebRunConfigs } from "@/workbench/contributions";
import { configFor, loadSeconds, pageStatus, shortUrl, WOKE } from "./model";
import type { BrowserTab } from "./store";
import styles from "./Browser.module.css";

/** Seconds since `sinceMs`, counting. */
function Elapsed({ sinceMs }: { sinceMs: number }) {
  const tx = useTx();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.round((now - sinceMs) / 1000));
  // A screen reader hears what it waits for once, not every second.
  return (
    <span className={styles.elapsed} aria-hidden="true">
      {tx`${seconds} s`}
    </span>
  );
}

export function PageStatusSlot({ tab }: { tab: BrowserTab }) {
  const tx = useTx();
  const config = useWebRunConfigs((s) => configFor(s.configs, tab.url));
  const status = pageStatus(tab, config);
  /** `short` is what a narrow pane has room for. */
  const text = (full: string, short = full, className?: string) => (
    <span className={clsx(styles.statusText, className)} title={full}>
      <span className={styles.statusFull}>{full}</span>
      <span className={styles.statusShort} aria-hidden="true">
        {short}
      </span>
    </span>
  );
  let content: ReactNode = null;
  switch (status?.kind) {
    case "loading":
      content = text(tx("Loading"), "…");
      break;
    case "ready": {
      if (tab.woke) {
        content = (
          <span className={styles.statusText} title={tx(WOKE)}>
            {tx("Loaded again")}
          </span>
        );
        break;
      }
      const seconds = loadSeconds(status.ms);
      content = text(status.live ? tx`Ready in ${seconds} s, live` : tx`Ready in ${seconds} s`, tx`${seconds} s`);
      break;
    }
    case "waiting": {
      const waitingFor = (path: string) => tx`Waiting for ${path}`;
      content = (
        <span className={clsx(styles.statusText, styles.statusWarning)} title={waitingFor(status.url)}>
          <span className={styles.statusFull}>{waitingFor(shortUrl(status.url, tab.url))}</span>
          <Elapsed key={status.sinceMs} sinceMs={status.sinceMs} />
        </span>
      );
      break;
    }
    case "http":
      content = text(tx`Error ${status.status}`, String(status.status), styles.statusDanger);
      break;
    case "error":
      content = text(tx("Didn't load"), tx("Error"), styles.statusDanger);
      break;
    case "stopped":
      content = text(tx("Stopped"));
      break;
    case "starting":
      content = text(tx`Starting ${config?.name ?? ""}`, "…");
      break;
    case "requestsFailed": {
      const { count } = status;
      const name = String(count);
      content = (
        <button
          type="button"
          className={clsx(styles.statusLink, styles.statusDanger)}
          title={tx("Show them in the Network tool window")}
          onClick={() => void executeAction("browser.showNetwork", { tab: tab.key })}
        >
          <span className={styles.statusFull}>
            {count === 1 ? tx("1 request failed") : tx`${count} requests failed`}
          </span>
          <span className={styles.statusShort} aria-hidden="true">
            {tx`${name} failed`}
          </span>
        </button>
      );
      break;
    }
    case "notRunning": {
      const name = config?.name ?? "";
      content = (
        <>
          <span className={clsx(styles.statusFull, styles.statusNote)}>{tx("Not running")}</span>
          <Button
            size="small"
            className={styles.statusButton}
            title={tx`Start ${name}, then load this page`}
            aria-label={tx`Start ${name}`}
            onClick={() => void executeAction("browser.startApp", { tab: tab.key })}
          >
            <span className={clsx(styles.statusButtonText, styles.statusFull)}>{tx`Start ${name}`}</span>
            <span className={styles.statusShort} aria-hidden="true">
              {tx("Start")}
            </span>
          </Button>
        </>
      );
      break;
    }
    case "signIn":
      content = (
        <Button
          size="small"
          className={styles.statusButton}
          title={tx("This site refuses sign-ins inside apps: go on in your default browser")}
          onClick={() => void executeAction("browser.openInDefaultBrowser", { tab: tab.key })}
        >
          <span className={styles.statusButtonText}>{tx("Sign in outside")}</span>
        </Button>
      );
      break;
  }
  return (
    <div className={styles.status} role="status">
      {content}
    </div>
  );
}
