/** Takes something to the Lead: a comment, a finding, lines of a file. */
import { openBox, useBox } from "../place/context";

/**
 * Opens the Lead's window with a quote over its message box, and the caret in the box. The next
 * message carries `text` and the task it belongs to.
 */
export function askLeadAbout({
  label,
  text,
  task = null,
}: {
  label: string;
  text: string;
  task?: number | null;
}): void {
  useBox.setState({ quote: { label, text, task } });
  openBox();
}
