/**
 * The row of the page the agents' tab shows, drawn beside the tab's views so that no page has two
 * rows of controls. Anywhere else it stays where the page put it.
 */
import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePaneShown } from "@/ui/paneShown";

/** `undefined`: the page is not in the agents' tab; `null`: the tab has not drawn its row yet. */
const Slot = createContext<HTMLElement | null | undefined>(undefined);

export const AgentsBarProvider = Slot.Provider;

/** Whether the page is in the agents' tab, which already says what is picked and leads back. */
export const useInAgentsTab = (): boolean => useContext(Slot) !== undefined;

export function AgentsBar({ children }: { children: ReactNode }) {
  const slot = useContext(Slot);
  const shown = usePaneShown();
  if (slot === undefined) return children;
  return slot && shown ? createPortal(children, slot) : null;
}
