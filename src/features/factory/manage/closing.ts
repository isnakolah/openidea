/** The Work tab, or the project, closes while something in the Factory view is not saved. */
import { tx } from "@/platform/i18n";
import { ask } from "@/workbench/messages";
import { changedSections, draftsOf } from "./drafts";
import { discardAll, hasUnsaved, saveAll } from "./saving";
import { titleOfSection } from "./sections";

/** `false` keeps it open. */
export async function settleUnsaved(): Promise<boolean> {
  if (!hasUnsaved()) return true;
  const names = changedSections(draftsOf()).map(titleOfSection).join(", ");
  const { button } = await ask({
    title: tx("Save your changes in Factory?"),
    body: tx`Not saved yet: ${names}.`,
    buttons: [
      { id: "discard", label: "Discard" },
      { id: "save", label: "Save" },
    ],
    focusCancel: true,
    icon: "warning",
  });
  if (button === "save") return saveAll();
  if (button !== "discard") return false;
  discardAll();
  return true;
}
