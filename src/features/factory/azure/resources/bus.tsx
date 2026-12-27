/**
 * The Service Bus page's deeper parts: the dead letters of one queue or subscription, read from the
 * namespace itself (bodies only on request: they may hold personal data, and never go to the Lead),
 * replaying one after a confirmation that says exactly what happens, and the messages the apps
 * exchanged as Application Insights recorded them, for namespaces this sign-in cannot read.
 */
import clsx from "clsx";
import { useState, type CSSProperties } from "react";
import { useTx } from "@/platform/i18n";
import type { AzBusEntity, AzBusFlow, AzDeadLetter } from "@/platform/ipc";
import { Button, Dialog, Icon, tooltipAttrs } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { bytes, clockOrDay } from "../../shared/format";
import { readError } from "../api";
import { FILTER_FROM, FilterBox, filtered, ShowMore, useListFilter, usePaged } from "../band/ListTools";
import { InLink } from "../parts/InLink";
import { Mark } from "../parts/Mark";
import { latency, timeOf } from "../pages/numbers";
import { Facts, Nothing, ReadState, useRead, type Read } from "../pages/ResourceFrame";
import { useAzureRead } from "../pages/useAzureRead";
import { resources } from "./api";
import { flowText, groupFlows, unreadableNamespaces, type FlowGroup } from "./busModel";
import { compact } from "./images";
import styles from "./resources.module.css";

/** How many dead letters one look reads; the namespace keeps the rest. */
const PEEK = 50;
const ROWS = 20;
/** The window of the traffic card: a day. */
const TRAFFIC_MINUTES = 1440;
const DEAD_COLUMNS = { "--columns": "90px 96px minmax(0, 2fr) minmax(0, 1fr) 72px 72px" } as CSSProperties;

const FLOW_COLUMNS = {
  "--columns": "minmax(0, 1.4fr) minmax(0, 1fr) 72px 64px 80px 72px auto",
} as CSSProperties;

export const entityPath = (e: AzBusEntity): string => (e.topic ? `${e.topic}/${e.name}` : e.name);

const at = (text: string | null) => {
  const ms = timeOf(text);
  return ms === null ? "" : clockOrDay(ms);
};

/** The first dead letters of `entity`, without bodies until asked; each can be replayed. */
export function DeadLetterPanel({
  env,
  entity,
  total,
  prod,
}: {
  env: string;
  entity: AzBusEntity;
  total: number;
  prod: boolean;
}) {
  const tx = useTx();
  const [bodies, setBodies] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const [replaying, setReplaying] = useState<AzDeadLetter | null>(null);
  const path = entityPath(entity);
  const read = useRead(
    () => resources.deadLetters(entity, PEEK, bodies),
    `dead:${env}:${entity.namespace}:${path}:${bodies}`,
  );
  const [shown, more] = usePaged(ROWS, `${path}:${read.value?.readAt ?? ""}`);
  return (
    <div className={styles.detail}>
      <div className={styles.detailHead}>
        <span className={styles.strong}>{path}</span>
        {read.value && (
          <span className={styles.muted}>
            {read.value.more || read.value.messages.length < total
              ? tx`the first ${read.value.messages.length} of ${compact(total)}, oldest first`
              : tx("oldest first")}
          </span>
        )}
        <span className={styles.grow} />
        <Button size="small" variant="ghost" aria-pressed={bodies} onClick={() => setBodies(!bodies)}>
          {bodies ? "Hide Bodies" : "Show Bodies"}
        </Button>
        <Button size="small" variant="ghost" icon="refresh" disabled={read.busy} onClick={read.reload}>
          Read Again
        </Button>
      </div>
      <ReadState read={read} reading={tx("Reading the dead letters…")}>
        {({ messages }) =>
          messages.length === 0 ? (
            <Nothing>{tx("No dead letters now: someone replayed or removed them.")}</Nothing>
          ) : (
            <div role="table" aria-label={tx`Dead letters of ${path}`}>
              <div role="row" className={styles.headRow} style={DEAD_COLUMNS}>
                <span role="columnheader">{tx("Sequence")}</span>
                <span role="columnheader">{tx("Arrived")}</span>
                <span role="columnheader">{tx("Reason")}</span>
                <span role="columnheader">{tx("Label")}</span>
                <span role="columnheader" className={styles.num}>
                  {tx("Deliveries")}
                </span>
                <span role="columnheader" className={styles.num}>
                  {tx("Size")}
                </span>
              </div>
              {messages.slice(0, shown).map((m) => (
                <div role="rowgroup" key={m.sequenceNumber}>
                  <button
                    type="button"
                    role="row"
                    className={styles.rowPick}
                    style={DEAD_COLUMNS}
                    aria-pressed={picked === m.sequenceNumber}
                    onClick={() => setPicked(picked === m.sequenceNumber ? null : m.sequenceNumber)}
                  >
                    <span role="cell" className={styles.mono}>
                      {m.sequenceNumber}
                    </span>
                    <span role="cell" className={styles.mono}>
                      {at(m.enqueuedAt)}
                    </span>
                    <span
                      role="cell"
                      className={styles.mono}
                      {...tooltipAttrs(m.description ?? undefined, undefined, true)}
                    >
                      {m.reason ?? ""}
                    </span>
                    <span role="cell" className={styles.mono}>
                      {m.label ?? ""}
                    </span>
                    <span role="cell" className={styles.num}>
                      {m.deliveryCount}
                    </span>
                    <span role="cell" className={styles.num}>
                      {bytes(m.size)}
                    </span>
                  </button>
                  {picked === m.sequenceNumber && (
                    <DeadLetterDetail message={m} bodies={bodies} onReplay={() => setReplaying(m)} />
                  )}
                </div>
              ))}
              <ShowMore left={messages.length - shown} step={ROWS} onMore={more} />
            </div>
          )
        }
      </ReadState>
      <p className={styles.dialogText}>
        {tx(
          "Bodies and property values may hold personal data: they are read only when you ask and never sent to the Lead.",
        )}
      </p>
      {replaying && (
        <ReplayDialog
          entity={entity}
          message={replaying}
          prod={prod}
          onClose={() => setReplaying(null)}
          onDone={() => {
            setPicked(null);
            read.reload();
          }}
        />
      )}
    </div>
  );
}

function DeadLetterDetail({
  message: m,
  bodies,
  onReplay,
}: {
  message: AzDeadLetter;
  bodies: boolean;
  onReplay: () => void;
}) {
  const tx = useTx();
  const rows: [string, string][] = [
    [tx("Message id"), m.messageId],
    [tx("Correlation id"), m.correlationId ?? ""],
    [tx("Content type"), m.contentType ?? ""],
    [tx("Why"), [m.reason, m.description].filter(Boolean).join(": ")],
    [tx("Properties"), m.propertyNames.join(", ")],
  ];
  return (
    <div className={styles.detail}>
      <Facts
        rows={rows
          .filter(([, value]) => value)
          .map(([name, value]) => [
            name,
            <span className={styles.mono} {...tooltipAttrs(value, undefined, true)}>
              {value}
            </span>,
          ])}
      />
      {bodies && m.properties.length > 0 && (
        <pre className={styles.code}>{m.properties.map((p) => `${p.key}: ${p.value}`).join("\n")}</pre>
      )}
      {bodies &&
        (m.body === null ? (
          <p className={styles.dialogText}>{tx("The body is not text.")}</p>
        ) : (
          <>
            <pre className={styles.code}>{m.body}</pre>
            {m.bodyCut && <p className={styles.dialogText}>{tx("Cut at 64 KB.")}</p>}
          </>
        ))}
      <div className={styles.actions}>
        <Button size="small" onClick={onReplay}>
          Replay…
        </Button>
      </div>
    </div>
  );
}

/** Says what a replay does, to which queue or topic, and does it only on Replay. */
function ReplayDialog({
  entity,
  message,
  prod,
  onClose,
  onDone,
}: {
  entity: AzBusEntity;
  message: AzDeadLetter;
  prod: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = message.messageId || String(message.sequenceNumber);
  const seq = message.sequenceNumber;
  const ns = entity.namespace;
  const from = `${entityPath(entity)}/$DeadLetterQueue`;
  const replay = async () => {
    setBusy(true);
    setError(null);
    try {
      const done = await resources.busReplay(entity, seq);
      notifications().notify({
        level: "info",
        title: done.completed
          ? tx`Replayed message ${id} to ${done.sentTo}`
          : tx`Sent a copy of message ${id} to ${done.sentTo}; the dead letter is still there`,
        userInitiated: true,
        system: false,
      });
      onClose();
      onDone();
    } catch (e) {
      setError(readError(e));
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title={tx`Replay message ${id}`}
      width={560}
      onClose={onClose}
      buttons={[
        { label: "Cancel", role: "cancel", autoFocus: prod },
        { label: "Replay", role: "default", autoFocus: !prod, disabled: busy, onClick: () => void replay() },
      ]}
    >
      <div className={styles.dialog}>
        {prod && (
          <p className={styles.warnNote}>
            <Icon name="warning" size={14} /> {tx("This changes prod.")}
          </p>
        )}
        <p className={styles.dialogText}>
          {entity.topic
            ? tx`Sends a copy of message ${id} (sequence ${seq}) to topic ${entity.topic} of namespace ${ns}. Every subscription of that topic whose rules match receives it, not only ${entity.name}.`
            : tx`Sends a copy of message ${id} (sequence ${seq}) to queue ${entity.name} of namespace ${ns}.`}
        </p>
        <p className={styles.dialogText}>
          {tx`Once the copy is accepted, it removes the dead letter from ${from}. The copy keeps its message id, label and properties; the apps process it again.`}
        </p>
        <p className={styles.dialogText}>{tx("This runs as you, from OpenIDEA, without a terminal.")}</p>
        {error && <p className={styles.warnNote}>{error}</p>}
      </div>
    </Dialog>
  );
}

/**
 * The messages the environment's apps sent, received and processed over the last day, as their
 * Application Insights recorded them, by namespace and queue or topic.
 */
export function BusTraffic({ env, readable }: { env: string; readable: readonly string[] | null }) {
  const tx = useTx();
  const page = useAzureRead(`bus-traffic:${env}`, () => resources.busTraffic(env, TRAFFIC_MINUTES));
  const read: Read<NonNullable<typeof page.value>> = {
    value: page.value,
    error: page.error,
    busy: page.busy,
    reload: page.retry,
  };
  const [filter, setFilter] = useListFilter(`bus-traffic:${env}`);
  return (
    <ReadState read={read} reading={tx("Reading what the apps sent and received…")}>
      {({ flows }) => {
        if (!flows.length)
          return <Nothing>{tx("Application Insights recorded no Service Bus messages in the last day.")}</Nothing>;
        const hidden = unreadableNamespaces(flows, readable);
        const groups = groupFlows(filtered(flows, filter, flowText));
        return (
          <>
            {hidden.length > 0 && (
              <p className={styles.note}>
                {hidden.length === 1
                  ? tx`The namespace ${hidden[0]!} is not readable with this sign-in: these are the messages the apps recorded, not what waits in it.`
                  : tx`The namespaces ${hidden.join(", ")} are not readable with this sign-in: these are the messages the apps recorded, not what waits in them.`}
              </p>
            )}
            <div className={styles.tools}>
              {flows.length > FILTER_FROM && (
                <FilterBox value={filter} onChange={setFilter} label={tx("Filter by queue, topic or app")} />
              )}
              <span className={styles.grow} />
              <Button size="small" variant="ghost" icon="refresh" disabled={read.busy} onClick={read.reload}>
                Read Again
              </Button>
            </div>
            {groups.length === 0 ? (
              <Nothing>{tx("Nothing matches the filter.")}</Nothing>
            ) : (
              <FlowGroups env={env} groups={groups} />
            )}
          </>
        );
      }}
    </ReadState>
  );
}

const GROUPS = 15;

function FlowGroups({ env, groups }: { env: string; groups: FlowGroup[] }) {
  const tx = useTx();
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(groups.slice(0, 3).map((g) => g.key)));
  const [shown, more] = usePaged(GROUPS, String(groups.length));
  return (
    <div role="table" aria-label={tx("Messages the apps exchanged")}>
      <div role="row" className={styles.headRow} style={FLOW_COLUMNS}>
        <span role="columnheader">{tx("App and operation")}</span>
        <span role="columnheader">{tx("Subscription")}</span>
        <span role="columnheader" className={styles.num}>
          {tx("Messages")}
        </span>
        <span role="columnheader" className={styles.num}>
          {tx("Failed")}
        </span>
        <span role="columnheader" className={styles.num}>
          {tx("p95")}
        </span>
        <span role="columnheader">{tx("Last")}</span>
        <span role="columnheader" />
      </div>
      {groups.slice(0, shown).map((g) => {
        const expanded = open.has(g.key);
        return (
          <div role="rowgroup" key={g.key}>
            <button
              type="button"
              className={styles.groupHead}
              aria-expanded={expanded}
              onClick={() => {
                const next = new Set(open);
                if (expanded) next.delete(g.key);
                else next.add(g.key);
                setOpen(next);
              }}
            >
              <Icon name="chevron-right" size={12} className={clsx(styles.chevron, expanded && styles.chevronOpen)} />
              {g.failed > 0 && <Mark state="failing" iconOnly size={12} />}
              <span className={styles.groupName} {...tooltipAttrs(`${g.namespace} › ${g.entity}`, undefined, true)}>
                {g.entity}
              </span>
              <span className={styles.groupCount}>
                {g.namespace ? `${g.namespace} · ` : ""}
                {g.failed > 0
                  ? tx`${compact(g.count)} messages, ${compact(g.failed)} failed`
                  : tx`${compact(g.count)} messages`}
              </span>
            </button>
            {expanded && g.flows.map((f) => <FlowRow key={flowKey(f)} env={env} flow={f} />)}
          </div>
        );
      })}
      <ShowMore left={groups.length - shown} step={GROUPS} onMore={more} />
    </div>
  );
}

const flowKey = (f: AzBusFlow) => `${f.role}\u0000${f.name}\u0000${f.subscription ?? ""}`;

function FlowRow({ env, flow: f }: { env: string; flow: AzBusFlow }) {
  const tx = useTx();
  const operation = f.failedOperationId ?? f.sampleOperationId;
  return (
    <div role="row" className={styles.row} style={FLOW_COLUMNS}>
      <span role="cell" className={styles.cell}>
        <span className={styles.strong}>{f.role}</span>
        <span className={styles.mono} {...tooltipAttrs(f.name, undefined, true)}>
          {f.name}
        </span>
      </span>
      <span role="cell" className={styles.mono}>
        {f.subscription ?? ""}
      </span>
      <span role="cell" className={styles.num}>
        {compact(f.count)}
      </span>
      <span role="cell" className={clsx(styles.num, f.failed > 0 && styles.bad)}>
        {f.failed > 0 ? compact(f.failed) : ""}
      </span>
      <span role="cell" className={styles.num} {...tooltipAttrs(tx`average ${latency(f.avgMs ?? 0)}`)}>
        {latency(f.p95Ms ?? 0)}
      </span>
      <span role="cell" className={styles.mono}>
        {at(f.lastAt)}
      </span>
      <span role="cell">
        {operation && (
          <InLink to={{ page: "trace", env, operationId: operation }}>
            {f.failedOperationId ? tx("Follow a failed one") : tx("Follow one")}
          </InLink>
        )}
      </span>
    </div>
  );
}
