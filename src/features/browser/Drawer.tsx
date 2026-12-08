/**
 * The browser tab's Console and Network drawer. Network rows of the project's own app link to
 * the code that handled them (the run feature's `NetworkRequestLinker`): the endpoint, the
 * handler, the request's trace id and its server log lines.
 */
import { useEffect, useState } from "react";
import clsx from "clsx";
import { create } from "zustand";
import { useTx } from "@/platform/i18n";
import { IconButton, Icon, tooltipAttrs } from "@/ui";
import {
  maybeEditorService,
  useNetworkRequestLinker,
  useWebRunConfigs,
  type NetworkHandlerLink,
  type NetworkRequestLinker,
} from "@/workbench/contributions";
import { configFor, formatClock, formatDuration, hostLabel, shortUrl, type NetworkEntry } from "./model";
import { browserNative } from "./native";
import { updateTab, type BrowserTab } from "./store";
import styles from "./Browser.module.css";

interface Links {
  handlers: Record<string, NetworkHandlerLink | null | undefined>;
  logs: Record<string, string[] | null | undefined>;
}

/** What linkers answered, by request (method and URL) and by trace id. */
const useLinks = create<Links>(() => ({ handlers: {}, logs: {} }));
const asked = new Set<string>();

const requestKey = (e: NetworkEntry) => `${e.method} ${e.url}`;

function askHandler(linker: NetworkRequestLinker, e: NetworkEntry) {
  const key = requestKey(e);
  if (asked.has(key)) return;
  asked.add(key);
  void linker
    .handlerFor({ method: e.method, url: e.url, status: e.status, traceId: e.traceId })
    .then((link) => useLinks.setState((s) => ({ handlers: { ...s.handlers, [key]: link } })))
    .catch(() => useLinks.setState((s) => ({ handlers: { ...s.handlers, [key]: null } })));
}

function askLog(linker: NetworkRequestLinker, traceId: string) {
  const key = `log:${traceId}`;
  if (asked.has(key)) return;
  asked.add(key);
  void linker
    .serverLogFor(traceId)
    .then((lines) => useLinks.setState((s) => ({ logs: { ...s.logs, [traceId]: lines } })))
    .catch(() => useLinks.setState((s) => ({ logs: { ...s.logs, [traceId]: null } })));
}

const fileName = (path: string) => path.slice(path.replace(/\\/g, "/").lastIndexOf("/") + 1);

function openAt(target: { path: string; line: number } | undefined) {
  if (target)
    void maybeEditorService()?.openFile(target.path, { selection: { line: target.line, col: 0 }, focus: true });
}

/** The handler's language, as the design marks it before the handler's name. */
const LANGUAGE_BADGES: Record<string, string> = {
  cs: "C#",
  fs: "F#",
  ts: "TS",
  tsx: "TS",
  js: "JS",
  py: "Py",
  java: "Java",
  kt: "Kt",
  go: "Go",
  rs: "Rs",
  rb: "Rb",
  php: "PHP",
};

function languageBadge(path: string): string | null {
  const dot = path.lastIndexOf(".");
  return dot < 0 ? null : (LANGUAGE_BADGES[path.slice(dot + 1).toLowerCase()] ?? null);
}

function RequestDetails({
  entry,
  link,
  linker,
}: {
  entry: NetworkEntry;
  link: NetworkHandlerLink;
  linker: NetworkRequestLinker;
}) {
  const tx = useTx();
  const [logOpen, setLogOpen] = useState(false);
  const lines = useLinks((s) => (entry.traceId ? s.logs[entry.traceId] : null));
  useEffect(() => {
    if (entry.traceId) askLog(linker, entry.traceId);
  }, [linker, entry.traceId]);
  const endpoint = link.endpoint ? `${fileName(link.endpoint.path)}:${link.endpoint.line + 1}` : null;
  const handler = link.handler ? `${fileName(link.handler.path)}:${link.handler.line + 1}` : null;
  const logLabel = lines ? tx`Server log · ${lines.length} lines` : tx("Server log");
  return (
    <div className={styles.details}>
      <div className={styles.detailLine}>
        {endpoint && (
          <span className={styles.fact}>
            {tx("Endpoint")}{" "}
            <button type="button" className={styles.fileLink} onClick={() => openAt(link.endpoint)}>
              {endpoint}
            </button>
          </span>
        )}
        {handler && (
          <span className={styles.fact}>
            {tx("Handler")}{" "}
            <button type="button" className={styles.fileLink} onClick={() => openAt(link.handler)}>
              {handler}
            </button>
          </span>
        )}
        {entry.traceId && (
          <span className={styles.fact}>
            {tx("Trace")} <code>{entry.traceId.slice(0, 8)}</code>
          </span>
        )}
        <span className={styles.spacer} />
        <button
          type="button"
          className={styles.detailButton}
          disabled={!link.handler}
          onClick={() => openAt(link.handler)}
        >
          {tx("Open handler")}
        </button>
        <button
          type="button"
          className={styles.detailButton}
          aria-disabled={!lines || lines.length === 0}
          aria-expanded={logOpen}
          onClick={() => lines && lines.length > 0 && setLogOpen((v) => !v)}
          {...(lines === null ? tooltipAttrs(tx("The app's log has no trace ids to match requests by")) : {})}
        >
          {logLabel}
        </button>
        {/* Disabled with aria-disabled so its tooltip still shows. */}
        <button type="button" className={styles.detailButton} aria-disabled {...tooltipAttrs(tx("Coming later"))}>
          {tx("Replay in debugger")}
        </button>
      </div>
      {logOpen && lines && lines.length > 0 && (
        <pre className={styles.serverLog} tabIndex={0} aria-label={tx("Server log")}>
          {lines.join("\n")}
        </pre>
      )}
    </div>
  );
}

function NetworkRow({
  entry,
  pageUrl,
  selected,
  onSelect,
  linker,
}: {
  entry: NetworkEntry;
  pageUrl: string;
  selected: boolean;
  onSelect: () => void;
  linker: NetworkRequestLinker | null;
}) {
  const tx = useTx();
  const link = useLinks((s) => s.handlers[requestKey(entry)]);
  useEffect(() => {
    if (linker) askHandler(linker, entry);
  }, [linker, entry]);
  const library = link?.kind === "library";
  const failed = !!entry.error || (entry.status ?? 0) >= 400;
  const badge = link?.handler ? languageBadge(link.handler.path) : null;
  return (
    <div className={clsx(styles.netItem, selected && styles.selected)}>
      <button
        type="button"
        role="row"
        aria-selected={selected}
        className={clsx(styles.netRow, library && styles.library)}
        onClick={onSelect}
      >
        <span role="cell" className={styles.method}>
          {entry.method}
        </span>
        <span role="cell" className={styles.url} title={entry.url}>
          {shortUrl(entry.url, pageUrl)}
        </span>
        <span role="cell" className={clsx(styles.status, failed && styles.failed)}>
          {entry.status ?? (entry.error ? tx("failed") : "…")}
        </span>
        <span role="cell" className={styles.time}>
          {formatDuration(entry.durationMs)}
        </span>
        <span role="cell" className={styles.handler}>
          {badge && <span className={styles.langBadge}>{badge}</span>}
          <span className={styles.handlerName}>{link?.label ?? ""}</span>
          {link?.kind === "handler" && <Icon name="external-link" size={12} className={styles.handlerArrow} />}
        </span>
      </button>
      {selected && link && link.kind === "handler" && linker && (
        <RequestDetails entry={entry} link={link} linker={linker} />
      )}
    </div>
  );
}

export function Drawer({ tab }: { tab: BrowserTab }) {
  const tx = useTx();
  const [panel, setPanel] = useState<"console" | "network" | null>("network");
  const [selected, setSelected] = useState<number | null>(null);
  const linker = useNetworkRequestLinker((s) => s.linker);
  const configs = useWebRunConfigs((s) => s.configs);
  const app = configFor(configs, tab.url)?.name ?? hostLabel(tab.url);
  const clear = () => {
    updateTab(tab.key, panel === "console" ? { console: [] } : { network: [] });
    if (tab.view !== null) void browserNative.clearLog(tab.view).catch(() => {});
  };
  return (
    <div className={clsx(styles.drawer, panel && styles.drawerOpen)}>
      <div className={styles.drawerTabs} role="tablist" aria-label={tx("Console and Network")}>
        {(["console", "network"] as const).map((p) => (
          <button
            key={p}
            type="button"
            role="tab"
            aria-selected={panel === p}
            className={clsx(styles.drawerTab, panel === p && styles.drawerTabOn)}
            onClick={() => setPanel(panel === p ? null : p)}
          >
            {p === "console" ? tx("Console") : tx("Network")}
            <span className={styles.count}>{p === "console" ? tab.console.length : tab.network.length}</span>
          </button>
        ))}
        {panel === "network" && linker && app && (
          <span className={styles.caption}>{tx`Requests to ${app} link to the code that handled them`}</span>
        )}
        <span className={styles.spacer} />
        {panel && <IconButton icon="trash" size="small" title={tx("Clear All")} onClick={clear} />}
        <IconButton
          icon={panel ? "chevron-down" : "chevron-up"}
          size="small"
          title={panel ? tx("Hide Console and Network") : tx("Show Console and Network")}
          onClick={() => setPanel(panel ? null : "network")}
        />
      </div>
      {panel === "console" && (
        <div className={styles.drawerBody} role="log" aria-label={tx("Console")}>
          {tab.console.map((e) => (
            <div key={e.id} className={clsx(styles.consoleRow, styles[e.level])}>
              <span className={styles.clock}>{formatClock(e.timeMs)}</span>
              {e.level === "warn" && <Icon name="warning" size={12} />}
              {e.level === "error" && <Icon name="error" size={12} />}
              <span className={styles.consoleText}>{e.text}</span>
            </div>
          ))}
        </div>
      )}
      {panel === "network" && (
        <div className={styles.drawerBody} role="table" aria-label={tx("Network")}>
          <div role="row" className={clsx(styles.netRow, styles.netHead)}>
            <span role="columnheader">{tx("Method")}</span>
            <span role="columnheader">{tx("URL")}</span>
            <span role="columnheader">{tx("Status")}</span>
            <span role="columnheader">{tx("Time")}</span>
            <span role="columnheader">{tx("Handled by")}</span>
          </div>
          {tab.network.map((e) => (
            <NetworkRow
              key={e.id}
              entry={e}
              pageUrl={tab.url}
              selected={selected === e.id}
              onSelect={() => setSelected(selected === e.id ? null : e.id)}
              linker={linker}
            />
          ))}
        </div>
      )}
    </div>
  );
}
