/** "Looking back", the end of Health: where the time of the last finished tasks went, and how the models did. */
import { useEffect, useRef } from "react";
import { executeAction } from "@/platform/actions";
import { t, tx as txNow, useTx } from "@/platform/i18n";
import type { Retro, RetroModel } from "@/platform/ipc";
import { Button, Icon, T, tooltipAttrs } from "@/ui";
import { duration, useNow } from "../../shared/format";
import { worded } from "../../shared/hostWords";
import { taskName } from "../../shared/names";
import { LinkedText } from "../../shared/ui";
import { useFactory } from "../../store";
import { readOnly } from "../healthNumbers";
import { Problem } from "../parts";
import { keyTip, useRowKeys } from "../rowKeys";
import { useSection } from "../state";
import { modelName } from "../team";
import { Part } from "./Part";
import { costOf, sizeOf, spentIn, useRetros } from "./retros";
import { saidWhen } from "./ruleWords";
import { say } from "./state";
import styles from "./rules.module.css";

const tasksIn = ({ lookedAt, done }: Retro) => lookedAt ?? done;

/** The numbers in it become links with the tasks' names. */
function foundLate({ late, foundLate: lines }: Retro): string[] {
  if (!late) return lines.map((l) => txNow`Found too late: ${worded(l.text)}`);
  return late.map(({ text, task, fixedBy }) => {
    if (task === null) return txNow`Found too late: ${text}`;
    const [on, repair] = [`#${task}`, `#${fixedBy}`];
    if (fixedBy === null) return txNow`Found too late: ${text} on ${on}`;
    return txNow`Found too late: ${text} on ${on}, fixed by ${repair}`;
  });
}

function Times({ retro }: { retro: Retro }) {
  const tx = useTx();
  const times = spentIn(retro.time);
  const longest = Math.max(...times.map((s) => s.ms), 1);
  return (
    <ul className={styles.times} aria-label={tx("Where the time went")}>
      {times.map(({ name, ms, lost }) => (
        <li key={name} data-lost={lost || undefined}>
          <span>{name}</span>
          <i aria-hidden="true">
            <i style={{ width: `${Math.round((ms / longest) * 100)}%` }} />
          </i>
          <span>{duration(ms)}</span>
        </li>
      ))}
    </ul>
  );
}

const rowOf = ({ work, model }: RetroModel) => `${work}:${model}`;

function Models({ retro }: { retro: Retro }) {
  const tx = useTx();
  const keys = useRowKeys(retro.models.map(rowOf));
  if (retro.models.length === 0) return null;
  return (
    <div role="table" aria-label={tx("How the model choices worked out")} className={styles.models}>
      <div role="row">
        <span role="columnheader">{tx("Size")}</span>
        <span role="columnheader">{tx("Model")}</span>
        <span role="columnheader" data-end="">
          {tx("Tasks")}
        </span>
        <span role="columnheader" data-end="">
          {tx("Sent back")}
        </span>
        <span role="columnheader" data-end="">
          {tx("Cost")}
        </span>
      </div>
      {retro.models.map((m) => {
        const cost = costOf(m);
        const tasks = m.tasks.map((id) => taskName(id)).join(", ");
        return (
          <div
            role="row"
            key={rowOf(m)}
            {...keys(rowOf(m))}
            {...keyTip([m.model, tasks, cost.tip].filter(Boolean).join("\n"))}
          >
            <span role="cell">{sizeOf(m)}</span>
            <span role="cell">{modelName(m.model)}</span>
            <span role="cell" data-end="" {...tooltipAttrs(tasks || undefined, undefined, true)}>
              {m.tasks.length}
            </span>
            <span role="cell" data-end="">
              {m.sentBack}
            </span>
            <span role="cell" data-end="" {...tooltipAttrs(cost.tip, undefined, true)}>
              {cost.text}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function Newest({ retro }: { retro: Retro }) {
  const late = foundLate(retro);
  return (
    <div className={styles.back}>
      <Times retro={retro} />
      <div>
        <Models retro={retro} />
        {late.map((text) => (
          <p key={text} className={styles.late}>
            <Icon name="warning" size={14} />
            <span>
              <LinkedText>{text}</LinkedText>
            </span>
          </p>
        ))}
      </div>
    </div>
  );
}

export function LookingBack() {
  const tx = useTx();
  useNow();
  const { retros, error, busy, read, make } = useRetros();
  const fixed = useFactory((s) => !s.factory || readOnly(s.factory));
  const finished = useFactory((s) => !!s.factory?.cards.some((c) => c.state === "done"));
  const asked = useSection((s) => s.part === "retro");
  const part = useRef<HTMLElement>(null);
  const retro = retros?.[0];
  const there = retros !== null || error !== null;

  // Once its height is known: before that it would end up out of sight again.
  useEffect(() => {
    if (!asked || !there) return;
    part.current?.scrollIntoView?.({ block: "start" });
    part.current?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    useSection.setState({ part: null });
  }, [asked, there]);

  const look = async () => {
    const made = await make();
    if (!made) return;
    const count = tasksIn(made);
    say(made.proposals.length > 0 ? t("factory.lookBack.found", { count }) : t("factory.lookBack.nothing", { count }));
  };
  return (
    <Part
      ref={part}
      title="Looking back"
      fact={retro && t("factory.lookBack.fact", { count: tasksIn(retro), when: saidWhen(retro.toMs) })}
      actions={
        <>
          {retro && (
            <button type="button" className={styles.link} onClick={() => void executeAction("factory.plan.retro")}>
              {tx("Earlier Look-Backs")}
            </button>
          )}
          {!fixed && (
            <Button
              size="small"
              aria-disabled={busy || undefined}
              disabled={!finished}
              onClick={() => void look()}
              {...keyTip(tx("It is also made after every ten finished tasks and when the goal is met"))}
            >
              Look Back Now
            </Button>
          )}
        </>
      }
    >
      {error && (
        <div className={styles.failed}>
          <Problem>{error}</Problem>
          <Button size="small" onClick={() => void read()}>
            Try Again
          </Button>
        </div>
      )}
      {retro ? (
        <Newest retro={retro} />
      ) : (
        <p className={styles.none} aria-busy={!there || undefined}>
          {retros && !error && (
            <T>
              One is made after every ten finished tasks, when the goal is met, or when you ask. It looks at finished
              tasks only.
            </T>
          )}
        </p>
      )}
    </Part>
  );
}
