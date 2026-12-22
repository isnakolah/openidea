/** One line that answers "how is it going" before any card is read. */
import clsx from "clsx";
import { Fragment, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, TaskState } from "@/platform/ipc";
import { Icon, tooltipAttrs } from "@/ui";
import { clock, duration } from "../shared/format";
import { TaskRef } from "../shared/ui";
import { isFirstBoard, leadAway, waitingDecisions } from "./model";
import styles from "./board.module.css";

type Tone = "good" | "held" | "quiet";

export function FlowLine({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { flow, host, recap } = factory;
  const waiting = waitingDecisions(factory).length;

  const stuck: ReactNode =
    flow.stuck.length === 0 ? (
      tx("nothing is stuck")
    ) : (
      <>
        {flow.stuck.map((id) => (
          <Fragment key={id}>
            <TaskRef id={id} />{" "}
          </Fragment>
        ))}
        {flow.stuck.length === 1 ? tx("is stuck") : tx("are stuck")}
      </>
    );
  const sentBack = flow.sentBack ? tx`${flow.sentBack} sent back` : null;

  const say = (tone: Tone, title: string, ...parts: ReactNode[]) => (
    <p className={clsx(styles.flow, styles[`flow-${tone}`])}>
      <i aria-hidden="true" />
      <span>
        <b>{title}</b>
        {parts
          .filter((p) => p !== null && p !== "")
          .map((part, i) => (
            // oxlint-disable-next-line react/no-array-index-key -- a sentence in parts
            <Fragment key={i}>
              {i ? " · " : " "}
              {part}
            </Fragment>
          ))}
      </span>
    </p>
  );

  if (!host.connected)
    return (
      <p className={styles.flow}>
        <Icon name="history" size={14} />
        <span>
          <b>{tx`As of ${clock(host.asOfMs)}.`}</b>{" "}
          {tx`This window's copy, for reading. Cards cannot be opened or answered until ${host.name} is connected.`}
        </span>
      </p>
    );
  const count = (state: TaskState) => factory.cards.filter((c) => c.state === state).length;
  if (factory.external === "inspect")
    return say(
      "quiet",
      tx("Looking only."),
      tx`${count("building")} building`,
      tx`${count("testing")} testing`,
      count("needsYou") ? tx`${count("needsYou")} waiting for you` : null,
    );
  if (factory.paused || flow.state === "paused")
    return say("held", tx("Paused."), factory.pausedReason, tx("Nothing new starts, and every step so far is saved"));
  if (leadAway(factory)) {
    const requests = factory.leadTalk.flatMap((m) => m.deliveries).filter((d) => d.state === "queued").length;
    return say(
      "held",
      tx("Working without the Lead."),
      requests === 0 ? null : requests === 1 ? tx("1 request waits for it") : tx`${requests} requests wait for it`,
      tx("work in progress continues"),
      tx("nothing new starts"),
    );
  }
  if (flow.state === "held") {
    const limit = factory.columns.find((c) => c.state === "needsYou")?.limit ?? 3;
    if (waiting < limit) return say("held", tx("New work is held."), factory.columns.find((c) => c.held)?.held ?? null);
    return say(
      "held",
      tx("New work is held."),
      `${waiting === 3 ? tx("Three decisions wait for you.") : tx`${waiting} decisions wait for you.`} ${tx("Work in progress continues. One answer lets new work start.")}`,
    );
  }
  if (flow.state === "idle")
    return say(
      "good",
      tx("Ready."),
      waiting ? tx("The team is idle until you answer.") : tx("The team is idle and nothing is waiting."),
    );
  if (isFirstBoard(factory)) {
    const planned = factory.cards.filter((c) => c.state === "planned").length;
    return say("good", tx("Just started."), planned === 1 ? tx("1 card planned") : tx`${planned} cards planned`);
  }
  if (recap) {
    const n = recap.done.length;
    const from = clock(recap.fromMs);
    const back = recap.sentBack.length;
    return say(
      "good",
      tx("While you were away."),
      n === 1 ? tx`1 card done since ${from}` : tx`${n} cards done since ${from}`,
      back ? tx`${back} sent back` : null,
      stuck,
    );
  }
  const done = flow.doneToday;
  const building = count("building");
  const more = [
    done === 0
      ? building
        ? tx`${building} building`
        : null
      : done === 1
        ? tx("1 card done today")
        : tx`${done} cards done today`,
    sentBack ?? (done ? tx("nothing sent back") : null),
    flow.typicalMs === null ? null : tx`a card takes about ${duration(flow.typicalMs)}`,
  ].filter(Boolean);
  return (
    <p className={clsx(styles.flow, styles["flow-good"])} {...tooltipAttrs(more.join(" · "), undefined, true)}>
      <i aria-hidden="true" />
      <span>{flow.stuck.length === 0 ? tx("Nothing is stuck") : stuck}</span>
    </p>
  );
}
