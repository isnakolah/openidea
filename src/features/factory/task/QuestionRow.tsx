/** A question or a permission in the activity: answered where it stands, and still there afterwards. */
import clsx from "clsx";
import { useRef, useState } from "react";
import { t, useTx } from "@/platform/i18n";
import type { Decision, DecisionOption } from "@/platform/ipc";
import { Button, Icon, tooltipAttrs } from "@/ui";
import { Fold, mo } from "@/ui/motion";
import { RoleFace } from "@/ui/RoleFace";
import { answerDecision, answerWord, inOrder, wantsWords } from "../shared/decide";
import { clock, useStamp } from "../shared/format";
import { wordedAll } from "../shared/hostWords";
import { calledIn } from "../shared/mentions";
import { MessageText } from "../shared/MessageText";
import { useMembers } from "../shared/people";
import { openNeed } from "../shared/NeedsBadge";
import { roleOf } from "../shared/ui";
import styles from "./Activity.module.css";
import { isFirstWork } from "./firstWork/model";
import { showFirstWork } from "./firstWork/open";
import { askerOf } from "./stream";

const ASKS =
  /^(?:Add|Allow|Are|Can|Change|Do|Does|How|Is|Keep|Main|May|Merge|Open|Remove|Should|Use|What|When|Which|Who)\b/;

/** A question begins a sentence of its own; after a name it goes on. */
const afterName = (question: string) => question.replace(ASKS, (word) => word.toLowerCase());

/** As many answers as stand in the row; the others are with the whole question. */
const AT_ONCE = 2;

/** `reading`: the factory only shows its record here, so nothing can be answered. */
export function QuestionRow({ decision: d, reading }: { decision: Decision; reading: boolean }) {
  const tx = useTx();
  const stamp = useStamp();
  const members = useMembers();
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const row = useRef<HTMLElement>(null);
  const waiting = d.state === "waiting";
  const by = askerOf(d);
  const who = tx(calledIn(by, members));
  const time = clock(d.askedMs);
  const chosen = d.options.find((o) => o.id === d.answer);
  /** Approved on this task's page, where its folder, commands and team are read. */
  const onPage = isFirstWork(d) ? d.task : null;
  const answer = chosen ? answerWord(chosen.label) : d.answer;

  const choose = async (option: DecisionOption, button: HTMLElement) => {
    // Some answers need words first: the whole question has the place for them.
    if (wantsWords(option)) return openNeed(d, button);
    setBusy(true);
    const outcome = await answerDecision(d, option.id);
    setBusy(false);
    setStale(outcome === "stale");
    // The answers are gone with the question.
    if (outcome === "done") row.current?.focus({ preventScroll: true });
  };

  const state = waiting ? (
    <span
      className={styles.bell}
      role="img"
      aria-label={tx("Waits for you")}
      {...tooltipAttrs(tx("Waits for you"), undefined, true)}
    >
      <Icon name="bell" size={14} />
    </span>
  ) : d.state === "withdrawn" ? (
    <span className={styles.answered}>{tx("Taken back")}</span>
  ) : (
    <span
      className={styles.answered}
      {...tooltipAttrs(d.answeredMs === null ? undefined : stamp(d.answeredMs), undefined, true)}
    >
      <Icon name="check" size={12} />
      <span>{answer ? tx`You answered ${answer}` : tx("You answered")}</span>
    </span>
  );

  return (
    <article
      ref={row}
      tabIndex={-1}
      aria-label={[who, time].join(t("factory.comma"))}
      className={clsx(styles.question, waiting && styles.waits)}
      data-question={d.id}
      data-state={d.state}
    >
      <span className={styles.face}>
        <RoleFace role={members.find((m) => m.name === by)?.role ?? roleOf(by)} size={20} />
      </span>
      <div className={styles.asked}>
        <header>
          <b>{who}</b>
          <time {...tooltipAttrs(stamp(d.askedMs), undefined, true)}>{time}</time>
          <span className={styles.grow} />
          <span {...mo(`question:${d.id}:state`, undefined, { value: d.state })} className={styles.state}>
            {state}
          </span>
        </header>
        <div className={styles.words}>
          <MessageText text={`@You ${afterName(wordedAll(d.question, d.why))}`} />
        </div>
        {stale && waiting && (
          <p className={styles.stale} role="alert">
            {tx("The question changed in the meantime. Read it again.")}
          </p>
        )}
        <Fold open={waiting && !reading} className={styles.answers}>
          {onPage !== null ? (
            <Button
              size="small"
              variant="primary"
              title="Its folder, commands and team are on the page of the task"
              data-answer="open"
              onClick={() => void showFirstWork(onPage)}
            >
              Open
            </Button>
          ) : (
            <>
              {inOrder(d.options)
                .slice(0, AT_ONCE)
                .map((o, i) => (
                  <Button
                    key={o.id}
                    size="small"
                    variant={i === 0 ? "primary" : "secondary"}
                    title={o.detail || undefined}
                    disabled={busy}
                    data-answer={o.id}
                    onClick={(e) => void choose(o, e.currentTarget)}
                  >
                    {o.label}
                  </Button>
                ))}
              <Button
                size="small"
                variant="ghost"
                title="See the whole question"
                aria-haspopup="dialog"
                onClick={(e) => openNeed(d, e.currentTarget)}
              >
                More
              </Button>
            </>
          )}
        </Fold>
      </div>
    </article>
  );
}
