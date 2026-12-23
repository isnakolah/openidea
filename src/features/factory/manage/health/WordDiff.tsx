/** The words a rule has beside the words it would have; what differs is struck out or underlined, not only coloured. */
import { Fragment, useMemo } from "react";
import { useTx } from "@/platform/i18n";
import { RuleText } from "./RuleText";
import { compare, type Words } from "./words";
import styles from "./rules.module.css";

function Side({ parts, as: Mark }: { parts: readonly Words[]; as: "del" | "ins" }) {
  return parts.map(({ text, changed }, i) => (
    // oxlint-disable-next-line react/no-array-index-key -- parts have no identity but their place
    <Fragment key={i}>
      {i > 0 && " "}
      {changed ? (
        <Mark className={styles.changed}>
          <RuleText>{text}</RuleText>
        </Mark>
      ) : (
        <RuleText>{text}</RuleText>
      )}
    </Fragment>
  ));
}

export function WordDiff({ before, after }: { before: string; after: string }) {
  const tx = useTx();
  const parts = useMemo(() => compare(before, after), [before, after]);
  return (
    <div className={styles.two}>
      <div className={styles.words}>
        <span>{tx("Now")}</span>
        <p>
          <Side parts={parts.before} as="del" />
        </p>
      </div>
      <div className={styles.words} data-new="">
        <span>{tx("New wording")}</span>
        <p>
          <Side parts={parts.after} as="ins" />
        </p>
      </div>
    </div>
  );
}
