/**
 * Merge Back: the card above a worktree session's files row that lands its branch on a branch
 * of the main checkout (fast-forward, squash or merge, with a generated message to edit), or
 * checks the branch out there instead, and then removes the worktree. A main checkout on
 * another branch or with files in the way is changed only after the user agrees; conflicts stop
 * it and offer to have the agent resolve them or to resolve them in the main checkout.
 */
import clsx from "clsx";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { AgentMergeMode, AgentMergePreview, AgentMergeRequest, AgentMergeResult, AgentTask } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { Button, Checkbox, Icon, IconButton, Menu, SegmentedControl, type MenuItem } from "@/ui";
import { ask, showError } from "@/workbench/messages";
import { notifications } from "@/workbench/contributions";
import { isBusy, taskDisplayTitle } from "../model";
import { focusComposer, resendMessage, useAgents } from "../store";
import { closeMergeBack, useMergeBack } from "./mergeBackState";
import { checkChips, commitCount, intoDetail, keptMode, resolvePrompt, type ChipTone } from "./mergeBackModel";
import { refreshWorkStatus } from "./sessionsState";
import styles from "./MergeBack.module.css";

/** Commits listed before the rest fold into "and N more". */
const COMMITS_SHOWN = 5;

const tilde = (path: string) => path.replace(/^(\/Users\/[^/]+|\/home\/[^/]+)(?=\/|$)/, "~");

const TONE: Record<ChipTone, string | undefined> = {
  good: styles.good,
  warn: styles.warn,
  bad: styles.bad,
  neutral: styles.neutral,
};

const MARK: Record<ChipTone, string> = { good: "✓ ", warn: "", bad: "✗ ", neutral: "" };

/** The card, while Merge Back is open for `task`. */
export function MergeBackCard({ task }: { task: AgentTask }) {
  const open = useMergeBack((s) => s.task === task.id);
  if (!open || task.isolation !== "worktree") return null;
  return <Card task={task} />;
}

function Card({ task }: { task: AgentTask }) {
  const tx = useTx();
  const [target, setTarget] = useState<string | null>(null);
  const [sameBranch, setSameBranch] = useState(false);
  const [preview, setPreview] = useState<AgentMergePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<AgentMergeMode | null>(null);
  const [remove, setRemove] = useState(true);
  const [edited, setEdited] = useState<Partial<Record<AgentMergeMode, string>>>({});
  const [working, setWorking] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const picker = useRef<HTMLButtonElement>(null);
  const busy = isBusy(task.status);
  const agent = useAgents((s) => s.providers.find((p) => p.id === task.provider)?.name) ?? tx("the agent");

  useEffect(() => {
    let live = true;
    call(commands.agentMergePreview(task.id, target))
      .then((p) => {
        if (!live) return;
        setError(null);
        setPreview(p);
        setMode((m) => keptMode(m, p));
        // A message names its target: a new target starts from the generated one again.
        setEdited({});
      })
      .catch((e: unknown) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [task.id, task.branch, target]);

  useEffect(() => picker.current?.focus(), []);

  const close = () => {
    closeMergeBack();
    focusComposer(task.id);
  };

  const conflicts = !sameBranch && preview?.conflicts?.length ? preview.conflicts : null;
  const message =
    preview && mode && mode !== "fastForward"
      ? (edited[mode] ?? (mode === "squash" ? preview.squashMessage : preview.mergeMessage))
      : null;

  const request = (confirm: boolean, resolveInMain = false): AgentMergeRequest => ({
    target: preview?.target ?? "",
    mode: mode ?? "fastForward",
    message,
    removeWorktree: remove,
    sameBranch,
    confirm,
    resolveInMain,
  });

  /** Decision 2: says what changes in the main checkout and asks before it does. */
  const agree = async (r: Extract<AgentMergeResult, { kind: "needsConfirm" }>) => {
    if (!preview) return false;
    const branch = preview.branch;
    const into = preview.target;
    const on = r.on;
    const dirty = r.dirty;
    const lines = [
      sameBranch
        ? on
          ? tx`Your main checkout is on ${on}. Merge Back checks out ${branch} there instead and removes the worktree.`
          : tx`Merge Back checks out ${branch} in your main checkout and removes the worktree.`
        : on && on !== into
          ? tx`Your main checkout is on ${on}. Merge Back switches it to ${into} to merge there.`
          : tx`Your changed files in the main checkout are in the way of the merge.`,
    ];
    if (dirty > 0)
      lines.push(
        dirty === 1
          ? tx("Your 1 changed file there is stashed first; apply the stash to get it back.")
          : tx`Your ${dirty} changed files there are stashed first; apply the stash to get them back.`,
      );
    const r2 = await ask({
      title: tx("Change your main checkout?"),
      body: lines.join("\n\n"),
      icon: "warning",
      buttons: [{ id: "go", label: sameBranch ? tx("Check Out") : tx("Switch and Merge"), primary: true }],
    });
    return r2.button === "go";
  };

  const finish = (r: Extract<AgentMergeResult, { kind: "done" | "upToDate" }>) => {
    const into = preview?.target ?? "";
    const branch = preview?.branch ?? "";
    const title = sameBranch
      ? tx`Checked out ${branch} in your main checkout`
      : r.kind === "upToDate"
        ? tx`Nothing to merge: ${into} already has all of it`
        : r.removed && r.branchDeleted
          ? tx`Merged into ${into}; removed the worktree and branch`
          : r.removed
            ? tx`Merged into ${into}; removed the worktree and kept its branch`
            : tx`Merged into ${into}`;
    notifications().notify({ level: "info", group: "vcs", userInitiated: true, title });
    close();
  };

  const run = async (confirm = false, resolveInMain = false): Promise<void> => {
    if (!preview || working) return;
    setWorking(true);
    try {
      const r = await call(commands.agentMergeBack(task.id, request(confirm, resolveInMain)));
      switch (r.kind) {
        case "needsConfirm":
          setWorking(false);
          if (await agree(r)) return run(true, resolveInMain);
          return;
        case "conflicts":
          if (r.inMain) {
            notifications().notify({
              level: "warning",
              group: "vcs",
              userInitiated: true,
              title: tx("Resolve the conflicts in your main checkout, then commit the merge"),
            });
            close();
            void executeAction("vcs.resolveConflicts");
          } else {
            setPreview({ ...preview, conflicts: r.files });
          }
          return;
        default:
          finish(r);
      }
    } catch (e) {
      await showError(tx("Couldn't merge back"), String(e));
    } finally {
      setWorking(false);
      void refreshWorkStatus();
    }
  };

  const askAgent = () => {
    if (!preview || !conflicts) return;
    void resendMessage(task.id, resolvePrompt(preview.branch, preview.target, conflicts)).catch((e: unknown) =>
      showError(tx("Couldn't send the message"), String(e)),
    );
    close();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && !pickerOpen) {
      e.stopPropagation();
      close();
    }
  };

  const branch = preview?.branch ?? task.branch ?? "";
  const shownTarget = sameBranch ? branch : (preview?.target ?? "");
  const pickerItems: MenuItem[] = [
    ...(preview?.targets ?? []).map((t): MenuItem => ({
      label: t,
      verbatim: true,
      checked: !sameBranch && t === preview?.target,
      run: () => {
        setSameBranch(false);
        setTarget(t);
      },
    })),
    { kind: "separator" },
    {
      label: tx`Same branch: check out ${branch} in your main worktree`,
      verbatim: true,
      checked: sameBranch,
      run: () => setSameBranch(true),
    },
  ];
  const commits = preview?.commits ?? [];
  const more = commits.length - COMMITS_SHOWN;
  const title = taskDisplayTitle(task);

  return (
    <section aria-label={tx("Merge back")} className={styles.card} onKeyDown={onKeyDown}>
      <div className={styles.head}>
        <span className={styles.title}>{tx("Merge back")}</span>
        {preview && <span className={styles.muted}>{commitCount(commits.length, tx)}</span>}
        <span className={styles.spacer} />
        <IconButton icon="close" title="Close" size="small" onClick={close} />
      </div>
      {error ? (
        <span className={styles.error}>{error}</span>
      ) : !preview ? (
        <span className={styles.muted}>{tx("Reading the branch…")}</span>
      ) : (
        <>
          <div className={styles.route}>
            <span className={styles.key}>{tx("From")}</span>
            <span className={clsx(styles.mono, styles.from)} title={branch}>
              {branch}
            </span>
            <span className={styles.arrow} aria-hidden="true">
              ↓
            </span>
            <span className={styles.key}>{tx("Into")}</span>
            <button
              ref={picker}
              type="button"
              className={styles.picker}
              aria-haspopup="menu"
              aria-expanded={pickerOpen}
              aria-label={tx`Branch to merge into: ${shownTarget}`}
              onClick={() => setPickerOpen((o) => !o)}
            >
              <span className={styles.pickerTop}>
                <span className={clsx(styles.mono, styles.target)}>{shownTarget}</span>
                <Icon name="chevron-down" size={10} className={styles.chevron} />
              </span>
              <span className={styles.pickerDetail}>
                {intoDetail(preview, sameBranch, tilde(preview.mainRoot), tx)}
              </span>
            </button>
            <Menu
              open={pickerOpen}
              onClose={() => setPickerOpen(false)}
              anchor={picker}
              items={pickerItems}
              aria-label={tx("Branch to merge into")}
            />
          </div>
          {!sameBranch && commits.length > 0 && (
            <ul className={styles.commits} aria-label={tx("Commits to merge")}>
              {commits.slice(0, COMMITS_SHOWN).map((c) => (
                <li key={c.shortId} className={styles.commit} title={c.summary}>
                  <span className={styles.sha}>{c.shortId}</span> {c.summary}
                </li>
              ))}
              {more > 0 && <li className={styles.muted}>{more === 1 ? tx("and 1 more") : tx`and ${more} more`}</li>}
            </ul>
          )}
          <div className={styles.chips}>
            {checkChips(preview, sameBranch, tx).map((c) => (
              <span key={c.text} className={clsx(styles.chip, TONE[c.tone])} title={c.title}>
                {MARK[c.tone]}
                {c.text}
              </span>
            ))}
          </div>
          {!sameBranch && (
            <div className={styles.options}>
              <Checkbox
                className={styles.remove}
                checked={remove}
                onChange={setRemove}
                label="Then remove the worktree and branch"
              />
              <SegmentedControl
                aria-label={tx("How to merge")}
                value={mode}
                onChange={setMode}
                options={[
                  {
                    value: "fastForward",
                    label: "Fast-forward",
                    disabled: !preview.canFastForward,
                    detail: preview.canFastForward ? undefined : tx`${preview.target} has commits this branch lacks`,
                  },
                  { value: "squash", label: "Squash" },
                  { value: "merge", label: "Merge" },
                ]}
              />
            </div>
          )}
          {!sameBranch && message !== null && mode && (
            <textarea
              className={styles.message}
              aria-label={tx("Commit message")}
              rows={3}
              value={message}
              spellCheck={false}
              onChange={(e) => setEdited((m) => ({ ...m, [mode]: e.target.value }))}
            />
          )}
          {busy && <span className={styles.muted}>{tx`Stop “${title}” before merging it back.`}</span>}
        </>
      )}
      <div className={styles.buttons}>
        <Button size="small" onClick={close}>
          Cancel
        </Button>
        {conflicts ? (
          <>
            <Button size="small" disabled={working || busy} onClick={() => void run(false, true)}>
              Resolve in Main Checkout
            </Button>
            <Button size="small" variant="primary" disabled={working} onClick={askAgent}>
              {tx`Ask ${agent} to Resolve`}
            </Button>
          </>
        ) : (
          <Button
            size="small"
            variant="primary"
            className={styles.primary}
            disabled={!preview || working || busy}
            onClick={() => void run()}
          >
            {sameBranch ? "Check Out" : "Merge"}
          </Button>
        )}
      </div>
    </section>
  );
}
