/**
 * The review belongs to the repository, its tab to one window: when the frame swaps to another
 * checkout's window, the tab comes along, until the person closes it.
 */
import { maybeEditorService } from "@/workbench/contributions";
import { useSetup } from "./store";

export const SETUP_TAB = { kind: "factory.setup", key: "factory.setup" };

/** The review whose tab the person has open; every window of this app reads it. */
const WANTED = "factory.setup.tab";

const wanted = (): string | null => {
  try {
    return localStorage.getItem(WANTED);
  } catch {
    return null;
  }
};

export function wantTab(id: string) {
  try {
    localStorage.setItem(WANTED, id);
  } catch {
    // Storage unavailable: the tab stays in its own window only.
  }
}

export function dropTab() {
  try {
    localStorage.removeItem(WANTED);
  } catch {
    // As above.
  }
}

/** Opens the tab in this window while it is shown and its review is the one the person has open. */
export function followTab(): () => void {
  const check = () => {
    const { setup } = useSetup.getState();
    if (!setup || wanted() !== setup.id || document.visibilityState === "hidden") return;
    const editor = maybeEditorService();
    if (!editor || editor.openTabs?.().some((t) => t.input.key === SETUP_TAB.key)) return;
    void editor.openInput(SETUP_TAB, { preview: false });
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
