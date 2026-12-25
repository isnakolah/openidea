/** The Builder found that the work belongs in another repository: why, what is written so far, and three ways on. */
import { useEffect, useId, useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useT, useTx } from "@/platform/i18n";
import type { FactorySnapshot, TaskDetail } from "@/platform/ipc";
import { Button, Icon } from "@/ui";
import { isFixed } from "../../board/model";
import { clock, clockOrDay } from "../../shared/format";
import { calledIn } from "../../shared/mentions";
import { useMembers } from "../../shared/people";
import { useFactory } from "../../store";
import { Marked } from "../HistoryWords";
import type { PageOf } from "../pageOf";
import { lostFocus } from "../review";
import { moveIt, needsBoth, stayHere } from "./client";
import { askOf, movedOf, type WrongAsk } from "./model";
import styles from "./WrongRepository.module.css";

function Ask({ ask, fixed }: { ask: WrongAsk; fixed: boolean }) {
  const t = useT();
  const tx = useTx();
  const id = useId();
  const members = useMembers();
  const [busy, setBusy] = useState(false);
  const { soFar } = ask;
  const { name } = ask.to;
  const here = ask.here.name;
  const run = async (answer: (ask: WrongAsk) => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await answer(ask);
    } finally {
      setBusy(false);
    }
  };
  const off = { disabled: fixed, "aria-disabled": busy || undefined };
  const who = calledIn(ask.by, members);
  const at = clockOrDay(ask.askedMs);
  const count =
    soFar && soFar.files > 0
      ? t("factory.wrongRepository.soFar", {
          name: here,
          count: soFar.files,
          added: soFar.added,
          removed: soFar.removed,
        })
      : tx`What was written in ${here} is kept`;
  return (
    <section className={styles.ask} aria-label={tx("In the wrong repository")} aria-describedby={`${id}:title`}>
      <header>
        <Icon name="bell" size={14} />
        <h2 id={`${id}:title`}>{tx`This belongs in ${name}`}</h2>
        <span>{tx`${who} stopped at ${at}`}</span>
      </header>
      <div className={styles.why}>
        {ask.why && (
          <p>
            <Marked text={ask.why} />
          </p>
        )}
        {ask.evidence.length > 0 && (
          <ul>
            {[...new Set(ask.evidence)].map((line) => (
              <li key={line}>
                <Marked text={line} />
              </li>
            ))}
          </ul>
        )}
      </div>
      {soFar && (
        <p className={styles.kept}>
          <Icon name="branch" size={14} />
          <span>
            {t("factory.wrongRepository.kept", { what: count, name })}{" "}
            <button
              type="button"
              className={styles.link}
              aria-label={tx`Look at what was written in ${here}`}
              onClick={() => void executeAction("factory.task.changes", { task: ask.task })}
            >
              {tx("Look")}
            </button>
          </span>
        </p>
      )}
      <footer>
        <Button variant="primary" {...off} onClick={() => void run(moveIt)}>
          {tx`Move It to ${name}`}
        </Button>
        {ask.canSplit && (
          <Button title={tx("Two sub-tasks, one in each repository")} {...off} onClick={() => void run(needsBoth)}>
            {tx("It Needs Both")}
          </Button>
        )}
        <Button variant="ghost" {...off} onClick={() => void run(stayHere)}>
          {tx`Stay in ${here}`}
        </Button>
      </footer>
    </section>
  );
}

function OfTask({ detail, factory }: { detail: TaskDetail; factory: FactorySnapshot }) {
  const t = useT();
  const ask = askOf(detail, factory);
  const moved = ask ? null : movedOf(detail, factory);
  const place = useRef<HTMLDivElement>(null);
  const asks = ask !== null;
  const asked = useRef(asks);
  useEffect(() => {
    // The question went with its answer, and the keyboard with it.
    const page = place.current?.closest<HTMLElement>("[data-task-scroll]") ?? null;
    if (asked.current && !asks && lostFocus(page)) page?.focus({ preventScroll: true });
    asked.current = asks;
  }, [asks]);
  return (
    <div ref={place} className={styles.place}>
      {ask && <Ask ask={ask} fixed={isFixed(factory)} />}
      {moved && (
        <p className={styles.moved}>
          <Marked text={t("factory.wrongRepository.moved", { name: `**${moved.to.name}**`, at: clock(moved.atMs) })} />
        </p>
      )}
    </div>
  );
}

export function WrongRepository({ page }: { page: PageOf }) {
  const factory = useFactory((s) => s.factory);
  return page.kind === "task" && factory ? (
    <OfTask key={page.detail.card.id} detail={page.detail} factory={factory} />
  ) : null;
}
