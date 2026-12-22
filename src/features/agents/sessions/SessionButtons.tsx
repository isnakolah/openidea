/**
 * The title bar's sessions, each in its own place: the open one shows its name there, the others
 * are small state buttons. One click opens a session where it is (⌥-click shows only its chat);
 * hover or focus shows what it is doing, and lets you answer its question without switching.
 */
import clsx from "clsx";
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import type { AgentTask } from "@/bindings";
import { executeAction, type Action } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { Icon, Spinner, ToolbarGroupDivider } from "@/ui";
import { useAskingWork } from "@/workbench/contributions";
import { taskDisplayTitle } from "../model";
import { switchToSession } from "../sessionEnvironmentSwitch";
import { openTask, useAgents } from "../store";
import { pendingRequest } from "../workItems";
import { attentionOf, useOpenSession } from "./attention";
import { SessionHoverCard } from "./SessionHoverCard";
import { isRemoved, rowKind } from "./sessionsModel";
import { useSessionsUi } from "./sessionsState";
import { PLACE_COUNT, placesOf, slotAction, useSessionSlots } from "./sessionSlots";
import styles from "./SessionWidget.module.css";

/** How a recent-session button shows its session. */
export type SlotState = "needs" | "failed" | "running" | "done" | "seen" | "removed";

/** How long the card stays once the pointer leaves, so it can travel from the button to the card. */
const LEAVE_GRACE_MS = 220;

/** The sessions by place, with their states. */
function useSlots(current: string | null): { task: AgentTask; state: SlotState }[] {
  const tasks = useAgents((s) => s.tasks);
  const entries = useAgents((s) => s.entries);
  const unread = useAgents((s) => s.unread);
  const awaitingCommit = useAgents((s) => s.awaitingCommit);
  const awaitingPush = useAgents((s) => s.awaitingPush);
  const status = useSessionsUi((s) => s.status);
  const order = useSessionSlots((s) => s.shown);
  const asks = useAskingWork(tasks.keys());
  const slots = useMemo(() => {
    const awaiting = { awaitingCommit, awaitingPush };
    const asking = (t: AgentTask) => asks.has(t.id) || attentionOf(t, entries.get(t.id), unread, awaiting) === "needs";
    // A session whose worktree went leaves the buttons unless it asks something.
    const live = [...tasks.values()].filter((t) => t.id === current || !isRemoved(t, status.get(t.id)) || asking(t));
    return placesOf({ tasks: live, current, order, asking }).map((id) => {
      const task = tasks.get(id)!;
      const waits = asking(task) || !!pendingRequest(entries.get(id));
      const kind = rowKind(task, status.get(id), waits);
      const state: SlotState =
        kind === "waiting"
          ? "needs"
          : kind === "failed" || kind === "running" || kind === "removed"
            ? kind
            : unread.has(id)
              ? "done"
              : "seen";
      return { task, state };
    });
  }, [tasks, entries, unread, awaitingCommit, awaitingPush, status, order, asks, current]);
  const ids = slots.map((s) => s.task.id).join("\n");
  useEffect(() => {
    useSessionSlots.setState({ shown: ids ? ids.split("\n") : [] });
  }, [ids]);
  return slots;
}

const STATE_TEXT: Record<SlotState, string> = {
  needs: "Needs you",
  failed: "Failed",
  running: "Running",
  done: "Finished, unread",
  seen: "Finished",
  removed: "Worktree removed",
};

function SlotMark({ state }: { state: SlotState }) {
  switch (state) {
    case "needs":
      return <Icon name="warning" size={14} />;
    case "failed":
      return <Icon name="error" size={14} />;
    case "running":
      return <Spinner size={12} />;
    case "done":
      return <Icon name="success" size={14} />;
    case "seen":
      return <Icon name="success" size={14} className={styles.seen} />;
    case "removed":
      return <span className={styles.removed} aria-hidden="true" />;
  }
}

/** Opens `id`: switching the window to it, or with `chatOnly` showing only its chat here. */
function openSlot(id: string, chatOnly: boolean) {
  // A factory's session belongs to a task, and the task is the place.
  const task = useAgents.getState().tasks.get(id)?.factory?.task;
  if (!chatOnly && task != null) return void executeAction("factory.task.open", { task });
  if (chatOnly) openTask(id, { here: true });
  else void switchToSession(id);
}

/** `open`: the control of the session the window shows, put in its place; first when there is none. */
export function SessionButtons({ open }: { open: ReactNode }) {
  const tx = useTx();
  const current = useOpenSession();
  const slots = useSlots(current);
  const places = useRef<HTMLSpanElement>(null);
  // The button pressed became the open session: the keyboard stays on it.
  const pressed = useRef<string | null>(null);
  useEffect(() => {
    if (pressed.current === null || pressed.current !== current) return;
    pressed.current = null;
    if (document.activeElement === document.body)
      places.current?.querySelector<HTMLElement>("[data-session-open] button")?.focus({ preventScroll: true });
  }, [current]);
  // The slot whose card is open, and its button for the card to sit under.
  const [hovered, setHovered] = useState<{ id: string; el: HTMLButtonElement } | null>(null);
  const hover = hovered?.id ?? null;
  const setHover = (next: null) => setHovered(next);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const show = (id: string, el: HTMLButtonElement) => {
    cancel();
    setHovered({ id, el });
  };
  const leave = () => {
    cancel();
    timer.current = setTimeout(() => setHover(null), LEAVE_GRACE_MS);
  };
  useEffect(() => cancel, []);
  const shown = slots.find((s) => s.task.id === hover);
  const at = slots.findIndex((s) => s.task.id === current);
  const openPlace = (
    <>
      {at > 0 && <ToolbarGroupDivider />}
      <span className={styles.open} data-session-open="">
        {open}
      </span>
      {at < slots.length - 1 && <ToolbarGroupDivider />}
    </>
  );
  return (
    <span ref={places} className={styles.places}>
      {at < 0 && openPlace}
      {slots.map(({ task, state }, i) => {
        if (i === at) return <Fragment key={task.id}>{openPlace}</Fragment>;
        const key = shortcutLabel(slotAction(i + 1));
        const label = `${taskDisplayTitle(task)}. ${tx(STATE_TEXT[state])}`;
        return (
          <button
            key={task.id}
            type="button"
            className={clsx(styles.slot, styles[`slot_${state}`])}
            aria-label={key ? `${label}. ${key}` : label}
            aria-haspopup="dialog"
            aria-expanded={hover === task.id}
            data-testid="session-slot"
            onClick={(e: MouseEvent) => {
              setHover(null);
              if (!e.altKey) pressed.current = task.id;
              openSlot(task.id, e.altKey);
            }}
            onMouseEnter={(e: MouseEvent<HTMLButtonElement>) => show(task.id, e.currentTarget)}
            onMouseLeave={leave}
            onFocus={(e: FocusEvent<HTMLButtonElement>) => show(task.id, e.currentTarget)}
            onBlur={leave}
            onKeyDown={(e: KeyboardEvent<HTMLButtonElement>) => {
              // Into the card, to answer its question from the keyboard.
              if (e.key !== "ArrowDown") return;
              e.preventDefault();
              show(task.id, e.currentTarget);
              requestAnimationFrame(() =>
                document.querySelector<HTMLElement>("[data-session-card] button, [data-session-card] input")?.focus(),
              );
            }}
          >
            <SlotMark state={state} />
            {state === "done" && <span className={styles.unread} aria-hidden="true" />}
          </button>
        );
      })}
      {shown && (
        <SessionHoverCard
          task={shown.task}
          state={shown.state}
          slot={slots.indexOf(shown) + 1}
          anchor={{ current: hovered?.el ?? null }}
          onPointer={(inside) => (inside ? cancel() : leave())}
          onClose={(reason) => {
            cancel();
            setHover(null);
            if (reason === "escape") hovered?.el.focus();
          }}
          onOpen={(chatOnly) => {
            setHover(null);
            openSlot(shown.task.id, !!chatOnly);
          }}
        />
      )}
    </span>
  );
}

/** Switch to Recent Session 1–4: the title bar's recent-session buttons, from the keyboard. */
const SLOT_TITLES = [
  "Switch to Recent Session 1",
  "Switch to Recent Session 2",
  "Switch to Recent Session 3",
  "Switch to Recent Session 4",
];

export const sessionSlotActions: Action[] = Array.from({ length: PLACE_COUNT }, (_, i) => ({
  id: slotAction(i + 1),
  title: SLOT_TITLES[i]!,
  description: "Switches to the session in that place among the title bar's sessions.",
  category: "Agents",
  when: "projectOpen",
  enabled: () => !!useSessionSlots.getState().shown[i],
  run: () => {
    const id = useSessionSlots.getState().shown[i];
    if (id) void switchToSession(id);
  },
}));
