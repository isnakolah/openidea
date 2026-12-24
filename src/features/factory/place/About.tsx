/** In the Lead's message box, over the text: what the message goes with. Each can be left out. */
import { useTx } from "@/platform/i18n";
import type { TalkQuote } from "@/platform/ipc";
import { ContextChip, ContextLine } from "../shared/ContextChip";
import { withNames } from "../shared/names";
import { dropPage, dropQuote, type Page } from "./context";

export function About({ page, quote }: { page: Page | null; quote: TalkQuote | null }) {
  const tx = useTx();
  if (!page && !quote) return null;
  const seen = tx("The Lead sees what is on your screen");
  return (
    <ContextLine>
      {page && (
        <ContextChip
          icon="eye"
          title={page.label}
          tip={seen}
          aria-label={seen}
          dropLabel={tx("Leave It Out")}
          onDrop={() => dropPage(page)}
        />
      )}
      {quote && (
        <ContextChip
          icon="toolwindow-comments"
          title={`${withNames(quote.label)}: ${withNames(quote.text)}`}
          aria-label={tx("You ask about this")}
          dropLabel={tx("Remove")}
          onDrop={dropQuote}
        />
      )}
    </ContextLine>
  );
}
