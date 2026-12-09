/** The Console tool window: one header tab per browser page, its console messages. */
import { useEffect, useRef } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { EmptyState, Icon, IconButton, showContextMenu, type MenuItem } from "@/ui";
import { formatClock } from "../model";
import { browserNative } from "../native";
import { updateTab, useBrowser } from "../store";
import { PageTabs } from "../network/NetworkView";
import { useNetworkUi, usePage } from "../network/state";
import styles from "./Console.module.css";

const LEVELS = { all: 0, warn: 3, error: 4 } as const;
const ORDER = { debug: 0, log: 1, info: 2, warn: 3, error: 4 } as const;

export function ConsoleTabs() {
  return <PageTabs which="console" />;
}

export function ConsoleHeaderActions() {
  const tx = useTx();
  const page = usePage("console");
  const level = useNetworkUi((s) => s.consoleLevel);
  const menu = (): MenuItem[] => [
    { label: tx("All levels"), checked: level === "all", run: () => useNetworkUi.setState({ consoleLevel: "all" }) },
    {
      label: tx("Warnings and errors"),
      checked: level === "warn",
      run: () => useNetworkUi.setState({ consoleLevel: "warn" }),
    },
    { label: tx("Errors"), checked: level === "error", run: () => useNetworkUi.setState({ consoleLevel: "error" }) },
  ];
  const clear = () => {
    if (!page) return;
    const view = useBrowser.getState().tabs[page]?.view ?? null;
    updateTab(page, { console: [] });
    if (view !== null) void browserNative.clearLog(view, "console").catch(() => {});
  };
  return (
    <>
      <IconButton
        icon="filter"
        size="small"
        title={tx("Filter Messages")}
        pressed={level !== "all"}
        aria-haspopup="menu"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          showContextMenu({ clientX: r.left, clientY: r.bottom }, menu(), { owner: e.currentTarget });
        }}
      />
      <IconButton icon="trash" size="small" title={tx("Clear Console")} disabled={!page} onClick={clear} />
    </>
  );
}

export function ConsoleView() {
  const tx = useTx();
  const key = usePage("console");
  const lines = useBrowser((s) => (key ? s.tabs[key]?.console : undefined));
  const level = useNetworkUi((s) => s.consoleLevel);
  const listRef = useRef<HTMLDivElement>(null);
  const shown = (lines ?? []).filter((e) => ORDER[e.level] >= LEVELS[level]);
  // Stay at the bottom while new messages arrive, unless the user scrolled up.
  useEffect(() => {
    const el = listRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 48) el.scrollTop = el.scrollHeight;
  }, [shown.length]);
  if (!key)
    return (
      <EmptyState title={tx("No browser page open")}>
        {tx("Open a page in the built-in browser to see its console")}
      </EmptyState>
    );
  return (
    <div className={styles.consoleRoot}>
      <div ref={listRef} className={styles.consoleList} role="log" aria-label={tx("Console")} tabIndex={0}>
        {shown.map((e) => (
          <div key={e.id} className={clsx(styles.consoleRow, styles[e.level])}>
            <span className={styles.clock}>{formatClock(e.timeMs)}</span>
            {e.level === "warn" && <Icon name="warning" size={12} />}
            {e.level === "error" && <Icon name="error" size={12} />}
            <span className={styles.consoleText}>{e.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
