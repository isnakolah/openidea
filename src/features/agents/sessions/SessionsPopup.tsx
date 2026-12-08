/**
 * Sessions (⇧⌘I, ⌥⇧N, the session widget, +): starting a session and switching to one in one
 * popup. The prompt at the top starts a new session and, while typed into, narrows the list
 * below to the sessions that match. Click selects a row and shows it on the right; ↩ or a
 * double click opens it; ⌥↩ opens only its chat; ⌘↩ starts the new session.
 */
import clsx from "clsx";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { executeAction } from "@/platform/actions";
import { useGitEnabled } from "@/platform/gitEnabled";
import { useTx } from "@/platform/i18n";
import { formatBinding, hostBinding, isMacHost, shortcutLabel } from "@/platform/keymap";
import { useProject } from "@/platform/project";
import { Dialog, Icon, Select, tooltipAttrs, type SelectOption } from "@/ui";
import { maybeEditorService } from "@/workbench/contributions";
import { AgentBranchPicker } from "../AgentBranchPicker";
import { Composer } from "../Composer";
import { ConfigPickers } from "../ConfigPickers";
import { SubmitButton } from "../SubmitButton";
import { useAgentSettings } from "../agentSettings";
import { canSend, emptyDraft } from "../composerModel";
import { providerIcon } from "../model";
import { defaultTaskProject } from "../project";
import { ADD_AGENT, providerOptions as agentOptions } from "../providerOptions";
import {
  HOME,
  NO_COMMANDS,
  draftConfig,
  refreshModels,
  refreshProviders,
  setDraftOption,
  startTask,
  updateComposer,
  updateDraft,
  useAgentCommands,
  useAgents,
} from "../store";
import { useProbe } from "../useProbe";
import { switchToWorkItem } from "../workItemSwitch";
import { useWorkItemUi, useWorkItems } from "../workItemState";
import { currentWorkItem, itemOfTask, pendingRequest } from "../workItems";
import composerStyles from "../Composer.module.css";
import { SessionDetails } from "./SessionDetails";
import { awaitingMap, useAttention } from "./attention";
import { activateExternalSession, useExternalRows } from "./externalSessions";
import { SessionRowView } from "./SessionRow";
import { suggestionsFor, useBranches } from "./sessionSources";
import { initialRow, sessionGroups, similarSession, type SessionGroup, type SessionRow } from "./sessionsModel";
import { closeSessions, useSessionsUi, useWorkStatusSync } from "./sessionsState";
import styles from "./Sessions.module.css";

const GROUP_TITLE: Record<SessionGroup, string> = {
  needs: "Needs you",
  running: "Running",
  ready: "Ready",
  suggestions: "Start from what the IDE sees",
  removed: "Worktree removed",
  external: "Not imported",
  new: "New",
  matching: "Matching sessions",
};

export function SessionsOverlay() {
  const open = useSessionsUi((s) => s.open);
  return open ? <SessionsPopup /> : null;
}

function SessionsPopup() {
  const tx = useTx();
  useWorkStatusSync();
  const promptRef = useRef<HTMLDivElement>(null);
  const draft = useAgents((s) => s.draft);
  const providers = useAgents((s) => s.providers);
  const history = useAgents((s) => s.history);
  const composer = useAgents((s) => s.composers.get(HOME)) ?? emptyDraft();
  const tasks = useAgents((s) => s.tasks);
  const entries = useAgents((s) => s.entries);
  const docked = useAgents((s) => s.docked);
  const project = useProject((s) => s.project);
  const status = useSessionsUi((s) => s.status);
  const wanted = useSessionsUi((s) => s.select);
  const previousItem = useWorkItemUi((s) => s.previous);
  const items = useWorkItems();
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
  const branchState = useBranches(project?.workspace ? root : null, isGit);
  const base = draft.base ?? branchState?.current ?? null;
  const [suggestions] = useState(() => suggestionsFor(root, project?.workspace?.projects, tx));
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startingRef = useRef(false);

  useEffect(() => {
    void refreshProviders();
  }, []);
  useEffect(() => {
    if (provider?.installed) void refreshModels(provider.id, false, selectedModel);
    // Once per agent picked, as the New Task page does on focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider?.id, provider?.installed]);

  const current = currentWorkItem(items, project?.root, docked);
  const currentTask = (docked && tasks.has(docked) ? docked : current?.tasks[0]?.id) ?? null;
  const previousTask = previousItem?.task ?? null;
  const waiting = useMemo(
    () => new Set([...tasks.values()].filter((t) => pendingRequest(entries.get(t.id))).map((t) => t.id)),
    [tasks, entries],
  );
  const awaitingCommit = useAgents((s) => s.awaitingCommit);
  const awaitingPush = useAgents((s) => s.awaitingPush);
  const awaiting = useMemo(() => awaitingMap({ awaitingCommit, awaitingPush }), [awaitingCommit, awaitingPush]);
  const newPlace =
    isolation === "worktree" ? (base ? tx`new worktree from ${base}` : tx("new worktree")) : tx("main checkout");
  const external = useExternalRows(composer.text);
  const groups = useMemo(
    () => [
      ...sessionGroups({
        tasks: [...tasks.values()],
        status,
        items,
        waiting,
        awaiting,
        current: currentTask,
        previous: previousTask,
        query: composer.text,
        suggestions,
        newPlace,
      }),
      // After the sessions of the IDE, or the ones matching the typed text.
      ...(external.length ? [{ group: "external" as const, rows: external }] : []),
    ],
    [
      tasks,
      status,
      items,
      waiting,
      awaiting,
      currentTask,
      previousTask,
      composer.text,
      suggestions,
      newPlace,
      external,
    ],
  );
  const rows = useMemo(() => groups.flatMap((g) => g.rows), [groups]);
  const typing = composer.text.trim() !== "";
  const [picked, setPicked] = useState<string | null>(() => initialRow(groups, wanted, previousTask));
  // Typing selects the new session; clearing the text goes back to the default row.
  const wasTyping = useRef(typing);
  useEffect(() => {
    if (wasTyping.current === typing) return;
    wasTyping.current = typing;
    setPicked(initialRow(groups, null, previousTask));
  }, [typing, groups, previousTask]);
  // Asked for a row while open (the session widget, the status bar): select it.
  const wasWanted = useRef(wanted);
  useEffect(() => {
    if (wasWanted.current === wanted) return;
    wasWanted.current = wanted;
    if (wanted) setPicked(wanted);
  }, [wanted]);
  const dotted = useAttention().ids;
  const selected = rows.find((r) => r.id === picked) ?? rows[0] ?? null;
  const similar = typing ? similarSession(groups, status) : null;

  const canStart = canSend(composer) && !!provider?.installed && !unavailableModel && !starting;
  const start = (prompt?: string) => {
    if (prompt !== undefined) updateComposer(HOME, { text: prompt });
    if (startingRef.current || !provider?.installed || unavailableModel) return;
    if (prompt === undefined && !canSend(composer)) return;
    startingRef.current = true;
    setStarting(true);
    setError(null);
    startTask(isolation, project?.workspace ? root : null, null)
      .then(closeSessions)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => {
        startingRef.current = false;
        setStarting(false);
      });
  };
  const open = (row: SessionRow | null, chatOnly = false) => {
    if (!row) return;
    if (row.kind === "new") return start();
    if (row.kind === "suggestion") return start(row.suggestion!.prompt);
    if (row.external) {
      // It opens once imported; the Agents tool window shows it importing meanwhile.
      closeSessions();
      void activateExternalSession(row, project?.root);
      return;
    }
    const task = row.task!;
    const item = itemOfTask(items, task.id);
    closeSessions();
    if (item) void switchToWorkItem(item, chatOnly ? "chat" : "workspace", task);
    else void executeAction("agents.openTask", task.id);
  };
  const move = (step: number) => {
    if (!rows.length) return;
    const at = Math.max(
      0,
      rows.findIndex((r) => r.id === selected?.id),
    );
    setPicked(rows[(at + step + rows.length) % rows.length]!.id);
  };
  const completionsOpen = () => !!document.querySelector(`.${composerStyles.popup}`);
  const onKeyDownCapture = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!(e.target instanceof Node) || !promptRef.current?.contains(e.target) || completionsOpen()) return;
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter" && e.altKey && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      open(selected, true);
    }
  };
  // Outside the prompt (the list has the focus): the same keys.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || (e.target instanceof Node && promptRef.current?.contains(e.target))) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter" && (e.target as HTMLElement).closest(`.${styles.list}`)) {
      e.preventDefault();
      if (e.metaKey || e.ctrlKey) start();
      else open(selected, e.altKey);
    } else if (e.key === "Backspace" && (isMacHost() ? e.metaKey : e.ctrlKey) && selected?.task) {
      e.preventDefault();
      void executeAction("agents.removeWorktree", selected.task.id);
    }
  };
  const providerChoices: SelectOption[] = agentOptions(providers, tx, providerIcon);
  const probe = useProbe(provider?.installed ? provider.id : null, provider?.command, true);
  const agentTitle = [provider?.name ?? tx("Agent"), probe?.version].filter(Boolean).join(" ");
  const startKey = formatBinding(isMacHost() ? "Meta+Enter" : "Ctrl+Enter");
  const fullPage = shortcutLabel("agents.newTask");
  const shortcuts = [shortcutLabel("agents.newTask"), shortcutLabel("agents.switchWorkItem")].filter(Boolean);

  return (
    <Dialog
      open
      onClose={closeSessions}
      width={880}
      position="top"
      aria-label={tx("Sessions")}
      className={styles.dialog}
    >
      <div className={styles.body} onKeyDownCapture={onKeyDownCapture} onKeyDown={onKeyDown}>
        <div className={styles.top}>
          <header className={styles.header} data-dialog-drag="">
            <span className={styles.title}>{tx("Sessions")}</span>
            <span className={styles.subtitle}>{tx("New task, or find one")}</span>
            <span className={styles.spacer} />
            {shortcuts.length > 0 && <span className={styles.subtitle}>{shortcuts.join(" · ")}</span>}
          </header>
          <div ref={promptRef}>
            <Composer
              id={HOME}
              className={styles.composer}
              autoFocus
              placeholder="Describe a new task, or type to find a session"
              root={root}
              projectRoot={root}
              commands={agentCommands}
              history={history}
              config={config}
              onConfig={setDraftOption}
              sendWithOverride="enter"
              onSubmit={(now) => (now ? start() : open(selected))}
              onEscape={closeSessions}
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
                        id === ADD_AGENT
                          ? void executeAction("agents.addAgent")
                          : updateDraft({ provider: id, config: {} })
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
                  onClick={() => start()}
                />
              }
            />
          </div>
          {isGit && (
            <div className={styles.where}>
              <Select
                variant="ghost"
                aria-label="Where it runs"
                value={isolation}
                options={[
                  {
                    value: "local",
                    label: tx("Local checkout"),
                    icon: "folder",
                    detail: tx("edits your files directly"),
                  },
                  {
                    value: "worktree",
                    label: tx("New worktree"),
                    icon: "branch",
                    detail: tx("away from your changes"),
                  },
                ]}
                renderValue={(o) => (
                  <span className={styles.whereValue}>
                    <Icon name={o?.value === "worktree" ? "branch" : "folder"} size={13} />
                    {o?.value === "worktree" ? tx("New worktree") : tx("Local checkout")}
                  </span>
                )}
                onChange={(next) =>
                  updateDraft({ isolation: next as "local" | "worktree", isolationChosen: true, worktreePath: null })
                }
              />
              {isolation === "worktree" && branchState && branchState.branches.length > 0 && (
                <>
                  <span className={styles.faint}>{tx("from")}</span>
                  <AgentBranchPicker
                    mode="base"
                    branches={branchState.branches}
                    value={base}
                    onSelectBase={(b) => updateDraft({ base: b === branchState.current ? null : b })}
                  />
                </>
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
        </div>
        <div className={styles.main}>
          <div
            className={styles.list}
            role="listbox"
            aria-label={tx("Sessions")}
            aria-activedescendant={selected ? `session-row-${selected.id}` : undefined}
            tabIndex={-1}
          >
            {groups.map((g) => (
              <div key={g.group} role="group" aria-label={tx(GROUP_TITLE[g.group])}>
                <div className={styles.groupTitle} aria-hidden="true">
                  {tx(GROUP_TITLE[g.group])}
                </div>
                {g.rows.map((row) => (
                  <SessionRowView
                    key={row.id}
                    row={row}
                    dot={dotted.has(row.id)}
                    selected={row.id === selected?.id}
                    onSelect={() => setPicked(row.id)}
                    onOpen={(e) => open(row, e.altKey)}
                  />
                ))}
              </div>
            ))}
            {!rows.length && <div className={styles.empty}>{tx("No sessions yet")}</div>}
          </div>
          <div className={styles.details}>
            {selected && (
              <SessionDetails
                key={selected.id}
                row={selected}
                status={selected.task ? status.get(selected.task.id) : undefined}
                item={selected.task ? itemOfTask(items, selected.task.id) : null}
                provider={provider}
                config={config}
                runsIn={isolation === "worktree" ? base : null}
                context={maybeEditorService()?.activePath() ?? null}
                similar={selected.kind === "new" ? similar : null}
                starting={starting}
                onStart={() => open(selected)}
                onOpen={(chatOnly) => open(selected, chatOnly)}
                onContinue={(row) => open(row)}
              />
            )}
          </div>
        </div>
        <div className={styles.footer} aria-hidden="true">
          <span>
            {startKey} {tx("Start new")}
          </span>
          <span>{tx("Click selects · double-click or ↩ opens")}</span>
          <span>
            {formatBinding("Alt+Enter")} {tx("Chat only")}
          </span>
          <span>
            {formatBinding(hostBinding("Meta+Backspace"))} {tx("Remove Worktree…")}
          </span>
          <span className={styles.spacer} />
          {fullPage && (
            <span className={clsx(styles.faint)}>
              {fullPage} {tx("Full page")}
            </span>
          )}
        </div>
      </div>
    </Dialog>
  );
}
