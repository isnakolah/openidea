/** The Standup view: what was done, what moves, what is held up and what comes next, in plain words. */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type MouseEvent,
  type RefObject,
} from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type {
  FactorySnapshot,
  Standup,
  StandupItem,
  StandupNote,
  StandupPending,
  StandupSection,
} from "@/platform/ipc";
import { Button, Icon, IconButton, selectableText, showContextMenu, Spinner, tooltipAttrs, type MenuItem } from "@/ui";
import { useSaySeen } from "../place/seen";
import { useNow } from "../shared/format";
import { memberWord } from "../shared/mentions";
import { NeedsBadge } from "../shared/NeedsBadge";
import { PersonFace, RoleFace } from "../shared/RoleFace";
import { StatusGlyph } from "../shared/StatusChip";
import { LinkedText } from "../shared/ui";
import { act, useFactory } from "../store";
import { isFixed, landsByPullRequest } from "./model";
import {
  askedText,
  chipsOf,
  copyStandup,
  dayText,
  factsOf,
  isScope,
  isShort,
  itemOf,
  loadStandup,
  namesPeople,
  placeOf,
  rangeName,
  RANGES,
  rangeText,
  scopeText,
  sectionName,
  SECTIONS,
  sendDraft,
  timeText,
  useStandup,
  whereText,
  whereTone,
  writeAgain,
  writtenText,
  type Scope,
} from "./standupView";
import { openWorkView } from "./workViews";
import styles from "./standup.module.css";

/** Opens a menu under the control that was pressed. */
function menuUnder(e: MouseEvent<HTMLElement>, title: string, items: MenuItem[]) {
  const r = e.currentTarget.getBoundingClientRect();
  showContextMenu({ x: r.left, y: r.bottom + 2 }, items, { title });
}

const RANGE = "button[data-range]";
const SENTENCE = "button[aria-pressed]";

interface PassingProps extends ComponentPropsWithoutRef<"div"> {
  /** Who gets the focus when this goes away with it; the question's box when there is nobody. */
  heir: (going: HTMLElement) => HTMLElement | null | undefined;
}

/** Something of the page that can go away while it has the focus. */
function Passing({ heir, ...rest }: PassingProps) {
  const box = useRef<HTMLDivElement>(null);
  const find = useRef(heir);
  useEffect(() => void (find.current = heir));
  useLayoutEffect(() => {
    const el = box.current!;
    const page = el.closest<HTMLElement>("[data-standup-page]");
    return () => {
      // The answers of an open question stand outside the page and give the focus back to it.
      if (!el.contains(el.ownerDocument.activeElement) && !el.querySelector('[aria-expanded="true"]')) return;
      const next = find.current(el);
      setTimeout(() => {
        const { activeElement, body } = el.ownerDocument;
        if (activeElement && activeElement !== body) return;
        const input = page?.querySelector<HTMLElement>("form input");
        const to = next?.isConnected ? next : (input ?? page?.querySelector<HTMLElement>(RANGE));
        to?.focus({ preventScroll: true });
      });
    };
  }, []);
  return <div ref={box} {...rest} />;
}

export function StandupView() {
  const factory = useFactory((s) => s.factory);
  return factory ? <Page factory={factory} /> : null;
}

function Page({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { project, standup, unread, range, day, scope } = useStandup();
  const input = useRef<HTMLInputElement>(null);
  const { projectId, revision, host } = factory;
  useSaySeen("work:standup", standup && tx`Standup, ${dayText(standup.day).replace(",", "")}`);
  // "Since yesterday" is another day after midnight.
  const today = new Date(useNow()).toDateString();
  useEffect(() => void loadStandup(projectId), [projectId, revision, host.connected, range, day, today]);

  if (!standup || project !== projectId)
    return (
      <div data-standup-page="" className={styles.page}>
        <div className={styles.unread}>
          {unread === null ? <Spinner /> : <Unread why={unread} project={projectId} />}
        </div>
      </div>
    );

  const fixed = isFixed(factory) || !standup.today;
  // After the menu has given the focus back.
  const focusInput = () => void setTimeout(() => input.current?.focus({ preventScroll: true }));
  const aim = (next: Scope) => {
    useStandup.setState({ scope: next });
    focusInput();
  };
  const toggle = (next: Scope) => aim(isScope(scope, next) ? null : next);

  return (
    <div data-standup-page="" className={styles.page}>
      <div className={styles.scroll}>
        <div className={styles.column}>
          <Header standup={standup} fixed={isFixed(factory)} />
          {unread !== null && <Unread why={unread} project={projectId} />}
          <p className={clsx(styles.summary, selectableText)}>
            <LinkedText>{standup.summary}</LinkedText>
          </p>
          <Notes standup={standup} at={null} fixed={fixed} />
          <Wishes wishes={standup.form.wishes} fixed={fixed} />
          {standup.sections
            .filter((s) => s.items.length > 0)
            .map((s) => (
              <Section
                key={s.id}
                section={s}
                standup={standup}
                factory={factory}
                scope={fixed ? null : scope}
                toggle={fixed ? null : toggle}
              />
            ))}
          {standup.sections.every((s) => s.items.length === 0) && (
            <p className={styles.quiet}>{tx("Nothing to tell for this time.")}</p>
          )}
        </div>
      </div>
      {!fixed && <AskBar standup={standup} factory={factory} input={input} aim={aim} focusInput={focusInput} />}
    </div>
  );
}

function Unread({ why, project }: { why: string; project: string }) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const again = () => {
    if (busy) return;
    setBusy(true);
    void loadStandup(project).finally(() => setBusy(false));
  };
  return (
    <Passing role="alert" className={styles.why} heir={(el) => el.closest("[data-standup-page]")?.querySelector(RANGE)}>
      <Icon name="warning" size={14} />
      <span>
        {tx("The standup could not be read.")} {why}
      </span>
      {/* Not `disabled`: that drops the focus. */}
      <Button size="small" aria-disabled={busy || undefined} onClick={again}>
        Try Again
      </Button>
    </Passing>
  );
}

function Header({ standup, fixed }: { standup: Standup; fixed: boolean }) {
  const tx = useTx();
  const { range } = useStandup();
  const rangeButton = useRef<HTMLButtonElement>(null);
  const show = (over: { range?: Standup["range"]; day: string | null }) =>
    useStandup.setState({ scope: null, ...over });
  const ranges = (): MenuItem[] => [
    ...RANGES.map((r) => ({
      label: rangeName(r),
      verbatim: true,
      checked: standup.today && r === range,
      run: () => show({ range: r, day: null }),
    })),
    ...(standup.days.length === 0
      ? []
      : [
          { kind: "separator" } satisfies MenuItem,
          { kind: "header", label: "Earlier Standups" } satisfies MenuItem,
          ...standup.days.map((day) => ({
            label: dayText(day),
            verbatim: true,
            checked: day === standup.day,
            run: () => show({ day }),
          })),
        ]),
  ];
  return (
    <header className={styles.header}>
      <h1>{tx("Standup")}</h1>
      <span className={styles.date}>{dayText(standup.day)}</span>
      <button
        ref={rangeButton}
        data-range=""
        type="button"
        className={styles.menuButton}
        aria-haspopup="menu"
        onClick={(e) => menuUnder(e, "What the standup covers", ranges())}
        {...tooltipAttrs(tx("What the standup covers"), undefined, true)}
      >
        {rangeText(standup)}
        <Icon name="chevron-down" size={12} />
      </button>
      {!standup.today && (
        <button
          type="button"
          className={styles.link}
          onClick={() => {
            // This one goes away.
            rangeButton.current?.focus();
            show({ day: null });
          }}
        >
          {tx("Show Today")}
        </button>
      )}
      <span className={styles.grow} />
      <span className={styles.written} aria-live="polite">
        {writtenText(standup)}
      </span>
      {standup.today && (
        <IconButton icon="refresh" title="Write It Again" disabled={fixed} onClick={() => void writeAgain()} />
      )}
      <Button size="small" title="Copy as text, to paste in chat or a ticket" onClick={() => void copyStandup("text")}>
        Copy
      </Button>
    </header>
  );
}

/** What the Lead was told about the form in words of the person's own. */
function Wishes({ wishes, fixed }: { wishes: readonly string[]; fixed: boolean }) {
  const tx = useTx();
  if (wishes.length === 0) return null;
  return (
    <div className={styles.wishes}>
      <span>{tx("The Lead keeps to:")}</span>
      {wishes.map((wish) => (
        <Passing
          key={wish}
          className={clsx(styles.tag, styles.wish)}
          heir={(el) => (el.nextElementSibling ?? el.previousElementSibling)?.querySelector("button")}
        >
          <span>{wish}</span>
          {!fixed && (
            <button
              type="button"
              aria-label={tx`Forget ${wish}`}
              onClick={() => void act({ type: "standupForget", wish })}
              {...tooltipAttrs(tx("Forget it"), undefined, true)}
            >
              <Icon name="close" size={10} />
            </button>
          )}
        </Passing>
      ))}
    </div>
  );
}

function Section({
  section,
  standup,
  factory,
  scope,
  toggle,
}: {
  section: StandupSection;
  standup: Standup;
  factory: FactorySnapshot;
  scope: Scope;
  /** Puts a part into the question, or takes it out; `null` when nothing can be asked. */
  toggle: ((scope: Scope) => void) | null;
}) {
  const tx = useTx();
  const name = sectionName(section.id);
  const more = section.total - section.items.length;
  const here: Scope = { section: section.id };
  return (
    <section aria-label={name} data-section={section.id} className={styles.section}>
      <div className={styles.head}>
        <span aria-hidden className={styles.bar} />
        <h2>{name}</h2>
        <span className={styles.count}>{section.total}</span>
        <span aria-hidden className={styles.rule} />
        {toggle && <AskAbout name={name} asked={isScope(scope, here)} onClick={() => toggle(here)} />}
      </div>
      <Notes standup={standup} at={here} fixed={!toggle} />
      <ul>
        {section.items.map((item) => (
          <Item
            key={item.task}
            item={item}
            standup={standup}
            factory={factory}
            short={isShort(standup, section.id)}
            people={namesPeople(standup, section.id)}
            asked={isScope(scope, { task: item.task })}
            toggle={toggle && (() => toggle({ task: item.task }))}
          />
        ))}
      </ul>
      {more > 0 && (
        <button type="button" className={clsx(styles.link, styles.more)} onClick={() => void openWorkView("board")}>
          {more === 1 ? tx("1 more on the board") : tx`${more} more on the board`}
        </button>
      )}
    </section>
  );
}

function AskAbout({
  name,
  asked,
  className,
  onClick,
}: {
  name: string;
  asked: boolean;
  className?: string;
  onClick: () => void;
}) {
  const tx = useTx();
  return (
    <IconButton
      className={clsx(styles.about, className)}
      icon="toolwindow-agents"
      iconSize={14}
      size="small"
      title={tx`Ask About ${name}`}
      pressed={asked}
      onClick={onClick}
    />
  );
}

/** One task as a person would say it at standup: its number, what it does, where it is, then the detail. */
function Item({
  item,
  standup,
  factory,
  short,
  people,
  asked,
  toggle,
}: {
  item: StandupItem;
  standup: Standup;
  factory: FactorySnapshot;
  short: boolean;
  people: boolean;
  /** It is what the question is about. */
  asked: boolean;
  toggle: (() => void) | null;
}) {
  const tx = useTx();
  const { task, ticket, title, detail, ask } = item;
  const decision = standup.today
    ? factory.decisions.find((d) => d.id === item.decision && d.state === "waiting")
    : undefined;
  const facts = short ? [] : factsOf(item, landsByPullRequest(factory));
  const faces = people ? item.people : [];
  const hasFacts = facts.length > 0 || faces.length > 0;
  const waits = decision !== undefined || (!standup.today && item.decision !== null);
  const about = toggle && <AskAbout name={`#${task}`} asked={asked} className={styles.spark} onClick={toggle} />;
  return (
    <li data-task={task} className={clsx(styles.item, asked && styles.asked)}>
      <span className={clsx(styles.glyph, waits ? styles.waits : item.place === "sentBack" && styles.failed)}>
        <StatusGlyph state={item.state} size={12} />
      </span>
      <div className={styles.body}>
        <div className={styles.line}>
          <button
            type="button"
            className={clsx(styles.link, styles.mono)}
            onClick={() => void executeAction("factory.task.open", { task })}
            {...tooltipAttrs(tx("Open the task"), undefined, true)}
          >
            #{task}
          </button>
          {ticket && (
            <button
              type="button"
              className={clsx(styles.link, styles.mono, styles.ticket)}
              onClick={() => void executeAction("factory.ticket.open", ticket)}
              {...tooltipAttrs(tx`Open ${ticket}`, undefined, true)}
            >
              {ticket}
            </button>
          )}
          {toggle ? (
            <button
              type="button"
              className={styles.title}
              aria-pressed={asked}
              onClick={toggle}
              {...tooltipAttrs(
                asked ? tx("In the question. Click to take it out") : tx`Ask about #${task}`,
                undefined,
                true,
              )}
            >
              {title}
            </button>
          ) : (
            <span className={styles.title}>{title}</span>
          )}
          <span className={styles.grow} />
          {!hasFacts && about}
          {decision ? (
            <Passing className={styles.badge} heir={(el) => el.closest("li")?.querySelector(SENTENCE)}>
              <NeedsBadge decision={decision} variant="row" />
            </Passing>
          ) : (
            <span className={clsx(styles.where, styles[whereTone(item)])}>{whereText(item, standup.atMs)}</span>
          )}
        </div>
        {!short && detail && (
          <div className={clsx(styles.detail, selectableText)}>
            <LinkedText>{detail}</LinkedText>
          </div>
        )}
        {hasFacts && (
          <div className={styles.meta}>
            {facts.map((f) => (
              <span key={f.kind} className={styles.fact}>
                <span className={clsx(styles.icon, styles[f.tone])}>
                  <Icon name={f.icon} size={12} />
                </span>
                {f.text}
              </span>
            ))}
            {faces.length > 0 && (
              <span className={styles.faces}>
                {faces.map((p) => (
                  <RoleFace key={p.name} role={p.role} size={16} title={memberWord(p.label)} />
                ))}
              </span>
            )}
            {about}
          </div>
        )}
        {ask && (
          <div className={styles.ask}>
            <span className={styles.face}>
              <PersonFace name={ask.who} size={16} />
            </span>
            <span className={selectableText}>
              <b>{tx`Ask ${ask.who}`}</b> <LinkedText>{ask.text}</LinkedText>
            </span>
          </div>
        )}
        <Notes standup={standup} at={{ task }} fixed={!toggle} />
      </div>
    </li>
  );
}

/** The answers that stand at one place, and the questions there that still wait for one. */
function Notes({ standup, at, fixed }: { standup: Standup; at: Scope; fixed: boolean }) {
  const here = (n: StandupNote | StandupPending) => isScope(placeOf(standup, n), at);
  return (
    <>
      {standup.notes.filter(here).map((n) => (
        <Note key={n.id} note={n} fixed={fixed} />
      ))}
      {standup.pending.filter(here).map((p) => (
        <Waiting key={p.message} pending={p} />
      ))}
    </>
  );
}

function Note({ note, fixed }: { note: StandupNote; fixed: boolean }) {
  const tx = useTx();
  return (
    <Passing
      data-note={note.id}
      className={styles.note}
      heir={(el) => el.closest("li, section")?.querySelector(SENTENCE)}
    >
      <div className={selectableText}>
        <span className={styles.question}>{askedText(note)}</span> <LinkedText>{note.text}</LinkedText>
      </div>
      <div className={styles.by}>
        <span>{tx`Added by the Lead, ${timeText(note.atMs)}`}</span>
        {!fixed && (
          <button
            type="button"
            className={styles.link}
            onClick={() => void act({ type: "standupRemoveNote", note: note.id })}
          >
            {tx("Remove")}
          </button>
        )}
      </div>
    </Passing>
  );
}

function Waiting({ pending: { question, blocked } }: { pending: StandupPending }) {
  const tx = useTx();
  return (
    <div className={clsx(styles.note, blocked !== null && styles.blocked)}>
      <div className={styles.question}>{question}</div>
      <div className={styles.by} role="status">
        {blocked === null && <Spinner size={12} />}
        <span>{blocked ?? tx("The Lead is looking it up…")}</span>
      </div>
    </div>
  );
}

function AskBar({
  standup,
  factory,
  input,
  aim,
  focusInput,
}: {
  standup: Standup;
  factory: FactorySnapshot;
  input: RefObject<HTMLInputElement | null>;
  aim: (scope: Scope) => void;
  focusInput: () => void;
}) {
  const tx = useTx();
  const { scope, draft } = useStandup();
  const task = scope && "task" in scope ? scope.task : null;
  const about = scopeText(scope);
  const title = factory.cards.find((c) => c.id === task)?.title ?? (task === null ? "" : itemOf(standup, task)?.title);
  const context = `#${task} ${title}`;
  const scopes: Scope[] = [null, ...SECTIONS.map((section) => ({ section })), ...(task === null ? [] : [{ task }])];
  return (
    <div className={styles.dock}>
      <div className={styles.dockColumn}>
        {draft === "" && (
          <div className={styles.chips}>
            {chipsOf(standup, scope).map((c) => (
              <button
                key={c.id}
                type="button"
                className={styles.chip}
                onClick={() => {
                  // This one goes away with its question.
                  if (c.id === "ask") focusInput();
                  void c.run();
                }}
              >
                {c.label}
              </button>
            ))}
          </div>
        )}
        <form
          className={styles.form}
          onSubmit={(e) => {
            e.preventDefault();
            focusInput();
            void sendDraft();
          }}
        >
          <span aria-hidden className={styles.lead}>
            <Icon name="toolwindow-agents" size={16} />
          </span>
          {task !== null && (
            <span data-context={task} className={clsx(styles.tag, styles.context)}>
              <span {...tooltipAttrs(context, undefined, true)}>{context}</span>
              <button
                type="button"
                aria-label={tx`Take ${context} out of the question`}
                onClick={() => aim(null)}
                {...tooltipAttrs(tx("Take it out"), undefined, true)}
              >
                <Icon name="close" size={10} />
              </button>
            </span>
          )}
          <input
            ref={input}
            type="text"
            value={draft}
            aria-label={tx("Ask about the standup, or say what to change")}
            placeholder={
              scope === null
                ? tx("Ask about the standup, or say what to change")
                : task !== null
                  ? tx("Ask about it, or say what to change")
                  : tx`Ask about ${about}, or say what to change`
            }
            onChange={(e) => useStandup.setState({ draft: e.target.value })}
            onKeyDown={(e) => {
              if (e.key !== "Escape" || e.nativeEvent.isComposing || scope === null) return;
              e.stopPropagation();
              aim(null);
            }}
          />
          <button
            type="button"
            className={clsx(styles.menuButton, styles.scope)}
            aria-haspopup="menu"
            aria-label={tx`About ${about}`}
            onClick={(e) =>
              menuUnder(
                e,
                "What the question is about",
                scopes.map((s) => ({
                  label: scopeText(s),
                  verbatim: true,
                  checked: isScope(s, scope),
                  run: () => aim(s),
                })),
              )
            }
            {...tooltipAttrs(tx("What the question is about"), undefined, true)}
          >
            <span>{about}</span>
            <Icon name="chevron-down" size={12} />
          </button>
          <button
            type="submit"
            className={styles.send}
            disabled={draft.trim() === ""}
            aria-label={tx("Send")}
            {...tooltipAttrs(tx("Send"), "↵", true)}
          >
            <Icon name="arrow-up" size={16} />
          </button>
        </form>
      </div>
    </div>
  );
}
