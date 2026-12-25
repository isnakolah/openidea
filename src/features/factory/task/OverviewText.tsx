/** What the task is for and where it stands, in a few lines; other words for it, and what was asked about it. */
import clsx from "clsx";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { executeAction } from "@/platform/actions";
import { writeClipboardText } from "@/platform/clipboard";
import { t, useTx } from "@/platform/i18n";
import type { FactorySnapshot, OverviewMark, OverviewTone, TaskCard, TaskDetail } from "@/platform/ipc";
import { Button, Dots, Icon, IconButton, Menu, mo, MotionGroup, tooltipAttrs, type MenuItem } from "@/ui";
import { isFixed, lead } from "../board/model";
import { withNames } from "../shared/names";
import { repositoriesOf, repositoryId } from "../shared/repository";
import { inOneVoice } from "../shared/voice";
import { useSendKey, useSendKeyName } from "../shared/sendKey";
import { CodeText, LinkedText, voiceOf } from "../shared/ui";
import { act, setDraft, useFactory } from "../store";
import { useKnownTicket } from "./jira";
import { overviewLines, shownTalk, talkOf, type LineGo, type Said, type ShownLine } from "./overviewLines";
import { chooseFor } from "./firstWork/choose";
import { closeOverviewForm, openOverviewForm, overviewDraft, useOverviewForm } from "./overviewState";
import { keyOf, type PageOf } from "./pageOf";
import { openTaskSubView, useTaskSubViews } from "./taskViews";
import { lostFocus } from "./review";
import { handOver, stopWatching, watch } from "./ticket";
import styles from "./OverviewText.module.css";

const TONES: readonly [tone: OverviewTone, label: string][] = [
  ["shorter", "Shorter"],
  ["plainer", "Plainer Words"],
  ["detailed", "More Detail"],
];

/** The host writes the lines and the answer to the wish for them in one go. */
const SAME_MS = 1000;

function Mark({ mark }: { mark: OverviewMark }) {
  const tx = useTx();
  switch (mark) {
    case "passed":
      return <Icon name="check" size={14} className={styles.passed} label={tx("Passed")} />;
    case "failed":
      return <Icon name="problems" size={14} className={styles.failed} label={tx("Failed")} />;
    case "you":
      return <Icon name="bell" size={14} className={styles.you} label={tx("Waits for you")} />;
    case "waits":
    case "none":
      return <Icon name="step-pending" size={14} className={styles.open} />;
  }
}

function Line({ line, at, children }: { line: ShownLine; at: number; children: ReactNode }) {
  return (
    <li data-mark={line.mark} {...mo(`overview:line:${at}`, "row", { out: "fade" })}>
      <span className={styles.mark} {...mo(`overview:mark:${at}`, undefined, { value: line.mark })}>
        <Mark mark={line.mark} />
      </span>
      <span className={styles.text} {...mo(`overview:text:${at}`, "say", { out: "fade", value: line.text })}>
        <LinkedText>{line.text}</LinkedText>
        {children && <> {children}</>}
      </span>
    </li>
  );
}

function Talk({
  said,
  shown,
  task,
  undo,
  undone,
}: {
  said: readonly Said[];
  /** The last of it. */
  shown: readonly Said[];
  task: number;
  /** Puts the wording before the last answer back, while that can be done. */
  undo: (() => void) | null;
  /** The answer whose wording was taken back here. */
  undone: string | null;
}) {
  const tx = useTx();
  const before = said[said.length - shown.length - 1];
  const last = shown.at(-1);
  return (
    <div className={styles.log} role="log" aria-label={tx("What was said about the overview")}>
      {before && (
        <button
          type="button"
          className={clsx(styles.link, styles.earlier)}
          onClick={() => void executeAction("factory.task.showMessage", { message: before.id, task })}
        >
          {tx("Earlier, in Activity")}
        </button>
      )}
      {shown.map((m, i) => {
        const mine = m.by === "You";
        const from = mine ? "overview:box" : `overview:said:${shown[i - 1]?.id}:writing`;
        return (
          <div
            key={m.id}
            className={styles.said}
            data-said={m.id}
            {...mo(`overview:said:${m.id}`, m.writing ? "fade" : mine ? "row" : "say", m.writing ? {} : { from })}
          >
            <b>{tx(voiceOf(m.by))}</b>
            {m.writing ? (
              <span className={styles.writing}>
                {tx("is writing")}
                <Dots />
              </span>
            ) : (
              <span className={styles.text} data-mo-words="" data-mo-read={mine ? undefined : ""}>
                {mine ? <CodeText>{m.text}</CodeText> : <LinkedText>{m.text}</LinkedText>}
                {m === last && undo && (
                  <>
                    {" "}
                    <IconButton icon="undo" iconSize={14} className={styles.undo} title="Undo" onClick={undo} />
                  </>
                )}
                {m.id === undone && <span className={styles.undone}> {tx("The old wording is back.")}</span>}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Ask({
  id,
  task,
  field,
  busy,
  onAsk,
  onClose,
}: {
  id: string;
  task: number;
  field: RefObject<HTMLInputElement | null>;
  busy: boolean;
  onAsk: (text: string, tone: OverviewTone | null) => void;
  onClose: () => void;
}) {
  const tx = useTx();
  const sends = useSendKey();
  const sendKey = useSendKeyName();
  const place = overviewDraft(task);
  const draft = useFactory((s) => s.drafts[place] ?? "");
  const text = draft.trim();
  const send = () => {
    if (text && !busy) onAsk(text, null);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };
  return (
    <form
      id={id}
      className={styles.form}
      {...mo("overview:form", "fade")}
      onKeyDown={onKey}
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <input
        ref={field}
        type="text"
        value={draft}
        readOnly={busy}
        placeholder={tx("Ask the Lead about this, or say how it should read")}
        aria-label={tx("Ask the Lead about the overview, or say how it should read")}
        onChange={(e) => setDraft(place, e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          // The form would send with every Enter, also when the person chose another key.
          e.preventDefault();
          if (sends(e)) send();
        }}
        {...mo("overview:box")}
      />
      {TONES.map(([tone, label]) => (
        <button
          key={tone}
          type="button"
          className={styles.tone}
          disabled={busy}
          onClick={() => onAsk(text, tone)}
          {...tooltipAttrs("Ask the Lead to reword it")}
        >
          {tx(label)}
        </button>
      ))}
      <button
        type="submit"
        className={styles.send}
        disabled={!text || busy}
        aria-label={tx("Send")}
        {...tooltipAttrs("Send", sendKey)}
      >
        <Icon name="arrow-up" size={14} />
      </button>
    </form>
  );
}

/** Why the Lead can't be asked for anything now. */
function useOff(factory: FactorySnapshot | null | undefined): string | null {
  const tx = useTx();
  if (!factory || !factory.host.connected) return tx("The factory can't be reached, so the Lead can't reword it.");
  if (isFixed(factory)) return tx("Another tool runs this project, so there is no Lead to write to.");
  return lead(factory) ? null : tx("The team has no Lead who could reword it.");
}

/** What the person does with a ticket the team has no part in. `left`: they no longer watch it. */
function TicketStep({
  card,
  left,
  fixed,
  factory,
}: {
  card: TaskCard;
  left: boolean;
  fixed: boolean;
  factory: FactorySnapshot | null;
}) {
  const tx = useTx();
  const repositories = factory ? repositoriesOf(factory) : [];
  /** Where the team is to do it. */
  const where = repositories.find((r) => r.id === repositoryId(card));
  const [busy, setBusy] = useState(false);
  // It is one button for both, so that the keyboard stays with it.
  const button = useRef<HTMLButtonElement>(null);
  const was = useRef(left);
  useEffect(() => {
    // The notification with Undo went away, and the keyboard with it.
    if (was.current !== left && lostFocus(button.current)) button.current?.focus({ preventScroll: true });
    was.current = left;
  }, [left]);
  const { mirror } = card;
  if (!mirror || mirror.gone) return null;
  const during = (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    void work().finally(() => setBusy(false));
  };
  return (
    <div className={styles.step}>
      {mirror.kind === "following" ? (
        <Button
          ref={button}
          disabled={fixed}
          aria-disabled={busy || undefined}
          {...tooltipAttrs(left ? undefined : "You watch it in Jira. The team leaves it alone.")}
          onClick={() => during(() => (left ? watch : stopWatching)(mirror.key, card.id))}
        >
          {left ? t("factory.follow.watchAgain") : t("factory.follow.stopWatching")}
        </Button>
      ) : (
        <>
          <Button variant="primary" disabled={busy || fixed} onClick={() => during(() => handOver(card.id))}>
            {tx("Hand to Team")}
          </Button>
          {factory && where && (
            <button
              type="button"
              className={styles.where}
              aria-haspopup="menu"
              aria-label={tx`Repository: ${where.name}`}
              disabled={busy || fixed}
              onClick={(e) => chooseFor(card, factory, e.currentTarget)}
              {...tooltipAttrs("Choose the Repository")}
            >
              <span>{where.name}</span>
              <Icon name="chevron-down" size={12} />
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** The two buttons at the right, the menu, the talk and the line to write in, for a task the Lead knows. */
function useWords(detail: TaskDetail | null, lines: readonly ShownLine[], factory: FactorySnapshot | null | undefined) {
  const tx = useTx();
  const task = detail?.card.id ?? null;
  const off = useOff(factory);
  const asking = useOverviewForm(task) && !off;
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const [undone, setUndone] = useState<string | null>(null);
  const chat = useRef<HTMLButtonElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const form = useId();

  // Opened by the person; a page that comes back with it open leaves the keyboard where it is.
  const was = useRef(asking);
  useEffect(() => {
    if (asking && !was.current) field.current?.focus();
    was.current = asking;
  }, [asking]);

  if (!detail || task === null) return null;
  const overview = detail.overview ?? null;
  const said = talkOf(detail);
  const last = said.at(-1);

  const during = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    chat.current?.focus();
    closeOverviewForm(task);
  };
  const ask = (text: string, tone: OverviewTone | null) =>
    during(async () => {
      if (!(await act({ type: "overviewAsk", task, text, tone }))) return;
      if (text) setDraft(overviewDraft(task), "");
      const { activeElement } = document;
      if (field.current?.form?.contains(activeElement) || activeElement === document.body) chat.current?.focus();
      closeOverviewForm(task);
    });

  const canUndo =
    !off &&
    !!last &&
    last.by !== "You" &&
    !last.writing &&
    !!overview?.canUndo &&
    overview.reworded &&
    !overview.pending &&
    last.atMs >= overview.atMs - SAME_MS;
  const undo = () =>
    during(async () => {
      if (!last || !(await act({ type: "overviewUndo", task }))) return;
      setUndone(last.id);
      // The link that was pressed is gone.
      (field.current ?? chat.current)?.focus();
    });

  const copy = () => {
    const text = [detail.goal && inOneVoice(detail.goal), ...lines.map((l) => l.text)].filter(Boolean).join("\n");
    void writeClipboardText(withNames(text, factory));
  };
  const items: MenuItem[] = [
    { kind: "header", label: off ?? tx("Ask the Lead to reword it"), verbatim: true },
    ...TONES.map(([tone, label]): MenuItem => ({
      label,
      checked: !!overview?.lines.length && overview.tone === tone,
      disabled: !!off || busy,
      run: () => void ask("", tone),
    })),
    { label: "Say How It Should Read…", disabled: !!off, run: () => openOverviewForm(task) },
    { kind: "separator" },
    ...(overview?.reworded
      ? [
          {
            label: "Put the Lead's First Wording Back",
            disabled: !!off || busy,
            run: () => void during(() => act({ type: "overviewFirst", task })),
          },
        ]
      : []),
    { label: "Copy", run: copy },
  ];

  const buttons = (
    <div className={styles.buttons}>
      <IconButton
        ref={chat}
        icon="toolwindow-comments"
        iconSize={14}
        title={off ?? "Ask the Lead about this, or say how it should read"}
        aria-label={tx("Ask the Lead about the overview")}
        pressed={asking}
        aria-controls={asking ? form : undefined}
        aria-disabled={!!off || undefined}
        onClick={() => {
          if (off) return;
          if (asking) closeOverviewForm(task);
          else openOverviewForm(task);
        }}
      />
      <IconButton
        ref={more}
        icon="more-horizontal"
        iconSize={14}
        title="Reword it, and more"
        aria-label={tx("Reword the overview, and more")}
        aria-haspopup="menu"
        aria-expanded={menu}
        onClick={() => setMenu(!menu)}
      />
      <Menu
        open={menu}
        onClose={() => setMenu(false)}
        anchor={more}
        placement="bottom-end"
        aria-label={tx("Reword the overview, and more")}
        items={items}
      />
    </div>
  );
  return {
    buttons,
    talk: said.length > 0 && (
      <Talk
        said={said}
        shown={shownTalk(detail)}
        task={task}
        undo={canUndo ? () => void undo() : null}
        undone={undone}
      />
    ),
    form: asking && (
      <Ask
        id={form}
        task={task}
        field={field}
        busy={busy}
        onAsk={(text, tone) => void ask(text, tone)}
        onClose={close}
      />
    ),
    // What is said, by whom and whether the line is open: only a change of it moves anything.
    moves: `${asking} ${undone} ${canUndo} ${said.map((m) => m.id).join(" ")}`,
  };
}

export function OverviewText({ page, onAnswer }: { page: PageOf; onAnswer: (decision: string) => void }) {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const views = useTaskSubViews();
  const issue = useKnownTicket(keyOf(page) ?? "");
  const mine = page.kind === "ticket" ? page.card : null;
  // One the person stopped watching is off the board, and can come back.
  const left =
    page.kind === "ticket" && !mine
      ? factory?.setAside.find((c) => c.mirror?.kind === "following" && c.mirror.key === page.key)
      : undefined;
  const card = mine ?? left;
  const detail = page.kind === "ticket" ? null : page.detail;
  const lines = overviewLines(page, factory ?? null, issue);
  // The Lead writes about the team's own tasks, not about what somebody else does.
  const words = useWords(page.kind === "task" ? page.detail : null, lines, factory);
  const goal = detail?.goal.trim();

  const link = (go: LineGo | undefined) => {
    if (!go) return null;
    if ("answer" in go)
      return (
        <button type="button" className={styles.link} onClick={() => onAnswer(go.answer)}>
          {tx("Answer")}
        </button>
      );
    if ("choose" in go)
      return (
        detail &&
        factory &&
        !isFixed(factory) && (
          <button
            type="button"
            className={styles.link}
            aria-haspopup="menu"
            onClick={(e) => chooseFor(detail.card, factory, e.currentTarget)}
          >
            {tx("Choose the Repository")}
          </button>
        )
      );
    if (!detail || !views.some((v) => v.id === "flows")) return null;
    return (
      <button
        type="button"
        className={styles.link}
        onClick={() => void openTaskSubView(detail.card.id, "flows", go.flow)}
      >
        {tx("Open the Flow")}
      </button>
    );
  };

  return (
    <MotionGroup
      className={styles.frame}
      when={`${words?.moves} ${lines.map((l) => `${l.mark} ${l.text}`).join("\n")}`}
    >
      <section className={styles.overview} aria-label={tx("Overview")} {...mo("overview", undefined, { size: true })}>
        {words?.buttons}
        {goal && (
          <p className={clsx(styles.goal, words && styles.beside)}>
            <LinkedText>{goal}</LinkedText>
          </p>
        )}
        {lines.length > 0 && (
          <ul className={clsx(styles.lines, words && !goal && styles.beside)}>
            {lines.map((line, i) => (
              // oxlint-disable-next-line react/no-array-index-key -- a line has no identity but its place
              <Line key={i} line={line} at={i}>
                {link(line.go)}
              </Line>
            ))}
          </ul>
        )}
        {words?.talk}
        {words?.form}
        {card && (
          <TicketStep card={card} left={!!left} fixed={!factory || isFixed(factory)} factory={factory ?? null} />
        )}
      </section>
    </MotionGroup>
  );
}
