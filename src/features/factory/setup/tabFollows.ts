/**
 * The setup belongs to the repository, its tab to one window: when the frame swaps to another
 * checkout's window, the tab comes along, until the person closes it.
 */
import { maybeEditorService } from "@/workbench/contributions";
import { BOARD, tabInput } from "../board/tabs";
import { isUnaccepted, useSetup } from "./store";
import { wantedTab } from "./wanted";

/** The review of a project made from an idea; an existing project is set up on the Work tab. */
export const SETUP_TAB = { kind: "factory.setup", key: "factory.setup" };

/** Opens the tab in this window while it is shown and its setup is the one the person has open. */
export function followTab(): () => void {
  const check = () => {
    const { setup } = useSetup.getState();
    if (!isUnaccepted(setup) || wantedTab() !== setup.id || document.visibilityState === "hidden") return;
    const input = setup.idea === null ? tabInput(BOARD) : SETUP_TAB;
    const editor = maybeEditorService();
    const isOpen = (key: string) => editor?.openTabs?.().some((t) => t.input.key === key);
    if (!editor || isOpen(input.key)) return;
    // Left open by a version that set up every project there.
    if (input !== SETUP_TAB && isOpen(SETUP_TAB.key)) void editor.closeInput?.(SETUP_TAB.key);
    void editor.openInput(input, { preview: false });
  };
  const off = useSetup.subscribe((s, before) => {
    if (s.setup?.id !== before.setup?.id) check();
  });
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", check);
  check();
  return () => {
    off();
    window.removeEventListener("focus", check);
    document.removeEventListener("visibilitychange", check);
  };
}
