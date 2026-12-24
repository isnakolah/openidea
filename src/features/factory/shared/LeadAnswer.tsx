/**
 * In the place of the Lead's answer until it is there: the same under a message in the Lead's window, in a task's
 * chat and under Health. Two lines high in every state, so nothing moves while it changes.
 */
import { useState } from "react";
import { useTx } from "@/platform/i18n";
import type { FactoryAction, Message } from "@/platform/ipc";
import { Icon, IconButton, tooltipAttrs } from "@/ui";
import { Dots } from "@/ui/motion";
import { useSessionNow } from "@/workbench/contributions";
import { isFixed } from "../board/model";
import { openSection } from "../manage/state";
import { act, refreshFactory, useFactory } from "../store";
import { useNow } from "./format";
import styles from "./LeadAnswer.module.css";
import { leadAnswer, SHOWS_TIME_MS, SILENT_MS, type LeadAnswer as Answer } from "./answering";

const NOTHING = { deliveries: [] };

/** What `message` waits for; `null` when nothing of the Lead's is missing. */
export function useLeadAnswer(message: Pick<Message, "deliveries"> | null): Answer | null {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const session = useSessionNow(factory?.members.find((m) => m.role === "lead")?.session ?? null);
  return factory ? leadAnswer(message ?? NOTHING, factory, session, tx) : null;
}

/** "12 s", then "1:05". */
function elapsed(ms: number, tx: ReturnType<typeof useTx>): string {
  const seconds = Math.floor(ms / 1000);
  return seconds < 60 ? tx`${seconds} s` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function Elapsed({ sinceMs }: { sinceMs: number }) {
  const tx = useTx();
  const ms = useNow(1000) - sinceMs;
  // A screen reader is not told of every second.
  return ms >= SHOWS_TIME_MS && <time aria-hidden="true">{elapsed(ms, tx)}</time>;
}

/** Whether nothing was heard since `heardMs` for so long that it has to be said. */
function useSilent(heardMs: number | null): boolean {
  return useNow(1000) - (heardMs ?? Infinity) >= SILENT_MS;
}

/** The Lead's answer to `message`, as long as it is not there. `soon`: it is still on its way to the factory. */
export function LeadAnswer({ message, soon }: { message: Message | null; soon?: boolean }) {
  const answer = useLeadAnswer(message);
  if (soon) return <Shown answer={{ kind: "sent" }} message={null} />;
  return answer && <Shown answer={answer} message={message?.id ?? null} />;
}

function Shown({ answer, message }: { answer: Answer; message: string | null }) {
  const tx = useTx();
  const reading = useFactory((s) => !s.factory || isFixed(s.factory));
  const silent = useSilent(answer.kind === "busy" ? answer.heardMs : null);
  const [busy, setBusy] = useState(false);
  const send = async (action: FactoryAction) => {
    if (busy) return;
    setBusy(true);
    await act(action);
    setBusy(false);
  };
  const { kind } = answer;
  const isOver = kind === "failed" || kind === "stopped";
  const canStop = kind === "busy" && message !== null && !reading;
  // Out of reach there is nobody to ask: the factory itself is looked for again.
  const lost = useFactory((s) => !!s.factory && !s.factory.host.connected);
  const canAsk = (isOver || silent) && message !== null && (lost || !reading);
  const text =
    kind === "sent"
      ? tx("Sent")
      : kind === "held"
        ? tx("Not delivered yet. It is sent when the Lead answers again")
        : isOver
          ? tx("Not answered")
          : silent
            ? tx("No word from the Lead for a minute")
            : answer.text;
  const more =
    kind === "failed" ? answer.text : kind === "stopped" ? tx("You stopped it") : kind === "busy" ? answer.said : "";
  return (
    <div className={styles.answer} data-lead-answer={silent ? "silent" : kind}>
      <div className={styles.line}>
        {(isOver || silent || kind === "held") && <Icon name={kind === "held" ? "hourglass" : "warning"} size={12} />}
        <span role="status" className={styles.text} {...tooltipAttrs(text, undefined, true)}>
          {text}
        </span>
        {kind === "busy" && !silent && <Dots />}
        {kind === "busy" && <Elapsed sinceMs={answer.sinceMs} />}
        <span className={styles.actions}>
          {kind === "failed" && answer.raw && (
            // Focusable, so that the keyboard reaches its tooltip too.
            <IconButton icon="info" iconSize={14} title="Why" {...tooltipAttrs(answer.raw, undefined, true)} />
          )}
          {kind === "failed" && answer.isModel && (
            <IconButton
              icon="settings"
              iconSize={14}
              title="Choose Another Model"
              onClick={() => void openSection("team")}
              {...tooltipAttrs("Choose Another Model, in Factory › Team")}
            />
          )}
          {canAsk && (
            <IconButton
              icon="refresh"
              iconSize={14}
              title="Try Again"
              aria-busy={busy}
              onClick={() => void (lost ? refreshFactory() : send({ type: "askAgain", message }))}
              {...(lost ? {} : tooltipAttrs("Try Again: the Lead gets your message once more"))}
            />
          )}
          {canStop && (
            <IconButton
              icon="stop"
              iconSize={14}
              title="Stop"
              aria-busy={busy}
              onClick={() => void send({ type: "stopAnswer", message })}
              {...tooltipAttrs("Stop: the Lead leaves this message unanswered")}
            />
          )}
        </span>
      </div>
      <p className={styles.more} data-tone={isOver ? "why" : undefined} {...tooltipAttrs(more, undefined, true)}>
        {more}
      </p>
    </div>
  );
}
