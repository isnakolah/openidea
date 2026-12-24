/**
 * The `ticket` card (Stage 1 · Ticket). Above the message box it asks how to work on the ticket:
 * in a worktree or in this checkout, moving it to In Progress, and Start task (Guided, or as a
 * pair or solo from its menu). In the conversation its line opens to the ticket at a glance.
 * Nothing changes in Jira or on disk until Start task: it runs `workflow.card.ticket.start`.
 */
import { useEffect, useState } from "react";
import type { TicketWorktreeNames } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { call, commands, isTauri } from "@/platform/ipc";
import { jiraStage } from "@/platform/jiraStatus";
import { openExternalUrl } from "@/platform/openUrl";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { withoutName } from "@/platform/titles";
import { Checkbox, NumberedChoices, StatusMark } from "@/ui";
import { ChatCardFrame, useKept, type ChatCardButton } from "@/workbench/ChatCard";
import { editorService, type ChatCardProps } from "@/workbench/contributions";
import { browseUrl } from "../site";
import { START_ACTION } from "./asks";
import { InlineText, inlineNodes } from "./InlineText";
import {
  CRITERIA_SHOWN,
  keyed,
  OPEN_TICKET_ACTION,
  startNote,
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

/** What Start task is called in each way of working; Guided is the main button. */
const START_LABELS: Record<WorkMode, string> = {
  guided: "Start task",
  pair: "Start as a pair",
  solo: "Start solo",
};

export function TicketCard(props: ChatCardProps) {
  const t = useTx();
  const { card, cwd, runAction } = props;
  const workflow = useProjectWorkflow((s) => s.workflow);
  const ticket = ticketView(card);
  const base = workflow?.jira?.baseUrl?.replace(/\/+$/, "") ?? null;
  const kept = `${props.task}\u0000${card.id}`;
  const [allCriteria, setAllCriteria] = useState(false);
  const [worktree, setWorktree] = useKept(`${kept}\u0000worktree`, workflow?.worktree?.auto ?? true);
  const [transition, setTransition] = useKept(`${kept}\u0000transition`, true);
  const docked = props.surface === "dock";
  const names = useWorktreeNames(docked ? (ticket?.key ?? null) : null, ticket?.summary ?? "", ticket?.type ?? null);
  if (!ticket) return props.fallback;

  const url = ticket.url ?? browseUrl(ticket.key, base);
  const inProgress = transitionTarget(workflow?.jira?.transitions, "start") ?? "In Progress";
  const active = card.state === "active";
  const start = (mode: WorkMode) => {
    const choices: StartChoices = { mode, worktree, transition };
    const value: StartValue = { ...choices, key: ticket.key, summary: ticket.summary, issueType: ticket.type };
    runAction(START_ACTION, {
      name: START_LABELS[mode],
      note: startNote(ticket.key, choices, inProgress),
      value,
    });
  };
  const read: ChatCardButton = {
    id: "read",
    label: t("Open ticket"),
    kind: "link",
    run: () => void executeAction(OPEN_TICKET_ACTION, { key: ticket.key, url }),
  };
  const title = withoutName(ticket.key, ticket.summary);
  const criteria = ticket.acceptance.length;
  const questions = ticket.questions.length;

  if (docked)
    return (
      <ChatCardFrame
        props={props}
        title={ticket.key}
        ask={t`How do you want to work on ${ticket.key}?`}
        own={[START_ACTION]}
        digits={[() => setWorktree(true), () => setWorktree(false)]}
        buttons={
          active
            ? [
                ...WORK_MODES.map((m): ChatCardButton => ({
                  id: `${START_ACTION}:${m.value}`,
                  label: t(START_LABELS[m.value]),
                  kind: m.value === "guided" ? "main" : "variant",
                  run: () => start(m.value),
                })),
                read,
              ]
            : [read]
        }
      >
        <p className={styles.text}>
          {[
            title,
            criteria === 1 ? t("1 acceptance criterion") : criteria > 1 ? t`${criteria} acceptance criteria` : null,
            questions === 1 ? t("1 open question") : questions > 1 ? t`${questions} open questions` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <NumberedChoices
          label={t`How do you want to work on ${ticket.key}?`}
          selected={worktree ? 0 : 1}
          onChoose={(i) => setWorktree(i === 0)}
          choices={[
            {
              label: t("In a worktree"),
              detail: names ? `${names.folder} · ${names.branch}` : t("Your current checkout stays as it is."),
            },
            {
              label: t("In this checkout"),
              detail: t("Stays on the branch that is checked out."),
            },
          ]}
        />
        <Checkbox checked={transition} onChange={setTransition} label={t`Move to ${inProgress}`} />
      </ChatCardFrame>
    );

  const shown = allCriteria ? ticket.acceptance : ticket.acceptance.slice(0, CRITERIA_SHOWN);
  const meta = [ticket.type, ticket.priority, ...ticket.components, ...ticket.labels, ticket.assignee]
    .filter(Boolean)
    .join(" · ");
  return (
    <ChatCardFrame
      props={props}
      title={`${ticket.key} ${title}`.trim()}
      figure={
        ticket.status && (
          <StatusMark
            kind={jiraStage({ name: ticket.status })}
            label={ticket.status}
            tip={t`${ticket.status} in Jira`}
          />
        )
      }
      icon="issue-open"
      buttons={[
        read,
        ...(url
          ? [
              {
                id: "web",
                label: t("Open in Jira"),
                kind: "link" as const,
                run: () => void openExternalUrl(url),
              },
            ]
          : []),
      ]}
    >
      <div className={styles.details}>
        <span className={styles.summary}>{title || ticket.summary}</span>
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
      </div>
    </ChatCardFrame>
  );
}
