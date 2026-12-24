/** The Standup view: what was done, what moves, what is held up and what comes next, in plain words. */
import {
  useEffect,
  useId,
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
import {
  Button,
  Icon,
  IconButton,
  selectableText,
  showContextMenu,
  Spinner,
  StatusMark,
  tooltipAttrs,
  type MenuItem,
} from "@/ui";
import { useSaySeen } from "../place/seen";
import { ContextChip, ContextLine } from "../shared/ContextChip";
import { useNow } from "../shared/format";
import { worded } from "../shared/hostWords";
import { memberWord } from "../shared/mentions";
import { withNames, withoutName } from "../shared/names";
import { NeedsBadge } from "../shared/NeedsBadge";
import { PersonFace, RoleFace } from "../shared/RoleFace";
import { WriteBox } from "../shared/WriteBox";
import { LinkedText } from "../shared/ui";
import { act, useFactory } from "../store";
import { MiddleCut } from "../task/MiddleCut";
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
  markOf,
  nameOfItem,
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
  titleOfItem,
  untilText,
  useStandup,
  whereText,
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

/** A longer name, which only a branch has, loses its middle where there is no room; a tooltip has all of it. */
const LONG_NAME = 24;

const RANGE = "button[data-range]";
const SENTENCE = "button[aria-pressed]";

type Heir = (going: HTMLElement) => HTMLElement | null | undefined;

/**
 * For something of the page that can go away while it has the focus. `heir` gets it then; when that
 * went too, what stands at `home` afterwards, and else the question's box.
 */
function usePassing(box: RefObject<HTMLElement | null>, heir: Heir, home?: string) {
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
        const input = page?.querySelector<HTMLElement>("form textarea");
        const there = home === undefined ? null : page?.querySelector<HTMLElement>(home);
        const to = next?.isConnected ? next : (there ?? input ?? page?.querySelector<HTMLElement>(RANGE));
        to?.focus({ preventScroll: true });
      });
    };
  }, [box, home]);
}

interface PassingProps extends ComponentPropsWithoutRef<"div"> {
  heir: Heir;
  home?: string;
}

function Passing({ heir, home, ...rest }: PassingProps) {
  const box = useRef<HTMLDivElement>(null);
  usePassing(box, heir, home);
  return <div ref={box} {...rest} />;
}

export function StandupView() {
  const factory = useFactory((s) => s.factory);
  return factory ? <Page factory={factory} /> : null;
}

function Page({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { project, standup, unread, range, day, scope } = useStandup();
  const input = useRef<HTMLTextAreaElement>(null);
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
          <Header standup={standup} fixed={isFixed(factory)} live={host.connected && unread === null} />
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

interface HeaderProps {
  standup: Standup;
  fixed: boolean;
  /** It is read again with every change of the board. */
  live: boolean;
}

function Header({ standup, fixed, live }: HeaderProps) {
  const tx = useTx();
  const { range } = useStandup();
  const rangeButton = useRef<HTMLButtonElement>(null);
  const show = (over: { range?: Standup["range"]; day: string | null }) =>
    useStandup.setState({ scope: null, awaited: false, ...over });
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
      <span className={styles.until}>
        {untilText(standup, live)}
        {standup.today && (
          <IconButton
            icon="refresh"
            size="small"
            title="Write the Standup Again"
            disabled={fixed}
            // Not `disabled`: that drops the focus.
            aria-disabled={standup.writing || undefined}
            onClick={() => !standup.writing && void writeAgain()}
            {...tooltipAttrs(
              `${tx("Write the Standup Again")}\n${tx("The Lead writes it from the record as it is now")}`,
              undefined,
              true,
            )}
          />
        )}
      </span>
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
      <IconButton icon="copy" title="Copy the Standup as Text" onClick={() => void copyStandup("text")} />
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

/** One task as a person would say it at standup: its name, what it does, where it is, then the detail. */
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
  const { task, detail, ask } = item;
  const title = titleOfItem(item);
  const name = nameOfItem(item);
  const decision = standup.today
    ? factory.decisions.find((d) => d.id === item.decision && d.state === "waiting")
    : undefined;
  const facts = short ? [] : factsOf(item, landsByPullRequest(factory));
  const faces = people ? item.people : [];
  const hasFacts = facts.length > 0 || faces.length > 0;
  const waits = decision !== undefined;
  const row = useRef<HTMLLIElement>(null);
  // Answered, a task moves to another section, and this row with it.
  const home = `[data-task="${task}"] ${SENTENCE}`;
  usePassing(row, () => null, home);
  const about = toggle && <AskAbout name={name} asked={asked} className={styles.spark} onClick={toggle} />;
  return (
    <li ref={row} data-task={task} className={clsx(styles.item, asked && styles.asked)}>
      {/* Its word stands at the other end of the line. */}
      <StatusMark kind={waits ? "needsYou" : markOf(item)} className={styles.glyph} />
      <div className={styles.body}>
        <div className={styles.line}>
          <button
            type="button"
            className={clsx(styles.link, styles.mono)}
            onClick={() => void executeAction("factory.task.open", { task })}
            aria-label={name}
            {...tooltipAttrs(
              name.length > LONG_NAME ? `${name}\n${tx("Open the task")}` : tx("Open the task"),
              undefined,
              true,
            )}
          >
            <MiddleCut text={name} />
          </button>
          {toggle ? (
            <button
              type="button"
              className={styles.title}
              aria-pressed={asked}
              onClick={toggle}
              {...tooltipAttrs(
                asked ? tx("In the question. Click to take it out") : tx`Ask about ${name}`,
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
            <Passing className={styles.badge} heir={(el) => el.closest("li")?.querySelector(SENTENCE)} home={home}>
              <NeedsBadge decision={decision} variant="row" />
            </Passing>
          ) : (
            <span className={styles.where}>{whereText(item)}</span>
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

/** Brings what was just asked into view, once. */
function useAwaited() {
  const id = useId();
  useEffect(() => {
    if (!useStandup.getState().awaited) return;
    useStandup.setState({ awaited: false });
    document.getElementById(id)?.scrollIntoView({ block: "nearest" });
  }, [id]);
  return id;
}

function Note({ note, fixed }: { note: StandupNote; fixed: boolean }) {
  const tx = useTx();
  return (
    <Passing
      id={useAwaited()}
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
          <IconButton
            icon="close"
            size="small"
            title="Remove"
            onClick={() => void act({ type: "standupRemoveNote", note: note.id })}
          />
        )}
      </div>
    </Passing>
  );
}

function Waiting({ pending: { question, blocked } }: { pending: StandupPending }) {
  const tx = useTx();
  return (
    <div id={useAwaited()} className={clsx(styles.note, blocked !== null && styles.blocked)}>
      <div className={styles.question}>{withNames(question)}</div>
      <div className={styles.by} role="status">
        {blocked === null && <Spinner size={12} />}
        <span>{blocked === null ? tx("The Lead is looking it up…") : withNames(worded(blocked))}</span>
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
  input: RefObject<HTMLTextAreaElement | null>;
  aim: (scope: Scope) => void;
  focusInput: () => void;
}) {
  const tx = useTx();
  const { scope, draft } = useStandup();
  const task = scope && "task" in scope ? scope.task : null;
  const about = scopeText(scope);
  const card = [...factory.cards, ...factory.setAside].find((c) => c.id === task);
  const title = card?.title ?? (task === null ? "" : (itemOf(standup, task)?.title ?? ""));
  const beside = withoutName(about, title);
  const long = task !== null && about.length > LONG_NAME;
  const context = `${about} ${beside}`.trim();
  const scopes: Scope[] = [null, ...SECTIONS.map((section) => ({ section }))];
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
                {...tooltipAttrs(c.label.length > 2 * LONG_NAME ? c.label : undefined, undefined, true)}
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
        <WriteBox
          docked
          fieldRef={input}
          text={draft}
          placeholder={
            scope === null
              ? tx("Ask about the standup, or say what to change")
              : task !== null
                ? tx("Ask about it, or say what to change")
                : tx`Ask about ${about}, or say what to change`
          }
          area={{
            "aria-label": tx("Ask about the standup, or say what to change"),
            onChange: (e) => useStandup.setState({ draft: e.target.value }),
            onKeyDown: (e) => {
              const drops = e.key === "Escape" || (e.key === "Backspace" && draft === "" && task !== null);
              if (!drops || scope === null) return false;
              e.preventDefault();
              e.stopPropagation();
              aim(null);
              return true;
            },
          }}
          sending={false}
          canSend={draft.trim() !== ""}
          onSend={() => {
            if (draft.trim() === "") return;
            focusInput();
            void sendDraft();
          }}
          top={
            task !== null && (
              <ContextLine>
                <ContextChip
                  data-context={task}
                  // A name is never cut there, a title in its middle.
                  name={long ? undefined : about}
                  title={long ? about : beside}
                  tip={long ? beside : undefined}
                  aria-label={tx("What the question is about")}
                  dropLabel={tx`Take ${context} out of the question`}
                  dropTip={tx("Take it out")}
                  onDrop={() => aim(null)}
                />
              </ContextLine>
            )
          }
          // The chip over the words names a task already.
          start={
            task === null && (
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
            )
          }
        />
      </div>
    </div>
  );
}
