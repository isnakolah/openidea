/** The small parts every factory view draws the same way. */
import clsx from "clsx";
import { createContext, Fragment, useContext, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type {
  FactorySnapshot,
  LeadChange,
  Member,
  Role,
  TaskCard,
  TaskPriority,
  TaskSize,
  TaskState,
} from "@/platform/ipc";
import { Icon, tooltipAttrs } from "@/ui";
import { AgentsBar } from "@/workbench/AgentsBar";
import { isFollowable } from "../follow/rows";
import { useFactory } from "../store";
import { useKnownTicket } from "../task/jira";
import { FollowButton } from "./FollowButton";
import { worded, wordedRow } from "./hostWords";
import { memberWord } from "./mentions";

import { namedOnce, useTaskName, withNames } from "./names";
import { codeName } from "./proof-name";
import { refsOf, type Span } from "./refs";
import { RoleFace } from "./RoleFace";
import { cardOfTicket, taskOfTicket, ticketOf } from "./ticketSummary";
import { inOneVoice } from "./voice";
import styles from "./ui.module.css";

const ROLES: readonly Role[] = [
  "lead",
  "builder",
  "committer",
  "tester",
  "designer",
  "architect",
  "reviewer",
  "specialist",
];

/** "Builder-1" → builder; anyone else on the team is a specialist. */
export function roleOf(name: string): Role {
  const word = name.toLowerCase().split(/[-\s]/)[0] as Role;
  return ROLES.includes(word) ? word : "specialist";
}

/** "Builder-1" → "Builder 1", in the person's language. */
export const personLabel = (name: string, member?: Member) => memberWord(member?.label ?? name.replace(/-/g, " "));

/** Who speaks, as the person hears it: themself, the Lead or the team. A text to translate. */
export const voiceOf = (name: string, member?: Member) =>
  name === "You" || name === "Factory" ? name : (member?.role ?? roleOf(name)) === "lead" ? "Lead" : "The team";

export interface AvatarProps {
  /** A member's name, `You` or `Factory`. */
  name: string;
  member?: Member;
  size?: "small" | "normal";
  /** At work now: a small mark, no word. */
  active?: boolean;
}

/** Somebody of the team by name: the face of their role, and whether they are at work. */
export function Avatar({ name, member, size = "normal", active }: AvatarProps) {
  const tx = useTx();
  const known = useFactory((s) => member ?? s.factory?.members.find((m) => m.name === name));
  const label = personLabel(name, known);
  const text = active ? tx`${label}, at work` : tx(label);
  const px = size === "small" ? 18 : 20;
  return (
    <span className={clsx(styles.avatar, active && styles.active)}>
      {name === "Factory" ? (
        <span
          className={styles.factory}
          style={{ width: px, height: px }}
          role="img"
          aria-label={text}
          {...tooltipAttrs(text, undefined, true)}
        >
          <Icon name="hot-reload" size={11} />
        </span>
      ) : (
        <RoleFace role={name === "You" ? "person" : (known?.role ?? roleOf(name))} size={px} title={text} />
      )}
    </span>
  );
}

const SIZES: Record<TaskSize, string> = { small: "Small", medium: "Medium", large: "Large" };

export function SizeTag({ size }: { size: TaskSize }) {
  const tx = useTx();
  const word = tx(SIZES[size]);
  return (
    <span className={clsx(styles.size, styles[size])} {...tooltipAttrs(tx`Size: ${word}`, undefined, true)}>
      {word}
    </span>
  );
}

const PRIORITIES: Record<TaskPriority, string> = { low: "Low", normal: "Normal", high: "High" };

const ORDER = /^#\d+(, #\d+)*$/;

/** For a changed order (`#47, #53, #52`), the cards that stand behind another one now. */
export function movedIn({ before, after }: Pick<LeadChange, "before" | "after">): [string, string | null][] | null {
  if (!before || !after || !ORDER.test(before) || !ORDER.test(after)) return null;
  const is = after.split(", ");
  const was = before.split(", ").filter((id) => is.includes(id));
  return is.flatMap((id, i): [string, string | null][] => {
    const behind = is[i - 1] ?? null;
    const [old, now] = [was[was.indexOf(id) - 1] ?? null, behind];
    return was.includes(id) && old !== now ? [[id, behind]] : [];
  });
}

/**
 * What a decision of the Lead replaced and by what, a line each. An unchanged line is left out;
 * a line that begins with a card's number links to it.
 */
export function ChangeRows({ change }: { change: Pick<LeadChange, "before" | "after"> }) {
  const tx = useTx();
  const linesOf = (text: string | null) => text?.split("\n").filter((l) => l.trim() !== "") ?? [];
  const moved = movedIn(change);
  const [before, after] = moved
    ? [[], moved.map(([id, behind]) => (behind ? tx`${id} now comes after ${behind}` : tx`${id} now comes first`))]
    : [linesOf(change.before), linesOf(change.after)];
  const was = before.filter((l) => !after.includes(l));
  const is = after.filter((l) => !before.includes(l));
  if (!was.length && !is.length) return null;
  return (
    <div className={styles.changeRows}>
      {was.map((line, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- lines have no identity but their place
        <p key={`was ${i}`} className={styles.was}>
          <span aria-hidden="true">−</span>
          <del aria-label={tx("Before")}>
            <LinkedText>{wordedRow(line)}</LinkedText>
          </del>
        </p>
      ))}
      {is.map((line, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- as above
        <p key={`is ${i}`} className={was.length ? styles.is : styles.plain}>
          {was.length > 0 && <span aria-hidden="true">+</span>}
          <ins aria-label={tx("After")}>
            <LinkedText>{wordedRow(line)}</LinkedText>
          </ins>
        </p>
      ))}
    </div>
  );
}

/** High or Low; Normal is the quiet default and draws nothing. */
export function PriorityTag({ priority }: { priority: TaskPriority }) {
  const tx = useTx();
  if (priority === "normal") return null;
  const word = tx(PRIORITIES[priority]);
  return (
    <span
      className={clsx(styles.priority, priority === "high" && styles.high)}
      {...tooltipAttrs(tx`Priority: ${word}`, undefined, true)}
    >
      <PriorityMark up={priority === "high"} />
      <span>{word}</span>
    </span>
  );
}

function PriorityMark({ up }: { up: boolean }) {
  return (
    <svg
      className={clsx(styles.mark, !up && styles.down)}
      width="12"
      height="12"
      viewBox="0 0 16 16"
      aria-hidden="true"
    >
      <path d="M4 8.5l4-4 4 4M4 12.5l4-4 4 4" />
    </svg>
  );
}

export type Tone = "neutral" | "quiet" | "accent" | "warning" | "success" | "danger";

/** One or two words about a card or a record. */
export function Tag({ tone = "neutral", tooltip, children }: { tone?: Tone; tooltip?: string; children: ReactNode }) {
  return (
    <span className={clsx(styles.tag, styles[`tone-${tone}`])} {...tooltipAttrs(tooltip)}>
      {children}
    </span>
  );
}

const STATES: Record<TaskState, string> = {
  planned: "Planned",
  building: "Building",
  testing: "Testing",
  review: "In review",
  needsYou: "Needs you",
  done: "Done",
};

/** For a sentence and a column's name. Beside anything else a state is drawn by `TaskStatus`. */
export const stateWord = (state: TaskState) => STATES[state];

/** A thin bar of how much of a limit is used, 0–1. */
export function MeterBar({ value, label }: { value: number; label: string }) {
  const tone = value >= 1 ? styles.meterFull : value >= 0.8 ? styles.meterHigh : undefined;
  return (
    <div className={styles.meter} role="img" aria-label={label}>
      <i className={tone} style={{ width: `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%` }} />
    </div>
  );
}

/** The task of this number, also one that is set aside. */
const cardIn = (factory: FactorySnapshot | null | undefined, id: number): TaskCard | undefined =>
  factory?.cards.find((c) => c.id === id) ?? factory?.setAside.find((c) => c.id === id);

/** Whether a task named here can also be followed from its name: in what the Lead says. */
export const FollowNamed = createContext(false);

/** Behind the name of a task somebody is on. */
function FollowIt({ task }: { task: number | undefined }) {
  const wanted = useContext(FollowNamed);
  const title = useFactory(({ factory }) => {
    const card = wanted ? factory?.cards.find((c) => c.id === task) : undefined;
    return factory && card && isFollowable(factory, card) ? card.title : null;
  });
  if (task === undefined || title === null) return null;
  return <FollowButton to={{ task }} called={title} iconSize={12} className={styles.follow} />;
}

/** `CRT-733`, `#42`, or `#42 Finish mobile checkout`; opens the task. */
export function TaskRef({ id, title }: { id: number; title?: string }) {
  const name = useTaskName(id);
  const known = useFactory((s) => cardIn(s.factory, id)?.title);
  return (
    <>
      <button
        type="button"
        className={clsx(styles.link, !title && styles.whole)}
        onClick={(e) => {
          e.stopPropagation();
          void executeAction("factory.task.open", { task: id });
        }}
        {...tooltipAttrs(title ? undefined : known, undefined, true)}
        data-tooltip-focus=""
        aria-description={title ? undefined : known}
      >
        {name}
        {title ? ` ${title}` : ""}
      </button>
      <FollowIt task={id} />
    </>
  );
}

/** A task's number in a sentence: its name as a link, or as written when the board has no such task. */
function KnownTask({ id }: { id: number }) {
  const known = useFactory((s) => !!cardIn(s.factory, id));
  return known ? <TaskRef id={id} /> : `#${id}`;
}

/** The board knows this key, or another one of the same Jira project. */
function knowsProject(factory: FactorySnapshot | null | undefined, key: string): boolean {
  if (!factory) return false;
  const project = key.slice(0, key.lastIndexOf("-") + 1);
  return (
    [...factory.cards, ...factory.setAside].some((c) => ticketOf(c)?.startsWith(project)) ||
    !!factory.tickets?.some((t) => t.key.startsWith(project))
  );
}

export const useKnowsTicket = (key: string): boolean => useFactory((s) => key !== "" && knowsProject(s.factory, key));

/** The title of ticket `key` from the board or from when it was read last. It is not read for this. */
function useTicketTitle(key: string): string | undefined {
  const read = useKnownTicket(key)?.summary;
  const card = useFactory((s) => s.factory && (taskOfTicket(s.factory, key) ?? cardOfTicket(s.factory, key)));
  return card?.title ?? read;
}

/** "CRT-741": opens the team's task for that ticket, else the ticket. `children`: other words for the same link. */
export function TicketRef({ name, children }: { name: string; children?: ReactNode }) {
  const known = useKnowsTicket(name);
  const title = useTicketTitle(name);
  const own = useFactory((s) => s.factory && taskOfTicket(s.factory, name)?.id);
  const tip = children === title ? undefined : title;
  if (!known) return children ?? name;
  return (
    <>
      <button
        type="button"
        className={clsx(styles.link, !children && styles.whole)}
        onClick={(e) => {
          e.stopPropagation();
          const { factory } = useFactory.getState();
          const task = factory && taskOfTicket(factory, name);
          if (task) void executeAction("factory.task.open", { task: task.id });
          else void executeAction("factory.ticket.open", { key: name });
        }}
        {...tooltipAttrs(tip, undefined, true)}
        data-tooltip-focus=""
        aria-description={tip}
      >
        {children ?? name}
      </button>
      <FollowIt task={own ?? undefined} />
    </>
  );
}

function MessageLink({ id, message }: { id: number; message: string }) {
  const tx = useTx();
  const task = useTaskName(id);
  return (
    <button
      type="button"
      className={styles.link}
      onClick={(e) => {
        e.stopPropagation();
        void executeAction("factory.task.showMessage", { message, task: id });
      }}
    >
      {tx`a message on ${task}`}
    </button>
  );
}

/** What a sentence refers to, as a link; undefined for any other span. */
export function refOf(span: Span): ReactNode {
  switch (span.type) {
    case "task":
      return <KnownTask id={Number(span.text)} />;
    case "ticket":
      return <TicketRef name={span.text} />;
    case "message":
      return <MessageLink id={span.task} message={span.id} />;
    default:
      return undefined;
  }
}

/** What belongs to the reference after it: "CRT-733's", "CRT-733).", also in Chinese. */
const AFTER = /^(?:['’]\p{L}{1,3}(?!\p{L})|(?![\p{Ps}\p{Pi}])[\p{P}\p{S}])+/u;
const BEFORE = /[\p{Ps}\p{Pi}"']+$/u;

/** Nothing but such signs. */
const STICKS = /^[\p{P}\p{S}]+$/u;

/** Drawn as a control of its own, which a line breaks around whatever stands beside it. */
function standsAlone(span: Span): boolean {
  switch (span.type) {
    case "task":
    case "ticket":
    case "message":
    case "file":
      return true;
    case "link":
      return span.text.length <= 24 && /\/browse\/[A-Z][A-Z0-9_]+-\d+\/?$/.test(span.href);
    case "bold":
    case "em":
    case "strike":
      return (
        span.spans.filter(standsAlone).length === 1 &&
        span.spans.every((s) => standsAlone(s) || (s.type === "text" && STICKS.test(s.text)))
      );
    default:
      return false;
  }
}

/** "**Only CRT-733**" as "**Only **" and "**CRT-733**": what stands beside the reference stays with it. */
function apartAtEdges(span: Span): Span[] {
  if (span.type !== "bold" && span.type !== "em" && span.type !== "strike") return [span];
  const inner = span.spans.flatMap(apartAtEdges);
  if (inner.length < 2) return [{ ...span, spans: inner }];
  const text = (s: Span | undefined) => (s?.type === "text" ? s.text : "");
  const first: Span[] = [];
  const last: Span[] = [];
  if (standsAlone(inner[0]!)) {
    first.push(inner.shift()!);
    const after = AFTER.exec(text(inner[0]))?.[0];
    if (after) {
      first.push({ type: "text", text: after });
      inner[0] = { type: "text", text: text(inner[0]).slice(after.length) };
    }
  }
  if (inner.length > 0 && standsAlone(inner.at(-1)!)) {
    last.push(inner.pop()!);
    const before = BEFORE.exec(text(inner.at(-1)))?.[0];
    if (before) {
      last.unshift({ type: "text", text: before });
      inner.push({ type: "text", text: text(inner.pop()).slice(0, -before.length) });
    }
  }
  return [first, inner, last].filter((part) => part.length > 0).map((spans) => ({ type: span.type, spans }));
}

/**
 * Spans one after the other. A reference is on one line with the bracket or quote before it and the stops after it:
 * lines break between the items of "CRT-716, CRT-717", never inside one.
 */
export function inLine(spans: readonly Span[], view: (span: Span) => ReactNode): ReactNode[] {
  const parts = spans.flatMap(apartAtEdges);
  const texts = parts.map((span) => (span.type === "text" ? span.text : ""));
  return parts.map((span, i) => {
    if (span.type === "text") {
      // The next one takes its bracket from here, unless this is all there is between two references.
      const next = parts[i + 1];
      const own = texts[i]!;
      // oxlint-disable-next-line react/no-array-index-key -- spans repeat; position in the text is the identity
      return <Fragment key={i}>{next && standsAlone(next) ? own.replace(BEFORE, "") : own}</Fragment>;
    }
    const before = (standsAlone(span) && i > 0 && BEFORE.exec(texts[i - 1]!)?.[0]) || "";
    const after = (standsAlone(span) && AFTER.exec(texts[i + 1] ?? "")?.[0]) || "";
    if (after) texts[i + 1] = texts[i + 1]!.slice(after.length);
    return (
      // oxlint-disable-next-line react/no-array-index-key -- as above
      <Fragment key={i}>
        {before || after ? (
          <span className={styles.unit}>
            {before}
            {view(span)}
            {after}
          </span>
        ) : (
          view(span)
        )}
      </Fragment>
    );
  });
}

/** "CRT-716, CRT-717": tasks by their names, each with its comma. */
export function TaskRefs({ ids }: { ids: readonly number[] }) {
  return ids.map((id, i) => (
    <Fragment key={id}>
      {i > 0 && " "}
      <span className={styles.unit}>
        <TaskRef id={id} />
        {i < ids.length - 1 && ","}
      </span>
    </Fragment>
  ));
}

/** The tooltip of code that is shown by its name. */
export const codeInFull = (code: string) => (codeName(code) === code ? {} : tooltipAttrs(code, undefined, true));

/** Text with its `code` set as code: the agents write that way. */
export function CodeText({ children: text }: { children: string }) {
  // The factory's own words follow the language.
  useTx();
  const children = useFactory((s) => withNames(worded(text), s.factory));
  if (!children.includes("`")) return children;
  return children.split(/`([^`\n]+)`/).map((part, i) =>
    i % 2 === 0 ? (
      part
    ) : (
      // oxlint-disable-next-line react/no-array-index-key -- the same code can come twice in one text
      <code key={i} className={styles.code} {...codeInFull(part)}>
        {codeName(part)}
      </code>
    ),
  );
}

/**
 * Text with its `code` set as code, and its tasks and tickets turned into links with their names.
 * `names`: it is about the team's members.
 */
export function LinkedText({ children: text, names }: { children: string; names?: boolean }) {
  // "The team" and the factory's own words follow the language.
  useTx();
  const children = namedOnce(names ? worded(text) : inOneVoice(text));
  if (!children.includes("`")) return <Links>{children}</Links>;
  return children.split(/(`[^`\n]+`)/).map((part, i) => {
    const Part = i % 2 === 0 ? Links : CodeText;
    // oxlint-disable-next-line react/no-array-index-key -- the same words can come twice in one text
    return <Part key={i}>{part}</Part>;
  });
}

function Links({ children }: { children: string }) {
  return inLine(refsOf(children), (s) => refOf(s) ?? (s.type === "mention" ? `@${s.text}` : "text" in s ? s.text : ""));
}

/** A factory page's own row: beside the views of the agents' tab, or over the page where there are none. */
export function FactoryRow({ left, right }: { left: ReactNode; right?: ReactNode }) {
  return (
    <AgentsBar>
      <div className={styles.row}>
        <div className={styles.rowLeft}>{left}</div>
        {right}
      </div>
    </AgentsBar>
  );
}

export interface NoteProps {
  tone: "info" | "warning" | "success" | "danger";
  children: ReactNode;
  action?: ReactNode;
}

const NOTE_ICONS = { info: "info", warning: "warning", success: "check", danger: "error" } as const;

/** One line under a factory row about the state of the whole view. */
export function Note({ tone, children, action }: NoteProps) {
  return (
    <div className={clsx(styles.note, styles[`note-${tone}`])} role="status">
      <Icon name={NOTE_ICONS[tone]} size={14} />
      <span className={styles.noteText}>{children}</span>
      {action}
    </div>
  );
}
