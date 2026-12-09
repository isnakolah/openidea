import { useState } from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { absolutePath } from "@/platform/plannedCommits";
import { Button, Icon } from "@/ui";
import type { ChatCardProps } from "@/workbench/contributions";
import { CardFrame } from "./CardFrame";
import { COMMIT_ACTION, COMMIT_AND_PUSH_ACTION, useIsCommitting } from "./commitActions";
import { plansCommits, readCommits, type Commit } from "./data";
import styles from "./WorkflowCards.module.css";

function FileCount({ count }: { count: number }) {
  const t = useTx();
  return <span className={styles.caption}>{count === 1 ? t("1 file") : t`${count} files`}</span>;
}

/** Shows only the commit's files in Changes to push. */
const CHANGES_TO_PUSH_ACTION = "vcs.changesToPush.show";

function CommitRow({ commit, selected, onSelect }: { commit: Commit; selected: boolean; onSelect?: () => void }) {
  const body = (
    <>
      <Icon name="commit" size={14} className={styles.commitIcon} />
      {commit.sha && (
        <span className={styles.code} title={commit.sha}>
          {commit.sha.slice(0, 8)}
        </span>
      )}
      <span className={styles.commitSubject} title={commit.body ?? commit.subject}>
        {commit.subject}
      </span>
      {commit.files !== undefined && <FileCount count={commit.files} />}
    </>
  );
  if (!onSelect) return <div className={styles.commit}>{body}</div>;
  return (
    <button
      type="button"
      className={clsx(styles.commit, styles.commitButton, selected && styles.commitSelected)}
      aria-pressed={selected}
      onClick={onSelect}
    >
      {body}
    </button>
  );
}

/**
 * The commits the PR will carry, each with how many files it changes; a commit that lists its
 * files shows them alone in Changes to push. While some are only planned, Commit and Commit and
 * Push make them.
 */
export function CommitsCard(props: ChatCardProps) {
  const t = useTx();
  const committing = useIsCommitting(props.task, props.card.id);
  const [selected, setSelected] = useState<number | null>(null);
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
          <li key={c.sha ?? i}>
            <CommitRow
              commit={c}
              selected={selected === i}
              onSelect={
                c.paths?.length
                  ? () => {
                      setSelected(i);
                      void executeAction(CHANGES_TO_PUSH_ACTION, {
                        only: c.paths!.map((p) => absolutePath(props.cwd, p)),
                        label: c.subject,
                        task: props.task,
                      });
                    }
                  : undefined
              }
            />
          </li>
        ))}
      </ul>
    </CardFrame>
  );
}
