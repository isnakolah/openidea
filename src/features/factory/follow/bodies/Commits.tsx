/** What the Committer made of the hand-over: the commits, and what stays out of them and why. */
import { useId } from "react";
import { useTx } from "@/platform/i18n";
import type { LeftReason } from "@/platform/ipc";
import { Icon, type IconName } from "@/ui";
import { worded } from "../../shared/hostWords";
import type { StepBody } from "../types";
import styles from "../follow.module.css";

const ICONS: Record<LeftReason, IconName> = {
  made: "optimize-prompt",
  generated: "settings",
  notPartOfTask: "swap-panels",
  onlySpaces: "swap-panels",
  yours: "role-person",
  secret: "lock",
  eitherWay: "bell",
  tooLarge: "settings",
};

export function Commits({ body }: { body: StepBody }) {
  const tx = useTx();
  const head = useId();
  return (
    <>
      <ul className={styles.commits}>
        {body.commits.map(({ subject, files }, i) => (
          // oxlint-disable-next-line react/no-array-index-key -- two commits may have one subject
          <li key={`${i}:${subject}`}>
            <div className={styles.subject}>
              <Icon name="commit" size={16} />
              <b>{subject}</b>
            </div>
            {files.map(({ path, added, removed }) => (
              <div key={path} className={styles.commitFile}>
                <span className={styles.path}>{path}</span>
                {!!added && <span className={styles.good}>+{added}</span>}
                {!!removed && <span className={styles.gone}>{`\u2212${removed}`}</span>}
              </div>
            ))}
          </li>
        ))}
      </ul>
      {body.left.length > 0 && (
        <section aria-labelledby={head}>
          <h3 id={head} className={styles.leftHead}>
            {tx("What stays out")}
          </h3>
          <ul className={styles.left}>
            {body.left.map(({ path, reason, why }) => (
              <li key={path}>
                <Icon name={ICONS[reason]} size={16} />
                <span className={styles.path}>{path}</span>
                <span className={styles.why}>{worded(why)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
