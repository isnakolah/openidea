/** The Usage view of a task: what used the tokens, the time and the computer, for all or one agent. */
import clsx from "clsx";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { t, useTx } from "@/platform/i18n";
import type { ContextPart, ContextShare, LoadedKind, SessionUse, TaskDetail, TaskUse, TurnUse } from "@/platform/ipc";
import { Button, EmptyState, Icon, IconButton, Menu, tooltipAttrs, type MenuItem } from "@/ui";
import { bytes, clock, duration, money, useNow } from "../shared/format";
import { RoleFace } from "../shared/RoleFace";
import { useFactory } from "../store";
import {
  byAgent,
  byStatus,
  byTool,
  contextSession,
  costOf,
  folded,
  idleServers,
  inScope,
  loadedGroups,
  share,
  short,
  timeSplit,
  tokensOf,
  topTurn,
  turnsOf,
  waitsOf,
  type AgentRow,
  type StatusRow,
  type Tokens,
} from "./usage";
import { UsageTrace } from "./UsageTrace";
import { setUsageView, useUsageView } from "./usageView";
import {
  aloneIn,
  calls,
  listed,
  nameIn,
  notesRead,
  serverName,
  sessionOf,
  statusWord,
  tokenCount,
  toolName,
  turnCount,
  untold,
} from "./usageWords";
import styles from "./UsagePage.module.css";

/** Tools listed one by one; the table has them all. */
const TOOLS = 5;
const count = (n: number) => n.toLocaleString();
const percent = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);
/** Hover details built from data: shown as they are. */
const details = (text: string) => tooltipAttrs(text, undefined, true);

interface BoxProps {
  title: string;
  beside?: ReactNode;
  end?: ReactNode;
  children: ReactNode;
}

function Box({ title, beside, end, children }: BoxProps) {
  const tx = useTx();
  const id = useId();
  return (
    <section className={styles.box} aria-labelledby={id}>
      <header>
        <h2 id={id}>{tx(title)}</h2>
        {beside}
        {end && <span className={styles.end}>{end}</span>}
      </header>
      {children}
    </section>
  );
}

function Tile({ name, value, note }: { name: string; value: string; note?: string | null }) {
  const tx = useTx();
  return (
    <div className={styles.tile}>
      <dt>{tx(name)}</dt>
      <dd>
        <b>{value}</b>
        <span>{note}</span>
      </dd>
    </div>
  );
}

interface NumbersProps {
  label: string;
  head: readonly string[];
  /** The first cell names the row. */
  rows: readonly (readonly string[])[];
}

/** The same numbers as a chart, exact and in columns. */
function Numbers({ label, head, rows }: NumbersProps) {
  const tx = useTx();
  return (
    <div className={styles.scroller}>
      <table className={styles.table} aria-label={tx(label)}>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {tx(h)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, ...cells], i) => (
            // oxlint-disable-next-line react/no-array-index-key -- two rows can have the same name
            <tr key={i}>
              <th scope="row">{name}</th>
              {cells.map((cell, at) => (
                // oxlint-disable-next-line react/no-array-index-key -- a cell is its column
                <td key={at}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const TOKEN_HEAD = ["New tokens", "From cache", "Total"] as const;
const tokenCells = ({ fresh, cached, all, known }: Tokens) => [fresh, cached, all].map((n) => (known ? count(n) : "–"));

function Agents({ rows, member, table }: { rows: readonly AgentRow[]; member: string | null; table: boolean }) {
  const tx = useTx();
  const most = Math.max(...rows.map((r) => r.tokens.all));
  if (table)
    return (
      <Box title="By agent">
        <Numbers
          label="By agent"
          head={["Agent", ...TOKEN_HEAD, "Turns", "Cost"]}
          rows={rows.map((r) => [
            nameIn(rows, r.member),
            ...tokenCells(r.tokens),
            count(r.turns),
            r.costUsd === null ? tx("Unknown") : money(r.costUsd),
          ])}
        />
      </Box>
    );
  return (
    <Box
      title="By agent"
      end={
        <span className={styles.key}>
          <i data-of="new" />
          {tx("new")}
          <i data-of="cached" />
          {tx("from cache")}
        </span>
      }
    >
      <ul className={styles.agents}>
        {rows.map((r) => {
          const name = nameIn(rows, r.member);
          const [fresh, cached, turns] = [count(r.tokens.fresh), count(r.tokens.cached), turnCount(r.turns)];
          return (
            <li
              key={r.member}
              aria-current={r.member === member || undefined}
              {...details(
                r.tokens.known
                  ? tx`${name}: ${fresh} new and ${cached} cached tokens in ${turns}`
                  : untold(name, r.running),
              )}
            >
              <span className={styles.who}>
                <RoleFace role={r.role} size={18} />
                <span className={styles.named}>
                  {name}
                  {r.model && <small>{r.model}</small>}
                </span>
              </span>
              <span className={styles.bar} aria-hidden="true">
                <i data-of="new" style={{ width: share(r.tokens.fresh, most) }} />
                <i data-of="cached" style={{ width: share(r.tokens.cached, most) }} />
              </span>
              <span className={styles.number}>{tokenCount(r.tokens)}</span>
              <span className={styles.cost}>{money(r.costUsd) || "–"}</span>
            </li>
          );
        })}
      </ul>
    </Box>
  );
}

function Statuses({ rows, whole, table }: { rows: readonly StatusRow[]; whole: boolean; table: boolean }) {
  const tx = useTx();
  const most = Math.max(...rows.map((r) => r.tokens.all));
  const all = rows.reduce((n, r) => n + r.tokens.all, 0);
  const again = rows.filter((r) => r.again).reduce((n, r) => n + r.tokens.all, 0);
  const [cost, part] = [short(again), percent(again, all)];
  return (
    <Box title="By status">
      {table ? (
        <Numbers
          label="By status"
          head={["Status", ...TOKEN_HEAD, "Turns"]}
          rows={rows.map((r) => [statusWord(r), ...tokenCells(r.tokens), count(r.turns)])}
        />
      ) : (
        <ul className={styles.statuses}>
          {rows.map((r) => {
            const [name, tokens, turns] = [statusWord(r), count(r.tokens.all), turnCount(r.turns)];
            return (
              <li
                key={name}
                data-again={r.again || undefined}
                {...details(r.tokens.known ? tx`${name}: ${tokens} tokens in ${turns}` : untold(name, r.running))}
              >
                <span className={styles.name}>
                  {r.again && <Icon name="undo" size={12} />}
                  <span>{name}</span>
                </span>
                <span className={styles.bar} aria-hidden="true">
                  <i data-of={r.again ? "again" : "new"} style={{ width: share(r.tokens.all, most) }} />
                </span>
                <span className={styles.number}>{tokenCount(r.tokens)}</span>
              </li>
            );
          })}
        </ul>
      )}
      {again > 0 && (
        <p className={styles.again}>
          <Icon name="undo" size={12} />
          {whole
            ? tx`Being sent back cost ${cost} tokens, ${part}% of the task.`
            : tx`Being sent back cost ${cost} tokens here, ${part}% of all.`}
        </p>
      )}
    </Box>
  );
}

function Tools({ turns, table }: { turns: readonly TurnUse[]; table: boolean }) {
  const tx = useTx();
  const rows = byTool(turns);
  if (rows.length === 0) return null;
  const { shown, rest } = folded(rows, TOOLS);
  const most = Math.max(...rows.map((r) => r.tokens));
  const [others, otherCalls, otherTokens] = [
    rest.length,
    calls(rest.reduce((n, r) => n + r.calls, 0)),
    short(rest.reduce((n, r) => n + r.tokens, 0)),
  ];
  return (
    <Box title="By tool">
      {table ? (
        <Numbers
          label="By tool"
          head={["Tool", "Calls", "Failed", "Tokens, about", "Time"]}
          rows={rows.map((r) => [toolName(r), count(r.calls), count(r.failed), count(r.tokens), duration(r.ms)])}
        />
      ) : (
        <ul className={styles.tools}>
          {shown.map((r) => {
            const [name, times, tokens, took] = [toolName(r), calls(r.calls), count(r.tokens), duration(r.ms)];
            return (
              <li key={name} {...details(tx`${name}: about ${tokens} tokens in ${times}, ${took}`)}>
                <span className={styles.name}>
                  <span>{name}</span>
                </span>
                <span className={styles.calls}>{times}</span>
                <span className={styles.bar} aria-hidden="true">
                  <i data-of="new" style={{ width: share(r.tokens, most) }} />
                </span>
                <span className={styles.number}>{short(r.tokens)}</span>
              </li>
            );
          })}
        </ul>
      )}
      {!table && others > 0 && (
        <p className={styles.note}>{tx`${others} other tools: ${otherCalls}, about ${otherTokens} tokens.`}</p>
      )}
    </Box>
  );
}

function PerTurn({ turns, table }: { turns: readonly TurnUse[]; table: boolean }) {
  const tx = useTx();
  const all = turns.map((t) => tokensOf([t]).all);
  const most = Math.max(...all);
  const top = topTurn(turns);
  if (!top && !table) return null;
  const note = () => {
    if (!top) return null;
    const [turn, tool, times] = [top.index + 1, top.tool, top.calls];
    if (!tool) return tx`Turn ${turn} used the most.`;
    return times === 1
      ? tx`Turn ${turn} used the most: it called ${tool} once.`
      : tx`Turn ${turn} used the most: it called ${tool} ${times} times.`;
  };
  return (
    <Box title="Per turn" beside={<span className={styles.muted}>{turnCount(turns.length)}</span>}>
      {table ? (
        <Numbers
          label="Per turn"
          head={["Turn", "Status", ...TOKEN_HEAD, "Calls", "Cost", "Time"]}
          rows={turns.map((t, i) => [
            count(i + 1),
            statusWord(t),
            ...(t.tokens ? tokenCells(tokensOf([t])) : [tx("Unknown"), tx("Unknown"), tx("Unknown")]),
            count(t.tools.reduce((n, u) => n + u.calls, 0)),
            t.costUsd === null ? tx("Unknown") : money(t.costUsd),
            t.endedMs === null ? tx("Running") : duration(t.endedMs - t.startedMs),
          ])}
        />
      ) : (
        <ol className={styles.turns}>
          {turns.map((t, i) => {
            const [turn, tokens, status] = [i + 1, count(all[i]!), statusWord(t)];
            const text = t.tokens
              ? tx`Turn ${turn}, ${status}: ${tokens} tokens`
              : t.endedMs === null
                ? tx`Turn ${turn}, ${status}: it runs, and its tokens come when it ends`
                : tx`Turn ${turn}, ${status}: its tokens were not reported`;
            return (
              // The hover target is the whole column, however low the bar.
              // oxlint-disable-next-line react/no-array-index-key -- a turn is its place
              <li key={i} {...details(text)}>
                <i
                  role="img"
                  aria-label={text}
                  data-top={i === top?.index || undefined}
                  data-running={t.endedMs === null || undefined}
                  style={{ height: `${Math.max(7, percent(all[i]!, most))}%` }}
                />
              </li>
            );
          })}
        </ol>
      )}
      <p className={styles.note}>{note()}</p>
    </Box>
  );
}

const PARTS: Record<ContextPart, string> = {
  system: "System and tools",
  servers: "MCP servers",
  memory: "Memory and instructions",
  conversation: "Conversation",
};

function Context({ session, whose }: { session: SessionUse; whose: string }) {
  const tx = useTx();
  const context = session.context!;
  const { used, size, parts, compactAt } = context;
  const [full, of] = [short(used), short(size)];
  const partText = (p: ContextShare) => {
    const [part, tokens] = [tx(PARTS[p.part]), count(p.tokens)];
    return tx`${part}: ${tokens} tokens`;
  };
  return (
    <Box
      title="Context"
      beside={
        <>
          <RoleFace role={session.role} size={16} />
          <span className={styles.muted}>{whose}</span>
        </>
      }
      end={
        <>
          <b>{percent(used, size)}%</b>
          <span className={styles.muted}>{tx`${full} of ${of}`}</span>
        </>
      }
    >
      <div className={styles.context} data-compacts={compactAt !== null || undefined}>
        <span className={styles.stack} aria-hidden="true">
          {parts.length > 0 ? (
            parts.map((p) => (
              <i key={p.part} data-of={p.part} style={{ width: share(p.tokens, size) }} {...details(partText(p))} />
            ))
          ) : (
            <i data-of="conversation" style={{ width: share(used, size) }} />
          )}
        </span>
        {compactAt !== null && (
          <span
            className={styles.compacts}
            style={{ left: share(compactAt, size) }}
            {...tooltipAttrs("The conversation is shortened when it gets this long")}
          >
            <span>{tx("auto-compact")}</span>
          </span>
        )}
      </div>
      {parts.length > 0 && (
        <dl className={styles.legend}>
          {parts.map((p) => (
            <div key={p.part}>
              <dt>
                <i data-of={p.part} />
                {tx(PARTS[p.part])}
              </dt>
              <dd>{short(p.tokens)}</dd>
            </div>
          ))}
        </dl>
      )}
    </Box>
  );
}

interface TurnsProps {
  detail: TaskDetail;
  use: TaskUse;
  /** The turns of `member`, or all. */
  turns: readonly TurnUse[];
  member: string | null;
  at: number;
}

function Time({ detail, use, turns, member, at }: TurnsProps) {
  const tx = useTx();
  const split = timeSplit(use, turns, detail.decisions, at);
  const open = duration(split.openMs);
  const rows = [
    { of: "new", name: "Model", ms: split.modelMs },
    { of: "cached", name: "Tools and tests", ms: split.toolsMs },
    { of: "person", name: "Waiting for you", ms: split.personMs },
    // One agent rests while the others work.
    { of: "line", name: member !== null ? "Not its turn" : "Waiting in line", ms: split.lineMs },
  ].filter((r) => r.ms > 0);
  return (
    <Box title="Time" beside={<span className={styles.muted}>{tx`${open} open`}</span>}>
      <span className={styles.stack} data-whole="" aria-hidden="true">
        {rows.map((r) => (
          <i key={r.of} data-of={r.of} style={{ flexGrow: r.ms }} {...details(`${tx(r.name)}: ${duration(r.ms)}`)} />
        ))}
      </span>
      <dl className={styles.legend}>
        {rows.map((r) => (
          <div key={r.of}>
            <dt>
              <i data-of={r.of} />
              {tx(r.name)}
            </dt>
            <dd>{duration(r.ms)}</dd>
          </div>
        ))}
      </dl>
    </Box>
  );
}

const amount = (n: number) => String(Math.round(n * 10) / 10);

function Machine({ detail, use, at }: { detail: TaskDetail; use: TaskUse; at: number }) {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const { machine } = use;
  if (!machine || !factory) return null;
  const { limits, usage } = factory;
  const { workspace, cleanup } = detail;
  const path = workspace.state === "ready" ? workspace.path : null;
  const waits = waitsOf(usage.record, detail.card.id, turnsOf(use.sessions), use.doneMs ?? at);
  const [times, waited] = [waits.times, duration(waits.ms)];
  const freed = cleanup && cleanup.freedBytes > 0 ? bytes(cleanup.freedBytes) : null;
  const rows = [
    { name: "Processor", unit: tx("cores"), now: machine.cores, peak: machine.coresPeak, of: limits.cpuCores },
    { name: "Memory", unit: "GB", now: machine.memoryGb, peak: machine.memoryPeakGb, of: limits.memoryGb },
    { name: "Disk", unit: "GB", now: machine.diskGb, peak: machine.diskPeakGb, of: limits.diskGb },
  ];
  return (
    <Box
      title="Machine"
      beside={
        path ? (
          <code {...details(path)}>{path.split(/[/\\]/).pop()}</code>
        ) : (
          <span className={styles.muted}>{tx("no worktree")}</span>
        )
      }
      end={
        <button
          type="button"
          className={styles.link}
          aria-haspopup="dialog"
          onClick={(e) => {
            // WebKit doesn't focus a clicked button, and the popup gives the focus back to where it was.
            e.currentTarget.focus();
            void executeAction("factory.limits.open", { anchor: e.currentTarget });
          }}
        >
          {tx("Limits")}
        </button>
      }
    >
      <ul className={styles.machine}>
        {rows.map((r) => {
          // Without a limit the bar is measured against the most it took.
          const scale = r.of ?? r.peak;
          const [now, peak, limit] = [amount(r.now), amount(r.peak), r.of === null ? null : amount(r.of)];
          const [name, unit] = [tx(r.name), r.unit];
          return (
            <li
              key={r.name}
              {...details(
                limit === null
                  ? tx`${name}: ${now} ${unit} now, ${peak} ${unit} at most so far, no limit`
                  : tx`${name}: ${now} ${unit} now, ${peak} ${unit} at most so far, limit ${limit} ${unit}`,
              )}
            >
              <span>{name}</span>
              <span className={styles.meter} aria-hidden="true">
                <i style={{ width: share(r.now, scale) }} />
                {r.peak > 0 && <b style={{ left: share(r.peak, scale) }} />}
              </span>
              <span>
                {now} {unit}
                <span>{limit === null ? tx`, peak ${peak}` : tx`, peak ${peak} of ${limit}`}</span>
              </span>
            </li>
          );
        })}
      </ul>
      <p className={styles.note}>
        {path
          ? tx("Counted in the workspace limits.")
          : freed
            ? tx`The worktree is gone, and ${freed} of disk came back.`
            : tx("The task has no worktree now.")}
        {times > 0 &&
          ` ${times === 1 ? tx`Waited ${waited} in line once.` : tx`Waited in line ${times} times, ${waited} in all.`}`}
      </p>
    </Box>
  );
}

const LOADED: Record<LoadedKind, string> = {
  server: "MCP servers",
  skill: "Skills",
  // Not "Memory": that is the computer's, and in other languages another word.
  memory: "Memories",
  plugin: "Plugins",
};

function Loaded({ detail, use, member }: { detail: TaskDetail; use: TaskUse; member: string | null }) {
  const tx = useTx();
  const task = detail.card.id;
  const groups = loadedGroups(inScope(use, member), use.serversOff);
  // Off is off for the whole task, so what no agent called counts, not what this one didn't.
  const idle = idleServers(loadedGroups(use.sessions, use.serversOff));
  const open = detail.card.state !== "done";
  const offNames = listed(use.serversOff);
  const links = useRef<HTMLDivElement>(null);
  const asked = useRef(false);
  // The link that was pressed is gone: the keyboard goes to the one that takes it back.
  useEffect(() => {
    if (asked.current && document.activeElement === document.body) links.current?.querySelector("button")?.focus();
    asked.current = false;
  }, [offNames]);
  const turn = (servers: readonly string[]) => {
    asked.current = true;
    void executeAction("factory.usage.servers", { task, servers });
  };
  if (groups.length === 0 && use.serversOff.length === 0) return null;
  const idleNames = listed(idle.map((s) => s.name));
  const idleTokens = short(idle.reduce((n, s) => n + s.tokens, 0));
  return (
    <Box
      title="Loaded for the agents"
      end={
        <span className={styles.columns} aria-hidden="true">
          <span>{tx("used of loaded")}</span>
          <span>{tx("each turn")}</span>
        </span>
      }
    >
      <ul className={styles.loaded}>
        {groups.map((g) => {
          const [name, used, all, tokens] = [tx(LOADED[g.kind]), g.used, g.items.length, short(g.tokens)];
          const names = g.items.map((l) => (g.kind === "server" ? serverName(l.name) : l.name)).join(", ");
          return (
            <li
              key={g.kind}
              {...details(
                g.tokens > 0
                  ? tx`${name}: ${used} of ${all} used, about ${tokens} tokens in every turn. ${names}`
                  : tx`${name}: ${used} of ${all} used. ${names}`,
              )}
            >
              <span>{name}</span>
              <span className={styles.muted}>{g.kind === "memory" ? notesRead(g.used) : names}</span>
              <span data-idle={(g.kind === "server" && idle.length > 0) || undefined}>{tx`${used} of ${all}`}</span>
              <span>{g.tokens > 0 ? short(g.tokens) : "–"}</span>
            </li>
          );
        })}
      </ul>
      <div ref={links} className={styles.idle}>
        {idle.length > 0 && (
          <>
            <p className={styles.note}>
              {idle.length === 1
                ? tx`${idleNames} was never called here: about ${idleTokens} tokens in every turn.`
                : tx`${idleNames} were never called here: about ${idleTokens} tokens in every turn.`}
            </p>
            {open && (
              <button type="button" className={styles.link} onClick={() => turn(idle.map((server) => server.name))}>
                {idle.length === 1 ? tx("Turn It Off for This Task") : tx("Turn Them Off for This Task")}
              </button>
            )}
          </>
        )}
        {use.serversOff.length > 0 && (
          <>
            <p className={styles.note}>{tx`Off for this task: ${offNames}.`}</p>
            {open && (
              <button type="button" className={styles.link} onClick={() => turn([])}>
                {tx("Turn On Again")}
              </button>
            )}
          </>
        )}
      </div>
    </Box>
  );
}

function Tiles({ detail, use, turns, member, alone, at }: TurnsProps & { alone: string }) {
  const tx = useTx();
  const tokens = tokensOf(turns);
  const split = timeSplit(use, turns, detail.decisions, at);
  const tools = byTool(turns).sort((a, b) => b.calls - a.calls);
  const all = tools.reduce((n, t) => n + t.calls, 0);
  const cost = member === null ? use.costUsd : costOf(turns);
  const partly = member === null ? use.atLeast : turns.some((t) => t.endedMs !== null && t.costUsd === null);
  const again = tokensOf(turns.filter((t) => t.again)).all;
  // By a Tester or the merge, and by the person as a new round.
  const returns = detail.card.returns + Math.max(0, detail.rounds.length - 1);
  const [cached, open, dollars] = [short(tokens.cached), duration(split.openMs), money(cost)];
  const [mostly, times] = [tools[0]?.name, tools[0]?.calls ?? 0];
  const [backTokens, part] = [short(again), percent(again, tokens.all)];
  return (
    <dl className={styles.tiles}>
      <Tile
        name="Tokens"
        value={tokens.all > 0 ? short(tokens.all) : tx("Not reported yet")}
        note={tokens.cached > 0 ? tx`${cached} from cache` : null}
      />
      <Tile
        name="Cost"
        value={cost === null ? tx("Unknown") : partly ? tx`At least ${dollars}` : dollars}
        note={member === null ? tx("as the agents report it") : alone}
      />
      <Tile name={t("factory.usage.working")} value={duration(split.workingMs)} note={tx`of ${open} open`} />
      <Tile name="Tool calls" value={count(all)} note={mostly ? tx`${times} of them ${mostly}` : null} />
      <Tile
        name="Sent back"
        value={returns === 0 ? tx("Not yet") : returns === 1 ? tx("1 time") : tx`${returns} times`}
        note={again > 0 ? tx`${backTokens} tokens, ${part}% of all` : null}
      />
    </dl>
  );
}

function Scope({ task, member, rows }: { task: number; member: string | null; rows: readonly AgentRow[] }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const items: MenuItem[] = [
    { label: "Whole Task", checked: member === null, run: () => setUsageView(task, { member: null }) },
    ...rows.map((r) => ({
      label: nameIn(rows, r.member),
      verbatim: true,
      checked: r.member === member,
      run: () => setUsageView(task, { member: r.member }),
    })),
  ];
  const shown = member === null ? tx("Whole Task") : nameIn(rows, member);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={styles.scope}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={tx`Show usage of: ${shown}`}
        onClick={() => setOpen(!open)}
      >
        {shown}
        <Icon name="chevron-down" size={12} />
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        items={items}
        title="Show usage of"
        aria-label="Show usage of"
      />
    </>
  );
}

export function UsagePage({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const at = useNow();
  const task = detail.card.id;
  const view = useUsageView(task);
  const readMs = useFactory((s) => s.factory?.host.asOfMs ?? null);
  const openTrace = useRef<HTMLButtonElement>(null);
  const wasTrace = useRef(false);
  // Back from the trace the keyboard is where it left.
  useEffect(() => {
    if (wasTrace.current && !view.trace) openTrace.current?.focus();
    wasTrace.current = view.trace;
  }, [view.trace]);

  const use = detail.usage ?? null;
  const rows = use ? byAgent(use) : [];
  if (!use || rows.length === 0)
    return (
      <EmptyState title={detail.card.state === "planned" ? "Nothing used yet" : "What this task used was not recorded"}>
        {detail.card.state === "planned"
          ? tx("Tokens, time and tools show here once an agent works on it.")
          : tx("Tasks from before this was kept show only their cost, in Manage the Factory.")}
      </EmptyState>
    );
  const member = rows.some((r) => r.member === view.member) ? view.member : null;
  const sessions = inScope(use, member);
  const turns = turnsOf(sessions);
  const { table } = view;
  if (view.trace)
    return (
      <UsageTrace
        task={task}
        sessions={sessions}
        nameOf={(m) => nameIn(rows, m)}
        now={use.doneMs ?? at}
        onBack={() => setUsageView(task, { trace: false })}
      />
    );
  const context = contextSession(sessions);
  const time = readMs === null ? null : clock(readMs);
  return (
    <div className={styles.page} data-factory-usage={task}>
      <div className={styles.inner}>
        <div className={styles.toolbar} role="toolbar" aria-label={tx("Usage of the task")}>
          <Scope task={task} member={member} rows={rows} />
          {time && <span className={styles.muted}>{tx`as the agents report it, read at ${time}`}</span>}
          <span className={styles.space} />
          <Button
            ref={openTrace}
            variant="ghost"
            size="small"
            onClick={() => setUsageView(task, { trace: true })}
            {...tooltipAttrs("Every turn and tool call on a timeline")}
          >
            Open Trace
          </Button>
          <IconButton
            icon="list"
            size="small"
            title="Show as Tables"
            pressed={table}
            onClick={() => setUsageView(task, { table: !table })}
          />
          <IconButton icon="copy" size="small" action="factory.usage.copyTrace" actionArg={{ task }} />
        </div>
        <Tiles
          detail={detail}
          use={use}
          turns={turns}
          member={member}
          alone={member === null ? "" : aloneIn(rows, member)}
          at={at}
        />
        <div className={clsx(styles.columnsOf, table && styles.wide)}>
          <div>
            <Agents rows={rows} member={member} table={table} />
            <Statuses rows={byStatus(turns)} whole={member === null} table={table} />
            <Time detail={detail} use={use} turns={turns} member={member} at={at} />
            <Machine detail={detail} use={use} at={at} />
          </div>
          <div>
            {context && <Context session={context} whose={sessionOf(rows, context.member)} />}
            <PerTurn turns={turns} table={table} />
            <Tools turns={turns} table={table} />
            <Loaded detail={detail} use={use} member={member} />
          </div>
        </div>
      </div>
    </div>
  );
}
