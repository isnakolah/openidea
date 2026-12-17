/**
 * The one comment box: a text field that wraps and grows to about 140px, then scrolls, with the
 * send button (a plain paper plane) at its bottom right. A leading `@Claude` is ordinary typed
 * text, tinted; with it the comment goes to Claude, without it the comment is plain. ↩ sends,
 * ⇧↩ adds a line, Esc cancels and gives the focus back.
 */
import { useLayoutEffect, useRef, useState } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { IconButton } from "@/ui";
import { claudeTagLength, goesToClaude, withoutClaudeTag } from "./model";
import styles from "./Comments.module.css";

export interface CommentBoxProps {
  initialText: string;
  onTextChange?: (text: string) => void;
  onSubmit: (text: string) => void | Promise<void>;
  onCancel: () => void;
  autoFocus?: boolean;
  /** Bumped to move the focus into the box again. */
  focusRequest?: number;
  /** Given the focus back on Escape. */
  returnFocus?: HTMLElement | null;
  /** A reply in a thread: no hint line. */
  reply?: boolean;
  /** Text above the field ("Pinned at this spot"). */
  label?: string;
  /** The field's placeholder, when not the default one ("Reply to Claude"). */
  placeholder?: string;
}

export function CommentBox({
  initialText,
  onTextChange,
  onSubmit,
  onCancel,
  autoFocus,
  focusRequest,
  returnFocus,
  reply,
  label,
  placeholder,
}: CommentBoxProps) {
  const tx = useTx();
  const [text, setText] = useState(initialText);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const toClaude = goesToClaude(text);
  const tag = claudeTagLength(text);
  const canSend = !busy && !!withoutClaudeTag(text);
  const sendLabel = toClaude ? tx("Send to Claude") : tx("Comment");

  useLayoutEffect(() => {
    const el = field.current;
    if (!el || !autoFocus) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, [autoFocus, focusRequest]);

  const change = (value: string) => {
    setText(value);
    onTextChange?.(value);
  };

  const submit = async () => {
    if (!canSend) return;
    setBusy(true);
    try {
      await onSubmit(text);
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    onCancel();
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  };

  return (
    <div className={styles.box}>
      {label && <span className={styles.boxLabel}>{label}</span>}
      <div className={clsx(styles.boxRow, reply && styles.boxRowReply)}>
        <div className={styles.field}>
          <div ref={mirror} className={styles.mirror} aria-hidden="true">
            {tag > 0 && <span className={styles.claudeTag}>{text.slice(0, tag)}</span>}
            {text.slice(tag)}
            {/* Keeps the height of a trailing empty line. */}
            {"​"}
          </div>
          <textarea
            ref={field}
            className={styles.input}
            value={text}
            rows={1}
            aria-label={tx("Comment")}
            placeholder={placeholder ?? (reply ? tx("Reply") : tx("Add a comment"))}
            spellCheck
            onChange={(e) => change(e.target.value)}
            onScroll={(e) => {
              if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.altKey && !e.metaKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                void submit();
              } else if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                cancel();
              }
            }}
          />
        </div>
        <IconButton
          icon="send-plain"
          tone="accent"
          size="small"
          iconSize={14}
          title={sendLabel}
          shortcut="↩"
          disabled={!canSend}
          className={styles.send}
          onClick={() => void submit()}
        />
      </div>
      {!reply && (
        <span className={styles.hint} aria-live="polite">
          {toClaude
            ? tx("Starts with @Claude, so Claude answers here in a line or two. Delete @Claude for a plain comment.")
            : tx("No @Claude: a plain comment, saved on the text and not sent to Claude.")}
        </span>
      )}
    </div>
  );
}
