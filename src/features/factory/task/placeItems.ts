/** What can be started in the place of one task only: its API flows and its acceptance checks. */
import { createElement } from "react";
import { executeAction } from "@/platform/actions";
import { t, tx } from "@/platform/i18n";
import type { TaskDetail } from "@/platform/ipc";
import { Icon } from "@/ui";
import { registerPlaceItems, type PlaceItem, type WorkPlace } from "@/workbench/contributions";
import { useFactory } from "../store";
import { flowsOf } from "./flows";
import { registerWaitingStarts } from "./waitingStarts";

/** The task of a place: its own, or the review of the pull request it shows. */
function taskOfPlace(place: Pick<WorkPlace, "id" | "task">): number | null {
  if (place.task !== null) return place.task;
  const request = /^pr:(\d+)$/.exec(place.id)?.[1];
  if (!request) return null;
  return useFactory.getState().factory?.cards.find((c) => c.review?.pullRequest === Number(request))?.id ?? null;
}

const icon = (name: string) => createElement(Icon, { name, size: 14 });

function itemsOf(detail: TaskDetail): PlaceItem[] {
  const task = detail.card.id;
  const items = flowsOf(detail).map((flow): PlaceItem => ({
    id: `flow:${task}:${flow.file}`,
    icon: icon("api-flow"),
    label: flow.title,
    detail: t("factory.only.flow", { count: flow.steps.length }),
    // Its view shows how the run goes, so it is there before the first step.
    run: () =>
      void executeAction("factory.flows.show", { task, path: flow.file }).then(
        (shown) => shown && executeAction("factory.flows.run", { task, file: flow.file }),
      ),
  }));
  if (detail.checks.length)
    items.push({
      id: `checks:${task}`,
      icon: icon("test-passed"),
      label: tx("Acceptance checks"),
      detail: t("factory.only.criteria", { count: detail.checks.length }),
      // While the factory would refuse to run them, their view opens and says how they stand.
      run: () =>
        void executeAction("factory.task.checks", { task }).then(
          (shown) => shown && executeAction("factory.checks.rerun", { task }),
        ),
    });
  return items;
}

/** Only what was read already: `factory.starts.follow` reads the task of the place that is shown. */
function taskPlaceItems(place: WorkPlace): readonly PlaceItem[] {
  if (place.isProject || !useFactory.getState().factory) return [];
  const task = taskOfPlace(place);
  const detail = task === null ? undefined : useFactory.getState().details.get(task);
  return detail ? itemsOf(detail) : [];
}

export function registerTaskPlaceItems(): () => void {
  const offs = [registerPlaceItems(taskPlaceItems), registerWaitingStarts(taskOfPlace)];
  return () => offs.forEach((off) => off());
}
