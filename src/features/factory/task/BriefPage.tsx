/** What was agreed before the work: outcome, what is in and out, what it needs, its checks and when it starts. */
import { useTx } from "@/platform/i18n";
import { executeAction } from "@/platform/actions";
import type { TaskDetail } from "@/platform/ipc";
import { Button, Icon } from "@/ui";
import { CodeText, PriorityTag, SizeTag, StateTag, TaskRef } from "../shared/ui";
import { act, setDraft, useFactory } from "../store";
import { focusMessageBox } from "../shared/Message";
import { openTask } from "./open";
import { Card, ChecksCard, ProofPicture } from "./parts";
import { PullRequestCards } from "./PullRequestCards";
import styles from "./task.module.css";

function Lines({ title, icon, items }: { title: string; icon: string; items: readonly string[] }) {
  if (!items.length) return null;
  return (
    <section className={styles.lines}>
      <h3>{title}</h3>
      <ul>
        {items.map((text) => (
          <li key={text}>
            <Icon name={icon} size={12} />
            <span>{text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Needs({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const cards = useFactory((s) => s.factory?.cards);
  const links = detail.links.filter((l) => l.kind === "dependsOn" && !l.removed && l.task !== null);
  const needs = links.length
    ? links.map((l) => ({ id: l.task!, title: l.title, note: l.note }))
    : detail.card.after.map((id) => ({ id, title: cards?.find((c) => c.id === id)?.title ?? "", note: null }));
  if (!needs.length) return null;
  return (
    <section className={styles.lines}>
      <h3>{tx("Needs")}</h3>
      <ul>
        {needs.map(({ id, title, note }) => {
          const state = cards?.find((c) => c.id === id)?.state;
          return (
            <li key={id}>
              <Icon name={state === "done" ? "check" : "clock"} size={12} />
              <span>
                {note && `${note} `}
                <TaskRef id={id} title={title} /> {state && <StateTag state={state} />}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Starts({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const { card } = detail;
  const askLead = () => {
    const place = `task:${card.id}`;
    if (!useFactory.getState().drafts[place]) setDraft(place, "@Lead ");
    focusMessageBox();
  };
  const held = card.hold?.reason === "setAside";
  return (
    <Card
      icon={<Icon name={card.hold ? "pause" : "clock"} size={14} />}
      title={card.hold?.text ?? card.line ?? tx("Starts when a Builder is free.")}
    >
      <p className={styles.quiet}>
        {tx("Nothing to start by hand. The Lead gives it to the first free Builder, and its worktree is made then.")}
      </p>
      <div className={styles.buttons}>
        <Button size="small" icon="comment-add" onClick={askLead}>
          Ask the Lead to Change It
        </Button>
        {held ? (
          <Button size="small" variant="ghost" onClick={() => void act({ type: "takeBack", task: card.id })}>
            Put It Back in Planned
          </Button>
        ) : (
          <Button
            size="small"
            variant="ghost"
            icon="pause"
            onClick={() => void act({ type: "setAside", task: card.id, reason: tx("Held by you") })}
          >
            Hold This Task
          </Button>
        )}
      </div>
    </Card>
  );
}

export const NUMBER = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];

/** "Four checks", as a heading. */
export function useCheckCount(): (n: number, passed?: boolean) => string {
  const tx = useTx();
  return (n, passed) => {
    const word = NUMBER[n] ? tx(NUMBER[n]) : String(n);
    if (passed) return n === 1 ? tx("One check passed") : tx`${word} checks passed`;
    return n === 1 ? tx("One check") : tx`${word} checks`;
  };
}

export function BriefPage({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const count = useCheckCount();
  const { card } = detail;
  const design = detail.messages.flatMap((m) => m.proof).find((p) => p.kind === "screenshot");
  return (
    <div className={styles.columns}>
      <div>
        <h1>{card.title}</h1>
        <div className={styles.tags}>
          <SizeTag size={card.size} />
          <PriorityTag priority={card.priority} />
          {card.state === "planned" && card.next && <span>{tx("first in Planned")}</span>}
        </div>
        <section className={styles.lines}>
          <h3>{tx("Outcome")}</h3>
          <p>
            <CodeText>{detail.goal}</CodeText>
          </p>
        </section>
        <Lines title={tx("What is in")} icon="check" items={detail.includes} />
        <Lines title={tx("What is not in")} icon="close" items={detail.excludes} />
        <Lines title={tx("Only you can judge")} icon="eye" items={detail.personJudges} />
        <Needs detail={detail} />
        {design && (
          <section className={styles.lines}>
            <h3>{tx("Design")}</h3>
            <ProofPicture proof={design} />
          </section>
        )}
      </div>
      <div>
        <PullRequestCards detail={detail} />
        {card.state === "planned" && <Starts detail={detail} />}
        {card.state !== "planned" && detail.workspace.path && (
          <Card title={detail.workspace.branch ?? tx("Worktree")}>
            <div className={styles.buttons}>
              <Button size="small" onClick={() => void openTask(card.id)}>
                Go to the Worktree
              </Button>
            </div>
          </Card>
        )}
        <ChecksCard
          detail={detail}
          title={count(detail.checks.length)}
          side={
            detail.checksLocked ? (
              <>
                <Icon name="lock" size={12} /> {tx("locked with the plan")}
              </>
            ) : null
          }
        />
        {(detail.mayTouch.length > 0 || detail.mustNotTouch.length > 0) && (
          <Card title={tx("Files")}>
            <ul className={styles.files}>
              {detail.mayTouch.map((p) => (
                <li key={p}>
                  <code>{p}</code>
                  <em>{tx("may change")}</em>
                </li>
              ))}
              {detail.mustNotTouch.map((p) => (
                <li key={p}>
                  <code>{p}</code>
                  <em>{tx("stays closed")}</em>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {card.state !== "planned" && (
          <Button size="small" variant="ghost" onClick={() => void executeAction("factory.team.open", {})}>
            Show the Team
          </Button>
        )}
      </div>
    </div>
  );
}
