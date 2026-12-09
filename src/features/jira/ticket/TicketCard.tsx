/**
 * The `ticket` card (Stage 1 · Ticket): key, type, status and priority, components, labels and
 * assignee, the summary, what and why, the acceptance criteria (three, then "Show all"), the open
 * questions and a link to the full ticket; under it, how to work (Guided, Pair, Solo), "Work in a
 * worktree", "Move to In Progress" and Start task. Nothing changes in Jira or on disk until Start
 * task is clicked: it runs `workflow.card.ticket.start` with the choices.
 */
import { useEffect, useState } from "react";
import type { TicketWorktreeNames } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { call, commands, isTauri } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { Button, Checkbox, SegmentedControl } from "@/ui";
import { ChatCardUpdated } from "@/workbench/ChatCardUpdated";
import { editorService, type ChatCardProps } from "@/workbench/contributions";
import clsx from "clsx";
import { browseUrl } from "../site";
import { InlineText, inlineNodes } from "./InlineText";
import {
  CRITERIA_SHOWN,
  keyed,
  OPEN_TICKET_ACTION,
  startNote,
  statusTone,
  ticketView,
  transitionTarget,
  WORK_MODES,
  type FoundSource,
  type StartChoices,
  type StartValue,
  type WorkMode,
} from "./ticketData";
import styles from "./TicketCard.module.css";

function useWorktreeNames(key: string | null, summary: string, type: string | null) {
  const [names, setNames] = useState<TicketWorktreeNames | null>(null);
  useEffect(() => {
    if (!key || !isTauri()) return;
    let live = true;
    call(commands.workflowTicketWorktree(key, summary, type))
      .then((n) => live && setNames(n))
      .catch(() => live && setNames(null));
    return () => {
      live = false;
    };
  }, [key, summary, type]);
  return names;
}

const modeLabel = (mode: WorkMode) => WORK_MODES.find((m) => m.value === mode)?.label ?? "Guided";

/** Opens a source the agent found: the page in the browser, or the file at its line. */
function openFound(f: FoundSource, cwd: string) {
  if (f.url) return void openExternalUrl(f.url);
  if (!f.file) return;
  const p = f.file.path;
  const path =
    p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p) ? p : `${cwd.replace(/[\\/]+$/, "")}/${p.replace(/^\.\//, "")}`;
  const selection = f.file.line ? { line: f.file.line - 1, col: 0 } : undefined;
  void editorService().openFile(path, { selection, focus: true });
}

export function TicketCard({ card, cwd, runAction, fallback }: ChatCardProps) {
  const t = useTx();
  const workflow = useProjectWorkflow((s) => s.workflow);
  const ticket = ticketView(card);
  const base = workflow?.jira?.baseUrl?.replace(/\/+$/, "") ?? null;
  const [allCriteria, setAllCriteria] = useState(false);
  const [mode, setMode] = useState<WorkMode>("guided");
  const [worktree, setWorktree] = useState(workflow?.worktree?.auto ?? true);
  const [transition, setTransition] = useState(true);
  const [started, setStarted] = useState<WorkMode | null>(null);
  const names = useWorktreeNames(ticket?.key ?? null, ticket?.summary ?? "", ticket?.type ?? null);
  if (!ticket) return fallback;

  const url = ticket.url ?? browseUrl(ticket.key, base);
  const inProgress = transitionTarget(workflow?.jira?.transitions, "start") ?? "In Progress";
  const shown = allCriteria ? ticket.acceptance : ticket.acceptance.slice(0, CRITERIA_SHOWN);
  const meta = [...ticket.components, ...ticket.labels, ticket.assignee].filter(Boolean).join(" · ");
  const active = card.state === "active" && !started;

  const start = () => {
    const choices: StartChoices = { mode, worktree, transition };
    const value: StartValue = { ...choices, key: ticket.key, summary: ticket.summary, issueType: ticket.type };
    setStarted(mode);
    runAction("start", { name: "Start task", note: startNote(ticket.key, choices, inProgress), value });
  };

  return (
    <div className={styles.wrap}>
      <section
        className={clsx(styles.card, card.state === "dismissed" && styles.dismissed)}
        data-workflow-card="ticket"
        aria-label={`${ticket.key} ${ticket.summary}`}
      >
        <div className={styles.head}>
          {url ? (
            <a
              className={clsx(styles.link, styles.key)}
              href={url}
              onClick={(e) => {
                e.preventDefault();
                void openExternalUrl(url);
              }}
            >
              {ticket.key}
            </a>
          ) : (
            <span className={styles.key}>{ticket.key}</span>
          )}
          {ticket.type && <span className={styles.pill}>{ticket.type}</span>}
          {ticket.status && (
            <span className={clsx(styles.pill, styles[statusTone(ticket.status)])}>{ticket.status}</span>
          )}
          {ticket.priority && <span className={styles.pill}>{ticket.priority}</span>}
          <span className={styles.spacer} />
          <ChatCardUpdated updatedMs={card.updatedMs} />
          {url && (
            <button type="button" className={styles.link} onClick={() => void openExternalUrl(url)}>
              {t("Open in Jira")}
            </button>
          )}
        </div>
        <p className={styles.summary}>{ticket.summary}</p>
        {(meta || ticket.parent) && (
          <span className={styles.meta}>
            {meta}
            {ticket.parent && (
              <>
                {meta && " · "}
                {inlineNodes(ticket.parent, base)}
              </>
            )}
          </span>
        )}
        {ticket.description && <InlineText text={ticket.description} base={base} />}
        {ticket.acceptance.length > 0 && (
          <>
            <span className={styles.label}>{t`Acceptance criteria · ${ticket.acceptance.length}`}</span>
            <ol className={styles.list}>
              {keyed(shown).map((a, i) => (
                <li key={a.key} className={styles.criterion}>
                  <span className={styles.number}>{i + 1}</span>
                  <span>{inlineNodes(a.value, base)}</span>
                </li>
              ))}
            </ol>
            {ticket.acceptance.length > CRITERIA_SHOWN && (
              <button
                type="button"
                className={styles.link}
                aria-expanded={allCriteria}
                onClick={() => setAllCriteria((v) => !v)}
              >
                {allCriteria ? t("Show fewer criteria") : t`Show all ${ticket.acceptance.length} criteria`}
              </button>
            )}
          </>
        )}
        {ticket.questions.length > 0 && (
          <>
            <span className={styles.label}>{t("Open questions")}</span>
            <ul className={styles.list}>
              {keyed(ticket.questions).map((q) => (
                <li key={q.key} className={styles.question}>
                  <span className={styles.dot} aria-hidden="true" />
                  <span>{inlineNodes(q.value, base)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {ticket.found.length > 0 && (
          <>
            <span className={styles.label}>{t("Found")}</span>
            <ul className={styles.list}>
              {keyed(ticket.found.map((f) => `${f.label}\n${f.url ?? f.file?.path}`)).map(({ key }, i) => {
                const f = ticket.found[i]!;
                return (
                  <li key={key} className={styles.found}>
                    <button
                      type="button"
                      className={styles.link}
                      title={f.url ?? f.file?.path}
                      onClick={() => openFound(f, cwd)}
                    >
                      {f.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <button
          type="button"
          className={styles.link}
          onClick={() => void executeAction(OPEN_TICKET_ACTION, { key: ticket.key, url })}
        >
          {t("Read the full ticket in the editor")}
        </button>
      </section>
      {active ? (
        <div className={styles.start}>
          <div className={styles.row}>
            <span className={styles.ask}>{t("How do you want to work?")}</span>
            <SegmentedControl
              aria-label={t("How do you want to work?")}
              value={mode}
              options={WORK_MODES.map((m) => ({ value: m.value, label: m.label }))}
              onChange={setMode}
            />
          </div>
          <Checkbox
            checked={worktree}
            onChange={setWorktree}
            label={
              <>
                {t("Work in a worktree")}
                {names && (
                  <>
                    {": "}
                    <span className={styles.folder} title={names.branch}>
                      {names.folder} · {names.branch}
                    </span>
                  </>
                )}
              </>
            }
          />
          <div className={styles.row}>
            <Checkbox checked={transition} onChange={setTransition} label={t`Move to ${inProgress}`} />
            <Button size="small" variant="primary" onClick={start}>
              {t("Start task")}
            </Button>
          </div>
        </div>
      ) : (
        started && (
          <span className={styles.started} role="status">
            {t`Started in ${t(modeLabel(started))} mode`}
          </span>
        )
      )}
    </div>
  );
}
