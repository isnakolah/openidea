/** The small parts every factory view draws the same way. */
import clsx from "clsx";
import { Fragment, type ReactNode } from "react";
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
import { useFactory } from "../store";
import { useKnownTicket } from "../task/jira";
import { worded, wordedRow } from "./hostWords";
import { memberWord } from "./mentions";
import { refsOf, type Span } from "./message-blocks";
import { useTaskName, withNames } from "./names";
import { codeName } from "./proof-name";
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

const STATES: Record<TaskState, [string, Tone]> = {
  planned: ["Planned", "neutral"],
  building: ["Building", "accent"],
  testing: ["Testing", "accent"],
  review: ["In review", "accent"],
  needsYou: ["Needs you", "warning"],
  done: ["Done", "success"],
};

export const stateWord = (state: TaskState) => STATES[state][0];

export function StateTag({ state }: { state: TaskState }) {
  const tx = useTx();
  const [word, tone] = STATES[state];
  return <Tag tone={tone}>{tx(word)}</Tag>;
}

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

/** `CRT-733`, `#42`, or `#42 Finish mobile checkout`; opens the task. */
export function TaskRef({ id, title }: { id: number; title?: string }) {
  const name = useTaskName(id);
  const known = useFactory((s) => cardIn(s.factory, id)?.title);
  return (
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
  const tip = children === title ? undefined : title;
  if (!known) return children ?? name;
  return (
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

const STOPS = /^[.,;:!?)]+/;

/** Spans one after the other. A stop or a bracket after a link stays on its line. */
export function inLine(spans: readonly Span[], view: (span: Span) => ReactNode): ReactNode[] {
  const out: ReactNode[] = [];
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i]!;
    const next = spans[i + 1];
    const stop = next?.type === "text" && refOf(span) !== undefined && STOPS.exec(next.text);
    if (!stop) {
      out.push(<Fragment key={i}>{view(span)}</Fragment>);
      continue;
    }
    out.push(
      <Fragment key={i}>
        <span className={styles.whole}>
          {view(span)}
          {stop[0]}
        </span>
        {next.text.slice(stop[0].length)}
      </Fragment>,
    );
    i++;
  }
  return out;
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
  const children = names ? worded(text) : inOneVoice(text);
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
