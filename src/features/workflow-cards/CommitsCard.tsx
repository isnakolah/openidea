import { useState } from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { absolutePath } from "@/platform/plannedCommits";
import { Icon } from "@/ui";
import { ChatCardFrame, type ChatCardButton } from "@/workbench/ChatCard";
import type { ChatCardProps } from "@/workbench/contributions";
import { commitsTitle } from "./asks";
import { COMMIT_ACTION, COMMIT_AND_PUSH_ACTION } from "./commitActions";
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
 * The commits the PR will carry; one that lists its files shows them alone in Changes to push.
 * While some are only planned it asks to make them: Commit, or Commit and Push.
 */
export function CommitsCard(props: ChatCardProps) {
  const t = useTx();
  const [selected, setSelected] = useState<number | null>(null);
  const data = readCommits(props.card.data);
  if (!data) return props.fallback;
  const asking = props.card.state !== "dismissed" && plansCommits(data);
  const docked = props.surface === "dock";
  const shown = data.commits.flatMap((commit, i) => (docked && asking && commit.sha ? [] : [{ commit, i }]));
  const count = data.commits.length;
  const made = data.commits.filter((c) => c.sha).length;
  const buttons: ChatCardButton[] = asking
    ? [
        {
          id: COMMIT_ACTION,
          label: t("Commit"),
          kind: "main",
          run: () => props.runAction(COMMIT_ACTION, { name: "Commit", note: "make the planned commits" }),
        },
        {
          id: COMMIT_AND_PUSH_ACTION,
          label: t("Commit and Push"),
          kind: "variant",
          run: () =>
            props.runAction(COMMIT_AND_PUSH_ACTION, {
              name: "Commit and Push",
              note: "make the planned commits and push the branch",
            }),
        },
      ]
    : [];
  return (
    <ChatCardFrame
      props={props}
      title={props.card.title ?? (count === 1 ? t("1 commit") : t`${count} commits`)}
      ask={asking ? commitsTitle(shown.length) : undefined}
      figure={made === count ? t("Made") : t("Planned")}
      tone={made === count ? "good" : undefined}
      icon="commit"
      buttons={buttons}
    >
      <ul className={styles.commits}>
        {shown.map(({ commit, i }) => (
          <li key={commit.sha ?? i}>
            <CommitRow
              commit={commit}
              selected={selected === i}
              onSelect={
                commit.paths?.length
                  ? () => {
                      setSelected(i);
                      void executeAction(CHANGES_TO_PUSH_ACTION, {
                        only: commit.paths!.map((p) => absolutePath(props.cwd, p)),
                        label: commit.subject,
                        task: props.task,
                      });
                    }
                  : undefined
              }
            />
          </li>
        ))}
      </ul>
    </ChatCardFrame>
  );
}
