/** What happened with the review on this board and what was said about it. */
import { useId } from "react";
import { useTx } from "@/platform/i18n";
import type { Message } from "@/platform/ipc";
import { Icon } from "@/ui";
import { MessageText, ProofTag, Say } from "../shared/Message";
import { TO_REVIEWER } from "./review";
import styles from "./ReviewPage.module.css";

export function ReviewTalk({ messages }: { messages: readonly Message[] }) {
  const tx = useTx();
  const title = useId();
  // The factory's request to the Reviewer is how it works, not something that happened.
  const shown = messages.filter((m) => !(m.author === "Factory" && m.kind === "handoff"));
  if (!shown.length) return null;
  return (
    <section className={styles.section} aria-labelledby={title}>
      <header>
        <h2 id={title}>{tx("Activity")}</h2>
      </header>
      <ol className={styles.talk}>
        {shown.map(({ id, author, text, atMs, proof }) => {
          if (author === "Factory")
            return (
              <li key={id} className={styles.event}>
                <Icon name="code-link" size={14} />
                <span>
                  <MessageText text={text} />
                </span>
              </li>
            );
          const you = author === "You";
          return (
            <li key={id} data-said={id} data-own={you || undefined}>
              <Say author={author} atMs={atMs} message={id}>
                <div>
                  <MessageText text={you && text.startsWith(TO_REVIEWER) ? text.slice(TO_REVIEWER.length) : text} />
                </div>
                {proof.length > 0 && (
                  <div className={styles.files}>
                    {proof.map((p) => (
                      <ProofTag key={p.digest} proof={p} />
                    ))}
                  </div>
                )}
              </Say>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
