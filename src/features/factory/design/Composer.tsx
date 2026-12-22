/** The box a design comment is written in. What is typed stays in the store until it is sent. */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { Member } from "@/platform/ipc";
import { IconButton, Kbd } from "@/ui";
import { complete, completionAt, type Completion } from "../shared/mentions";
import { Avatar } from "../shared/ui";
import { setDraft, useFactory } from "../store";
import { designers } from "./model";
import styles from "./Comments.module.css";

const NOBODY: readonly Member[] = [];

export interface ComposerProps {
  /** Where the draft is kept. */
  place: string;
  label: string;
  placeholder: string;
  /** Resolves to whether it was accepted; the draft is only cleared then. */
  onSend: (text: string) => Promise<boolean>;
  onCancel?: () => void;
  autoFocus?: boolean;
  /** Over the text: whom it goes to. */
  to?: ReactNode;
  /** Beside the mention button. */
  tools?: ReactNode;
  compact?: boolean;
}

export function Composer({
  place,
  label,
  placeholder,
  onSend,
  onCancel,
  autoFocus,
  to,
  tools,
  compact,
}: ComposerProps) {
  const tx = useTx();
  const text = useFactory((s) => s.drafts[place] ?? "");
  const members = useFactory((s) => s.factory?.members ?? NOBODY);
  const box = useRef<HTMLTextAreaElement>(null);
  const list = useId();
  const [caret, setCaret] = useState(0);
  const [choice, setChoice] = useState(0);
  const [closed, setClosed] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!autoFocus) return;
    const el = box.current!;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, [autoFocus, place]);

  const typed = closed ? null : completionAt(text, caret);
  // Only those who draw are asked here; anyone else is asked in the task.
  const options: Completion[] =
    typed?.sign === "@" ? complete(typed, designers(members), [], (role) => tx`Any ${role} who is free`) : [];
  const at = Math.min(choice, options.length - 1);

  const write = (next: string, caretAt: number) => {
    // Shown before the next key arrives, which must land after what was put in.
    flushSync(() => {
      setDraft(place, next);
      setCaret(caretAt);
      setClosed(false);
    });
    box.current?.focus({ preventScroll: true });
    box.current?.setSelectionRange(caretAt, caretAt);
  };
  const take = (o: Completion) => {
    const next = `${text.slice(0, typed!.from)}${o.insert} `;
    write(next + text.slice(caret).trimStart(), next.length);
  };
  const send = async () => {
    const words = text.trim();
    if (!words || sending) return;
    setSending(true);
    try {
      if (await onSend(words)) setDraft(place, "");
    } finally {
      setSending(false);
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    // The canvas has keys of its own.
    e.stopPropagation();
    if (options.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      setChoice((at + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
    } else if (options.length && (e.key === "Enter" || e.key === "Tab")) {
      e.preventDefault();
      take(options[at]!);
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (options.length) setClosed(true);
      else if (onCancel) onCancel();
      else box.current?.blur();
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <div className={clsx(styles.composer, compact && styles.compact)}>
      {to}
      {options.length > 0 && (
        <ul id={list} role="listbox" aria-label={tx("Designers")} className={styles.people}>
          {options.map((o, i) => (
            <li
              key={o.insert}
              id={`${list}-${i}`}
              role="option"
              aria-selected={i === at}
              onPointerDown={(e) => {
                e.preventDefault();
                take(o);
              }}
            >
              {o.member && <Avatar name={o.member.name} member={o.member} size="small" />}
              <b>{o.label}</b>
              <span>{o.detail}</span>
            </li>
          ))}
        </ul>
      )}
      <textarea
        ref={box}
        rows={1}
        value={text}
        aria-label={label}
        aria-autocomplete="list"
        aria-controls={options.length ? list : undefined}
        aria-activedescendant={options.length ? `${list}-${at}` : undefined}
        placeholder={placeholder}
        onChange={(e) => {
          setDraft(place, e.target.value);
          setCaret(e.target.selectionStart);
          setChoice(0);
          setClosed(false);
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onKeyDown={onKeyDown}
      />
      <div className={styles.composerFoot}>
        <IconButton
          icon="mention"
          title="Mention a designer"
          onClick={() =>
            write(`${text}${text && !/\s$/.test(text) ? " " : ""}@`, text.length + (text && !/\s$/.test(text) ? 2 : 1))
          }
        />
        {tools}
        <span className={styles.grow} />
        {onCancel && <IconButton icon="close" title="Cancel" onClick={onCancel} />}
        {!compact && (
          <span className={styles.sendHint}>
            <Kbd binding="Enter" /> {tx("to send")}
          </span>
        )}
        <IconButton
          icon="arrow-up"
          size="small"
          className={clsx(styles.send, text.trim() && styles.ready)}
          title="Send"
          disabled={!text.trim() || sending}
          onClick={() => void send()}
        />
      </div>
    </div>
  );
}
