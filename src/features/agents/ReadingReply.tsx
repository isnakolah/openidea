/**
 * A long agent reply's footer: its word count and "Open as document", which opens it as a Read
 * view tab through the Markdown viewer's action. Replies themselves keep the chat's typography.
 */
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { Button } from "@/ui";
import styles from "./ReadingReply.module.css";

/** A reply this long (in words) counts as long: its footer offers "Open as document". */
export const LONG_REPLY_WORDS = 200;

export function wordCount(text: string): number {
  return text.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu)?.length ?? 0;
}

/** "420 words · Open as document" for a long reply; nothing for a short one. */
export function LongReplyFooter({ text, cwd, task }: { text: string; cwd: string; task: string }) {
  const words = wordCount(text);
  if (words < LONG_REPLY_WORDS) return null;
  return (
    <>
      <span className={styles.words}>{tx`· ${words} words`}</span>
      <Button
        size="small"
        icon="document"
        className={styles.openAsDocument}
        onClick={() => void executeAction("markdown.openAsDocument", { text, cwd, task })}
      >
        Open as document
      </Button>
    </>
  );
}
