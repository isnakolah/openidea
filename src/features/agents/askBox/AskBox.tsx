import { useLayoutEffect, useRef, useState } from "react";
import { Icon, IconButton, type ContextMenuHeaderApi } from "@/ui";
import { notifications, type ContextMenuTarget } from "@/workbench/contributions";
import { askContexts, askPlaceholder } from "./model";
import { enqueue } from "./enqueue";
import styles from "./AskBox.module.css";

interface AskBoxProps {
  target: ContextMenuTarget;
  api: ContextMenuHeaderApi;
  /** The agent of the chat the question goes to, and its logo. */
  agent: string;
  icon: string;
}

/** Sends `question` about `target` to the chat the user is in; failures show as a notification. */
export async function sendAsk(target: ContextMenuTarget, question: string): Promise<void> {
  try {
    await enqueue({ text: question, context: await askContexts(target), origin: "askBox" });
  } catch (e) {
    notifications().notify({
      level: "error",
      title: "Couldn't send the message",
      body: e instanceof Error ? e.message : String(e),
    });
  }
}

/** The field at the top of a context menu: typing starts at once, ↩ sends, the arrows move into the menu. */
export function AskBox({ target, api, agent, icon }: AskBoxProps) {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const placeholder = askPlaceholder(target, agent);
  useLayoutEffect(() => input.current?.focus({ preventScroll: true }), []);

  const send = () => {
    const question = text.trim();
    if (!question) return;
    api.close();
    void sendAsk(target, question);
  };

  return (
    <div className={styles.box}>
      <span className={styles.star} aria-hidden="true">
        <Icon name={icon} size={14} />
      </span>
      <input
        ref={input}
        className={styles.input}
        value={text}
        placeholder={placeholder}
        aria-label={placeholder}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            send();
          } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            e.stopPropagation();
            api.focusItems(e.key === "ArrowDown" ? "first" : "last");
          }
        }}
      />
      <IconButton
        icon="send-plain"
        size="small"
        tone="accent"
        title="Send to the current chat"
        shortcut="↩"
        disabled={!text.trim()}
        onClick={send}
      />
    </div>
  );
}
