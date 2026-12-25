/**
 * The Follow tab: one place to look into what the team does. What comes in changes the picture and nothing else:
 * no focus, no caret and no scroll of somebody who reads.
 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { isPopupOpen } from "@/ui";
import type { EditorInput } from "@/workbench/contributions";
import { isFixed } from "../board/model";
import { useNow } from "../shared/format";
import { landOn, useKeyboardFromTab } from "../shared/pageFocus";
import { useFactory } from "../store";
import { Everyone } from "./Everyone";
import styles from "./follow.module.css";
import type { FollowData, Target } from "./kind";
import { standingOf } from "./model";
import { Nobody } from "./Nobody";
import { followRows } from "./rows";
import { writeToTheLead } from "./stepIn";
import { catchUp, follow, hold, setList, turn, useFollow } from "./store";
import { Task } from "./Task";
import { sameTarget, Who } from "./Who";

const EVERYONE: Target = { type: "everyone" };
/** Writes with these keys, or goes through its own choices with them. */
const WRITES = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";
/** Below this width the steps are behind their button; the style has the same number. */
const NARROW = 860;

const goBack = () => void executeAction("agents.toggleFollow");

/** The arrow keys go through the rows of Everyone. */
function moveInRows(page: HTMLElement, by: 1 | -1): void {
  const rows = [...page.querySelectorAll<HTMLElement>("[data-follow-open]")];
  const row = document.activeElement?.closest("[data-follow-row]");
  const at = rows.findIndex((r) => row?.contains(r));
  rows[at < 0 ? (by === 1 ? 0 : rows.length - 1) : at + by]?.focus();
}

export function FollowTab({ input }: { input: EditorInput }) {
  const tx = useTx();
  const page = useRef<HTMLElement>(null);
  const writeButton = useRef<HTMLButtonElement>(null);
  const factory = useFactory((s) => s.factory);
  const followed = useFollow((s) => s.target);
  const steps = useFollow((s) => s.steps);
  const now = useFollow((s) => s.now);
  const atMs = useNow();
  // Which task the box is open for: another one begins without it.
  const [sayingTo, setSayingTo] = useState<string | null>(null);
  useKeyboardFromTab(page);

  // What was pressed may go with its press: the keyboard stays in the tab. A step that comes takes nobody's focus.
  const isInside = useRef(false);
  useLayoutEffect(() => {
    if (isInside.current && document.activeElement === document.body) landOn(page.current);
  });
  // A press on an empty place elsewhere focuses nothing, and yet the person has left.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Node) || !page.current?.contains(e.target)) isInside.current = false;
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, []);

  if (!factory) return null;
  const target = followed ?? (input.data as FollowData | undefined)?.target ?? EVERYONE;
  const isAll = target.type === "everyone";
  const newest = isAll ? now : steps.slice(-1);
  const rows = followRows(factory, newest, { partsOf: isAll ? target.partsOf : undefined, atMs });
  const row = rows.find((r) => sameTarget(r.target, target));
  const card =
    target.type === "task"
      ? ([...factory.cards, ...factory.setAside].find((c) => c.id === target.task) ?? null)
      : null;
  const isNobody =
    (target.type === "task" && !card) ||
    (isAll && (rows.length === 0 || standingOf(factory, null, now).is === "nobody"));
  const fixed = isFixed(factory);
  const toWhom = target.type === "task" ? `task:${target.task}` : target.type;
  const saying = sayingTo === toWhom;

  const pick = (to: Target) => {
    if (!followed || !sameTarget(to, followed)) follow(to);
    setList(false);
  };
  const onWrite = () => {
    if (isAll || isNobody || fixed) return;
    if (target.type === "lead") return writeToTheLead();
    setSayingTo(saying ? null : toWhom);
  };
  /** Closes the innermost thing that is open; with nothing open it goes back to one's own work. */
  const stepOut = () => {
    if (saying) {
      setSayingTo(null);
      writeButton.current?.focus({ preventScroll: true });
    } else if (!isAll && useFollow.getState().list && (page.current?.clientWidth ?? 0) <= NARROW) setList(false);
    else goBack();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.defaultPrevented || isPopupOpen() || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    // A popup of the page is drawn elsewhere, and its keys still come by here.
    if (!(e.target instanceof Element) || !e.currentTarget.contains(e.target) || e.nativeEvent.isComposing) return;
    const { key } = e;
    const take = (run: () => void) => {
      e.preventDefault();
      e.stopPropagation();
      run();
    };
    if (key === "Escape") return take(stepOut);
    if (e.target.closest(WRITES)) return;
    if (key === "0") return take(() => pick(EVERYONE));
    if (/^[1-9]$/.test(key)) {
      const wanted = rows.find((r) => r.number === Number(key));
      return wanted && take(() => pick(wanted.target));
    }
    if (isAll) {
      if (key === "ArrowDown" || key === "ArrowUp")
        take(() => moveInRows(e.currentTarget, key === "ArrowDown" ? 1 : -1));
      return;
    }
    switch (key) {
      case "ArrowLeft":
        return take(() => turn(-1));
      case "ArrowRight":
        return take(() => turn(1));
      case "End":
        return take(catchUp);
      case "m":
      case "M":
        return take(onWrite);
      case " ":
        // It presses a button.
        if (e.target.closest("button, a, [role='button']")) return;
        return take(() => {
          if (useFollow.getState().at === null) hold();
          else catchUp();
        });
    }
  };

  return (
    <section
      ref={page}
      className={styles.follow}
      aria-label={tx("Follow")}
      data-factory-follow={toWhom}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onFocus={() => void (isInside.current = true)}
      onBlur={(e) => {
        // Without a next element it was taken off the page, or the window lost the focus.
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) isInside.current = false;
      }}
    >
      {!(isNobody && isAll) && (
        <Who
          rows={rows}
          factory={factory}
          target={target}
          onPick={pick}
          onLeave={goBack}
          leaveKey={shortcutLabel("agents.toggleFollow")}
        />
      )}
      {isNobody ? (
        <Nobody factory={factory} fixed={fixed} onPick={pick} />
      ) : isAll ? (
        <Everyone rows={rows} factory={factory} onPick={pick} />
      ) : (
        <Task
          key={toWhom}
          factory={factory}
          card={card}
          row={row}
          fixed={fixed}
          saying={saying}
          onSay={(open) => setSayingTo(open ? toWhom : null)}
          writeButton={writeButton}
          onWrite={onWrite}
        />
      )}
    </section>
  );
}
