import { useTx } from "@/platform/i18n";
import { Button, Icon } from "@/ui";
import type { ChatCardProps } from "@/workbench/contributions";
import { CardFrame } from "./CardFrame";
import { COMMIT_ACTION, COMMIT_AND_PUSH_ACTION, useIsCommitting } from "./commitActions";
import { plansCommits, readCommits } from "./data";
import styles from "./WorkflowCards.module.css";

function FileCount({ count }: { count: number }) {
  const t = useTx();
  return <span className={styles.caption}>{count === 1 ? t("1 file") : t`${count} files`}</span>;
}

/**
 * The commits the PR will carry, each with how many files it changes. While some are only
 * planned, Commit and Commit and Push make them.
 */
export function CommitsCard(props: ChatCardProps) {
  const t = useTx();
  const committing = useIsCommitting(props.task, props.card.id);
  const data = readCommits(props.card.data);
  if (!data) return props.fallback;
  const count = data.commits.length;
  const buttons = props.card.state !== "dismissed" && plansCommits(data) && (
    <>
      <Button
        size="small"
        disabled={committing}
        onClick={() => props.runAction(COMMIT_ACTION, { name: "Commit", note: "make the planned commits" })}
      >
        {t("Commit")}
      </Button>
      <Button
        size="small"
        disabled={committing}
        onClick={() =>
          props.runAction(COMMIT_AND_PUSH_ACTION, {
            name: "Commit and Push",
            note: "make the planned commits and push the branch",
          })
        }
      >
        {t("Commit and Push")}
      </Button>
    </>
  );
  return (
    <CardFrame
      props={props}
      title={props.card.title ?? t("Commits")}
      caption={count === 1 ? t("1 commit") : t`${count} commits`}
      buttons={buttons}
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
