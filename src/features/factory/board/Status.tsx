/** The factory in the status bar: a mark and two words; the rest is in the tooltip and one click away. */
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { BarButton, Icon, Spinner } from "@/ui";
import { clock } from "../shared/format";
import { useFactory } from "../store";
import { atWork, leadAway, waitingDecisions } from "./model";
import styles from "./status.module.css";

/** What the person should look at; nothing at all while there is nothing. */
export function FactoryAttention() {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const unread = useFactory((s) => s.unread);
  const say = (title: string, detail: string, tooltip: string, action: string, tone = styles.warn) => (
    <BarButton className={clsx(styles.attention, tone)} tooltip={tooltip} onClick={() => void executeAction(action)}>
      <Icon name={tone === styles.lost ? "error" : "warning"} size={14} />
      <b>{title}</b>
      <span>{detail}</span>
    </BarButton>
  );
  if (factory === undefined && unread !== null)
    return say(tx("Factory"), tx("could not be read"), unread, "factory.board.open");
  if (!factory) return null;
  const { host } = factory;
  const waiting = waitingDecisions(factory).length;
  if (!host.connected)
    return say(
      tx`Lost ${host.name}`,
      tx`as of ${clock(host.asOfMs)}`,
      tx("The factory keeps working there. Open Work to reconnect."),
      "factory.board.open",
      styles.lost,
    );
  if (leadAway(factory))
    return say(
      tx("Lead not answering"),
      tx("work in progress continues"),
      tx("Nothing new starts until the Lead is back. Click for what you can do."),
      "factory.lead.open",
    );
  if (waiting)
    return say(
      tx("Needs you"),
      waiting === 1 ? tx("1 decision") : tx`${waiting} decisions`,
      tx("Show the question. The rest of the team keeps going."),
      "factory.lead.open",
    );
  return null;
}

/** Who is on what, in a number. */
export function FactoryActivity() {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  if (!factory) return null;
  // Another tool runs the project: nobody of this factory is at work.
  if (factory.external === "inspect") return null;
  const count = (state: string) => factory.cards.filter((c) => c.state === state).length;
  const running = count("building") + count("testing");
  const busy = atWork(factory);
  const known = factory.host.connected;
  const text = factory.paused
    ? tx("Factory paused")
    : busy === 0
      ? tx("Team idle")
      : running === 1
        ? tx("1 task")
        : running
          ? tx`${running} tasks`
          : tx("Working");
  return (
    <BarButton
      tooltip={
        factory.paused
          ? tx("Nothing new starts, and every step so far is saved. Click to open the board.")
          : tx`${count("building")} building · ${count("testing")} testing · ${count("needsYou")} waiting for you`
      }
      onClick={() => void executeAction(factory.paused ? "factory.board.open" : "factory.team.open")}
    >
      <span className={styles.activity}>
        {factory.paused ? (
          <Icon name="pause" size={12} />
        ) : busy > 0 && known ? (
          <Spinner size={12} />
        ) : (
          <Icon name="clock" size={12} />
        )}
        {known || busy === 0 ? text : `${text} · ${clock(factory.host.asOfMs)}`}
      </span>
    </BarButton>
  );
}
