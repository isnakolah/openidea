/**
 * The Network tool window: one header tab per browser page, its request list (Method, URL,
 * Status, Time, Handled by) and the selected request's details (Overview, Headers, Payload,
 * Response, each service's log, SQL). Rows of your own app link to the code that handled them,
 * hop by hop; remote rows say what they are (Azure AD B2C, telemetry) and where your code
 * configures their host.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { setContext } from "@/platform/context";
import { useTx } from "@/platform/i18n";
import {
  EmptyState,
  Icon,
  IconButton,
  SearchField,
  SplitGroup,
  SplitHandle,
  SplitPanel,
  Tabs,
  showContextMenu,
  SqlText,
  type MenuItem,
  type TabItem,
} from "@/ui";
import {
  maybeEditorService,
  useNetworkRequestLinker,
  type NetworkHandlerLink,
  type NetworkHop,
  type NetworkHopLog,
} from "@/workbench/contributions";
import { logError, sqlCommands } from "@/platform/serverLog";
import { JsonView } from "../json/JsonView";
import { isJsonContentType } from "../json/model";
import { formatDuration, hostLabel, type NetworkEntry } from "../model";
import { browserNative } from "../native";
import { updateTab, useBrowser, type BrowserTab } from "../store";
import { requestMenu } from "./actions";
import { askBody, askConfigs, askHandler, askLogs, bodyKey, forgetBodies, requestKey, useNetworkLinks } from "./links";
import {
  b2cInfo,
  classify,
  decodeTx,
  displayPath,
  filterEntries,
  isFailed,
  slowRemote,
  timeSplit,
  type RequestKind,
} from "./model";
import { pageKeys, selectRequest, useNetworkUi, usePage, type DetailTab } from "./state";
import styles from "./Network.module.css";

const fileName = (path: string) => path.slice(path.replace(/\\/g, "/").lastIndexOf("/") + 1);

function openAt(target: { path: string; line: number } | undefined | null) {
  if (target)
    void maybeEditorService()?.openFile(target.path, { selection: { line: target.line, col: 0 }, focus: true });
}

/** A link in a response: a new browser tab, so the page under test stays where it is. */
const openInNewTab = (url: string) => void executeAction("browser.openUrl", { url, reuse: false });

/** `BffScopeEndpoints.cs:182`, a link that opens the file there. */
function SourceLink({ at, label }: { at: { path: string; line: number } | undefined | null; label?: string }) {
  if (!at) return null;
  return (
    <button type="button" className={styles.link} onClick={() => openAt(at)} title={at.path}>
      {label ?? `${fileName(at.path)}:${at.line + 1}`}
    </button>
  );
}

/** A browser page's name in the header tabs: `localhost:5173 · create scope`. */
export function pageLabel(tab: BrowserTab | undefined): string {
  if (!tab) return "";
  const host = hostLabel(tab.url);
  return [host, tab.title && tab.title !== host ? tab.title : ""].filter(Boolean).join(" · ") || tab.key;
}

/** The header's page tabs, shared by Network and Console. */
export function PageTabs({ which }: { which: "network" | "console" }) {
  const tx = useTx();
  const tabs = useBrowser((s) => s.tabs);
  const active = usePage(which);
  const order = useBrowser((s) => s.order);
  const keys = pageKeys(tabs, order);
  if (!keys.length) return null;
  const items: TabItem[] = keys.map((key) => ({
    id: key,
    label: pageLabel(tabs[key]),
    verbatim: true,
    tooltip: tabs[key]?.url || undefined,
  }));
  return (
    <Tabs
      variant="compact"
      layout="fit"
      aria-label={which === "network" ? tx("Browser pages in Network") : tx("Browser pages in Console")}
      items={items}
      activeId={active}
      onSelect={(id) => useNetworkUi.setState(which === "network" ? { networkPage: id } : { consolePage: id })}
    />
  );
}

export function NetworkTabs() {
  return <PageTabs which="network" />;
}

/** Filter ▾ and Clear, right of the header tabs. */
export function NetworkHeaderActions() {
  const tx = useTx();
  const page = usePage("network");
  const filter = useNetworkUi((s) => s.filter);
  const set = (patch: Partial<typeof filter>) => useNetworkUi.setState((s) => ({ filter: { ...s.filter, ...patch } }));
  const filterMenu = (): MenuItem[] => [
    { label: tx("All requests"), checked: filter.kind === "all", run: () => set({ kind: "all" }) },
    { label: tx("Fetch/XHR"), checked: filter.kind === "fetch", run: () => set({ kind: "fetch" }) },
    { label: tx("Page loads"), checked: filter.kind === "document", run: () => set({ kind: "document" }) },
    { kind: "separator" },
    {
      label: tx("Hide telemetry"),
      checked: filter.hideTelemetry,
      run: () => set({ hideTelemetry: !filter.hideTelemetry }),
    },
  ];
  const clear = () => {
    if (!page) return;
    const view = useBrowser.getState().tabs[page]?.view ?? null;
    updateTab(page, { network: [] });
    selectRequest(page, null);
    if (view !== null) {
      forgetBodies(view);
      void browserNative.clearLog(view, "network").catch(() => {});
    }
  };
  return (
    <>
      <IconButton
        icon="filter"
        size="small"
        title={tx("Filter Requests")}
        pressed={filter.kind !== "all" || filter.hideTelemetry}
        aria-haspopup="menu"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          showContextMenu({ clientX: r.left, clientY: r.bottom }, filterMenu(), { owner: e.currentTarget });
        }}
      />
      <IconButton icon="trash" size="small" title={tx("Clear Requests")} disabled={!page} onClick={clear} />
    </>
  );
}

// ---------------------------------------------------------------------------
// The list

/** What the Handled by column says for a row. */
function HandledBy({
  entry,
  kind,
  link,
}: {
  entry: NetworkEntry;
  kind: RequestKind;
  link: NetworkHandlerLink | null | undefined;
}) {
  const tx = useTx();
  if (kind.kind === "telemetry") return <span className={styles.muted}>{kind.label}</span>;
  if (kind.kind === "b2c") return <span className={styles.badge}>{kind.page ? tx("B2C page") : "B2C"}</span>;
  if (!link) return entry.via === "document" ? <span className={styles.muted}>{tx("Page")}</span> : null;
  if (link.kind === "library") return <span className={styles.muted}>{link.label}</span>;
  const hops = link.hops ?? [];
  if (!hops.length) return <span className={styles.handlerLabel}>{link.label}</span>;
  return (
    <span className={styles.hops}>
      {hops.map((h, i) => (
        <span key={`${h.label}:${h.route.path}:${h.route.line}`} className={styles.hopChip}>
          {i > 0 && <span className={styles.muted}>→</span>}
          <span className={styles.handlerLabel}>{h.label}</span>
        </span>
      ))}
    </span>
  );
}

function Row({
  entry,
  tab,
  selected,
  onSelect,
}: {
  entry: NetworkEntry;
  tab: BrowserTab;
  selected: boolean;
  onSelect: () => void;
}) {
  const tx = useTx();
  const linker = useNetworkRequestLinker((s) => s.linker);
  const link = useNetworkLinks((s) => s.handlers[requestKey(entry)]);
  const kind = classify(entry, tab.url);
  useEffect(() => {
    if (linker && kind.kind === "local") askHandler(linker, entry);
  }, [linker, entry, kind.kind]);
  const failed = isFailed(entry);
  return (
    <div
      role="row"
      aria-selected={selected}
      data-request={entry.id}
      className={clsx(styles.row, selected && styles.selected, kind.kind === "telemetry" && styles.dim)}
      onClick={onSelect}
      onContextMenu={(e) => {
        e.preventDefault();
        onSelect();
        showContextMenu(e, requestMenu(tab.key, entry.id), { owner: e.currentTarget });
      }}
    >
      <span role="gridcell" className={styles.mono}>
        {entry.method}
      </span>
      <span role="gridcell" className={clsx(styles.mono, styles.ellipsis)} title={entry.url}>
        {displayPath(entry.url, tab.url)}
      </span>
      <span role="gridcell" className={clsx(styles.mono, failed && styles.failed)}>
        {entry.status ?? (entry.error ? tx("failed") : "…")}
      </span>
      <span role="gridcell" className={clsx(styles.mono, (entry.durationMs ?? 0) >= 10_000 && styles.slow)}>
        {formatDuration(entry.durationMs)}
      </span>
      <span role="gridcell" className={styles.ellipsis}>
        <HandledBy entry={entry} kind={kind} link={link} />
      </span>
    </div>
  );
}

function RequestList({
  tab,
  entries,
  selected,
}: {
  tab: BrowserTab;
  entries: NetworkEntry[];
  selected: number | null;
}) {
  const tx = useTx();
  const query = useNetworkUi((s) => s.filter.query);
  const listRef = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    const at = entries.findIndex((x) => x.id === selected);
    let next: number | null = null;
    if (e.key === "ArrowDown") next = Math.min(entries.length - 1, at + 1);
    else if (e.key === "ArrowUp") next = Math.max(0, at < 0 ? 0 : at - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = entries.length - 1;
    else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
      if (selected === null) return;
      e.preventDefault();
      const row = listRef.current?.querySelector<HTMLElement>(`[data-request="${selected}"]`);
      const r = row?.getBoundingClientRect();
      showContextMenu({ clientX: r?.left ?? 0, clientY: r?.bottom ?? 0 }, requestMenu(tab.key, selected));
      return;
    }
    if (next === null || next < 0 || !entries[next]) return;
    e.preventDefault();
    selectRequest(tab.key, entries[next]!.id);
    listRef.current
      ?.querySelector<HTMLElement>(`[data-request="${entries[next]!.id}"]`)
      ?.scrollIntoView({ block: "nearest" });
  };
  return (
    <div className={styles.listPane}>
      <SearchField
        variant="bare"
        className={styles.search}
        value={query}
        onChange={(q) => useNetworkUi.setState((s) => ({ filter: { ...s.filter, query: q } }))}
        placeholder={tx("Filter by URL, status or trace")}
        aria-label={tx("Filter requests")}
      />
      <div
        ref={listRef}
        role="grid"
        aria-label={tx("Requests")}
        aria-rowcount={entries.length}
        tabIndex={0}
        className={styles.list}
        onKeyDown={onKeyDown}
      >
        <div role="row" className={clsx(styles.row, styles.head)}>
          <span role="columnheader">{tx("Method")}</span>
          <span role="columnheader">{tx("URL")}</span>
          <span role="columnheader">{tx("Status")}</span>
          <span role="columnheader">{tx("Time")}</span>
          <span role="columnheader">{tx("Handled by")}</span>
        </div>
        {entries.map((e) => (
          <Row
            key={e.id}
            entry={e}
            tab={tab}
            selected={e.id === selected}
            onSelect={() => selectRequest(tab.key, e.id)}
          />
        ))}
        {!entries.length && (
          <div className={styles.emptyList}>
            {tab.network.length ? tx("No requests match the filter") : tx("Requests the page makes show here")}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Details

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <h3 className={styles.sectionTitle}>{title}</h3>
      {children}
    </section>
  );
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className={styles.facts}>
      {rows.map(([k, v]) => (
        <div key={k} className={styles.fact}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Hop({
  hop,
  index,
  failedHere,
  status,
  sharedAuth,
}: {
  hop: NetworkHop;
  index: number;
  failedHere: boolean;
  status: number | null;
  /** Every hop has the same policy: shown once, on the last hop, saying so. */
  sharedAuth: { last: boolean; count: number } | null;
}) {
  const tx = useTx();
  const rows: [string, ReactNode][] = [
    [
      tx("Route"),
      <>
        <SourceLink at={hop.route} /> <span className={styles.mono}>{`${hop.method} ${hop.template}`}</span>
      </>,
    ],
  ];
  if (hop.useCase) rows.push([tx("Use case"), <SourceLink key="u" at={hop.useCase} label={hop.useCase.symbol} />]);
  if (hop.calls) rows.push([tx("Calls API"), <SourceLink key="c" at={hop.calls} label={hop.calls.symbol} />]);
  if (hop.authorization && (!sharedAuth || sharedAuth.last))
    rows.push([
      tx("Authorization"),
      <span key="a">
        <span className={styles.mono}>{hop.authorization}</span>
        {sharedAuth && (
          <span className={styles.muted}>
            {` · ${sharedAuth.count === 2 ? tx("on both hops") : tx("on every hop")}`}
          </span>
        )}
      </span>,
    ]);
  return (
    <div className={styles.hop}>
      <span className={styles.hopNumber} aria-hidden="true">
        {index + 1}
      </span>
      <div className={styles.hopBody}>
        <div className={styles.hopTitle}>
          {hop.project ? `${hop.label} · ${hop.project}` : hop.label}
          {failedHere && (
            <span
              className={styles.failed}
            >{` · ${status === null ? tx("failed here") : tx`failed here, ${status}`}`}</span>
          )}
        </div>
        <Facts rows={rows} />
      </div>
    </div>
  );
}

function LocalOverview({
  entry,
  link,
  logs,
}: {
  entry: NetworkEntry;
  link: NetworkHandlerLink | null | undefined;
  logs: NetworkHopLog[];
}) {
  const tx = useTx();
  const hops = link?.hops ?? [];
  const failed = isFailed(entry);
  // The last hop whose log has an error is where it failed; else the last hop, when the request failed.
  const errors = logs.map((l) => (l.lines ? logError(l.lines) : null));
  const failedAt = failed
    ? Math.max(
        errors.findLastIndex((e) => e !== null),
        hops.length - 1,
      )
    : -1;
  const error = errors.findLast((e) => e !== null) ?? null;
  const errorHop = logs[errors.findLastIndex((e) => e !== null)];
  const chain = hops.map((h) => h.label).join(tx(", then "));
  const auth = hops[0]?.authorization;
  const shared = hops.length > 1 && !!auth && hops.every((h) => h.authorization === auth);
  const split = timeSplit(entry.durationMs, logs.length ? logs : hops.map((h) => ({ label: h.label, lines: null })));
  if (!link) {
    return (
      <Section title={tx("Handled by")}>
        <p className={styles.note}>{tx("No route of this project matches this request")}</p>
      </Section>
    );
  }
  return (
    <>
      <Section title={hops.length > 1 ? tx`Handled by · ${chain}` : tx("Handled by")}>
        {hops.length ? (
          hops.map((h, i) => (
            <Hop
              key={`${h.route.path}:${h.route.line}`}
              hop={h}
              index={i}
              failedHere={i === failedAt}
              status={entry.status}
              sharedAuth={shared ? { last: i === hops.length - 1, count: hops.length } : null}
            />
          ))
        ) : (
          <Facts
            rows={[
              [tx("Handler"), <SourceLink key="h" at={link.handler} label={link.label} />],
              [tx("Route"), <SourceLink key="r" at={link.endpoint} />],
            ]}
          />
        )}
      </Section>
      {error && (
        <Section title={errorHop ? tx`Error · ${errorHop.label} log, same trace` : tx("Error")}>
          <div className={styles.logLine}>{error.message}</div>
          {error.frames.map((f) => (
            <div key={`${f.symbol}:${f.path}:${f.line}`} className={styles.logLine}>
              {`at ${f.symbol} — `}
              <SourceLink at={{ path: f.path, line: f.line - 1 }} />
            </div>
          ))}
        </Section>
      )}
      {split && (
        <Section title={tx("Time")}>
          <div className={styles.timeGrid}>
            <span>{tx("Total")}</span>
            <span className={styles.bar} style={{ width: "100%" }} />
            <span className={styles.mono}>{formatDuration(split.total)}</span>
            {split.parts.map((p) => (
              <TimeRow key={p.label} label={p.label} ms={p.ms} total={split.total} />
            ))}
            {split.sql !== null && <TimeRow label={tx("SQL")} ms={split.sql} total={split.total} />}
          </div>
        </Section>
      )}
    </>
  );
}

function TimeRow({ label, ms, total }: { label: string; ms: number; total: number }) {
  return (
    <>
      <span>{label}</span>
      <span className={styles.barTrack}>
        <span className={styles.bar} style={{ width: `${Math.min(100, (ms / Math.max(total, 1)) * 100)}%` }} />
      </span>
      <span className={styles.mono}>{formatDuration(ms)}</span>
    </>
  );
}

function RemoteOverview({ entry, kind, tab }: { entry: NetworkEntry; kind: RequestKind; tab: BrowserTab }) {
  const tx = useTx();
  const [showTx, setShowTx] = useState(false);
  const host = hostLabel(entry.url).replace(/:\d+$/, "");
  const configs = useNetworkLinks((s) => s.configs[host]);
  useEffect(() => {
    askConfigs(host);
  }, [host]);
  const b2c = kind.kind === "b2c" ? b2cInfo(entry.url) : null;
  const decoded = b2c?.tx ? decodeTx(b2c.tx) : null;
  const slow = slowRemote(entry, tab.network, tab.url);
  const crossOrigin = (() => {
    try {
      return new URL(entry.url).origin !== new URL(tab.url).origin;
    } catch {
      return false;
    }
  })();
  return (
    <>
      <Section title={tx("Handled by · not your code")}>
        {kind.kind === "telemetry" ? (
          <p
            className={styles.note}
          >{tx`${kind.label} telemetry the page sends; Hide telemetry in the filter hides it`}</p>
        ) : b2c ? (
          <>
            <div className={styles.hopTitle}>
              <span className={styles.badge}>Azure AD B2C</span> {b2c.host}
            </div>
            <Facts
              rows={[
                [
                  tx("Tenant"),
                  <span key="t" className={styles.mono}>
                    {b2c.tenant}
                    {b2c.customDomain && (
                      <span className={styles.muted}> {tx("(the path repeats it: B2C custom-domain form)")}</span>
                    )}
                  </span>,
                ],
                [
                  tx("Policy"),
                  <span key="p" className={styles.mono}>
                    {b2c.policy ?? "—"}
                  </span>,
                ],
                [
                  tx("Step"),
                  <span key="s" className={styles.mono}>
                    {b2c.step ?? "—"}
                  </span>,
                ],
                ...(b2c.tx
                  ? ([
                      [
                        "tx",
                        <span key="x" className={styles.mono}>
                          <span className={styles.ellipsis}>
                            {b2c.tx.slice(0, 40)}
                            {b2c.tx.length > 40 ? "…" : ""}
                          </span>{" "}
                          {decoded && (
                            <button
                              type="button"
                              className={styles.link}
                              aria-expanded={showTx}
                              onClick={() => setShowTx((v) => !v)}
                            >
                              {showTx ? tx("hide") : tx("decode")}
                            </button>
                          )}
                        </span>,
                      ],
                    ] as [string, ReactNode][])
                  : []),
              ]}
            />
            {showTx && decoded && <pre className={styles.pre}>{decoded}</pre>}
          </>
        ) : (
          <p className={styles.note}>{tx`A request to ${host}, outside this machine`}</p>
        )}
      </Section>
      <Section title={tx("Configured in your code")}>
        {configs === undefined ? (
          <p className={styles.note}>{tx("Searching the workspace…")}</p>
        ) : configs.length ? (
          <Facts
            rows={configs.map((c) => [
              c.role,
              <SourceLink key={c.path} at={{ path: c.path, line: 0 }} label={c.rel} />,
            ])}
          />
        ) : (
          <p className={styles.note}>{tx`No appsettings, .tfvars or .env file names ${host}`}</p>
        )}
      </Section>
      {slow && <SlowRemoteNote slow={slow} b2c={!!b2c} />}
      {crossOrigin && (
        <Section title={tx("What this request shows")}>
          <p className={styles.note}>
            {tx(
              "Cross-origin calls show only the response headers the server allows; cookies stay hidden. Web Inspector shows the rest.",
            )}
          </p>
        </Section>
      )}
    </>
  );
}

/** Why a slow remote request took long: the time went to the remote host, and did your app get requests meanwhile. */
function SlowRemoteNote({ slow, b2c }: { slow: NonNullable<ReturnType<typeof slowRemote>>; b2c: boolean }) {
  const tx = useTx();
  const time = formatDuration(slow.ms);
  const host = b2c ? "B2C" : slow.host;
  const count = slow.local;
  const others = slow.others;
  const compare = () => useNetworkUi.setState((s) => ({ filter: { ...s.filter, query: slow.host } }));
  return (
    <Section title={tx`Why it took ${time}`}>
      <p className={styles.note}>
        {count === 0
          ? tx`The whole ${time} was spent waiting on ${host}; no request reached your app meanwhile.`
          : count === 1
            ? tx`${time} waiting on ${host}; your app got 1 request meanwhile.`
            : tx`${time} waiting on ${host}; your app got ${count} requests meanwhile.`}
        {others > 0 && (
          <>
            {" "}
            <button type="button" className={styles.link} onClick={compare}>
              {others === 1
                ? tx`Compare with the other ${host} call`
                : tx`Compare with the other ${others} ${host} calls`}
            </button>
          </>
        )}
      </p>
    </Section>
  );
}

function KeyValues({ rows, empty }: { rows: readonly (readonly [string, string])[]; empty: string }) {
  if (!rows.length) return <p className={styles.note}>{empty}</p>;
  return (
    <dl className={styles.facts}>
      {rows.map(([k, v]) => (
        <div key={`${k}:${v}`} className={styles.fact}>
          <dt className={styles.mono}>{k}</dt>
          <dd className={clsx(styles.mono, styles.wrap)}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Body({
  text,
  contentType,
  entry,
  hops,
  truncated,
}: {
  text: string | null | undefined;
  contentType: string | null;
  entry: NetworkEntry;
  hops: NetworkHop[];
  truncated?: boolean;
}) {
  const tx = useTx();
  if (text === undefined) return <p className={styles.note}>{tx("Reading…")}</p>;
  if (text === null || text === "")
    return <p className={styles.note}>{tx("No text body was kept for this request")}</p>;
  const json = isJsonContentType(contentType) || /^\s*[[{]/.test(text);
  return (
    <div className={styles.bodyView}>
      {truncated && <p className={styles.note}>{tx("Only the first 256 KB were kept")}</p>}
      {json ? (
        <JsonView
          text={text}
          url={entry.url}
          status={entry.status}
          contentType={contentType}
          size={entry.size}
          headers={entry.responseHeaders}
          servedBy={hops}
          compact
          onOpenSource={openAt}
          onNavigate={openInNewTab}
        />
      ) : (
        <pre className={styles.pre}>{text}</pre>
      )}
    </div>
  );
}

function LogLines({ log }: { log: NetworkHopLog | undefined }) {
  const tx = useTx();
  if (!log) return <p className={styles.note}>{tx("Reading…")}</p>;
  if (log.lines === null)
    return (
      <p className={styles.note}>
        {tx("This service isn't running here, or its log has no trace ids to match requests by")}
      </p>
    );
  if (!log.lines.length) return <p className={styles.note}>{tx("No log lines with this trace id")}</p>;
  return (
    <pre className={styles.pre} tabIndex={0} aria-label={tx`${log.label} log`}>
      {log.lines.join("\n")}
    </pre>
  );
}

function Details({ tab, entry }: { tab: BrowserTab; entry: NetworkEntry }) {
  const tx = useTx();
  const detail = useNetworkUi((s) => s.detailTab);
  const linker = useNetworkRequestLinker((s) => s.linker);
  const link = useNetworkLinks((s) => s.handlers[requestKey(entry)]);
  const hopLogs = useNetworkLinks((s) => (entry.traceId ? s.hopLogs[entry.traceId] : undefined));
  const serverLog = useNetworkLinks((s) => (entry.traceId ? s.logs[entry.traceId] : undefined));
  const body = useNetworkLinks((s) => (tab.view === null ? null : s.bodies[bodyKey(tab.view, entry.id)]));
  const kind = classify(entry, tab.url);
  const hops = useMemo(() => link?.hops ?? [], [link]);
  useEffect(() => {
    if (tab.view !== null) askBody(tab.view, entry);
  }, [tab.view, entry]);
  useEffect(() => {
    if (linker && entry.traceId && kind.kind === "local") askLogs(linker, entry.traceId, link);
  }, [linker, entry.traceId, entry.status, link, kind.kind]);

  // Each hop's log; without hops, the run console's lines for the trace as one log.
  const logs: NetworkHopLog[] = hopLogs?.length
    ? hopLogs
    : kind.kind === "local" && entry.traceId && serverLog !== undefined
      ? [{ label: tx("Server"), project: null, lines: serverLog }]
      : [];
  const sql = logs.flatMap((l) => sqlCommands(l.lines ?? []));
  const b2c = kind.kind === "b2c" ? b2cInfo(entry.url) : null;
  const decoded = b2c?.tx ? decodeTx(b2c.tx) : null;

  const items: TabItem[] = [
    { id: "overview", label: tx("Overview") },
    { id: "headers", label: tx("Headers") },
    { id: "payload", label: tx("Payload") },
    { id: "response", label: tx("Response") },
    ...logs.map((l, i) => ({
      id: `log:${i}`,
      label: l.lines ? tx`${l.label} log · ${l.lines.length}` : tx`${l.label} log`,
    })),
    ...(kind.kind === "local" ? [{ id: "sql", label: sql.length ? tx`SQL · ${sql.length}` : tx("SQL") }] : []),
    ...(decoded ? [{ id: "decoded", label: tx("Decoded") }] : []),
  ];
  const current: string = items.some((i) => i.id === detail) ? detail : "overview";
  const select = (id: string) => useNetworkUi.setState({ detailTab: id as DetailTab });

  let content: ReactNode;
  if (current === "overview")
    content =
      kind.kind === "local" ? (
        <LocalOverview entry={entry} link={link} logs={logs} />
      ) : (
        <RemoteOverview entry={entry} kind={kind} tab={tab} />
      );
  else if (current === "headers")
    content = (
      <>
        <Section title={tx("Request headers")}>
          <KeyValues rows={entry.requestHeaders} empty={tx("The page set no headers")} />
        </Section>
        <Section title={tx("Response headers")}>
          <KeyValues rows={entry.responseHeaders} empty={tx("No response headers were readable")} />
        </Section>
      </>
    );
  else if (current === "payload")
    content = <Body text={entry.hasPayload ? body?.payload : null} contentType={null} entry={entry} hops={[]} />;
  else if (current === "response")
    content = (
      <Body
        text={entry.hasBody ? (body === undefined ? undefined : (body?.response ?? null)) : null}
        contentType={entry.contentType}
        entry={entry}
        hops={hops}
        truncated={body?.truncated}
      />
    );
  else if (current === "sql")
    content = sql.length ? (
      sql.map((c) => (
        <pre key={`${c.ms}:${c.text}`} className={styles.pre}>
          {c.text.split("\n", 1)[0]}
          {c.text.includes("\n") && "\n"}
          <SqlText sql={c.text.slice(c.text.indexOf("\n") + 1 || c.text.length)} />
        </pre>
      ))
    ) : (
      <p className={styles.note}>{tx("No EF Core commands with this trace id")}</p>
    );
  else if (current === "decoded") content = <pre className={styles.pre}>{decoded}</pre>;
  else content = <LogLines log={logs[Number(current.slice(4))]} />;

  return (
    <div className={styles.details}>
      <div className={styles.detailHead}>
        <span className={styles.mono}>{entry.method}</span>
        <span className={clsx(styles.mono, styles.ellipsis, styles.grow)} title={entry.url}>
          {displayPath(entry.url, tab.url)}
        </span>
        <span className={clsx(styles.mono, isFailed(entry) && styles.failed)}>
          {entry.status ?? entry.error ?? "…"}
        </span>
        <span className={styles.muted}>
          {formatDuration(entry.durationMs)}
          {entry.traceId && (
            <>
              {` · ${tx("trace")} `}
              <button type="button" className={styles.link} onClick={() => select(logs.length ? "log:0" : "overview")}>
                {entry.traceId.slice(0, 8)}
              </button>
            </>
          )}
        </span>
        <IconButton
          icon="more"
          size="small"
          title={tx("More Actions")}
          aria-haspopup="menu"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            showContextMenu({ clientX: r.left, clientY: r.bottom }, requestMenu(tab.key, entry.id), {
              owner: e.currentTarget,
            });
          }}
        />
      </div>
      <Tabs
        variant="compact"
        layout="scroll"
        aria-label={tx("Request details")}
        items={items}
        activeId={current}
        onSelect={select}
      />
      <div className={styles.detailBody} role="tabpanel">
        {content}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

export function NetworkView() {
  const tx = useTx();
  const key = usePage("network");
  const tab = useBrowser((s) => (key ? s.tabs[key] : undefined));
  const filter = useNetworkUi((s) => s.filter);
  const selected = useNetworkUi((s) => (key ? (s.selected[key] ?? null) : null));
  const entries = useMemo(() => (tab ? filterEntries(tab.network, filter, tab.url) : []), [tab, filter]);
  const entry = tab?.network.find((e) => e.id === selected) ?? null;
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) return;
    setContext("browserNetworkFocus", true);
    return () => setContext("browserNetworkFocus", false);
  }, [focused]);

  if (!tab)
    return (
      <EmptyState title={tx("No browser page open")}>
        {tx("Open a page in the built-in browser to see its requests and the code that handled them")}
      </EmptyState>
    );
  return (
    <div
      className={styles.root}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <SplitGroup orientation="horizontal" className={styles.split} storageKey="openidea.browser.network.split">
        <SplitPanel id="network-list" defaultSize="48%" minSize="220px">
          <RequestList tab={tab} entries={entries} selected={selected} />
        </SplitPanel>
        <SplitHandle />
        <SplitPanel id="network-details" minSize="260px">
          {entry ? (
            <Details tab={tab} entry={entry} />
          ) : (
            <EmptyState title={tx("Select a request")}>
              <Icon name="toolwindow-browser-network" size={16} /> {tx("Right-click a request for its actions")}
            </EmptyState>
          )}
        </SplitPanel>
      </SplitGroup>
    </div>
  );
}
