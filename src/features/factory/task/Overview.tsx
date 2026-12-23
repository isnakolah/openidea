/** The page itself: what keeps it, what it is, its ticket, what has to hold, everything that happened, and the chat. */
import type { ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { TaskDetail } from "@/platform/ipc";
import { MessageText } from "../shared/MessageText";
import { LinkedText } from "../shared/ui";
import { Activity } from "./Activity";
import { Chat } from "./ActivityBox";
import { showQuestion } from "./activityState";
import { CheckList } from "./CheckList";
import { OverviewText } from "./OverviewText";
import { cardOf, type PageOf } from "./pageOf";
import { TicketCard } from "./TicketCard";
import { TicketPullRequests } from "./TicketPullRequests";
import styles from "./Overview.module.css";

/** What was agreed about the task besides its checks, in a line each. */
function Agreed({ detail }: { detail: TaskDetail }): ReactNode {
  const tx = useTx();
  const { card, excludes, personJudges } = detail;
  if (card.state === "done") return null;
  const lines = [
    excludes.length ? `${tx("Not part of it")}: ${excludes.join(", ")}` : "",
    personJudges.length ? `${tx("Only you can judge")}: ${personJudges.join(" ")}` : "",
  ].filter(Boolean);
  return lines.map((l) => (
    <p key={l} className={styles.agreed}>
      <LinkedText>{l}</LinkedText>
    </p>
  ));
}

export function Overview({ page, trouble }: { page: PageOf; trouble: ReactNode }) {
  const tx = useTx();
  const detail = page.kind === "ticket" ? null : page.detail;
  const card = cardOf(page);
  return (
    <div className={styles.column}>
      <div className={styles.main} data-task-scroll="" tabIndex={-1}>
        <article>
          {trouble}
          <OverviewText
            page={page}
            onAnswer={(decision) => {
              if (card) showQuestion(card.id, decision);
            }}
          />
          <TicketCard page={page} />
          <CheckList page={page} />
          {detail && <Agreed detail={detail} />}
          {detail?.findings && (
            <section className={styles.section} aria-label={tx("What it found")}>
              <h2>{tx("What it found")}</h2>
              <MessageText text={detail.findings} />
            </section>
          )}
          {card?.mirror && <TicketPullRequests prs={card.mirror.pullRequests} />}
          <Activity page={page} />
        </article>
      </div>
      <Chat page={page} />
    </div>
  );
}
