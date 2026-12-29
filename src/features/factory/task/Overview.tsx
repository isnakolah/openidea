/** The page itself: what keeps it, what it is, its ticket, what has to hold, everything that happened, and the chat. */
import { useEffect, useRef, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { TaskDetail } from "@/platform/ipc";
import { LearnedInTask } from "../manage/repositories/Learned";
import { MessageText } from "../shared/MessageText";
import { LinkedText } from "../shared/ui";
import { useFactory } from "../store";
import { Activity } from "./Activity";
import { Chat } from "./ActivityBox";
import { showQuestion } from "./activityState";
import { Brief } from "./brief/Brief";
import { shownAs } from "./brief/model";
import { CheckList } from "./CheckList";
import { FirstWork } from "./firstWork/FirstWork";
import { firstWorkOf } from "./firstWork/model";
import { OverviewText } from "./OverviewText";
import { holdOnClick } from "./holdPlace";
import { cardOf, type PageOf } from "./pageOf";
import { SubTasks } from "./parts/SubTasks";
import { lostFocus } from "./review";
import { TicketCard } from "./TicketCard";
import { WrongRepository } from "./wrongRepository/WrongRepository";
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
  const factory = useFactory((s) => s.factory);
  const first = page.kind === "task" ? firstWorkOf(page.detail, factory) : null;
  const main = useRef<HTMLDivElement>(null);
  const brief = page.kind === "task" ? shownAs(page.detail) : null;
  const asks = first !== null || brief === "asks" || brief === "failed";
  const asked = useRef(asks);
  useEffect(() => {
    // The question went with its answer, and the keyboard with it.
    if (asked.current && !asks && lostFocus(main.current)) main.current?.focus({ preventScroll: true });
    asked.current = asks;
  }, [asks]);
  return (
    <div className={styles.column}>
      <div ref={main} className={styles.main} data-task-scroll="" tabIndex={-1} onClickCapture={holdOnClick}>
        <article>
          {trouble}
          <OverviewText
            page={page}
            onAnswer={(decision) => {
              if (card) showQuestion(card.id, decision);
            }}
          />
          {page.kind === "task" && (
            <>
              <LearnedInTask task={page.detail.card.id} />
              <Brief key={page.detail.card.id} detail={page.detail} />
              <SubTasks detail={page.detail} />
            </>
          )}
          {first && factory && <FirstWork key={first.repository.id} ask={first} factory={factory} />}
          <WrongRepository page={page} />
          <TicketCard page={page} />
          {/* A quick task was agreed in one line. */}
          {!card?.quick && <CheckList page={page} />}
          {detail && <Agreed detail={detail} />}
          {detail?.findings && (
            <section className={styles.section} aria-label={tx("What it found")}>
              <h2>{tx("What it found")}</h2>
              <MessageText text={detail.findings} />
            </section>
          )}
          <Activity page={page} />
        </article>
      </div>
      <Chat page={page} />
    </div>
  );
}
