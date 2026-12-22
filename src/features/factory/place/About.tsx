/** In the Lead's message box, over the text: what the message goes with. Each can be left out. */
import { useTx } from "@/platform/i18n";
import type { TalkQuote } from "@/platform/ipc";
import { Icon, IconButton, tooltipAttrs } from "@/ui";
import { dropPage, dropQuote, type Page } from "./context";
import styles from "./about.module.css";

export function About({ page, quote }: { page: Page | null; quote: TalkQuote | null }) {
  const tx = useTx();
  if (!page && !quote) return null;
  return (
    <div className={styles.about}>
      {quote && (
        <div className={styles.quote} role="group" aria-label={tx("You ask about this")}>
          <Icon name="toolwindow-comments" size={12} />
          <span {...tooltipAttrs(quote.text, undefined, true)}>{quote.label}</span>
          <IconButton icon="close" size="small" iconSize={12} title="Remove" onClick={dropQuote} />
        </div>
      )}
      {page && (
        <div className={styles.page} role="group" aria-label={tx("The Lead sees what is on your screen")}>
          <Icon name="eye" size={12} />
          <span {...tooltipAttrs(tx("The Lead sees what is on your screen"), undefined, true)}>{page.label}</span>
          <IconButton icon="close" size="small" iconSize={12} title="Leave It Out" onClick={() => dropPage(page)} />
        </div>
      )}
    </div>
  );
}
