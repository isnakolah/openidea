/** What the agent may not do without the user: its permission prompts, and what other features ask about its calls. */
import type { AgentTask } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { Input } from "@/ui";
import { RequestActions, RequestFrame, type ChatCardButton } from "@/workbench/ChatCard";
import type { AgentSideAsk } from "@/workbench/contributions";
import { useState } from "react";
import {
  alwaysAllowScope,
  isStopOption,
  permissionDetails,
  permissionOption,
  trayOptions,
  type PermissionEntry,
} from "../permission";
import { providerName, shortTitle } from "../session/shared";
import { respond } from "../store";
import styles from "./RequestDock.module.css";

export function PermissionRequest({ task, entry }: { task: AgentTask; entry: PermissionEntry }) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const agent = providerName(task.provider);
  const { title, detail, command } = permissionDetails(entry, agent);
  const answer = (option: string | null) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    void respond(task.id, entry.id, option)
      .catch((e: unknown) => setError(String(e)))
      .finally(() => setBusy(false));
  };
  const yes = entry.options.filter((o) => !o.kind.startsWith("reject") && !isStopOption(o));
  const main = yes.find((o) => o.kind === "allow_once") ?? yes[0];
  const buttons = entry.options.map((o): ChatCardButton => {
    const scope = alwaysAllowScope(o, command);
    const { label } = permissionOption(o, !!command);
    return {
      id: o.id,
      label: scope ? `${label}: ${tx("Commands like {command}").replace("{command}", scope)}` : label,
      kind: o === main ? "main" : yes.includes(o) ? "variant" : "no",
      escape: isStopOption(o),
      detail: o.name,
      disabled: busy,
      run: () => answer(o.id),
    };
  });
  if (!buttons.length)
    buttons.push({
      id: "cancel",
      label: tx("Cancel"),
      kind: "no",
      disabled: busy,
      run: () => answer(null),
    });
  return (
    <RequestFrame
      title={title}
      note={tx`${agent} is paused until you answer`}
      actions={
        <RequestActions buttons={buttons} digits={trayOptions(entry.options).numbered.map((o) => () => answer(o.id))} />
      }
    >
      {command ? (
        <pre className={styles.command} tabIndex={0} aria-label={tx("Command")}>
          <code>{command}</code>
        </pre>
      ) : (
        detail && <span className={styles.detail}>{shortTitle(task, detail)}</span>
      )}
      {error && (
        <span className={styles.error} role="alert">
          {error}
        </span>
      )}
    </RequestFrame>
  );
}

/** Another feature's question about a tool call; `onAnswer` hears what was chosen. */
export function SideAskRequest({
  ask,
  agent,
  onAnswer,
}: {
  ask: AgentSideAsk;
  agent: string;
  onAnswer: (label: string) => void;
}) {
  const tx = useTx();
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const asked = ask.options.find((o) => o.id === reasonFor);
  const answer = (option: AgentSideAsk["options"][number], why?: string) => {
    onAnswer(option.label);
    ask.answer(option.id, why);
  };
  const send = () => asked && answer(asked, reason.trim() || undefined);
  const main = ask.options.find((o) => o.reason === undefined);
  const buttons: ChatCardButton[] = asked
    ? [
        { id: "send", label: tx("Send"), kind: "main", run: send },
        {
          id: "back",
          label: tx("Back"),
          kind: "no",
          run: () => setReasonFor(null),
        },
      ]
    : ask.options.map((o) => ({
        id: o.id,
        label: o.label,
        kind: o === main ? "main" : o.reason === undefined ? "variant" : "no",
        run: () => (o.reason === undefined ? answer(o) : setReasonFor(o.id)),
      }));
  return (
    <RequestFrame
      title={ask.title}
      note={tx`${agent} is paused until you answer`}
      actions={<RequestActions buttons={buttons} />}
    >
      {ask.detail && <span className={styles.detail}>{ask.detail}</span>}
      {asked && (
        <Input
          autoFocus
          aria-label={asked.label}
          placeholder={asked.reason}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== "Escape") return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "Enter") send();
            else setReasonFor(null);
          }}
        />
      )}
    </RequestFrame>
  );
}
