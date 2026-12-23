/** The page of a Jira ticket by its key, for as long as it has no card: then it is that card's page. */
import { useEffect, useMemo } from "react";
import { usePaneShown } from "@/ui/paneShown";
import { maybeEditorService, type EditorInput } from "@/workbench/contributions";
import { useFactory } from "../store";
import { numberOf, type PageOf } from "./pageOf";
import type { TicketTab } from "./places";
import { OnePage } from "./TaskPage";
import { openTask } from "./open";

export function TicketTabPage({ input }: { input: EditorInput }) {
  const { key } = input.data as TicketTab;
  const shown = usePaneShown();
  const task = useFactory((s) => numberOf(s.factory, key));
  // Only the tab in front gives way: one that waits behind must not bring the task forward.
  useEffect(() => {
    if (task === null || !shown) return;
    void openTask(task).then(() => maybeEditorService()?.closeInput?.(input.key));
  }, [task, shown, input.key]);
  const page = useMemo<PageOf>(() => ({ kind: "ticket", key, card: null, dossier: null }), [key]);
  return <OnePage key={key} page={page} detail={null} tab={null} />;
}
