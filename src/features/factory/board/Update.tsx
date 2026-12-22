/** The Lead's own summary: the rolling update, and what happened while the person was away. */
import clsx from "clsx";
import { Fragment, useState, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { BriefLine, FactorySnapshot, Recap } from "@/platform/ipc";
import { Icon, IconButton, type IconName } from "@/ui";
import { executeAction } from "@/platform/actions";
import { bytes, clock, dollars, duration, money, useNow, when } from "../shared/format";
import { LinkedText, MeterBar } from "../shared/ui";
import { act } from "../store";
import { waitingDecisions } from "./model";
import { briefly } from "./updates";
import styles from "./lead.module.css";

function Lines({ lines }: { lines: readonly BriefLine[] }) {
  return lines.map((l, i) => (
    // oxlint-disable-next-line react/no-array-index-key -- lines have no identity but their place
    <Fragment key={i}>
      {i > 0 && " "}
      <LinkedText>{l.text}</LinkedText>
    </Fragment>
  ));
}

function Row({ name, asks, children }: { name: string; asks?: boolean; children: ReactNode }) {
  return (
    <>
      <dt className={clsx(asks && styles.asks)}>{name}</dt>
      <dd>{children}</dd>
    </>
  );
}

/** Earlier updates offered under the current one. */
const EARLIER = 12;

export function Update({ factory, folded, onFold }: { factory: FactorySnapshot; folded: boolean; onFold: () => void }) {
  const tx = useTx();
  const { briefing: b, host } = factory;
  const earlier = factory.earlierBriefings.filter((e) => briefly(e) !== "").slice(0, EARLIER);
  const [showEarlier, setShowEarlier] = useState(false);
  const stamp = host.connected ? tx`Updated ${clock(b.atMs)}` : tx`As of ${clock(host.asOfMs)}`;
  const asks = waitingDecisions(factory).length > 0;
  return (
    <section className={styles.update} aria-label={tx("Update")}>
      <header>
        <button type="button" className={styles.fold} aria-expanded={!folded} onClick={onFold}>
          <Icon name={folded ? "chevron-right" : "chevron-down"} size={12} />
          <b>{tx("Update")}</b>
          <span>{stamp}</span>
        </button>
        {!folded && earlier.length > 0 && (
          <button type="button" className={styles.link} onClick={() => setShowEarlier(!showEarlier)}>
            {showEarlier ? tx("Hide earlier") : tx("Earlier")}
          </button>
        )}
      </header>
      {!folded && (
        <dl>
          {b.now.length > 0 && (
            <Row name={tx("Now")}>
              <Lines lines={b.now} />
            </Row>
          )}
          {b.since.length > 0 && (
            <Row name={tx("Since")}>
              <Lines lines={b.since} />
            </Row>
          )}
          {b.next.length > 0 && (
            <Row name={tx("Next")}>
              <Lines lines={b.next} />
            </Row>
          )}
          {b.watch.length > 0 && (
            <Row name={tx("Watch")}>
              <Lines lines={b.watch} />
            </Row>
          )}
          <Row name={tx("Needs you")} asks={asks || b.needsYou.length > 0}>
            {b.needsYou.length ? <Lines lines={b.needsYou} /> : asks ? tx("One question, below.") : tx("Nothing.")}
          </Row>
        </dl>
      )}
      {!folded && showEarlier && (
        <ol className={styles.earlier}>
          {earlier.map((e) => (
            <li key={e.atMs}>
              <time title={when(e.atMs)}>{clock(e.atMs)}</time>
              <span>
                <LinkedText>{briefly(e)}</LinkedText>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** What kind of thing happened, from the task it names. */
function kindOf(line: BriefLine, factory: FactorySnapshot, recap: Recap): "done" | "back" | "asks" | "other" {
  if (line.task === null) return "other";
  if (waitingDecisions(factory).some((d) => d.task === line.task)) return "asks";
  if (recap.sentBack.includes(line.task)) return "back";
  return recap.done.includes(line.task) ? "done" : "other";
}
const ICONS: Record<ReturnType<typeof kindOf>, IconName> = {
  done: "check",
  back: "undo",
  asks: "warning",
  other: "info",
};

const names = (ids: readonly number[]) => ids.map((id) => `#${id}`).join(" ");

export function AwayRecap({ factory, recap }: { factory: FactorySnapshot; recap: Recap }) {
  const tx = useTx();
  useNow();
  const { usage, limits, briefing } = factory;
  const span = Math.max(1, recap.toMs - recap.fromMs);
  const place = (ms: number) => `${Math.min(100, Math.max(0, ((ms - recap.fromMs) / span) * 100))}%`;
  const midnight = new Date(recap.toMs).setHours(0, 0, 0, 0);
  const spent = usage.spendUsd;
  const facts = [
    {
      value: String(recap.done.length),
      what: tx("done"),
      more: names(recap.done),
      tone: recap.done.length ? "good" : undefined,
    },
    {
      value: String(recap.sentBack.length),
      what: tx("sent back"),
      more: names(recap.sentBack),
      tone: recap.sentBack.length ? "warn" : undefined,
    },
    {
      value: money(recap.spentUsd) || tx("Unknown"),
      what: tx("spent"),
      more: limits.spendUsd === null ? "" : tx`${dollars(spent.used)} of ${dollars(limits.spendUsd)}`,
    },
    { value: recap.freedBytes > 0 ? bytes(recap.freedBytes) : "0", what: tx("disk freed"), more: "" },
  ];
  return (
    <section className={styles.recap} aria-label={tx("While you were away")}>
      <header>
        <b>{tx("While you were away")}</b>
        <span>
          {tx`${clock(recap.fromMs)} to ${clock(recap.toMs)}`} · {duration(span)}
        </span>
        <IconButton
          icon="close"
          size="small"
          title="Show the Current Update"
          onClick={() => void act({ type: "dismissRecap" })}
        />
      </header>
      <ul className={styles.facts}>
        {facts.map((f) => (
          <li key={f.what}>
            <b data-tone={f.tone}>{f.value}</b>
            <span>{f.what}</span>
            {f.more && <span>{f.more}</span>}
          </li>
        ))}
      </ul>
      <div className={styles.night} aria-hidden="true">
        <i />
        {recap.events
          .filter((e) => e.atMs !== null)
          .map((e, i) => (
            // oxlint-disable-next-line react/no-array-index-key -- two events can share a moment
            <span key={i} data-kind={kindOf(e, factory, recap)} style={{ left: place(e.atMs!) }} />
          ))}
        <small>{clock(recap.fromMs)}</small>
        {midnight > recap.fromMs && midnight < recap.toMs && (
          <small style={{ left: place(midnight) }}>{tx("midnight")}</small>
        )}
        <small>{clock(recap.toMs)}</small>
      </div>
      <ol className={styles.events}>
        {recap.events.map((e, i) => {
          const kind = kindOf(e, factory, recap);
          // What a task cost stands once, on the line that finished it.
          const last = kind === "done" && !recap.events.slice(i + 1).some((x) => x.task === e.task);
          const card = last ? factory.cards.find((c) => c.id === e.task) : undefined;
          return (
            // oxlint-disable-next-line react/no-array-index-key -- events have no identity but their place
            <li key={i} data-kind={kind}>
              <time title={e.atMs === null ? undefined : when(e.atMs)}>{e.atMs === null ? "" : clock(e.atMs)}</time>
              <Icon name={ICONS[kind]} size={12} />
              <span>
                <LinkedText>{e.text}</LinkedText>
              </span>
              {card?.costUsd != null && <small>{money(card.costUsd)}</small>}
            </li>
          );
        })}
      </ol>
      <dl>
        {spent.limit !== null && (
          <Row name={tx("Spend")}>
            <button type="button" className={styles.spend} onClick={() => void executeAction("factory.limits.open")}>
              <MeterBar
                value={spent.used / spent.limit}
                label={tx`${dollars(spent.used)} of ${dollars(spent.limit)}`}
              />
              <span>{tx`${dollars(spent.used)} of ${dollars(spent.limit)}`}</span>
            </button>
          </Row>
        )}
        {briefing.now.length > 0 && (
          <Row name={tx("Now")}>
            <Lines lines={briefing.now} />
          </Row>
        )}
        {briefing.next.length > 0 && (
          <Row name={tx("Next")}>
            <Lines lines={briefing.next} />
          </Row>
        )}
      </dl>
    </section>
  );
}
