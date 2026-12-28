/** A design is approved and becomes a task: its title and size, and what the card will say, before it is made. */
import { useMemo, useState, type RefObject } from "react";
import { tx as translate, useTx } from "@/platform/i18n";
import type { DesignBook, DesignFrame, DesignPage, TaskSize } from "@/platform/ipc";
import { Button, Popup, Select } from "@/ui";
import { confirm } from "@/workbench/messages";
import { commentsOn, framesOn, isOpen, screenOf } from "./model";
import { anotherCopy, approveTip, approvingNow, openTask, undrawn } from "./standing";
import { change, useDesign } from "./state";
import styles from "./Design.module.css";

export interface TaskWords {
  goal: string[];
  includes: string[];
  checks: string[];
  judge: string;
  size: TaskSize;
}

const statesOf = (frame: DesignFrame) => frame.states.map((s) => s.title).join(", ");

/** What the factory writes on the card, in the same words, in the person's language. */
export function wordsOf(book: DesignBook, page: DesignPage): TaskWords {
  const frames = framesOn(book, page);
  const { choice } = page;
  const chosen = choice?.options.find((o) => o.letter === choice.chosen);
  const built = new Set(
    book.frames.filter((f) => book.pages.some((p) => p.id === f.page && p.shelf === "built")).map((f) => f.id),
  );
  return {
    goal: [translate`Build the design “${page.title}”.`, ...frames.flatMap((f) => (f.caption ? [f.caption] : []))],
    includes: [
      chosen
        ? translate`Design of ${page.title}: ${chosen.letter}, ${chosen.title}`
        : translate`Design of ${page.title}`,
      ...(choice?.note ? [choice.note] : []),
      ...frames.map((f) =>
        built.has(screenOf(f))
          ? translate`${f.title}: ${statesOf(f)}. It is ${screenOf(f)}`
          : translate`${f.title}: ${statesOf(f)}. It is ${screenOf(f)}, a new screen`,
      ),
      ...commentsOn(book, page.id)
        .filter((c) => isOpen(c) && c.messages[0])
        .map((c) => translate`Asked on the design: ${c.messages[0]!.text}`),
    ],
    checks: [
      ...frames.map((f) => translate`“${f.title}” looks like its design in each state: ${statesOf(f)}`),
      ...(book.builtBy !== "pictures" && frames.length
        ? [translate`The capture shows ${[...new Set(frames.map(screenOf))].join(", ")} as built`]
        : []),
    ],
    judge: translate("That it looks as designed"),
    size: frames.length > 3 ? "large" : "medium",
  };
}

export function MakeTask({
  page,
  anchor,
  onClose,
}: {
  page: DesignPage;
  anchor: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const tx = useTx();
  const book = useDesign((s) => s.book);
  const approving = useDesign((s) => s.approving);
  // Said again in another language when that changes.
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  const words = useMemo(() => book && wordsOf(book, page), [book, page, tx]);
  const [size, setSize] = useState<TaskSize | null>(null);
  const [busy, setBusy] = useState(false);
  if (!book || !words) return null;
  const missing = undrawn(book, page);
  const elsewhere = page.task !== null && page.task.number === null;

  const add = async () => {
    if (busy || missing || approving) return;
    setBusy(true);
    const again =
      elsewhere &&
      (await confirm({
        title: tx("Approve"),
        message: anotherCopy(),
        ok: "Approve",
      }));
    const receipt =
      elsewhere && !again
        ? null
        : await change({ type: "designMakeTask", page: page.id, size: size ?? words.size, again });
    setBusy(false);
    if (!receipt) return;
    onClose();
    if (receipt.task !== null) openTask(receipt.task);
  };
  return (
    <Popup
      open
      onClose={onClose}
      anchor={anchor}
      placement="bottom-end"
      role="dialog"
      aria-label={tx("Approve")}
      trapFocus
      closeOnDeactivate={false}
      // The question about another copy's task lies over this one.
      closeOnOutsideClick={!busy}
      className={styles.makeTask}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
          e.preventDefault();
          void add();
        }}
      >
        <h3>{page.title}</h3>
        <p>{approveTip()}</p>
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- it scrolls, so the keyboard has to reach it */}
        <div className={styles.says} role="group" aria-label={tx("What the task will say")} tabIndex={0}>
          <Part title={tx("What should be true when it is done")} lines={words.goal} />
          <Part title={tx("Includes")} lines={words.includes} />
          <Part title={tx("Checks")} lines={words.checks} />
          <Part title={tx("You judge")} lines={[words.judge]} />
        </div>
        {missing && <p role="status">{tx`${missing.title} has no drawing yet.`}</p>}
        {approving && <p role="status">{approvingNow()}</p>}
        <div className={styles.makeTaskRow}>
          <Select
            aria-label={tx("Size")}
            value={size ?? words.size}
            onChange={setSize}
            options={[
              { value: "small", label: tx("Small") },
              { value: "medium", label: tx("Medium") },
              { value: "large", label: tx("Large") },
            ]}
          />
          <span className={styles.grow} />
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" data-autofocus="" disabled={busy || !!missing || approving}>
            Approve
          </Button>
        </div>
      </form>
    </Popup>
  );
}

function Part({ title, lines }: { title: string; lines: readonly string[] }) {
  if (!lines.length) return null;
  return (
    <section aria-label={title}>
      <b>{title}</b>
      {lines.map((line, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- the lines are read only and may be alike
        <p key={i}>{line}</p>
      ))}
    </section>
  );
}
