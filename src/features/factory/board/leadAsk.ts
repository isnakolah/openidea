/** Takes something to the Lead: a comment, a finding, a step of a flow, a design. */
import { openBox, useBox, type Asked } from "../place/context";

interface Quoted {
  label: string;
  text: string;
  task?: number | null;
  what?: Asked;
}

/**
 * Opens the Lead's window with a quote over its message box, and the caret in the box. The next
 * message carries `text` and the task it belongs to.
 */
export function askLeadAbout({ label, text, task = null, what }: Quoted): void {
  useBox.setState({ quote: { label, text, task }, asked: what ?? null, of: null });
  openBox();
}
