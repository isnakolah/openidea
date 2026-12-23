/** A card written by hand, for someone who already knows what it should say. */
import { useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { TaskPriority, TaskSize } from "@/platform/ipc";
import { Button, Popup, Select } from "@/ui";
import { act } from "../store";
import styles from "./board.module.css";

interface Draft {
  title: string;
  goal: string;
  checks: string;
  size: TaskSize;
  priority: TaskPriority;
}
const EMPTY: Draft = { title: "", goal: "", checks: "", size: "medium", priority: "normal" };
/** What was written and not added yet, by project: closing the card is no reason to write it again. */
const drafts = new Map<string, Draft>();

export function NewTask({
  project,
  anchor,
  onClose,
  onMade,
}: {
  project: string;
  anchor: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  onMade: (task: number) => void;
}) {
  const tx = useTx();
  const [draft, setDraft] = useState(() => drafts.get(project) ?? EMPTY);
  const { title, goal, checks, size, priority } = draft;
  const write = (change: Partial<Draft>) => {
    const next = { ...draft, ...change };
    drafts.set(project, next);
    setDraft(next);
  };
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const add = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    const receipt = await act({
      type: "addTask",
      task: {
        title: title.trim(),
        goal: goal.trim(),
        size,
        priority,
        checks: checks
          .split("\n")
          .map((c) => c.trim())
          .filter(Boolean),
        includes: [],
        excludes: [],
        mayTouch: [],
        after: [],
        parent: null,
        fromMessage: null,
      },
    });
    setBusy(false);
    if (!receipt) return;
    drafts.delete(project);
    if (receipt.task !== null) onMade(receipt.task);
    onClose();
  };
  return (
    <Popup
      open
      onClose={onClose}
      anchor={anchor}
      placement="bottom-start"
      role="dialog"
      aria-label={tx("New Task")}
      trapFocus
      closeOnOutsideClick={!title && !goal && !checks}
      closeOnDeactivate={false}
      className={styles.newTask}
    >
      <form
        ref={form}
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void add();
          }
        }}
      >
        <label>
          <span>{tx("Title")}</span>
          <input data-autofocus="" type="text" value={title} onChange={(e) => write({ title: e.target.value })} />
        </label>
        <label>
          <span>{tx("What should be true when it is done")}</span>
          <textarea rows={3} value={goal} onChange={(e) => write({ goal: e.target.value })} />
        </label>
        <label>
          <span>{tx("Checks, one per line")}</span>
          <textarea
            rows={3}
            value={checks}
            placeholder={tx("Left empty, the Lead writes them before work starts")}
            onChange={(e) => write({ checks: e.target.value })}
          />
        </label>
        <div className={styles.newTaskRow}>
          <Select
            aria-label={tx("Size")}
            value={size}
            onChange={(v) => write({ size: v as TaskSize })}
            options={[
              { value: "small", label: tx("Small") },
              { value: "medium", label: tx("Medium") },
              { value: "large", label: tx("Large") },
            ]}
          />
          <Select
            aria-label={tx("Priority")}
            value={priority}
            onChange={(v) => write({ priority: v as TaskPriority })}
            options={[
              { value: "high", label: tx("High") },
              { value: "normal", label: tx("Normal") },
              { value: "low", label: tx("Low") },
            ]}
          />
          <span className={styles.grow} />
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={!title.trim() || busy}>
            Add to Planned
          </Button>
        </div>
      </form>
    </Popup>
  );
}
