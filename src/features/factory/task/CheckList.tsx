/** "When this is done": each check with how it stands; opened, what every agent did for it. */
import { useId, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { CheckState, FactorySnapshot, TaskCheck, TaskDetail } from "@/platform/ipc";
import { Icon, Spinner, tooltipAttrs } from "@/ui";
import { clock } from "../shared/format";
import { closedOnWord } from "../shared/onWord";
import { RoleFace } from "../shared/RoleFace";
import { CodeText } from "../shared/ui";
import { didFor, facesOf, worksOf, type Did } from "./standing";
import { openTaskSubView, useTaskSubViews, type TaskSubView, type TaskSubViewEntry } from "./taskViews";
import styles from "./checkList.module.css";

function StateIcon({ state }: { state: CheckState }) {
  const tx = useTx();
  switch (state) {
    case "running":
      return <Spinner size={14} />;
    case "passed":
      return <Icon name="check" size={16} className={styles.passed} label={tx("Passed")} />;
    case "failed":
      return <Icon name="problems" size={16} className={styles.wrong} label={tx("Failed")} />;
    case "noRunner":
      return <Icon name="warning" size={16} className={styles.warned} label={tx("It can't be tried here")} />;
    case "notRun":
      return <i className={styles.ring} />;
  }
}

/** Where a line leads, when there is something to see there. */
function placeOf(
  { opens }: Did,
  task: number,
  views: readonly TaskSubViewEntry[],
): { tip: string; open: () => Promise<unknown> } | null {
  const has = (id: TaskSubView) => views.some((v) => v.id === id);
  if (!opens) return null;
  if ("proof" in opens)
    return { tip: "Open Proof", open: () => executeAction("factory.task.proof", { proof: opens.proof }) };
  if ("candidate" in opens)
    return has("changes")
      ? {
          tip: "Open Changes",
          open: () => openTaskSubView(task, "changes", { letter: opens.candidate, against: null }),
        }
      : null;
  return has("checks")
    ? { tip: "Open Checks", open: () => openTaskSubView(task, "checks", { check: opens.check }) }
    : null;
}

function Line({ did, task }: { did: Did; task: number }) {
  const tx = useTx();
  const place = placeOf(did, task, useTaskSubViews());
  const text = (
    <>
      <RoleFace role={did.role} size={16} />
      <span className={styles.text}>
        <CodeText>{did.text}</CodeText>
      </span>
      {did.atMs !== null && <time>{clock(did.atMs)}</time>}
    </>
  );
  return (
    <li>
      {place ? (
        <button type="button" onClick={() => void place.open()} {...tooltipAttrs(tx(place.tip), undefined, true)}>
          {text}
        </button>
      ) : (
        <div>{text}</div>
      )}
    </li>
  );
}

function Row({
  check,
  state,
  detail,
  factory,
}: {
  check: TaskCheck;
  state: CheckState;
  detail: TaskDetail;
  factory: FactorySnapshot;
}) {
  const tx = useTx();
  const id = useId();
  const did = didFor(check, detail, factory);
  const [open, setOpen] = useState(false);
  const last = did.at(-1);
  // One that went wrong says why without being opened.
  const why = !open && (state === "failed" || state === "noRunner") ? last : undefined;
  const tip = !did.length
    ? tx("Nothing done for it yet")
    : open
      ? tx("Hide what was done")
      : tx("Show what each agent did");
  return (
    <li data-check={state}>
      <button
        type="button"
        className={styles.row}
        aria-expanded={did.length ? open : undefined}
        aria-controls={open ? id : undefined}
        aria-disabled={!did.length || undefined}
        onClick={() => did.length && setOpen(!open)}
        {...tooltipAttrs(tip, undefined, true)}
      >
        <StateIcon state={state} />
        <span className={styles.text}>
          <CodeText>{check.text}</CodeText>
        </span>
        {!open && !why && (
          <span className={styles.faces}>
            {facesOf(did).map((role) => (
              <RoleFace key={role} role={role} size={16} />
            ))}
          </span>
        )}
        {!open && !why && <time>{last?.atMs != null && clock(last.atMs)}</time>}
      </button>
      {open && (
        <ul id={id} className={styles.did}>
          {did.map((d) => (
            <Line key={d.key} did={d} task={detail.card.id} />
          ))}
        </ul>
      )}
      {why && (
        <ul className={styles.did}>
          <Line did={why} task={detail.card.id} />
        </ul>
      )}
    </li>
  );
}

export function CheckList({ detail, factory }: { detail: TaskDetail; factory: FactorySnapshot }) {
  const tx = useTx();
  const works = worksOf(detail);
  if (!works.length) return null;
  const passed = works.filter((w) => w.state === "passed").length;
  const failed = works.filter((w) => w.state === "failed").length;
  const again = detail.landing?.suitePassed ?? null;
  const all = detail.landing?.suiteTotal ?? again;
  return (
    <section className={styles.checks} aria-label={tx("Checks")}>
      <header>
        <h2>
          {closedOnWord(detail.card)
            ? tx("Checks")
            : detail.card.state === "done"
              ? tx("What works now")
              : tx("When this is done")}
        </h2>
        <small className={failed ? styles.failed : undefined}>
          {failed ? tx`${passed} of ${works.length}, ${failed} failed` : tx`${passed} of ${works.length}`}
        </small>
      </header>
      <ul className={styles.list}>
        {works.map(({ check, state }) => (
          <Row key={check.id} check={check} state={state} detail={detail} factory={factory} />
        ))}
      </ul>
      {again !== null && <p>{tx`Tried again with everything else: ${again} of ${all} passed`}</p>}
    </section>
  );
}
