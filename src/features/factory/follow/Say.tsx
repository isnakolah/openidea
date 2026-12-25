/** One line to who works. It goes with their next step. */
import { useEffect, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { Member } from "@/platform/ipc";
import { IconButton } from "@/ui";
import { useLeft } from "../shared/left";
import { RoleFace } from "../shared/RoleFace";
import styles from "./follow.module.css";
import { writeTo } from "./stepIn";

interface SayProps {
  task: number;
  member: Member;
  /** "Builder", as the person calls it. */
  who: string;
  /** Sent. */
  onSent: () => void;
}

export function Say({ task, member, who, onSent }: SayProps) {
  const tx = useTx();
  // Words that were not sent are there again.
  const [text, setText] = useLeft(`factory.follow.say:${task}`, "");
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  // The person opened it, to write.
  useEffect(() => field.current?.focus({ preventScroll: true }), []);
  const label = tx`Write to the ${who}`;
  const send = async () => {
    if (busy || !text.trim()) return;
    setBusy(true);
    const sent = await writeTo(task, member, text);
    setBusy(false);
    if (!sent) return;
    setText("");
    onSent();
  };
  return (
    <form
      className={styles.say}
      data-follow-say=""
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <RoleFace role={member.role} title={who} />
      <input
        ref={field}
        value={text}
        aria-label={label}
        placeholder={label}
        autoComplete="off"
        onChange={(e) => setText(e.target.value)}
      />
      <span className={styles.sayHint}>
        {member.role === "committer" ? tx("The Lead passes it on") : tx("Read at its next step")}
      </span>
      <IconButton
        type="submit"
        icon="send"
        size="small"
        title="Send"
        shortcut="↵"
        tone={text.trim() ? "accent" : "default"}
        aria-disabled={!text.trim() || busy || undefined}
      />
    </form>
  );
}
