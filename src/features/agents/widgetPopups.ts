/** Which of the agent widget's popups is open: the launcher or the activity card, never both. */
import { create } from "zustand";
import { openHome } from "./store";

interface WidgetPopups {
  launcher: boolean;
  /** `hover`: opened by resting the pointer on the widget; it closes when the pointer leaves. */
  card: false | "click" | "hover";
}

export const useWidgetPopups = create<WidgetPopups>(() => ({ launcher: false, card: false }));

/** Whether the widget is on screen (the toolbar may hide it, or the window be too narrow). */
let widgetShown: () => boolean = () => false;

export function registerWidget(shown: () => boolean): () => void {
  widgetShown = shown;
  return () => {
    if (widgetShown === shown) widgetShown = () => false;
    useWidgetPopups.setState({ launcher: false, card: false });
  };
}

export const closeWidgetPopups = () => useWidgetPopups.setState({ launcher: false, card: false });

/**
 * New Task (⇧⌘I): the launcher under the widget; pressed again while it is open, the full
 * New Agent Task page with the same draft. Without the widget on screen, the page; a `prompt`
 * pre-fills the page.
 */
export function newTask(prompt?: string) {
  if (prompt !== undefined || useWidgetPopups.getState().launcher || !widgetShown()) {
    closeWidgetPopups();
    openHome(prompt);
    return;
  }
  useWidgetPopups.setState({ launcher: true, card: false });
}

/** The activity card, opened from the keyboard or a click: it takes the focus. */
export function toggleActivity() {
  const { card } = useWidgetPopups.getState();
  if (card === "click") {
    useWidgetPopups.setState({ card: false });
    return;
  }
  if (!widgetShown()) return;
  useWidgetPopups.setState({ launcher: false, card: "click" });
}
