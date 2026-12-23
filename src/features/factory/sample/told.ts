/** What a scene says in the status bar, and what it keeps quiet about. */
import { executeAction } from "@/platform/actions";
import { t, tx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { notifications } from "@/workbench/contributions";

/** The questions of `factory` were told before: beside a closed Lead's window each would be news. */
export function alreadyTold({ projectId, decisions }: FactorySnapshot): void {
  localStorage.setItem("factory.told", JSON.stringify(decisions.map((d) => `${projectId}/${d.id}:${d.revision}`)));
}

/** As the board says it when starts wait at the limit. */
export const memoryAtLimit = (): void =>
  notifications().notify({
    level: "warning",
    key: "factory.limit",
    title: tx("Memory is at its limit"),
    body: t("factory.limit.untilStop", { count: 2 }),
    verbatim: true,
    system: false,
    actions: [
      { label: tx("Open Limits"), run: () => void executeAction("factory.manage.open", { section: "limits" }) },
    ],
  });

/**
 * As it is said after Set Aside on the card of #53. The card stands where it was, as the design shows this moment,
 * so there is nothing for Undo to bring back.
 */
export function aside53(): void {
  const name = "#53";
  notifications().notify({
    level: "info",
    title: tx`${name} is set aside.`,
    system: false,
    actions: [{ label: "Undo", undo: true, run: () => {} }],
  });
}
