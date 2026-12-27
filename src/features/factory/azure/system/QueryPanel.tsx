/**
 * Query the logs: a Kusto query on the environment's Application Insights, over a window the person
 * picks, with the answer as a table shown 100 rows at a time. Queries worth keeping are saved for
 * the project in `.openidea/azure-queries.json`. Only reads.
 */
import { useRef, useState } from "react";
import { create } from "zustand";
import { useTx } from "@/platform/i18n";
import { isMacHost } from "@/platform/keymap";
import type { AzEnvOverview, AzSavedQuery, AzTable } from "@/platform/ipc";
import { Button, Input, Select } from "@/ui";
import { readError } from "../api";
import { band } from "../band/api";
import { ShowMore, usePaged } from "../band/ListTools";
import { ReadingNow, ReadState } from "../pages/ReadState";
import { useAzureRead } from "../pages/useAzureRead";
import { envLabel } from "../store";
import bandStyles from "../band/sections.module.css";
import sections from "../pages/sections.module.css";
import styles from "./system.module.css";

const DEFAULT_QUERY = `requests
| summarize requests = count(), failed = countif(toint(resultCode) >= 500), p95 = percentile(duration, 95)
    by cloud_RoleName
| order by requests desc`;

const WINDOWS = [
  { value: "60", label: "Last hour" },
  { value: "360", label: "Last 6 hours" },
  { value: "1440", label: "Last 24 hours" },
  { value: "10080", label: "Last 7 days" },
] as const;

type WindowValue = (typeof WINDOWS)[number]["value"];

/** The query being written stays while the IDE runs, also when the page changes. */
const useDraft = create<{ query: string; minutes: WindowValue }>(() => ({ query: DEFAULT_QUERY, minutes: "60" }));

const ROW_STEP = 100;
/** The most rows the host returns. */
const MAX_ROWS = 10_000;

interface Ran {
  table: AzTable | null;
  error: string | null;
  busy: boolean;
  at: number | null;
}

export function QueryPanel({ env }: { env: AzEnvOverview }) {
  const tx = useTx();
  const { query, minutes } = useDraft();
  const [ran, setRan] = useState<Ran>({ table: null, error: null, busy: false, at: null });
  const [naming, setNaming] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const stop = useRef<AbortController | null>(null);
  const saved = useAzureRead("band saved queries", band.savedQueries);
  const insights = env.resources.some((r) => r.kind === "appInsights");
  const label = envLabel(env);
  const [shown, more] = usePaged(ROW_STEP, String(ran.at));

  const run = async () => {
    if (!query.trim() || ran.busy) return;
    const controller = new AbortController();
    stop.current = controller;
    setRan((r) => ({ ...r, busy: true, error: null }));
    try {
      const table = await band.run(env.name, query, Number(minutes), controller.signal);
      setRan({ table, error: null, busy: false, at: Date.now() });
    } catch (e) {
      setRan((r) => ({ ...r, error: controller.signal.aborted ? null : readError(e), busy: false }));
    } finally {
      stop.current = null;
    }
  };

  const queries = saved.value ?? [];
  const write = async (next: AzSavedQuery[]) => {
    setSaveError(null);
    try {
      await band.saveQueries(next);
      saved.retry();
      return true;
    } catch (e) {
      setSaveError(readError(e));
      return false;
    }
  };
  const save = async () => {
    const name = (naming ?? "").trim();
    if (!name) return;
    const entry: AzSavedQuery = { name, query: query.trim(), minutes: Number(minutes), env: env.name };
    const rest = queries.filter((q) => q.name.toLowerCase() !== name.toLowerCase());
    if (await write([...rest, entry])) setNaming(null);
  };
  const pick = (name: string) => {
    const q = queries.find((x) => x.name === name);
    if (!q) return;
    const window = WINDOWS.find((w) => Number(w.value) >= q.minutes)?.value ?? "10080";
    useDraft.setState({ query: q.query, minutes: window });
  };
  const current = queries.find((q) => q.query.trim() === query.trim())?.name ?? null;

  return (
    <section className={sections.panel} aria-label={tx("Query the logs")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Query the logs")}</h2>
        <span className={sections.panelSub}>{tx`Application Insights of ${label}`}</span>
      </div>
      {!insights ? (
        <p className={sections.empty}>{tx`${label} has no Application Insights to query.`}</p>
      ) : (
        <>
          <div className={bandStyles.bar}>
            <Select
              aria-label={tx("Saved queries")}
              placeholder={queries.length ? tx("Saved queries") : tx("No saved queries")}
              disabled={!queries.length}
              searchable={queries.length > 10}
              value={current}
              options={queries.map((q) => ({ value: q.name, label: q.name, verbatim: true }))}
              onChange={pick}
            />
            <Select
              aria-label={tx("Window")}
              value={minutes}
              options={WINDOWS}
              onChange={(v) => useDraft.setState({ minutes: v })}
            />
            <span className={bandStyles.grow} />
            {ran.busy ? (
              <Button size="small" onClick={() => stop.current?.abort()}>
                Stop
              </Button>
            ) : (
              <Button
                size="small"
                variant="primary"
                disabled={!query.trim()}
                onClick={() => void run()}
                title={isMacHost() ? "Run (⌘↵)" : "Run (Ctrl+Enter)"}
              >
                Run
              </Button>
            )}
          </div>
          <textarea
            className={styles.editor}
            value={query}
            spellCheck={false}
            aria-label={tx("Kusto query")}
            onChange={(e) => useDraft.setState({ query: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void run();
              }
            }}
          />
          <div className={bandStyles.bar}>
            {naming === null ? (
              <>
                <Button size="small" variant="ghost" disabled={!query.trim()} onClick={() => setNaming(current ?? "")}>
                  Save Query…
                </Button>
                {current && (
                  <Button
                    size="small"
                    variant="ghost"
                    onClick={() => void write(queries.filter((q) => q.name !== current))}
                  >
                    Delete Saved Query
                  </Button>
                )}
              </>
            ) : (
              <>
                <Input
                  className={styles.name}
                  value={naming}
                  autoFocus
                  placeholder={tx("Name")}
                  aria-label={tx("Name of the query")}
                  onChange={(e) => setNaming(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void save();
                    if (e.key === "Escape") setNaming(null);
                  }}
                />
                <Button size="small" disabled={!naming.trim()} onClick={() => void save()}>
                  Save
                </Button>
                <Button size="small" variant="ghost" onClick={() => setNaming(null)}>
                  Cancel
                </Button>
              </>
            )}
            <span className={bandStyles.grow} />
            <span className={bandStyles.moreLeft}>{tx("Saved for the project in .openidea/azure-queries.json")}</span>
          </div>
          {saveError && <p className={sections.stale}>{saveError}</p>}
          {saved.error && <p className={sections.stale}>{tx`Saved queries could not be read: ${saved.error}`}</p>}
          {ran.busy && !ran.table && <ReadingNow text={tx("Running the query…")} />}
          {ran.error && <p className={sections.stale}>{tx`The query failed: ${ran.error}`}</p>}
          {ran.table && (
            <ReadState
              reading={{ value: ran.table, error: null, at: ran.at, busy: ran.busy }}
              retry={() => void run()}
              isEmpty={(t) => t.rows.length === 0}
              empty={tx("The query returned no rows.")}
            >
              {(table) => (
                <>
                  <p className={bandStyles.say}>
                    {table.rows.length >= MAX_ROWS
                      ? tx`${table.rows.length} rows, the most a query returns: narrow it with where or take.`
                      : tx`${table.rows.length} rows`}
                  </p>
                  <div className={styles.results}>
                    <table className={bandStyles.table}>
                      <thead>
                        <tr>
                          {table.columns.map((c) => (
                            <th key={c.name} scope="col" title={c.type}>
                              {c.name}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {table.rows.slice(0, shown).map((row, i) => (
                          // oxlint-disable-next-line react/no-array-index-key -- query rows have no id
                          <tr key={i}>
                            {row.map((cell, j) => (
                              // oxlint-disable-next-line react/no-array-index-key -- cells follow the columns
                              <td key={j} className={bandStyles.mono} title={cell}>
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <ShowMore left={table.rows.length - shown} step={ROW_STEP} onMore={more} />
                </>
              )}
            </ReadState>
          )}
        </>
      )}
    </section>
  );
}
