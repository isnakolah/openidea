/** A part of Health that is one list of rows. */
import type { ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import { mo } from "@/ui";
import { Part } from "./Part";
import styles from "./row.module.css";

export function RowList({
  id,
  title,
  fact,
  list,
  children,
  after,
}: {
  id?: string;
  title: string;
  fact?: string;
  /** What the list is to the motion: a row that turns up in another one travels there. */
  list: string;
  /** The rows. */
  children: ReactNode;
  after?: ReactNode;
}) {
  const tx = useTx();
  return (
    <Part title={title} fact={tx(fact)}>
      <ul id={id} className={styles.list} {...mo(`hlist:${list}`, undefined, { size: true, list })}>
        {children}
      </ul>
      {after}
    </Part>
  );
}
