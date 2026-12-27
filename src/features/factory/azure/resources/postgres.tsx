/**
 * A PostgreSQL server's slow queries from Query Store, and the errors it logged, as its diagnostic
 * setting sends them to Log Analytics. Read when the page opens and on Read Again (the host keeps
 * them 10 minutes). When nothing reaches a workspace, says so and offers the `az` command that
 * turns it on. Query text and log lines stay on this page: they are not sent to the Lead.
 */
import clsx from "clsx";
import { useRef, useState, type CSSProperties } from "react";
import { useTx } from "@/platform/i18n";
import type { AzPgInsights, AzPostgresServer, AzSlowQuery } from "@/platform/ipc";
import { Button, Select, tooltipAttrs } from "@/ui";
import { clockOrDay } from "../../shared/format";
import { ShowMore, usePaged } from "../band/ListTools";
import { askFirst } from "../parts/Confirm";
import { count, latency, timeOf } from "../pages/numbers";
import { Card, Facts, Nothing, Pill, ReadState, type Read } from "../pages/ResourceFrame";
import { armParts } from "../pages/resourceModel";
import { useAzureRead } from "../pages/useAzureRead";
import { resources } from "./api";
import { compact } from "./images";
import { pgQueryStoreOn, pgQueryTextOn, pgSendToWorkspace, type PgServerTarget } from "./plans";
import styles from "./resources.module.css";

const QUERY_ROWS = 10;
const LOG_ROWS = 15;
const QUERY_COLUMNS = {
  "--columns": "minmax(0, 2.4fr) minmax(0, 0.8fr) 64px 72px 72px minmax(60px, 0.8fr)",
} as CSSProperties;
const LOG_COLUMNS = { "--columns": "88px 64px minmax(0, 1fr)" } as CSSProperties;

const at = (text: string | null) => {
  const ms = timeOf(text);
  return ms === null ? "" : clockOrDay(ms);
};

const lastSegment = (id: string) => id.split("/").filter(Boolean).at(-1) ?? id;

export function PgInsights({ env, server, prod }: { env: string; server: AzPostgresServer; prod: boolean }) {
  const tx = useTx();
  // Read Again asks the host to read Log Analytics again rather than give what it kept.
  const fresh = useRef(false);
  const page = useAzureRead(`pg-insights:${env}:${server.name}`, () => {
    const refresh = fresh.current;
    fresh.current = false;
    return resources.postgresInsights(env, server.name, refresh);
  });
  const read: Read<AzPgInsights> = {
    value: page.value,
    error: page.error,
    busy: page.busy,
    reload: () => {
      fresh.current = true;
      page.retry();
    },
  };
  const parts = armParts(server.id);
  const target: PgServerTarget = {
    name: server.name,
    resourceGroup: parts.resourceGroup ?? "",
    subscription: parts.subscription,
  };
  const hours = page.value?.hours ?? 24;
  return (
    <Card
      title={tx("Slow queries")}
      sub={tx`the last ${hours} hours, from Query Store in Log Analytics`}
      actions={
        <Button size="small" variant="ghost" icon="refresh" disabled={page.busy} onClick={read.reload}>
          Read Again
        </Button>
      }
    >
      <ReadState read={read} reading={tx("Reading Query Store…")}>
        {(insights) => <Insights insights={insights} server={server} target={target} prod={prod} />}
      </ReadState>
    </Card>
  );
}

function Insights({
  insights,
  server,
  target,
  prod,
}: {
  insights: AzPgInsights;
  server: AzPostgresServer;
  target: PgServerTarget;
  prod: boolean;
}) {
  const tx = useTx();
  const { setup } = insights;
  if (setup.kind === "notSent") return <NotSent server={server} workspaces={setup.workspaces} prod={prod} />;
  const workspace = lastSegment(setup.workspace);
  const off = insights.captureMode?.toLowerCase() === "none";
  const noText = insights.slow.length > 0 && insights.slow.every((q) => !q.text);
  return (
    <>
      <p className={styles.note}>{tx`The diagnostic setting ${setup.setting} sends to the workspace ${workspace}.`}</p>
      {!setup.queryStore && (
        <div className={styles.warnNote}>
          <p className={styles.dialogText}>
            {tx`The setting ${setup.setting} does not send Query Store, so no query can be listed.`}
          </p>
          <Button
            size="small"
            onClick={() =>
              void askFirst(pgSendToWorkspace(server.id, server.name, setup.workspace, workspace), { prod })
            }
          >
            Send Query Store…
          </Button>
        </div>
      )}
      {off && (
        <div className={styles.warnNote}>
          <p className={styles.dialogText}>
            {tx("Query Store captures nothing on this server: its capture mode is none.")}
          </p>
          <Button size="small" onClick={() => void askFirst(pgQueryStoreOn(target, "none"), { prod })}>
            Turn On Query Store…
          </Button>
        </div>
      )}
      {setup.queryStore && !off && <SlowList queries={insights.slow} hours={insights.hours} />}
      {noText && (
        <div className={styles.more}>
          <span>{tx("The server does not send the text of its queries; only their ids show.")}</span>
          <Button size="small" variant="ghost" onClick={() => void askFirst(pgQueryTextOn(target), { prod })}>
            Send Query Text…
          </Button>
        </div>
      )}
      <ServerLog insights={insights} />
      {insights.problems.length > 0 && (
        <ul className={clsx(styles.plain, styles.note)}>
          {insights.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Nothing reaches a workspace: which one to send to, and the command that does it. */
function NotSent({
  server,
  workspaces,
  prod,
}: {
  server: AzPostgresServer;
  workspaces: readonly { id: string; name: string }[];
  prod: boolean;
}) {
  const tx = useTx();
  const [picked, setPicked] = useState<string | null>(workspaces[0]?.id ?? null);
  const workspace = workspaces.find((w) => w.id === picked);
  return (
    <div className={styles.detail}>
      <p className={styles.dialogText}>
        {tx(
          "This server does not send Query Store or its logs to a Log Analytics workspace, so slow queries cannot be read here. A diagnostic setting turns it on; Log Analytics charges for what it keeps.",
        )}
      </p>
      {workspaces.length === 0 ? (
        <p className={styles.dialogText}>
          {tx("No Log Analytics workspace of the environment is readable with this sign-in.")}
        </p>
      ) : (
        <div className={styles.actions}>
          {workspaces.length > 1 && (
            <Select
              className={styles.select}
              aria-label={tx("Workspace")}
              value={picked}
              onChange={setPicked}
              options={workspaces.map((w) => ({ value: w.id, label: w.name, verbatim: true }))}
            />
          )}
          <Button
            size="small"
            disabled={!workspace}
            onClick={() => {
              if (workspace)
                void askFirst(pgSendToWorkspace(server.id, server.name, workspace.id, workspace.name), { prod });
            }}
          >
            {workspaces.length === 1 ? tx`Send to ${workspaces[0]!.name}…` : "Send to Workspace…"}
          </Button>
        </div>
      )}
    </div>
  );
}

function SlowList({ queries, hours }: { queries: readonly AzSlowQuery[]; hours: number }) {
  const tx = useTx();
  const [picked, setPicked] = useState<string | null>(null);
  const [shown, more] = usePaged(QUERY_ROWS, String(queries.length));
  if (!queries.length) return <Nothing>{tx`Query Store recorded no query in the last ${hours} hours.`}</Nothing>;
  const top = Math.max(...queries.map((q) => q.totalMs ?? 0), 1);
  return (
    <div role="table" aria-label={tx("Slow queries")}>
      <div role="row" className={styles.headRow} style={QUERY_COLUMNS}>
        <span role="columnheader">{tx("Query")}</span>
        <span role="columnheader">{tx("Database")}</span>
        <span role="columnheader" className={styles.num}>
          {tx("Calls")}
        </span>
        <span role="columnheader" className={styles.num}>
          {tx("Mean")}
        </span>
        <span role="columnheader" className={styles.num}>
          {tx("Max")}
        </span>
        <span role="columnheader">{tx("Total time")}</span>
      </div>
      {queries.slice(0, shown).map((q) => (
        <div role="rowgroup" key={`${q.database}/${q.queryId}`}>
          <button
            type="button"
            role="row"
            className={styles.rowPick}
            style={QUERY_COLUMNS}
            aria-pressed={picked === q.queryId}
            onClick={() => setPicked(picked === q.queryId ? null : q.queryId)}
          >
            <span role="cell" className={styles.mono} {...tooltipAttrs(q.text ?? undefined, undefined, true)}>
              {q.text ?? tx`query ${q.queryId}`}
            </span>
            <span role="cell" className={styles.mono}>
              {q.database}
            </span>
            <span role="cell" className={styles.num}>
              {compact(q.calls)}
            </span>
            <span role="cell" className={styles.num}>
              {latency(q.meanMs ?? 0)}
            </span>
            <span role="cell" className={styles.num}>
              {latency(q.maxMs ?? 0)}
            </span>
            <span role="cell" className={styles.cell} aria-label={latency(q.totalMs ?? 0)}>
              <span className={clsx(styles.bar, styles.grow)} aria-hidden="true">
                <i style={{ width: `${Math.max(2, ((q.totalMs ?? 0) / top) * 100)}%` }} />
              </span>
            </span>
          </button>
          {picked === q.queryId && (
            <div className={styles.detail}>
              {q.text && <pre className={styles.code}>{q.text}</pre>}
              <Facts
                rows={[
                  [tx("Query id"), <span className={styles.mono}>{q.queryId}</span>],
                  [tx("Kind"), q.kind],
                  [tx("Total time"), latency(q.totalMs ?? 0)],
                  [tx("Rows"), count(q.rows)],
                  [tx("Last run"), at(q.lastAt)],
                ]}
              />
            </div>
          )}
        </div>
      ))}
      <ShowMore left={queries.length - shown} step={QUERY_ROWS} onMore={more} />
    </div>
  );
}

const isBad = (level: string) => /^(error|fatal|panic)$/i.test(level);

function ServerLog({ insights }: { insights: AzPgInsights }) {
  const tx = useTx();
  const [shown, more] = usePaged(LOG_ROWS, insights.readAt);
  if (insights.setup.kind !== "sent") return null;
  if (!insights.setup.serverLogs)
    return <p className={styles.note}>{tx("The diagnostic setting does not send the server logs.")}</p>;
  const { logs } = insights;
  return (
    <>
      <div className={styles.more}>
        <span className={styles.strong}>{tx("Errors and slow statements the server logged")}</span>
        <Pill tone="quiet">{compact(logs.length)}</Pill>
      </div>
      {logs.length === 0 ? (
        <Nothing>{tx("The server logged no errors in this window.")}</Nothing>
      ) : (
        <div role="table" aria-label={tx("Server log")}>
          {logs.slice(0, shown).map((line, i) => (
            <div
              role="row"
              // oxlint-disable-next-line react/no-array-index-key -- log lines can repeat; the list is read whole
              key={i}
              className={styles.row}
              style={LOG_COLUMNS}
            >
              <span role="cell" className={styles.mono}>
                {at(line.at)}
              </span>
              <span role="cell" className={clsx(styles.mono, isBad(line.level) && styles.bad)}>
                {line.level}
              </span>
              <span role="cell" className={styles.mono} {...tooltipAttrs(line.message, undefined, true)}>
                {line.message}
              </span>
            </div>
          ))}
          <ShowMore left={logs.length - shown} step={LOG_ROWS} onMore={more} />
        </div>
      )}
    </>
  );
}
