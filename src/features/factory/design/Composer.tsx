/** The box a design comment is written in. What is typed stays in the store until it is sent. */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { IconButton, Kbd } from "@/ui";
import { setDraft, useFactory } from "../store";
import styles from "./Comments.module.css";

/** The style sheet lets the box grow with its text; an older WebKit can't. */
const GROWS = typeof CSS !== "undefined" && CSS.supports?.("field-sizing", "content");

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
  /** At the left of the bottom row. */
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
  const box = useRef<HTMLTextAreaElement>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!autoFocus) return;
    const el = box.current!;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, [autoFocus, place]);

  useLayoutEffect(() => {
    if (GROWS) return;
    const { style } = box.current!;
    style.height = "auto";
    style.height = `${box.current!.scrollHeight}px`;
  }, [text]);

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
    if (e.key === "Escape") {
      e.preventDefault();
      if (onCancel) onCancel();
      else box.current?.blur();
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <div className={clsx(styles.composer, compact && styles.compact)}>
      {to}
      <textarea
        ref={box}
        rows={1}
        value={text}
        aria-label={label}
        placeholder={placeholder}
        onChange={(e) => setDraft(place, e.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className={styles.composerFoot}>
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
