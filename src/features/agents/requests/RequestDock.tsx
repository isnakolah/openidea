/**
 * The requests of a chat, above its message box: one at a time, in the order they arrived, with
 * the waiting ones listed over it. One the agent is paused for comes next, but never replaces the
 * one shown. The conversation keeps a line for each where it was asked.
 */
import type { AgentEntry, AgentTask } from "@/bindings";
import { useT, useTx } from "@/platform/i18n";
import { reducedMotion } from "@/platform/motion";
import { Icon, IconButton } from "@/ui";
import { RequestKeysContext, type RequestKeys } from "@/workbench/ChatCard";
import { useAgentSideAsks, useChatCardRenderers, usePaneShown } from "@/workbench/contributions";
import clsx from "clsx";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { FormCard, UrlElicitationCard } from "../FormCard";
import { QuestionForm, type QuestionAnswer } from "../session/QuestionForm";
import { providerName, useRowTask } from "../session/shared";
import { WorkflowCardRequest } from "../session/WorkflowCardEntry";
import { cardKey, reopenCard, useCardAnswers } from "./cardAnswers";
import { clearRound, dockOf, showRequest, updateDock, useDock } from "./dockState";
import { PermissionRequest, SideAskRequest } from "./PermissionRequest";
import { chatRequests, nextRequest, waitingAfter, type ChatRequest } from "./requests";
import styles from "./RequestDock.module.css";

/** Waiting requests listed without opening the list. */
const WAITING_SHOWN = 2;
/** After an answer, presses are ignored this long: a second press was meant for the request before. */
const SETTLE_MS = 300;

const TYPING = "input:not([type='checkbox'], [type='radio']), textarea, select, [contenteditable='true'], .cm-editor";
const ANSWER_KEY = /^(?:Enter|Escape|[1-9])$/;

/** A request of the round, or the answer to one that left no other trace. */
type RoundItem = Omit<ChatRequest, "source"> & Partial<Pick<ChatRequest, "source">>;

export function RequestDock({
  task,
  entries,
  drafts,
  className,
}: {
  task: AgentTask;
  entries: readonly AgentEntry[] | null;
  /** Answers being typed, kept while another request is shown. */
  drafts: RefObject<Map<string, QuestionAnswer[]>>;
  className?: string;
}) {
  const tx = useTx();
  const t = useT();
  const id = task.id;
  const agent = providerName(task.provider);
  const allAsks = useAgentSideAsks((s) => s.asks);
  const cardAnswers = useCardAnswers();
  const cardAsks = useChatCardRenderers((s) => s.asks);
  const { queue, workflow } = task;
  const requests = useMemo(
    () =>
      chatRequests(
        { id, queue, workflow },
        entries ?? [],
        allAsks.filter((a) => a.taskId === id),
        agent,
      ),
    // oxlint-disable-next-line react/exhaustive-deps -- cards read their answers and what they ask from these stores
    [id, queue, workflow, entries, allAsks, agent, cardAnswers, cardAsks],
  );
  const dock = useDock(id);
  const open = requests.filter((r) => r.open);
  const current = open.find((r) => r.id === dock.current) ?? nextRequest(requests, dock.current);
  const currentId = current?.id ?? null;

  const openIds = open.map((r) => r.id).join("\n");
  const blockingIds = open.flatMap((r) => (r.blocking ? [r.id] : [])).join("\n");
  const seenBlocking = useRef(blockingIds);
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const ids = openIds ? openIds.split("\n") : [];
    const { round, current: shownId } = dockOf(id);
    if (!ids.length) {
      // One request leaves no receipt: the conversation says what was answered.
      if (round.length === 1) clearRound(id);
      return;
    }
    const going = round.some((r) => ids.includes(r));
    const next = going ? [...round, ...ids.filter((r) => !round.includes(r))] : ids;
    if (next.length !== round.length || !going || shownId !== currentId)
      updateDock(id, {
        round: next,
        current: currentId,
        ...(going ? {} : { listed: false }),
      });
  }, [id, openIds, currentId]);
  // The agent pausing is worth unfolding for. It comes next in the list, but what the user reads stays put.
  useEffect(() => {
    const before = seenBlocking.current.split("\n");
    seenBlocking.current = blockingIds;
    const paused = blockingIds ? blockingIds.split("\n").find((r) => !before.includes(r)) : undefined;
    if (paused && dockOf(id).folded) updateDock(id, { folded: false, current: paused });
  }, [id, blockingIds]);
  useEffect(() => {
    if (!entries) return;
    const asking = new Set(
      entries.flatMap((e) =>
        (e.type === "question" || e.type === "permission") && !e.chosen ? [`${e.type}:${e.id}`] : [],
      ),
    );
    for (const key of drafts.current.keys()) if (!asking.has(key)) drafts.current.delete(key);
  }, [entries, drafts]);

  const area = useRef<HTMLElement | null>(null);
  const keys = useRef<RequestKeys | null>(null);
  const publishKeys = useCallback((k: RequestKeys | null) => void (keys.current = k), []);
  const settled = useRef(0);
  const shownRef = useRef<HTMLDivElement>(null);
  const before = useRef(currentId);
  const focusNext = useRef(false);
  const busy = current?.source.type === "card" && cardAnswers.busy.has(cardKey(id, current.source.card.id));
  useLayoutEffect(() => {
    // The dock itself is gone after the last answer; the message box beside it takes the focus.
    if (ref.current) area.current = ref.current.parentElement;
    const was = before.current;
    before.current = currentId;
    const asked = focusNext.current;
    focusNext.current = false;
    if (was === currentId) return;
    if (was !== null && !asked) settled.current = performance.now() + SETTLE_MS;
    const el = ref.current;
    if (was !== null && document.hasFocus() && !reducedMotion())
      shownRef.current?.animate?.([{ opacity: 0, transform: "translateX(8px)" }, {}], {
        duration: 140,
        easing: "ease-out",
      });
    const active = document.activeElement;
    const free = !active || active === document.body || !!el?.contains(active);
    if (was === null || !(free || asked)) return;
    if (currentId !== null) el?.focus({ preventScroll: true });
    else area.current?.querySelector<HTMLElement>(".cm-content")?.focus({ preventScroll: true });
  }, [currentId]);
  // An action the user backed out of gives the keyboard back to its request.
  const wasBusy = useRef(false);
  useLayoutEffect(() => {
    const ended = wasBusy.current && !busy;
    wasBusy.current = busy;
    if (ended && document.activeElement === document.body && before.current !== null && keys.current)
      ref.current?.focus({ preventScroll: true });
  }, [busy]);

  const show = (request: string) => {
    focusNext.current = true;
    showRequest(id, request);
  };
  const shown = usePaneShown();
  const folded = dock.folded;
  const blocking = !!current?.blocking;
  const order = open.map((r) => r.id);
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  useLayoutEffect(() => {
    onKey.current = (e) => {
      const el = ref.current;
      const target = e.target as HTMLElement | null;
      if (!el || !current || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      // Only while this chat holds the focus: keys typed elsewhere never answer for it.
      if (!target || !(el.closest("[data-agent-task]") ?? el).contains(target) || target.closest(TYPING)) return;
      const inside = el.contains(target);
      if (inside && (e.key === "ArrowLeft" || e.key === "ArrowRight") && order.length > 1) {
        const at = order.indexOf(current.id) + (e.key === "ArrowLeft" ? -1 : 1);
        e.preventDefault();
        show(order.at(at % order.length)!);
        return;
      }
      if (!ANSWER_KEY.test(e.key)) return;
      // Elsewhere in the chat only what the agent is paused for is answered, and never by Enter.
      if (!inside && (!blocking || e.key === "Enter")) return;
      // Enter on a button presses it, except on a choice: there it gives the answer.
      if (e.key === "Enter" && target.closest("button:not([role='radio'], [role='checkbox']), a[href], summary"))
        return;
      const run =
        e.key === "Enter"
          ? keys.current?.main
          : e.key === "Escape"
            ? keys.current?.no
            : keys.current?.digits?.[Number(e.key) - 1];
      if (!run) return;
      e.preventDefault();
      if (e.repeat || busy || performance.now() < settled.current) return;
      run();
    };
  });
  useEffect(() => {
    if (!shown || folded || currentId === null) return;
    const listen = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, [shown, folded, currentId]);

  if (task.status === "archived") return null;
  const round = dock.round.flatMap((r): RoundItem[] => {
    const known = requests.find((x) => x.id === r);
    if (known) return [known];
    const given = dock.given.get(r);
    return given ? [{ ...given, id: r, blocking: false, open: false, changeable: false }] : [];
  });
  const answered = round.filter((r) => !r.open).length;
  const total = round.length;
  const left = open.length;
  const many = total > 1;
  if (!current && !many) return null;

  const all = (
    <ul className={styles.rows}>
      {round.map((r) => (
        <li key={r.id}>
          {r.open ? (
            <WaitingRow request={r} current={r.id === currentId} onShow={() => show(r.id)} />
          ) : (
            <div className={styles.row}>
              <span className={styles.done}>
                <Icon name="check" size={12} />
              </span>
              <span className={styles.rowTitle}>{r.title}</span>
              <span className={styles.side}>{r.answer ?? tx("Answered")}</span>
              {r.changeable && r.source?.type === "card" && (
                <button
                  type="button"
                  className={styles.change}
                  onClick={() => {
                    if (r.source?.type !== "card") return;
                    reopenCard(cardKey(id, r.source.card.id));
                    show(r.id);
                  }}
                >
                  {tx("Change")}
                </button>
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );

  if (!current)
    return (
      <section
        ref={ref}
        className={clsx(styles.dock, className)}
        aria-label={tx("Requests")}
        data-requests=""
        data-skip-autofocus=""
        tabIndex={-1}
      >
        <div className={styles.head}>
          <span className={styles.done}>
            <Icon name="check" size={14} />
          </span>
          <span className={styles.receipt} role="status">
            {tx`${answered} requests answered`}
          </span>
          <button
            type="button"
            className={styles.progress}
            aria-expanded={dock.listed}
            onClick={() => updateDock(id, { listed: !dock.listed })}
          >
            {dock.listed ? tx("Hide") : tx("Show")}
          </button>
          <IconButton icon="close" size="small" title="Dismiss" onClick={() => clearRound(id)} />
        </div>
        {dock.listed && all}
      </section>
    );

  const waiting = waitingAfter(requests, currentId);
  const more = waiting.length - WAITING_SHOWN;
  if (folded)
    return (
      <section
        ref={ref}
        className={clsx(styles.dock, className)}
        aria-label={tx("Requests")}
        data-requests=""
        data-skip-autofocus=""
        tabIndex={-1}
      >
        <div className={styles.head}>
          <span className={clsx(styles.dot, blocking && styles.dotBlocking)} aria-hidden="true" />
          <span className={styles.foldedTitle}>{current.title}</span>
          <span className={styles.side}>{tx`${left} left`}</span>
          <IconButton
            icon="chevron-up"
            size="small"
            title="Show Requests"
            onClick={() => updateDock(id, { folded: false })}
          />
        </div>
      </section>
    );

  return (
    <section
      ref={ref}
      className={clsx(styles.dock, className)}
      aria-label={tx("Requests")}
      data-requests=""
      data-skip-autofocus=""
      tabIndex={-1}
      onClickCapture={(e) => {
        // `detail` is 0 for presses from the keyboard or assistive tech, which go through `onKey`'s guard or are meant.
        if (e.detail > 1 && performance.now() < settled.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      {many && (
        <div className={styles.queue}>
          <div className={styles.head}>
            <button
              type="button"
              className={styles.progress}
              aria-expanded={dock.listed}
              onClick={() => updateDock(id, { listed: !dock.listed })}
            >
              <span aria-live="polite">{tx`${answered} of ${total} answered`}</span>
              <Icon name={dock.listed ? "chevron-up" : "chevron-down"} size={12} />
            </button>
            <span className={styles.spacer} />
            <IconButton
              icon="minus"
              size="small"
              title="Hide Requests"
              onClick={() => updateDock(id, { folded: true })}
            />
          </div>
          {dock.listed ? (
            all
          ) : (
            <ul className={styles.rows}>
              {waiting.slice(0, WAITING_SHOWN).map((r, i) => (
                <li key={r.id}>
                  <WaitingRow
                    request={r}
                    side={
                      i === WAITING_SHOWN - 1 && more > 0 ? tx`+${more} more` : i === 0 ? t("agents.next") : undefined
                    }
                    onShow={() => show(r.id)}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <RequestKeysContext.Provider value={publishKeys}>
        <div key={current.id} ref={shownRef} className={styles.current} inert={busy} aria-busy={busy || undefined}>
          <RequestBody task={task} request={current} drafts={drafts} agent={agent} />
        </div>
      </RequestKeysContext.Provider>
    </section>
  );
}

function WaitingRow({
  request,
  side,
  current = false,
  onShow,
}: {
  request: Pick<ChatRequest, "title" | "blocking">;
  side?: string;
  current?: boolean;
  onShow: () => void;
}) {
  const tx = useTx();
  return (
    <button
      type="button"
      className={clsx(styles.row, current && styles.rowCurrent)}
      aria-current={current || undefined}
      title={request.title}
      onClick={onShow}
    >
      <span className={clsx(styles.dot, request.blocking && styles.dotBlocking)} aria-hidden="true" />
      <span className={styles.rowTitle}>{request.title}</span>
      {(side || current) && <span className={styles.side}>{current ? tx("Shown below") : side}</span>}
    </button>
  );
}

function RequestBody({
  task,
  request,
  drafts,
  agent,
}: {
  task: AgentTask;
  request: ChatRequest;
  drafts: RefObject<Map<string, QuestionAnswer[]>>;
  agent: string;
}) {
  const row = useRowTask(task);
  const { source } = request;
  if (source.type === "card") return <WorkflowCardRequest task={row} card={source.card} />;
  if (source.type === "ask")
    return (
      <SideAskRequest
        ask={source.ask}
        agent={agent}
        onAnswer={(answer) =>
          updateDock(task.id, {
            given: new Map(dockOf(task.id).given).set(request.id, {
              title: request.title,
              answer,
            }),
          })
        }
      />
    );
  const { entry } = source;
  if (entry.type === "permission" && entry.form) return <FormCard task={row} entry={entry} form={entry.form} />;
  if (entry.type === "permission" && entry.urlElicitation)
    return <UrlElicitationCard task={row} entry={entry} elicitation={entry.urlElicitation} />;
  if (entry.questions?.length)
    return <QuestionForm task={row} entry={entry} questions={entry.questions} drafts={drafts} docked />;
  return entry.type === "permission" ? <PermissionRequest task={task} entry={entry} /> : null;
}
