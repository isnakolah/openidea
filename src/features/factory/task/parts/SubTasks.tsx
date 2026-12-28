/** What a task is divided into: each sub-task with how it stands, in the order they land. Opens its page. */
import clsx from "clsx";
import { useId } from "react";
import { executeAction } from "@/platform/actions";
import { useTx, type tx as Tx } from "@/platform/i18n";
import type { FactorySnapshot, TaskCard, TaskDetail } from "@/platform/ipc";
import { CountText, Icon, mo, MotionGroup, RepositoryName, StatusMark, tooltipAttrs, type StatusKind } from "@/ui";
import { askingCards, columnOf, isHeld, waitsBehind, whoHas } from "../../board/model";
import { designsOf, lookAsDrawn } from "../../shared/designsOf";
import { worded } from "../../shared/hostWords";
import { nameOf, plainNames, titleBeside } from "../../shared/names";
import { RoleFace } from "../../shared/RoleFace";
import { kindOf } from "../../shared/TaskStatus";
import { stateWord } from "../../shared/ui";
import { useFactory } from "../../store";
import { partCards, partsOf, placeName } from "./model";
import styles from "./subTasks.module.css";

interface Stands {
  kind: StatusKind;
  word: string;
  tone?: "warn" | "bad";
  /** What it waits for, which the hourglass stands for. */
  waits?: boolean;
}

/** One word on a sub-task, the most pressing one. */
function standsOf(card: TaskCard, factory: FactorySnapshot, isAside: boolean, tx: typeof Tx): Stands {
  const kind = kindOf(columnOf(card));
  if (isAside) return { kind: "setAside", word: tx("set aside") };
  if (card.state === "done") return { kind: "done", word: tx(stateWord("done")) };
  if (askingCards(factory).has(card.id)) return { kind: "needsYou", word: tx("Needs you"), tone: "warn" };
  if (factory.flow.stuck.includes(card.id)) return { kind: "stuck", word: tx("Stuck"), tone: "warn" };
  if (isHeld(card)) return { kind, word: tx("Held"), tone: "warn" };
  const behind = waitsBehind(card, factory).join(", ");
  if (behind) return { kind, word: tx`waits for ${behind}`, waits: true };
  const failed = card.checksFailed > 0;
  return {
    kind: failed ? "failed" : kind,
    word: tx(stateWord(columnOf(card))),
    ...(failed && { tone: "bad" as const }),
  };
}

function Row({ card, factory, isAside }: { card: TaskCard; factory: FactorySnapshot; isAside: boolean }) {
  const tx = useTx();
  const { kind, word, tone, waits } = standsOf(card, factory, isAside, tx);
  const who = isAside || waits ? null : whoHas(factory, card);
  const where = placeName(card, factory);
  const designs = designsOf(card);
  // Why it waits, is held or has no sub-task in Jira.
  const line = plainNames(worded(card.hold?.text || card.line), factory);
  return (
    <li {...mo(`part:${card.id}`, "row", { trace: true })}>
      <button
        type="button"
        className={clsx(styles.row, isAside && styles.aside)}
        data-part={card.id}
        onClick={() => void executeAction("factory.task.open", { task: card.id })}
        {...tooltipAttrs(line || undefined, undefined, true)}
      >
        <StatusMark kind={kind} tip={null} />
        <span className={styles.name}>{nameOf(card)}</span>
        <span className={styles.title}>{titleBeside(card)}</span>
        <span className={clsx(styles.stands, tone && styles[tone])}>
          {waits && <Icon name="hourglass" size={12} />}
          {who && <RoleFace role={who.role} size={16} />}
          <CountText value={word} />
        </span>
        {designs ? (
          <span
            className={styles.count}
            role="img"
            aria-label={lookAsDrawn(designs, tx)}
            {...tooltipAttrs(lookAsDrawn(designs, tx), undefined, true)}
          >
            <CountText value={`${designs.built}/${designs.total}`} />
          </span>
        ) : (
          <span className={styles.where}>{where !== null && <RepositoryName name={where} />}</span>
        )}
      </button>
    </li>
  );
}

/** Nothing for a task that is worked on itself. */
export function SubTasks({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const heading = useId();
  const factory = useFactory((s) => s.factory);
  if (!factory) return null;
  // The board knows of a sub-task's progress before the page is read again.
  const parent = factory.cards.find((c) => c.id === detail.card.id) ?? detail.card;
  const cards = partCards(parent, factory);
  const parts = partsOf(parent);
  if (cards.length === 0) return null;
  const { done, total } = parts ?? { done: 0, total: 0 };
  const designs = designsOf(parent)?.total ?? null;
  return (
    <section className={styles.parts} aria-labelledby={heading} data-sub-tasks="">
      <header>
        <h2 id={heading}>{tx("Sub-tasks")}</h2>
        {total > 0 && (
          <small>
            {designs === null
              ? tx`${done} of ${total} done, one repository each`
              : tx`${done} of ${total} done, ${designs} designs`}
          </small>
        )}
      </header>
      <MotionGroup when={cards.map((c) => `${c.id} ${c.state}`).join("\n")}>
        <ol className={styles.list}>
          {cards.map((card) => (
            <Row key={card.id} card={card} factory={factory} isAside={!factory.cards.includes(card)} />
          ))}
        </ol>
      </MotionGroup>
    </section>
  );
}
