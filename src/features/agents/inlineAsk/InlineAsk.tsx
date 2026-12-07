import { useMemo, useState } from "react";
import { commands } from "@/bindings";
import { call } from "@/platform/ipc";
import { useTx } from "@/platform/i18n";
import { Button } from "@/ui/Button";
import { Popup } from "@/ui/Popup";
import { Select } from "@/ui/Select";
import { notifications } from "@/workbench/contributions";
import { agentReferences } from "../copyReference";
import { taskDisplayTitle } from "../model";
import { HOME, openHome, openTask, updateComposer, useAgents } from "../store";
import { askMessage, askTargets, useInlineAsk } from "./model";
import styles from "./InlineAsk.module.css";

const NEW_TASK = "";

function baseName(path: string) {
  return path.slice(path.replace(/\\/g, "/").lastIndexOf("/") + 1);
}

/** The popup under the selection; mounted as an overlay while a question is open. */
export function InlineAskOverlay() {
  const context = useInlineAsk((s) => s.context);
  const initial = useInlineAsk((s) => s.initial);
  const close = useInlineAsk((s) => s.close);
  if (!context) return null;
  return <InlineAsk key={`${context.path}:${context.lines.from}`} initial={initial} onClose={close} />;
}

function InlineAsk({ initial, onClose }: { initial: string; onClose: () => void }) {
  const tx = useTx();
  const context = useInlineAsk((s) => s.context)!;
  const tasks = useAgents((s) => s.tasks);
  const docked = useAgents((s) => s.docked);
  const targets = useMemo(() => askTargets([...tasks.values()], docked, context.path), [tasks, docked, context.path]);
  const [text, setText] = useState(initial);
  const [target, setTarget] = useState<string>(targets[0]?.id ?? NEW_TASK);
  const { from, to } = context.lines;
  const where = `${baseName(context.path)}:${from === to ? from : `${from}–${to}`}`;
  const count = context.problems.length;

  const send = async () => {
    if (!text.trim()) return;
    const message = askMessage(text, agentReferences([{ path: context.path, lines: context.lines }]), context.problems);
    onClose();
    if (target === NEW_TASK) {
      updateComposer(HOME, { text: message });
      openHome();
      return;
    }
    try {
      openTask(target);
      await call(commands.agentPrompt(target, { text: message, files: [], images: [] }, false));
    } catch (e) {
      notifications().notify({
        level: "error",
        title: tx`Cannot send the question`,
        body: e instanceof Error ? e.message : String(e),
      });
    }
  };

  return (
    <Popup
      open
      anchor={context.anchor}
      placement="bottom-start"
      onClose={onClose}
      className={styles.popup}
      role="dialog"
      aria-label={tx`Ask Agent`}
      trapFocus
      autoFocus
      restoreFocus
    >
      <div className={styles.head}>
        <span className={styles.title}>{tx`Ask about ${where}`}</span>
        {count > 0 && <span className={styles.meta}>{count === 1 ? tx`+ 1 problem` : tx`+ ${count} problems`}</span>}
      </div>
      <textarea
        className={styles.input}
        data-autofocus
        rows={2}
        value={text}
        placeholder={tx`What should the agent look at?`}
        aria-label={tx`Question`}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void send();
          }
        }}
      />
      <div className={styles.foot}>
        <span className={styles.target}>
          <span>{tx`Send to`}</span>
          <Select
            variant="chip"
            value={target}
            onChange={setTarget}
            aria-label={tx`Send to`}
            options={[
              ...targets.map((t) => ({ value: t.id, label: taskDisplayTitle(t) })),
              { value: NEW_TASK, label: tx`New Task` },
            ]}
          />
        </span>
        <span className={styles.spacer} />
        <Button variant="ghost" onClick={onClose}>
          {tx`Cancel`}
        </Button>
        <Button variant="primary" disabled={!text.trim()} onClick={() => void send()} title={tx`Ask (⌘↩)`}>
          {tx`Ask`}
        </Button>
      </div>
    </Popup>
  );
}
