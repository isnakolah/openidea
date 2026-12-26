/**
 * Service Bus in one environment: each namespace's topics, their subscriptions and its queues, with
 * the messages waiting and the dead letters. A dead letter is a message that failed every delivery:
 * a few are to watch, many are failing. Read live with the view.
 */
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { AzBusNamespace } from "@/platform/ipc";
import { Button } from "@/ui";
import { askLeadAbout } from "../../board/leadAsk";
import { clockOrDay } from "../../shared/format";
import { azure } from "../api";
import { Mark, stateWord, worst, type AzState } from "../parts/Mark";
import { go, type ResourceRoute } from "../store";
import { count, timeOf } from "./numbers";
import { Card, Nothing, PageHead, ReadState, TopRow, useEnvLabel, useRead } from "./ResourceFrame";
import { DEAD_LETTERS_FAILING, deadLetterState } from "./resourceModel";
import styles from "./BusPage.module.css";

interface Entity {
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
        line={[state && stateWord(state), line].filter(Boolean).join(" · ")}
        actions={
          <Button size="small" disabled={!shown} onClick={askLead}>
            Ask the Lead about this
          </Button>
        }
      />
      <ReadState read={read} reading={tx("Reading Service Bus…")}>
        {() =>
          !shown || shown.length === 0 ? (
            <Card title={tx("Topics and subscriptions")}>
              <Nothing>
                {route.name
                  ? tx`${route.name} is not a Service Bus namespace of ${label}.`
                  : tx`No Service Bus in ${label}.`}
              </Nothing>
            </Card>
          ) : (
            <>
              {shown.map((ns) => (
                <Namespace key={ns.id} ns={ns} />
              ))}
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
                  <ul className={styles.dead}>
                    {dead.map((e) => (
                      <li key={e.path} className={styles.deadRow}>
                        <Mark state={e.state} iconOnly />
                        <span className={styles.mono}>{e.path}</span>
                        <span className={styles.num}>{count(e.deadLetter)}</span>
                        {e.transferDeadLetter > 0 && (
                          <span
                            className={styles.muted}
                          >{tx`and ${count(e.transferDeadLetter)} that could not be forwarded`}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </>
          )
        }
      </ReadState>
    </section>
  );
}

function Namespace({ ns }: { ns: AzBusNamespace }) {
  const tx = useTx();
  const topics = ns.topics.length;
  const queues = ns.queues.length;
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
      {topics === 0 && queues === 0 ? (
        <Nothing>{tx("This namespace has no topics and no queues.")}</Nothing>
      ) : (
        <div className={styles.scroll}>
          <div role="table" aria-label={tx`Topics, subscriptions and queues of ${ns.name}`} className={styles.table}>
            {header}
            {ns.topics.map((topic) => (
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
            {queues > 0 && (
              <div role="rowgroup">
                <div role="row" className={clsx(styles.row, styles.topic)}>
                  <span role="cell">
                    <b>{tx("Queues")}</b>
                  </span>
                </div>
                {entitiesOf({ ...ns, topics: [] }).map((e) => (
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
