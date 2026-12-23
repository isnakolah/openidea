/** The words of a rule as they stand: code, tasks and tickets, and addresses by their host. */
import { tooltipAttrs, Icon } from "@/ui";
import { refsOf } from "../../shared/message-blocks";
import { taskName } from "../../shared/names";
import { inLine, refOf } from "../../shared/ui";
import styles from "./rules.module.css";

const MARKS = /(`[^`\n]+`|https?:\/\/[^\s`]*[^\s`.,;:!?)\]”"'])/g;

function hostOf(address: string): string {
  try {
    return new URL(address).host || address;
  } catch {
    return address;
  }
}

/** `plain`: one line inside something that is pressed as a whole, so nothing in it is a link. */
export function RuleText({ children: text, plain }: { children: string; plain?: boolean }) {
  return text.split(MARKS).map((part, i) => {
    if (i % 2 === 0) {
      const spans = refsOf(part);
      const words = inLine(spans, (s) => {
        const written = s.type === "mention" ? `@${s.text}` : "text" in s ? s.text : "";
        if (!plain) return refOf(s) ?? written;
        return s.type === "task" ? taskName(Number(s.text)) : written;
      });
      // oxlint-disable-next-line react/no-array-index-key -- the same words can come twice in one text
      return <span key={i}>{words}</span>;
    }
    if (part.startsWith("`"))
      return (
        // oxlint-disable-next-line react/no-array-index-key -- as above
        <code key={i} className={styles.code}>
          {part.slice(1, -1)}
        </code>
      );
    // oxlint-disable-next-line react/no-array-index-key -- as above
    if (plain) return <span key={i}>{hostOf(part)}</span>;
    return (
      // oxlint-disable-next-line react/no-array-index-key -- as above
      <a key={i} href={part} className={styles.address} {...tooltipAttrs(part, undefined, true)}>
        {hostOf(part)}
        <Icon name="external-link" size={12} />
      </a>
    );
  });
}
