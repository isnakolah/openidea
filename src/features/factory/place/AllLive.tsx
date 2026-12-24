/** Every task at work at the same time, each in its own worktree; a click looks closer. */
import clsx from "clsx";
import { createElement } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, TaskCard } from "@/platform/ipc";
import { Button, Icon, Spinner, StatusMark } from "@/ui";
import { pickAgent, useAgentPlace } from "@/workbench/contributions";
import { waitingDecisions } from "../board/model";
import { duration, useNow } from "../shared/format";
import { taskTitle } from "../shared/names";
import { TaskStatus } from "../shared/TaskStatus";
import { CodeText, FactoryRow } from "../shared/ui";
import { useFactory } from "../store";
import { holderOf, isRunning, taskRow } from "./rows";
import { liveOf } from "./views";
import styles from "./place.module.css";

function LiveTile({ card, factory }: { card: TaskCard; factory: FactorySnapshot }) {
  const tx = useTx();
  const now = useNow();
  const Tile = useAgentPlace((s) => s.live?.Tile);
  const asked = waitingDecisions(factory).find((d) => d.task === card.id);
  const asks = card.state === "needsYou" || !!asked;
  const session = asks ? undefined : liveOf(factory, card)?.session;
  const live = !!session && !!Tile;
  const holder = holderOf(factory, card);
  const age = duration(now - (asked?.askedMs ?? card.sinceMs));
  return (
    <button
      type="button"
      className={clsx(styles.tile, asks && styles.asks)}
      onClick={() => pickAgent(taskRow(card.id), { view: session ? "live" : "overview" })}
    >
      <header>
        {!asks && session ? (
          <Spinner size={12} />
        ) : asks ? (
          <StatusMark kind="needsYou" />
        ) : (
          <Icon name="hourglass" size={14} />
        )}
        <b>{taskTitle(card)}</b>
      </header>
      <span className={styles.body}>
        {asks ? (
          <span className={styles.asked}>
            <b>
              <CodeText>{asked?.question ?? card.line}</CodeText>
            </b>
            {asked?.why && (
              <span>
                <CodeText>{asked.why}</CodeText>
              </span>
            )}
          </span>
        ) : session && Tile ? (
          createElement(Tile, { session })
        ) : (
          <span className={styles.still}>
            <CodeText>{card.hold?.text ?? card.line}</CodeText>
          </span>
        )}
      </span>
      <footer className={live ? styles.joined : undefined}>
        {!live && (asks ? <span>{tx`Waiting ${age} for you`}</span> : <TaskStatus state={card.state} look="quiet" />)}
        <small>
          {!asks && holder?.branch ? (
            <>
              <Icon name="branch" size={12} />
              {holder.branch.replace(/^factory\//, "")}
            </>
          ) : asks ? (
            tx("Everything else goes on")
          ) : (
            age
          )}
        </small>
      </footer>
    </button>
  );
}

export function AllLive() {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  if (!factory) return null;
  const cards = factory.cards.filter((c) => isRunning(c) || c.state === "needsYou").sort((a, b) => a.id - b.id);
  if (!cards.length)
    return (
      <div className={styles.none}>
        <p>{tx("Nothing is being worked on right now")}</p>
        <Button size="small" onClick={() => void executeAction("factory.lead.open", { write: true })}>
          Ask the Lead for Something
        </Button>
      </div>
    );
  return (
    <>
      <FactoryRow left={null} right={<span className={styles.hint}>{tx("Click one to look closer")}</span>} />
      <div className={styles.grid} data-all-live="">
        {cards.map((c) => (
          <LiveTile key={c.id} card={c} factory={factory} />
        ))}
      </div>
    </>
  );
}
