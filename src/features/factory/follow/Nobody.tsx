/** Nothing to look at now: what comes next, and the way back into what was done. */
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button, Icon } from "@/ui";
import { nameOf } from "../shared/names";
import { openTask } from "../task/open";
import { openTaskSubView } from "../task/taskViews";
import styles from "./follow.module.css";
import type { Target } from "./kind";

/** The team's task that was worked on last and still has a page. */
const lastOf = ({ cards }: FactorySnapshot) =>
  cards
    .filter((c) => c.state !== "planned" && !c.mirror && !c.own && !c.review)
    .reduce<(typeof cards)[number] | null>((a, b) => (a && a.sinceMs > b.sinceMs ? a : b), null);

export function Nobody({ factory, fixed, onPick }: NobodyProps) {
  const tx = useTx();
  const { paused, cards } = factory;
  const planned = cards.filter((c) => c.state === "planned" && !c.mirror && !c.own);
  const next = planned.find((c) => c.next) ?? planned[0];
  const last = lastOf(factory);
  return (
    <div className={styles.nobody} data-follow-nobody="">
      <Icon name="follow" size={24} />
      <h2>{paused ? tx("The factory is paused") : tx("Nobody is working right now")}</h2>
      <p>
        {paused
          ? tx("Every step so far is saved. Builders go on where they stopped.")
          : planned.length === 0
            ? tx("Nothing is planned.")
            : planned.length === 1
              ? tx("1 task is planned.")
              : tx`${planned.length} tasks are planned.`}
      </p>
      <div className={styles.nobodyActions}>
        {paused && !fixed && (
          <Button variant="primary" data-page-first="" onClick={() => void executeAction("factory.resume")}>
            Resume
          </Button>
        )}
        {!paused && next && (
          <Button variant="primary" data-page-first="" onClick={() => void openTask(next.id)}>
            {tx`Open ${nameOf(next)}`}
          </Button>
        )}
        {last && (
          <Button onClick={() => onPick({ type: "task", task: last.id })}>{tx`Look Back at ${nameOf(last)}`}</Button>
        )}
      </div>
    </div>
  );
}
interface NobodyProps {
  factory: FactorySnapshot;
  fixed: boolean;
  onPick: (target: Target) => void;
}

/** A task without a single step. `gone`: they went with its folder. */
export function NoSteps({ task, gone }: { task: number; gone: boolean }) {
  const tx = useTx();
  return (
    <div className={styles.nobody} data-follow-nosteps="">
      <Icon name="follow" size={24} />
      <p>
        {gone
          ? tx("Its steps went with its folder. The activity stays.")
          : tx("No steps were kept for it. The activity tells what happened.")}
      </p>
      <div className={styles.nobodyActions}>
        <Button data-page-first="" onClick={() => void openTaskSubView(task, null)}>
          Open the Activity
        </Button>
      </div>
    </div>
  );
}
