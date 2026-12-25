/** How sure a connection is: both ends read, one end, the person's word, or nobody at the other end. */
import clsx from "clsx";
import type { ReactNode } from "react";
import { tx, useTx } from "@/platform/i18n";
import { Icon, tooltipAttrs } from "@/ui";
import type { LinkMark } from "../../shared/networkTypes";
import styles from "./marks.module.css";

const WORDS: Readonly<Record<LinkMark, string>> = {
  both: "Read at both ends",
  half: "Read at one end only",
  you: "You said so",
  none: "No owner found",
};

/** The words of a mark, translated. */
export const markWords = (mark: LinkMark): string => tx(WORDS[mark]);

const Drawn = ({ children }: { children: ReactNode }) => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

const MARKS: Readonly<Record<LinkMark, ReactNode>> = {
  both: (
    <Drawn>
      <circle cx="4.25" cy="8" r="2.75" fill="currentColor" stroke="none" />
      <circle cx="11.75" cy="8" r="2.75" fill="currentColor" stroke="none" />
      <path strokeWidth="1.5" d="M4 8H12" />
    </Drawn>
  ),
  half: (
    <Drawn>
      <circle cx="4.25" cy="8" r="2.75" fill="currentColor" stroke="none" />
      <circle cx="11.75" cy="8" r="2.25" strokeDasharray="1.6 1.6" />
      <path d="M7 8H9" />
    </Drawn>
  ),
  you: <Icon name="api-person" size={14} />,
  none: (
    <Drawn>
      <circle cx="8" cy="8" r="5.75" strokeDasharray="2 2" />
      <path strokeWidth="1.5" d="M6.5 6.4A1.6 1.6 0 1 1 8 8.2V8.9" />
      <circle cx="8" cy="11" r=".9" fill="currentColor" stroke="none" />
    </Drawn>
  ),
};

export function ConnectionMark({ mark, className }: { mark: LinkMark; className?: string }) {
  const words = useTx()(WORDS[mark]);
  return (
    <span
      role="img"
      aria-label={words}
      className={clsx(styles.mark, className)}
      data-mark={mark}
      {...tooltipAttrs(words, undefined, true)}
    >
      {MARKS[mark]}
    </span>
  );
}
