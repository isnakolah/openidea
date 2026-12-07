/** Moves the focus to the first answer of the request a just-opened conversation waits on. */
import styles from "./Session.module.css";

const ANSWER = [
  `.${styles.trayAsk} .${styles.permissionOption}:not(:disabled)`,
  `.${styles.questionCardPinned} input:not(:disabled)`,
  `.${styles.questionCardPinned} button:not(:disabled)`,
].join(", ");

/** Looks for the answer for up to `timeoutMs` while the conversation mounts and loads. */
export function focusPendingAnswer(timeoutMs = 2000): () => void {
  const until = performance.now() + timeoutMs;
  let frame = 0;
  const attempt = () => {
    const active = document.activeElement;
    const session = active instanceof Element ? active.closest(`.${styles.session}`) : null;
    const answer = session?.querySelector<HTMLElement>(ANSWER) ?? document.querySelector<HTMLElement>(ANSWER);
    if (answer) {
      answer.focus({ preventScroll: false });
      return;
    }
    if (performance.now() < until) frame = requestAnimationFrame(attempt);
  };
  frame = requestAnimationFrame(attempt);
  return () => cancelAnimationFrame(frame);
}
