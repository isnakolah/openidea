/**
 * The New Task launcher under the agent widget: the New Task page's prompt (same draft) with the
 * current file and selection as context, the agent, where it runs and its mode, then what the
 * IDE suggests, what waits on the user, and saved prompts. ⇧⌘I again opens the full page.
 */
import clsx from "clsx";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { AgentCommand, Branch } from "@/bindings";
import { activeEditor } from "@/editor/api";
import { diagnosticsFor } from "@/editor/lsp/diagnostics";
import { executeAction } from "@/platform/actions";
import { useGitEnabled } from "@/platform/gitEnabled";
import { useTx, type tx as Tx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { formatBinding, isMacHost, shortcutLabel } from "@/platform/keymap";
import { basename, useProject } from "@/platform/project";
import { Dialog, Icon, IconButton, Select, tooltipAttrs, type SelectOption } from "@/ui";
import { maybeEditorService } from "@/workbench/contributions";
import { AgentBranchPicker } from "./AgentBranchPicker";
import { useProbe } from "./useProbe";
import { Composer } from "./Composer";
import { ConfigPickers } from "./ConfigPickers";
import { SubmitButton } from "./SubmitButton";
import { useAgentSettings } from "./agentSettings";
import { readyTasks, waitKind, waitingTasks, workItemKey } from "./agentWidget";
import { canSend, emptyDraft, mentionOf, referenceOf } from "./composerModel";
import { providerIcon, taskDisplayTitle } from "./model";
import { defaultTaskProject } from "./project";
import { ADD_AGENT, providerOptions as agentOptions } from "./providerOptions";
import {
  HOME,
  NO_COMMANDS,
  draftConfig,
  focusComposer,
  openHome,
  refreshModels,
  refreshProviders,
  setDraftOption,
  startTask,
  updateComposer,
  updateDraft,
  useAgentCommands,
  useAgents,
} from "./store";
import { openRequest, openReview } from "./widgetActions";
import styles from "./Launcher.module.css";

const SUGGESTIONS_MAX = 5;
const WAITING_MAX = 4;
const SAVED_MAX = 5;
const TODO_SCAN_LINES = 5000;
const TODO = /\b(?:TODO|FIXME)\b[:\s-]*(.*)$/;

interface Suggestion {
  id: string;
  icon: string;
  text: string;
  source: string;
  prompt: string;
}

/** What the IDE sees in the active file as the launcher opens: its problems and its first TODO. */
function suggestionsFor(root: string, members: readonly string[] | undefined, tx: typeof Tx): Suggestion[] {
  const path = maybeEditorService()?.activePath() ?? null;
  if (!path || !root) return [];
  const rel = referenceOf({ root, projectRoot: root, members }, path)?.rel;
  if (!rel || rel === ".") return [];
  const file = basename(rel);
  const out: Suggestion[] = [];
  const problems = diagnosticsFor(path).filter((d) => d.severity === "error" || d.severity === "warning");
  if (problems.length) {
    const lines = problems
      .slice(0, 20)
      .map((d) => `- ${mentionOf(rel, { from: d.range.start.line + 1, to: d.range.start.line + 1 })}: ${d.message}`);
    out.push({
      id: "problems",
      icon: "problems",
      text: problems.length === 1 ? tx`Fix the problem in ${file}` : tx`Fix ${problems.length} problems in ${file}`,
      source: tx("Problems"),
      prompt: `Fix these problems in ${mentionOf(rel)}:\n${lines.join("\n")}`,
    });
  }
  const doc = activeEditor()?.ctx.path === path ? activeEditor()?.view?.state.doc : undefined;
  if (doc) {
    for (let n = 1; n <= Math.min(doc.lines, TODO_SCAN_LINES); n++) {
      const match = TODO.exec(doc.line(n).text);
      if (!match) continue;
      const note = (match[1] ?? "").trim();
      out.push({
        id: "todo",
        icon: "todo",
        text: note ? tx`Do a TODO: ${note}` : tx`Do the TODO in ${file}`,
        source: tx("TODO"),
        prompt: `Do the TODO at ${mentionOf(rel, { from: n, to: n })}${note ? `: ${note}` : ""}`,
      });
      break;
    }
  }
  return out.slice(0, SUGGESTIONS_MAX);
}

/** Branches for the base of a new worktree, read when one is picked. */
function useBranches(repo: string | null, wanted: boolean) {
  const [state, setState] = useState<{ branches: Branch[]; current: string | null } | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void Promise.all([call(commands.vcsBranchInfo(repo)), call(commands.vcsBranches(repo))])
      .then(([info, branches]) => live && setState({ branches, current: info.head }))
      .catch(() => live && setState({ branches: [], current: null }));
    return () => {
      live = false;
    };
  }, [repo, wanted]);
  return state;
}

export function Launcher({ onClose }: { onClose: () => void }) {
  const tx = useTx();
  const draft = useAgents((s) => s.draft);
  const providers = useAgents((s) => s.providers);
  const history = useAgents((s) => s.history);
  const composer = useAgents((s) => s.composers.get(HOME)) ?? emptyDraft();
  const tasks = useAgents((s) => s.tasks);
  const unread = useAgents((s) => s.unread);
  const entries = useAgents((s) => s.entries);
  const awaitingCommit = useAgents((s) => s.awaitingCommit);
  const awaitingPush = useAgents((s) => s.awaitingPush);
  const project = useProject((s) => s.project);
  const [root] = useState(
    () =>
      defaultTaskProject(project, maybeEditorService()?.activePath() ?? null, draft.projectRoot) ?? project?.root ?? "",
  );
  const provider = providers.find((p) => p.id === draft.provider) ?? providers[0];
  const { defaults, newTaskApprovals } = useAgentSettings();
  const config = draftConfig(provider, draft, (provider && defaults[provider.id]) || {}, newTaskApprovals);
  const selectedModel = config.find((o) => o.category === "model")?.current ?? null;
  const unavailableModel = config.some(
    (o) =>
      o.category === "model" &&
      draft.config[o.id] !== undefined &&
      !o.values.some((v) => v.value === draft.config[o.id]),
  );
  const agentCommands = useAgentCommands(provider?.id, null, provider?.commands ?? NO_COMMANDS);
  const gitOn = useGitEnabled();
  const isGit = gitOn && !project?.workspace && (project?.isGit ?? false);
  const isolation = isGit ? draft.isolation : "local";
  const repo = project?.workspace ? root : null;
  const branchState = useBranches(repo, isGit && isolation === "worktree");
  const [suggestions] = useState(() => suggestionsFor(root, project?.workspace?.projects, tx));
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startingRef = useRef(false);

  useEffect(() => {
    void refreshProviders();
  }, []);
  useEffect(() => {
    if (provider?.installed) void refreshModels(provider.id, false, selectedModel);
    // Once per agent picked: the page refreshes on focus, the launcher only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider?.id, provider?.installed]);

  const live = useMemo(() => [...tasks.values()].filter((t) => t.status !== "archived"), [tasks]);
  const waiting = [
    ...waitingTasks({ tasks: live, entries, awaitingCommit, awaitingPush }).map((task) => {
      const kind = waitKind(task, { entries, awaitingCommit, awaitingPush });
      return {
        task,
        mark: "warning",
        action: kind === "commit" ? tx("Commit") : kind === "command" || kind === "tool" ? tx("Allow") : tx("Answer"),
        run: () => (kind === "commit" ? void executeAction("vcs.commit") : openRequest(task.id)),
      };
    }),
    ...readyTasks({ tasks: live, unread }).map((task) => ({
      task,
      mark: "success",
      action: tx("Review"),
      run: () => openReview(task.id),
    })),
  ].slice(0, WAITING_MAX);
  const saved = agentCommands.filter((c: AgentCommand) => c.source === "skill").slice(0, SAVED_MAX);

  const canStart = canSend(composer) && !!provider?.installed && !unavailableModel && !starting;
  const start = () => {
    if (!canStart || startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    setError(null);
    startTask(isolation, project?.workspace ? root : null, null)
      .then(onClose)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => {
        startingRef.current = false;
        setStarting(false);
      });
  };
  const fill = (prompt: string) => {
    updateComposer(HOME, { text: prompt });
    focusComposer(HOME);
  };
  const go = (run: () => void) => {
    onClose();
    run();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.defaultPrevented) {
      e.preventDefault();
      start();
    }
  };
  const providerChoices: SelectOption[] = agentOptions(providers, tx, providerIcon);
  // As on the New Task page: the agent shows as its icon; its name and version are in the tooltip.
  const probe = useProbe(provider?.installed ? provider.id : null, provider?.command, true);
  const agentTitle = [provider?.name ?? tx("Agent"), probe?.version].filter(Boolean).join(" ");
  const startKey = formatBinding(isMacHost() ? "Meta+Enter" : "Ctrl+Enter");

  return (
    // Search Everywhere's dialog: the same width, place near the top and chrome, so a new task
    // opens where a quick search does.
    <Dialog open onClose={onClose} width={700} position="top" aria-label={tx("New Task")} className={styles.launcher}>
      <div className={styles.body} onKeyDown={onKeyDown}>
        <header className={styles.header} data-dialog-drag="">
          <span className={styles.title}>{tx("What should the agent do?")}</span>
          <IconButton
            icon="maximize"
            size="small"
            title="Open Full Page"
            shortcut={shortcutLabel("agents.newTask")}
            onClick={() => go(() => openHome())}
          />
        </header>
        <Composer
          id={HOME}
          className={styles.composer}
          autoFocus
          placeholder="Describe a task. @ for files, / for commands"
          root={root}
          projectRoot={root}
          commands={agentCommands}
          history={history}
          config={config}
          onConfig={setDraftOption}
          onSubmit={start}
          onEscape={onClose}
          disabled={!canStart}
          toolbar={
            <>
              <span className={styles.agentPicker} {...tooltipAttrs(agentTitle, undefined, true)}>
                <Select
                  variant="ghost"
                  aria-label="Agent"
                  value={provider?.id ?? null}
                  options={providerChoices}
                  renderValue={(o) => (o?.icon ? <Icon name={o.icon} size={14} /> : tx("Agent"))}
                  onChange={(id) =>
                    id === ADD_AGENT ? void executeAction("agents.addAgent") : updateDraft({ provider: id, config: {} })
                  }
                />
              </span>
              <ConfigPickers key={provider?.id} config={config} onChange={setDraftOption} />
            </>
          }
          actions={
            <SubmitButton
              label={starting ? "Starting…" : "Start"}
              tooltip={tx`Start (${startKey})`}
              pending={starting}
              disabled={!canStart}
              onClick={start}
            />
          }
        />
        {isGit && (
          <div className={styles.where}>
            <Select
              variant="ghost"
              aria-label="Isolation"
              value={isolation}
              options={[
                {
                  value: "local",
                  label: tx("Local checkout"),
                  icon: "folder",
                  detail: tx("edits your files directly"),
                },
                { value: "worktree", label: tx("New worktree"), icon: "branch", detail: tx("away from your changes") },
              ]}
              renderValue={(o) => (o?.value === "worktree" ? tx("New worktree") : tx("Local checkout"))}
              onChange={(next) =>
                updateDraft({ isolation: next as "local" | "worktree", isolationChosen: true, worktreePath: null })
              }
            />
            {isolation === "worktree" && branchState && branchState.branches.length > 0 && (
              <AgentBranchPicker
                mode="base"
                branches={branchState.branches}
                value={draft.base ?? branchState.current}
                onSelectBase={(b) => updateDraft({ base: b === branchState.current ? null : b })}
              />
            )}
          </div>
        )}
        {(error || (provider && !provider.installed) || unavailableModel) && (
          <p className={styles.warning} role={error ? "alert" : undefined}>
            {error ??
              (unavailableModel
                ? tx("Choose another model before starting.")
                : tx`${provider?.command ?? ""} was not found on PATH`)}
          </p>
        )}
        {suggestions.length > 0 && (
          <section className={styles.section} aria-label={tx("Start from what the IDE sees")}>
            <h3 className={styles.sectionTitle}>{tx("Start from what the IDE sees")}</h3>
            {suggestions.map((s) => (
              <button key={s.id} type="button" className={styles.row} onClick={() => fill(s.prompt)}>
                <Icon name={s.icon} size={14} className={styles.rowIcon} />
                <span className={clsx(styles.rowText, styles.ellipsis)}>{s.text}</span>
                <span className={styles.faint}>{s.source}</span>
              </button>
            ))}
          </section>
        )}
        {waiting.length > 0 && (
          <section className={styles.section} aria-label={tx("Waiting on you")}>
            <h3 className={styles.sectionTitle}>{tx("Waiting on you")}</h3>
            {waiting.map((w) => (
              <button key={w.task.id} type="button" className={styles.row} onClick={() => go(w.run)}>
                <Icon
                  name={w.mark}
                  size={14}
                  className={w.mark === "warning" ? styles.warningIcon : styles.successIcon}
                />
                <span className={styles.key}>{workItemKey(w.task)}</span>
                <span className={clsx(styles.rowText, styles.ellipsis)}>{taskDisplayTitle(w.task)}</span>
                <span className={styles.action}>{w.action}</span>
              </button>
            ))}
          </section>
        )}
        {saved.length > 0 && (
          <div className={styles.saved}>
            <span className={styles.faint}>{tx("Saved:")}</span>
            {saved.map((c) => (
              <button
                key={c.name}
                type="button"
                className={styles.chip}
                title={c.description}
                onClick={() => fill(`/${c.name} ${composer.text}`.trimEnd() + " ")}
              >
                /{c.name}
              </button>
            ))}
          </div>
        )}
        <div className={styles.hints} aria-hidden="true">
          <span>
            <kbd>{startKey}</kbd> {tx("start")}
          </span>
          <span>
            <kbd>{shortcutLabel("agents.newTask")}</kbd> {tx("full page")}
          </span>
          <span>
            <kbd>esc</kbd> {tx("Close")}
          </span>
        </div>
      </div>
    </Dialog>
  );
}
