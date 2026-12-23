/** The overview of a task: what it is, what will work when it is done, everything that happened, and its properties. */
import type { ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, TaskDetail } from "@/platform/ipc";
import { MessageText } from "../shared/MessageText";
import type { Need } from "../shared/needs";
import { LinkedText } from "../shared/ui";
import { TaskActivity } from "./Activity";
import { ActivityBox } from "./ActivityBox";
import { useLooked } from "../board/updates";
import { CheckList } from "./CheckList";
import { linkedByTeam, useTicket } from "./jira";
import { JiraText } from "./JiraText";
import { Properties } from "./Properties";
import type { Trouble } from "./standing";
import { saysTrouble, TroubleSaid, TroubleStrip } from "./Trouble";
import styles from "./Overview.module.css";

/** What was agreed about the task besides its checks, in a line each. */
function Agreed({ detail }: { detail: TaskDetail }): ReactNode {
  const tx = useTx();
  const { card, excludes, personJudges } = detail;
  if (card.state === "done") return null;
  const waits = card.hold && ["dependency", "capacity", "memory", "disk", "spend"].includes(card.hold.reason);
  const lines = [
    waits ? card.hold!.text : card.state === "planned" ? card.line : "",
    excludes.length ? `${tx("Not part of it")}: ${excludes.join(", ")}` : "",
    personJudges.length ? `${tx("Only you can judge")}: ${personJudges.join(" ")}` : "",
  ].filter(Boolean);
  return lines.map((l) => (
    <p key={l} className={styles.agreed}>
      <LinkedText>{l}</LinkedText>
    </p>
  ));
}

export function Overview({
  detail,
  factory,
  needs,
  asks,
  trouble,
}: {
  detail: TaskDetail;
  factory: FactorySnapshot;
  needs: readonly Need[];
  asks: boolean;
  trouble: Trouble | null;
}) {
  const tx = useTx();
  const { card, ticket } = detail;
  const issue = useTicket(ticket?.key ?? card.ticket ?? null);
  // Opening the task took the change off its card; the page says it as long as it is open.
  const looked = useLooked((s) => (s.task === card.id ? s.update : null));
  const changed = factory.cards.find((c) => c.id === card.id)?.update ?? looked;
  return (
    <div className={styles.overview}>
      <div className={styles.column}>
        <div className={styles.main} data-task-scroll="" tabIndex={-1}>
          <article>
            {trouble && <TroubleStrip detail={detail} what={trouble} />}
            <div className={styles.goal}>
              <MessageText text={detail.goal || card.title} />
            </div>
            <Agreed detail={detail} />
            {ticket && (
              <JiraText
                key={ticket.key}
                ticket={ticket}
                issue={issue}
                // For the person to see that it is the right one; what they handed over they have read.
                open={card.state === "planned" && !!linkedByTeam(detail)}
                update={changed?.source === "Jira" ? changed : null}
              />
            )}
            {detail.findings && (
              <section className={styles.section}>
                <h2>{tx("What it found")}</h2>
                <MessageText text={detail.findings} />
              </section>
            )}
            <CheckList detail={detail} factory={factory} />
            <TaskActivity
              detail={detail}
              last={
                trouble && saysTrouble(trouble, detail, factory.decisions) ? (
                  <TroubleSaid detail={detail} what={trouble} />
                ) : null
              }
            />
          </article>
        </div>
        <ActivityBox detail={detail} factory={factory} />
      </div>
      <Properties detail={detail} factory={factory} issue={issue} needs={needs} asks={asks} />
    </div>
  );
}
