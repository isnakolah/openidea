/** A request's queries in the Color Scheme's SQL colours: one line each, opened for the whole statement. */
import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import {
  formatSql,
  groupQueries,
  REPEATED,
  sqlSummary,
  type QueryGroup,
  type SqlQuery,
  withValues,
} from "@/platform/serverLog";
import { basename } from "@/platform/project";
import { writeClipboardText } from "@/platform/clipboard";
import { editorService, maybeDatabaseService, type EndpointEntry } from "@/workbench/contributions";
import { Icon, IconButton, SqlText, T, type MenuItem } from "@/ui";
import { queryContext } from "../claude";
import { useApi } from "../project";
import { sourceOfQuery, type QuerySource } from "../results";
import { apiSource } from "../rows";
import { formatMs } from "../../format";
import { Answers, AskClaude, parts, showAskMenu, type Asking } from "./Parts";
import styles from "./Sql.module.css";

const parameters = (sql: string) => [...sql.matchAll(/(^|[^\w@:])([@:][A-Za-z_]\w*|\$\d+)/g)].map((m) => m[2]!);

/** Splits a long column list: the first one, how many follow, and the statement without them. */
export function foldColumns(sql: string): { head: string; more: number; tail: string } | null {
  const m = /^(\s*SELECT\s+(?:DISTINCT\s+|TOP\s*\(?\d+\)?\s+)?)([\s\S]*?)(\s+FROM\b[\s\S]*)$/i.exec(sql);
  if (!m) return null;
  const columns: string[] = [];
  let depth = 0;
  let from = 0;
  const list = m[2]!;
  for (let i = 0; i <= list.length; i++) {
    const c = list[i];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if ((c === "," && depth === 0) || c === undefined) {
      columns.push(list.slice(from, i).trim());
      from = i + 1;
    }
  }
  // Four columns read at a glance.
  if (columns.length <= 4) return null;
  return { head: `${m[1]!}${columns[0]!},\n       `, more: columns.length - 1, tail: m[3]! };
}

async function withSource(sql: string, run: (source: string, sql: string) => unknown) {
  const source = await apiSource(useApi.getState().setup?.database);
  if (source?.id) await run(source.id, sql);
}

const askQuery = (group: QueryGroup, entry: EndpointEntry | null, place: string): Asking => ({
  place,
  about: tx("this query"),
  hint: tx("With the SQL, its time, how often it ran and the line it is from. Values are left out."),
  context: () => queryContext(group, entry),
  actions: [
    {
      label: "Why Is This Slow?",
      to: "here",
      prompt: "Why is this query slow, or does it run more often than it needs to?",
    },
    ...(group.times > 1
      ? [
          {
            label: "Load It in One Query",
            to: "chat" as const,
            prompt: `This query runs ${group.times} times in one request. Change the code so it loads everything in one query.`,
          },
        ]
      : []),
    {
      label: "Add an Index",
      to: "chat",
      prompt: "Check whether this query needs an index, and add it with a migration if it does.",
    },
  ],
});

/** What a query's line offers beside asking about it. */
function queryMenu(group: QueryGroup): MenuItem[] {
  const sql = formatSql(group.query.sql.trim());
  const runs = formatSql(withValues(group.query));
  const database = !!useApi.getState().setup?.database && !!maybeDatabaseService();
  const open = (text: string) => void withSource(text, (id, t) => maybeDatabaseService()?.openConsoleWith(id, t));
  return [
    { id: "copy", label: "Copy Query", icon: "copy", run: () => void writeClipboardText(sql) },
    ...(database
      ? [
          { id: "console", label: "Open in Query Console", icon: "db-console", run: () => open(runs) },
          { id: "plan", label: "Explain Query", icon: "db-plan", run: () => open(`EXPLAIN ${runs}`) },
        ]
      : []),
  ];
}

function QueryCard({ group, entry, place }: { group: QueryGroup; entry: EndpointEntry | null; place: string }) {
  const sql = useMemo(() => formatSql(group.query.sql.trim()), [group]);
  const folded = useMemo(() => foldColumns(sql), [sql]);
  const [all, setAll] = useState(false);
  const [values, setValues] = useState(false);
  const [source, setSource] = useState<QuerySource | null>(null);
  const database = useApi((s) => !!s.setup?.database) && !!maybeDatabaseService();
  useEffect(() => {
    let live = true;
    void sourceOfQuery(group.query, entry).then((s) => live && setSource(s));
    return () => {
      live = false;
    };
  }, [group, entry]);
  const names = [...new Set(parameters(group.query.sql))];
  return (
    <div className={styles.card}>
      <pre className={styles.sql}>
        {folded && !all ? (
          <>
            <SqlText sql={folded.head} />
            <button type="button" className={styles.more} onClick={() => setAll(true)}>
              {tx`${folded.more} more columns`}
            </button>
            <SqlText sql={folded.tail} />
          </>
        ) : (
          <SqlText sql={sql} />
        )}
      </pre>
      {(names.length > 0 || group.query.values) && (
        <div className={styles.foot}>
          <T>Values</T>
          <span className={styles.values}>
            {values && group.query.values ? <SqlText sql={group.query.values} /> : <SqlText sql={names.join(", ")} />}
          </span>
          {group.query.values ? (
            <>
              {!values && <T>hidden</T>}
              <IconButton
                icon="eye"
                size="small"
                title={values ? "Hide Values" : "Show Values"}
                pressed={values}
                onClick={() => setValues(!values)}
              />
            </>
          ) : (
            <T>not in the server's log</T>
          )}
        </div>
      )}
      <div className={styles.foot}>
        {source && (
          <button
            type="button"
            className={styles.link}
            onClick={() =>
              void editorService().openFile(source.path, { selection: { line: source.line, col: 0 }, focus: true })
            }
          >
            {basename(source.path)}:{source.line + 1}
          </button>
        )}
        {source?.loop && group.times > 1 && <T>in a loop</T>}
        <span className={parts.spacer} />
        <IconButton icon="copy" size="small" title="Copy Query" onClick={() => void writeClipboardText(sql)} />
        {database && (
          <>
            <IconButton
              icon="db-console"
              size="small"
              title="Open in Query Console"
              onClick={() =>
                void withSource(formatSql(withValues(group.query)), (id, text) =>
                  maybeDatabaseService()?.openConsoleWith(id, text),
                )
              }
            />
            <IconButton
              icon="db-plan"
              size="small"
              title="Explain Query"
              onClick={() =>
                void withSource(formatSql(withValues(group.query)), (id, text) =>
                  maybeDatabaseService()?.openConsoleWith(id, `EXPLAIN ${text}`),
                )
              }
            />
          </>
        )}
        <AskClaude {...askQuery(group, entry, place)} />
      </div>
    </div>
  );
}

/** "One query could load every user's roles": the one that runs once per row. */
export const repeated = (groups: readonly QueryGroup[]) => groups.filter((g) => g.times >= REPEATED);

export function SqlList({
  queries,
  entry,
  place,
}: {
  queries: readonly SqlQuery[];
  entry: EndpointEntry | null;
  place: string;
}) {
  const groups = useMemo(() => groupQueries(queries), [queries]);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(repeated(groups).map((g) => g.query.sql)));
  const slow = repeated(groups)[0];
  return (
    <div>
      {slow && (
        <div className={styles.advice}>
          <span>{tx`One query could load every ${slow.query.tables[0] ?? tx("row")}.`}</span>
          <AskClaude
            place={place}
            about={tx("this query")}
            context={() => queryContext(slow, entry)}
            actions={[
              {
                label: "Fix the Code",
                to: "chat",
                prompt: `This query runs ${slow.times} times in one request, once per row. Change the code so one query loads them all, and keep the answer the same.`,
              },
            ]}
          >
            Ask Claude to Fix
          </AskClaude>
        </div>
      )}
      {groups.map((g) => {
        const on = open.has(g.query.sql);
        return (
          <div key={g.query.sql}>
            <button
              type="button"
              className={clsx(styles.line, on && styles.open)}
              aria-expanded={on}
              onContextMenu={(e) => {
                // Its answers are shown in the open query.
                setOpen((s) => new Set(s).add(g.query.sql));
                showAskMenu(e, askQuery(g, entry, `${place}:${g.query.sql}`), queryMenu(g));
              }}
              onClick={() =>
                setOpen((s) => {
                  const next = new Set(s);
                  if (!next.delete(g.query.sql)) next.add(g.query.sql);
                  return next;
                })
              }
            >
              <Icon name={on ? "chevron-down" : "chevron-right"} size={16} />
              <span className={styles.text}>
                <SqlText sql={sqlSummary(g.query)} />
              </span>
              {g.times > 1 && <span className={styles.times}>{tx`${g.times} times`}</span>}
              {g.ms !== null && <span className={styles.ms}>{formatMs(g.ms)}</span>}
            </button>
            {on && (
              <>
                <QueryCard group={g} entry={entry} place={`${place}:${g.query.sql}`} />
                <Answers place={`${place}:${g.query.sql}`} />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
