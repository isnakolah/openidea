/**
 * Service Bus in one environment: each namespace's topics, their subscriptions and its queues, with
 * the messages waiting and the dead letters. A dead letter is a message that failed every delivery:
 * a few are to watch, many are failing. Read live with the view. A dead letter's messages are read
 * from the namespace when one is opened; the messages the apps exchanged come from Application
 * Insights, also for namespaces this sign-in cannot read.
 */
import clsx from "clsx";
import { useState } from "react";
import { useTx } from "@/platform/i18n";
import type { AzBusNamespace } from "@/platform/ipc";
import { Button } from "@/ui";
import { askLeadAbout } from "../../board/leadAsk";
import { clockOrDay } from "../../shared/format";
import { azure } from "../api";
import { Mark, azStateWord, worst, type AzState } from "../parts/Mark";
import { FILTER_FROM, FilterBox, filtered, ShowMore, useListFilter, usePaged } from "../band/ListTools";
import { BusTraffic, DeadLetterPanel } from "../resources/bus";
import { go, type ResourceRoute } from "../store";
import { count, timeOf } from "./numbers";
import { Card, Nothing, PageHead, ReadState, TopRow, useEnvLabel, useIsProd, useRead } from "./ResourceFrame";
import { DEAD_LETTERS_FAILING, deadLetterState } from "./resourceModel";
import styles from "./BusPage.module.css";

interface Entity {
  namespace: string;
  /** The subscription's topic; `null` for a queue. */
  topic: string | null;
  /** `topic/subscription` or the queue's name. */
  path: string;
  kind: "subscription" | "queue";
  name: string;
  active: number;
  deadLetter: number;
  transferDeadLetter: number;
  scheduled: number;
  status: string;
  accessedAt: string | null;
  state: AzState;
}

function entitiesOf(ns: AzBusNamespace): Entity[] {
  const subs = ns.topics.flatMap((t) =>
    t.subscriptions.map((s): Entity => ({
      namespace: ns.name,
      topic: t.name,
      path: `${t.name}/${s.name}`,
      kind: "subscription",
      name: s.name,
      active: s.active,
      deadLetter: s.deadLetter,
      transferDeadLetter: s.transferDeadLetter,
      scheduled: s.scheduled,
      status: s.status,
      accessedAt: s.accessedAt,
      state: deadLetterState(s.deadLetter + s.transferDeadLetter, s.status),
    })),
  );
  const queues = ns.queues.map((q): Entity => ({
    namespace: ns.name,
    topic: null,
    path: q.name,
    kind: "queue",
    name: q.name,
    active: q.active,
    deadLetter: q.deadLetter,
    transferDeadLetter: 0,
    scheduled: 0,
    status: q.status,
    accessedAt: null,
    state: deadLetterState(q.deadLetter, q.status),
  }));
  return [...subs, ...queues];
}

/** Azure says year 1 for a subscription nobody read from. */
const usedAt = (text: string | null): number | null => {
  const at = timeOf(text);
  return at !== null && new Date(at).getUTCFullYear() > 2000 ? at : null;
};

export function BusPage({ route }: { route: ResourceRoute }) {
  const tx = useTx();
  const { env } = route;
  const label = useEnvLabel(env);
  const prod = useIsProd(env);
  const read = useRead(() => azure.serviceBus(env), `bus:${env}`, true);
  const all = read.value;
  const shown = all ? (route.name ? all.filter((ns) => ns.name === route.name) : all) : null;
  const entities = (shown ?? []).flatMap(entitiesOf);
  const dead = entities.filter((e) => e.deadLetter + e.transferDeadLetter > 0);
  const deadCount = dead.reduce((n, e) => n + e.deadLetter + e.transferDeadLetter, 0);
  const state = shown && entities.length ? worst(entities.map((e) => e.state)) : null;
  const one = shown?.length === 1 ? shown[0]! : null;
  const line = !shown
    ? undefined
    : deadCount === 0
      ? tx("No dead letters")
      : dead.length === 1
        ? tx`${count(deadCount)} dead letters in ${dead[0]!.path}`
        : tx`${count(deadCount)} dead letters in ${dead.length} subscriptions and queues`;

  const askLead = () =>
    askLeadAbout({
      label: tx`Service Bus in ${label}`,
      text: [
        tx`Service Bus in ${label}: ${line ?? ""}.`,
        ...dead.map(
          (e) =>
            tx`${e.path}: ${count(e.deadLetter + e.transferDeadLetter)} dead letters, ${count(e.active)} active, ${e.status}.`,
        ),
      ].join("\n"),
    });

  return (
    <section className={styles.page} aria-label={tx`Service Bus in ${label}`}>
      <TopRow env={env} here={tx("Service Bus")} onEnv={(next) => go({ page: "bus", env: next })} />
      <PageHead
        state={state}
        title={one ? tx`Service Bus: ${one.name}` : tx("Service Bus")}
        line={[state && azStateWord(state), line].filter(Boolean).join(" · ")}
        actions={
          <Button size="small" disabled={!shown} onClick={askLead}>
            Ask the Lead about this
          </Button>
        }
      />
      {shown === null ? (
        <ReadState read={read} reading={tx("Reading Service Bus…")}>
          {() => null}
        </ReadState>
      ) : shown.length === 0 ? (
        <Card title={tx("Topics and subscriptions")}>
          <Nothing>
            {route.name
              ? tx`${route.name} is not a Service Bus namespace of ${label}.`
              : tx`No Service Bus in ${label} is readable with this sign-in.`}
          </Nothing>
        </Card>
      ) : (
        <>
          {shown.map((ns) => (
            <Namespace key={ns.id} ns={ns} />
          ))}
          <DeadLetters env={env} dead={dead} prod={prod} />
        </>
      )}
      <Card title={tx("Messages the apps exchanged")} sub={tx("the last day, as Application Insights recorded them")}>
        <BusTraffic env={env} readable={all ? all.map((ns) => ns.name) : null} />
      </Card>
    </section>
  );
}

const DEAD_ROWS = 20;

/** The queues and subscriptions with dead letters, the most first; one opens its messages. */
function DeadLetters({ env, dead, prod }: { env: string; dead: Entity[]; prod: boolean }) {
  const tx = useTx();
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useListFilter(`bus-dead:${env}`);
  const sorted = [...dead].sort((a, b) => b.deadLetter + b.transferDeadLetter - (a.deadLetter + a.transferDeadLetter));
  const rows = filtered(sorted, filter, (e) => `${e.namespace} ${e.path}`);
  const [shown, more] = usePaged(DEAD_ROWS, filter);
  return (
    <Card
      title={tx("Dead letters")}
      sub={tx("kept until someone replays or removes them")}
      foot={tx`From ${DEAD_LETTERS_FAILING} dead letters a subscription or queue is failing; from one, to watch.`}
    >
      {dead.length === 0 ? (
        <Nothing>
          <Mark state="healthy" label={tx("No message failed every delivery.")} />
        </Nothing>
      ) : (
        <>
          {dead.length > FILTER_FROM && (
            <div className={styles.tools}>
              <FilterBox value={filter} onChange={setFilter} label={tx("Filter by queue or subscription")} />
            </div>
          )}
          <ul className={styles.dead}>
            {rows.slice(0, shown).map((e) => {
              const key = `${e.namespace}/${e.path}`;
              const expanded = open === key;
              return (
                <li key={key}>
                  <div className={styles.deadRow}>
                    <Mark state={e.state} iconOnly />
                    <span className={styles.mono}>{e.path}</span>
                    <span className={styles.num}>{count(e.deadLetter)}</span>
                    <span className={styles.muted}>
                      {e.transferDeadLetter > 0 && tx`and ${count(e.transferDeadLetter)} that could not be forwarded`}
                    </span>
                    <Button
                      size="small"
                      variant="ghost"
                      aria-expanded={expanded}
                      onClick={() => setOpen(expanded ? null : key)}
                    >
                      {expanded ? "Hide Messages" : "Show Messages"}
                    </Button>
                  </div>
                  {expanded && (
                    <DeadLetterPanel
                      env={env}
                      entity={{ namespace: e.namespace, topic: e.topic, name: e.name }}
                      total={e.deadLetter}
                      prod={prod}
                    />
                  )}
                </li>
              );
            })}
          </ul>
          {rows.length === 0 && <Nothing>{tx("Nothing matches the filter.")}</Nothing>}
          <ShowMore left={rows.length - shown} step={DEAD_ROWS} onMore={more} />
        </>
      )}
    </Card>
  );
}

const TOPICS = 25;

function Namespace({ ns }: { ns: AzBusNamespace }) {
  const tx = useTx();
  const topics = ns.topics.length;
  const queues = ns.queues.length;
  const size = ns.queues.length + ns.topics.reduce((n, t) => n + 1 + t.subscriptions.length, 0);
  const [filter, setFilter] = useListFilter(`bus-entities:${ns.id}`);
  const words = filter.trim().toLowerCase();
  const topicRows = words
    ? ns.topics
        .map((t) =>
          t.name.toLowerCase().includes(words)
            ? t
            : { ...t, subscriptions: t.subscriptions.filter((s) => s.name.toLowerCase().includes(words)) },
        )
        .filter((t) => t.subscriptions.length > 0 || t.name.toLowerCase().includes(words))
    : ns.topics;
  const queueRows = words ? ns.queues.filter((q) => q.name.toLowerCase().includes(words)) : ns.queues;
  const [shown, more] = usePaged(TOPICS, filter);
  const sub = [
    topics === 1 ? tx("One topic") : tx`${topics} topics`,
    queues === 1 ? tx("One queue") : tx`${queues} queues`,
  ].join(" · ");
  const header = (
    <div role="row" className={clsx(styles.row, styles.headRow)}>
      <span role="columnheader">{tx("Name")}</span>
      <span role="columnheader">{tx("Active")}</span>
      <span role="columnheader">{tx("Dead letters")}</span>
      <span role="columnheader">{tx("Scheduled")}</span>
      <span role="columnheader">{tx("Last read")}</span>
      <span role="columnheader">{tx("State")}</span>
    </div>
  );
  return (
    <Card title={tx("Topics and subscriptions")} sub={<span className={styles.mono}>{`${ns.name} · ${sub}`}</span>}>
      {size > FILTER_FROM && (
        <div className={styles.tools}>
          <FilterBox value={filter} onChange={setFilter} label={tx("Filter by topic, subscription or queue")} />
        </div>
      )}
      {topics === 0 && queues === 0 ? (
        <Nothing>{tx("This namespace has no topics and no queues.")}</Nothing>
      ) : topicRows.length === 0 && queueRows.length === 0 ? (
        <Nothing>{tx("Nothing matches the filter.")}</Nothing>
      ) : (
        <div className={styles.scroll}>
          <div role="table" aria-label={tx`Topics, subscriptions and queues of ${ns.name}`} className={styles.table}>
            {header}
            {topicRows.slice(0, shown).map((topic) => (
              <div role="rowgroup" key={topic.name}>
                <div role="row" className={clsx(styles.row, styles.topic)}>
                  <span role="cell">
                    <b>{topic.name}</b> <span className={styles.muted}>{tx("topic")}</span>
                  </span>
                </div>
                {topic.subscriptions.length === 0 ? (
                  <div role="row" className={clsx(styles.row, styles.sub)}>
                    <span role="cell" className={styles.muted}>
                      {tx("No subscriptions")}
                    </span>
                  </div>
                ) : (
                  entitiesOf({ ...ns, topics: [topic], queues: [] }).map((e) => <EntityRow key={e.path} entity={e} />)
                )}
              </div>
            ))}
            <ShowMore left={topicRows.length - shown} step={TOPICS} onMore={more} />
            {queueRows.length > 0 && (
              <div role="rowgroup">
                <div role="row" className={clsx(styles.row, styles.topic)}>
                  <span role="cell">
                    <b>{tx("Queues")}</b>
                  </span>
                </div>
                {entitiesOf({ ...ns, topics: [], queues: queueRows }).map((e) => (
                  <EntityRow key={e.path} entity={e} />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

function EntityRow({ entity: e }: { entity: Entity }) {
  const tx = useTx();
  const used = usedAt(e.accessedAt);
  const dead = e.deadLetter + e.transferDeadLetter;
  return (
    <div role="row" className={clsx(styles.row, styles.sub)}>
      <span role="cell" className={styles.mono}>
        {e.name}
      </span>
      <span role="cell" className={styles.num}>
        {count(e.active)}
      </span>
      <span role="cell" className={clsx(styles.num, dead > 0 && styles.deadNum)}>
        {count(dead)}
      </span>
      <span role="cell" className={styles.num}>
        {e.kind === "queue" ? "" : count(e.scheduled)}
      </span>
      <span role="cell" className={styles.muted}>
        {e.kind === "queue" ? "" : used !== null ? clockOrDay(used) : tx("never")}
      </span>
      <span role="cell" className={styles.state}>
        <Mark state={e.state} size={12} look="quiet" />
        {e.status && e.status.toLowerCase() !== "active" && <span className={styles.muted}>{e.status}</span>}
      </span>
    </div>
  );
}
