/** A decision in a task's activity: the line everybody has, and a reply that goes into the page's own box. */
import { memo } from "react";
import type { TaskDetail } from "@/platform/ipc";
import type { Decided } from "../shared/decisionWords";
import { DecisionLine } from "../shared/DecisionLine";
import activity from "./Activity.module.css";
import { attach } from "./activityState";
import type { HistoryLine } from "./historyLines";

interface DecisionRowProps {
  decided: Decided;
  line: HistoryLine;
  detail: TaskDetail;
  /** The factory only shows its record here. */
  reading: boolean;
}

export const DecisionRow = memo(function DecisionRow({ decided, line, detail, reading }: DecisionRowProps) {
  const task = detail.card.id;
  return (
    <DecisionLine
      className={activity.history}
      decided={decided}
      detail={detail}
      task={task}
      atMs={line.atMs}
      kind={line.kind}
      reading={reading}
      onReply={(text) =>
        attach(task, {
          place: "history",
          of: decided.message ?? decided.change?.id ?? line.id,
          who: line.who,
          text,
          source: null,
        })
      }
    />
  );
});
