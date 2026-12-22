/** A card written by hand, for someone who already knows what it should say. */
import { useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { TaskPriority, TaskSize } from "@/platform/ipc";
import { Button, Popup, Select } from "@/ui";
import { act } from "../store";
import styles from "./board.module.css";

export function NewTask({
  anchor,
  onClose,
  onMade,
}: {
  anchor: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  onMade: (task: number) => void;
}) {
  const tx = useTx();
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [checks, setChecks] = useState("");
  const [size, setSize] = useState<TaskSize>("medium");
  const [priority, setPriority] = useState<TaskPriority>("normal");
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
          <input data-autofocus="" type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          <span>{tx("What should be true when it is done")}</span>
          <textarea rows={3} value={goal} onChange={(e) => setGoal(e.target.value)} />
        </label>
        <label>
          <span>{tx("Checks, one per line")}</span>
          <textarea
            rows={3}
            value={checks}
            placeholder={tx("Left empty, the Lead writes them before work starts")}
            onChange={(e) => setChecks(e.target.value)}
          />
        </label>
        <div className={styles.newTaskRow}>
          <Select
            aria-label={tx("Size")}
            value={size}
            onChange={(v) => setSize(v as TaskSize)}
            options={[
              { value: "small", label: tx("Small") },
              { value: "medium", label: tx("Medium") },
              { value: "large", label: tx("Large") },
            ]}
          />
          <Select
            aria-label={tx("Priority")}
            value={priority}
            onChange={(v) => setPriority(v as TaskPriority)}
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
