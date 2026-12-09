/**
 * The pull request draft tab (`azureDevOps.prDraft`): the agent's `prDraft` card of a session as a
 * page. The header says where the pull request goes and when the agent last updated it; the title
 * and each section (rendered Markdown, or its text under Edit) edit the same draft as the chat
 * card; "What will be pushed" lists the commits card's commits and the files changed against the
 * target, each opening in Changes to push. "Commit, push, create PR" presses the card's button.
 */
import clsx from "clsx";
import { useEffect, useId, useState } from "react";
import type { CardSection, ChangedFile, WorkflowCard } from "@/platform/ipc";
import { tx, useTx } from "@/platform/i18n";
import { call, commands, isTauri, onIdeEvent } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { Button, Checkbox, Icon, SegmentedControl, Spinner } from "@/ui";
import { ChatCardUpdated } from "@/workbench/ChatCardUpdated";
import { maybeAgentsService, type EditorInput } from "@/workbench/contributions";
import { DraftMarkdown } from "./DraftMarkdown";
import {
  CREATE_ACTION,
  createChoice,
  prDraftOfInput,
  pushBase,
  sessionCommits,
  setPrDraftTitle,
  targetName,
  type PrDraftData,
} from "./prDraftModel";
import { draftRoot, showChangesToPush } from "./prDraftOpen";
import { cardKey, setDraftEdits, useCardEdits, type DraftEdits } from "./state";
import { useSessionCards } from "./useSessionCards";
import styles from "./PrDraftTab.module.css";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const dirOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const KIND_LETTER: Partial<Record<ChangedFile["kind"], string>> = {
  added: "A",
  untracked: "A",
  deleted: "D",
  renamed: "R",
  modified: "M",
  conflicted: "C",
};

/** The files changed since the merge base with `base`, committed or not; refreshed when the repository changes. */
function useChangedFiles(root: string | null, base: string) {
  const [files, setFiles] = useState<ChangedFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!root || !isTauri()) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const mergeBase = await call(commands.vcsMergeBase(root, base, "HEAD"));
        if (!mergeBase) throw new Error(tx`The branch has no common history with ${base}`);
        const changed = await call(commands.vcsDiffWithWorktree(root, mergeBase));
        if (!live) return;
        setFiles(changed.filter((f) => f.kind !== "ignored"));
        setError(null);
      } catch (e) {
        if (live) setError(message(e));
      }
    };
    void load();
    const off = onIdeEvent("vcsChanged", () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 500);
    });
    return () => {
      live = false;
      off();
      clearTimeout(timer);
    };
  }, [root, base]);
  return { files, error };
}

function Section({
  section,
  readOnly,
  onChange,
}: {
  section: CardSection;
  readOnly: boolean;
  onChange: (text: string) => void;
}) {
  const t = useTx();
  const id = useId();
  const [mode, setMode] = useState<"preview" | "edit">("preview");
  const editing = mode === "edit" && !readOnly;
  return (
    <section className={styles.section} aria-labelledby={`${id}-h`}>
      <div className={styles.sectionHead}>
        <h2 id={`${id}-h`} className={styles.sectionTitle}>
          {section.heading}
        </h2>
        {!readOnly && (
          <SegmentedControl
            aria-label={tx`${section.heading}: Preview or Edit`}
            value={mode}
            options={[
              { value: "preview", label: "Preview" },
              { value: "edit", label: "Edit" },
            ]}
            onChange={setMode}
          />
        )}
      </div>
      {editing ? (
        <textarea
          aria-labelledby={`${id}-h`}
          className={styles.textarea}
          value={section.text}
          rows={Math.max(4, section.text.split("\n").length + 1)}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : section.text.trim() ? (
        <DraftMarkdown text={section.text} className={styles.rendered} />
      ) : (
        <p className={styles.muted}>{t("Nothing written yet")}</p>
      )}
    </section>
  );
}

function Pushed({
  task,
  cards,
  cwd,
  target,
}: {
  task: string;
  cards: readonly WorkflowCard[];
  cwd: string;
  target: string | null;
}) {
  const t = useTx();
  const commits = sessionCommits(cards);
  const root = draftRoot() ?? cwd;
  const base = pushBase(target) ?? "origin/main";
  const { files, error } = useChangedFiles(root, base);
  const [open, setOpen] = useState(false);
  const count = files?.length ?? 0;
  return (
    <section className={styles.pushed} aria-labelledby="pr-draft-pushed">
      <div className={styles.sectionHead}>
        <h2 id="pr-draft-pushed" className={styles.sectionTitle}>
          {t("What will be pushed")}
        </h2>
        <button type="button" className={styles.link} onClick={() => showChangesToPush(task, target, { focus: true })}>
          {t("Show changes to push")}
        </button>
      </div>
      {commits.length > 0 && (
        <ul className={styles.rows} aria-label={tx("Commits")}>
          {commits.map((c, i) => (
            <li key={c.sha ?? `${i}:${c.subject}`} className={styles.row}>
              <Icon name="commit" size={14} className={styles.icon} />
              <span className={c.sha ? styles.sha : styles.planned} title={c.sha ?? undefined}>
                {c.sha ? c.sha.slice(0, 8) : t("planned")}
              </span>
              <span className={styles.subject}>{c.subject}</span>
              {c.files !== null && (
                <span className={styles.muted}>{c.files === 1 ? t("1 file") : tx`${c.files} files`}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : files === null ? (
        <Spinner size={14} />
      ) : (
        <>
          <button
            type="button"
            className={styles.disclosure}
            aria-expanded={open}
            disabled={!count}
            onClick={() => setOpen((v) => !v)}
          >
            <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
            <span>{count === 1 ? t("1 changed file") : tx`${count} changed files`}</span>
            <span className={styles.muted}>{tx`vs ${base}`}</span>
          </button>
          {open && (
            <ul className={styles.rows} aria-label={tx("Changed files")}>
              {files.map((f) => (
                <li key={f.path}>
                  <button
                    type="button"
                    className={styles.file}
                    title={f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}
                    onClick={() =>
                      showChangesToPush(task, target, { focus: true, reveal: `${root.replace(/\/+$/, "")}/${f.path}` })
                    }
                  >
                    <span className={clsx(styles.kind, styles[`kind_${f.kind}`])}>{KIND_LETTER[f.kind] ?? "M"}</span>
                    <span className={styles.subject}>{nameOf(f.path)}</span>
                    <span className={styles.dir}>{dirOf(f.path)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

export function PrDraftTab({ input }: { input: EditorInput }) {
  const t = useTx();
  const ref = prDraftOfInput(input);
  const session = useSessionCards(ref?.task ?? "");
  const card =
    session && session !== "missing" ? session.cards.findLast((c) => c.id === ref?.card && c.kind === "prDraft") : null;
  const key = cardKey(ref?.task ?? "", ref?.card ?? "");
  const edits = useCardEdits((s) => s.drafts.get(key));
  const busy = useCardEdits((s) => s.busy.has(key));
  const titleId = useId();
  const jiraBase = useProjectWorkflow((s) => s.workflow?.jira?.baseUrl?.replace(/\/+$/, "") ?? null);
  const data = (card?.data ?? {}) as PrDraftData;
  const current: DraftEdits = edits ?? { title: data.title ?? "", sections: data.sections ?? [], moveToReview: true };

  useEffect(() => {
    if (card) setPrDraftTitle(input.key, current.title);
  }, [card, input.key, current.title]);

  if (!ref) return null;
  if (session === null) {
    return (
      <div className={styles.empty}>
        <Spinner />
      </div>
    );
  }
  if (session === "missing" || !card || typeof data.title !== "string") {
    return (
      <div className={styles.empty}>
        <p>{t("This pull request draft is no longer in its session.")}</p>
      </div>
    );
  }

  const ticketKey = session.ticketKey;
  const update = (patch: Partial<DraftEdits>) => setDraftEdits(key, { ...current, ...patch });
  const active = card.state === "active";
  const editable = active && !busy;
  const target = targetName(data.target);
  const ticketUrl = ticketKey && jiraBase ? `${jiraBase}/browse/${ticketKey}` : null;
  const create = () =>
    void maybeAgentsService()?.runCardAction?.(ref.task, card, CREATE_ACTION, createChoice(ticketKey));

  return (
    <div className={styles.pane}>
      <div className={styles.page}>
        <header className={styles.header}>
          <span className={styles.facts}>
            <Icon name="git-merge" size={14} className={styles.icon} />
            <span className={styles.strong}>{target ? tx`into ${target}` : t("into the default branch")}</span>
            <span className={styles.muted}>·</span>
            <span>{t("Azure DevOps")}</span>
            {ticketKey && (
              <>
                <span className={styles.muted}>·</span>
                {ticketUrl ? (
                  <a
                    className={clsx(styles.link, styles.key)}
                    href={ticketUrl}
                    onClick={(e) => {
                      e.preventDefault();
                      void openExternalUrl(ticketUrl);
                    }}
                  >
                    {ticketKey}
                  </a>
                ) : (
                  <span className={styles.key}>{ticketKey}</span>
                )}
              </>
            )}
            {!active && <span className={styles.pill}>{card.state === "done" ? t("Done") : t("Dismissed")}</span>}
          </span>
          <span className={styles.spacer} />
          <ChatCardUpdated updatedMs={card.updatedMs} />
        </header>
        <div className={styles.field}>
          <label htmlFor={titleId} className={styles.label}>
            {t("Title")}
          </label>
          <input
            id={titleId}
            className={styles.title}
            value={current.title}
            readOnly={!editable}
            onChange={(e) => update({ title: e.target.value })}
          />
        </div>
        {current.sections.map((section, i) => (
          <Section
            key={section.heading}
            section={section}
            readOnly={!editable}
            onChange={(text) => update({ sections: current.sections.map((s, j) => (j === i ? { ...s, text } : s)) })}
          />
        ))}
        {ticketKey && active && (
          <Checkbox
            checked={current.moveToReview}
            disabled={!editable}
            onChange={(moveToReview) => update({ moveToReview })}
            label={tx`Move ${ticketKey} to Review once the PR exists`}
          />
        )}
        <Pushed task={ref.task} cards={session.cards} cwd={session.cwd} target={data.target ?? null} />
        {active && (
          <div className={styles.footer}>
            <Button variant="primary" disabled={!editable || !current.title.trim()} onClick={create}>
              {busy && <Spinner size={12} />}
              {t("Commit, push, create PR")}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
