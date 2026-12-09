import { useTx } from "@/platform/i18n";
import { Icon } from "@/ui";
import type { ChatCardProps } from "@/workbench/contributions";
import { CardFrame } from "./CardFrame";
import { readCommits } from "./data";
import styles from "./WorkflowCards.module.css";

function FileCount({ count }: { count: number }) {
  const t = useTx();
  return <span className={styles.caption}>{count === 1 ? t("1 file") : t`${count} files`}</span>;
}

/** The commits the PR will carry, each with how many files it changes. */
export function CommitsCard(props: ChatCardProps) {
  const t = useTx();
  const data = readCommits(props.card.data);
  if (!data) return props.fallback;
  const count = data.commits.length;
  return (
    <CardFrame
      props={props}
      title={props.card.title ?? t("Commits")}
      caption={count === 1 ? t("1 commit") : t`${count} commits`}
    >
      <ul className={styles.commits}>
        {data.commits.map((c, i) => (
          <li key={c.sha ?? i} className={styles.commit}>
            <Icon name="commit" size={14} className={styles.commitIcon} />
            {c.sha && (
              <span className={styles.code} title={c.sha}>
                {c.sha.slice(0, 8)}
              </span>
            )}
            <span className={styles.commitSubject} title={c.body ?? c.subject}>
              {c.subject}
            </span>
            {c.files !== undefined && <FileCount count={c.files} />}
          </li>
        ))}
      </ul>
    </CardFrame>
  );
}
