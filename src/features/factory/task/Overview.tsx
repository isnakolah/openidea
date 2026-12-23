/** The overview of a task: what it is, what will work when it is done, everything that happened, and its properties. */
import type { ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { Decision, FactorySnapshot, TaskDetail } from "@/platform/ipc";
import { MessageText } from "../shared/MessageText";
import type { Need } from "../shared/needs";
import { LinkedText, TaskRef } from "../shared/ui";
import { TaskActivity } from "./Activity";
import { useLooked } from "../board/updates";
import { CheckList } from "./CheckList";
import { useTicket } from "./jira";
import { JiraText } from "./JiraText";
import { waitingDecision } from "./places";
import { Properties } from "./Properties";
import { meaningOf, type Trouble as What } from "./standing";
import { openTaskSubView, useTaskSubViews } from "./taskViews";
import { Trouble } from "./Trouble";
import styles from "./Overview.module.css";

/** What each answer to a waiting question means, and what else it touches. */
function Touches({ decision, factory, task }: { decision: Decision; factory: FactorySnapshot; task: number }) {
  const tx = useTx();
  const hasChanges = useTaskSubViews().some((v) => v.id === "changes");
  const { sides, about, rest } = meaningOf(decision);
  const waits = decision.blocks.filter((id) => id !== task && !about.some((a) => a.task === id));
  const files = decision.diff?.match(/^\+\+\+ /gm)?.length ?? 0;
  if (!sides.length && !about.length && !rest.length && !waits.length && !files) return null;
  const title = (id: number) => factory.cards.find((c) => c.id === id)?.title;
  const count = files === 1 ? tx("1 file") : tx`${files} files`;
  return (
    <section className={styles.section}>
      <h2>{tx("What else it touches")}</h2>
      <ul className={styles.touches}>
        {sides.map((s) => (
          <li key={s.title + s.text}>
            <b>{s.title}</b> <LinkedText>{[s.text, ...s.more].join(" ")}</LinkedText>
          </li>
        ))}
        {about.map((a) => (
          <li key={a.task}>
            <TaskRef id={a.task} title={title(a.task)} /> <small>{a.text}</small>
          </li>
        ))}
        {waits.map((id) => (
          <li key={id}>
            <TaskRef id={id} title={title(id)} /> <small>{tx("Waits for the answer")}</small>
          </li>
        ))}
        {rest.map((l) => (
          <li key={l}>
            <LinkedText>{l}</LinkedText>
          </li>
        ))}
        {files > 0 && (
          <li>
            {hasChanges ? (
              <button type="button" className={styles.link} onClick={() => void openTaskSubView(task, "changes")}>
                {tx("See the Proposed Change")}
              </button>
            ) : (
              tx("The proposed change")
            )}{" "}
            <small>{count}</small>
          </li>
        )}
      </ul>
    </section>
  );
}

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
  trouble: What | null;
}) {
  const tx = useTx();
  const { card, ticket } = detail;
  const decision = waitingDecision(detail, factory.decisions);
  const issue = useTicket(ticket?.key ?? card.ticket ?? null);
  // Opening the task took the change off its card; the page says it as long as it is open.
  const looked = useLooked((s) => (s.task === card.id ? s.update : null));
  const changed = factory.cards.find((c) => c.id === card.id)?.update ?? looked;
  return (
    <div className={styles.overview}>
      <div className={styles.main} data-task-scroll="" tabIndex={-1}>
        <article>
          {trouble && <Trouble detail={detail} what={trouble} />}
          <div className={styles.goal}>
            <MessageText text={detail.goal || card.title} />
          </div>
          <Agreed detail={detail} />
          {ticket && (
            <JiraText
              key={ticket.key}
              ticket={ticket}
              issue={issue}
              open={card.state === "planned"}
              update={changed?.source === "Jira" ? changed : null}
            />
          )}
          {detail.findings && (
            <section className={styles.section}>
              <h2>{tx("What it found")}</h2>
              <MessageText text={detail.findings} />
            </section>
          )}
          {decision && <Touches decision={decision} factory={factory} task={card.id} />}
          <CheckList detail={detail} factory={factory} />
          <TaskActivity detail={detail} />
        </article>
      </div>
      <Properties detail={detail} factory={factory} issue={issue} needs={needs} asks={asks} />
    </div>
  );
}
