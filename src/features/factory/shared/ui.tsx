/** The small parts every factory view draws the same way. */
import clsx from "clsx";
import { Fragment, useRef, useState, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { tx, useTx } from "@/platform/i18n";
import type { LeadChange, Member, Role, Stage, TaskPriority, TaskSize, TaskState } from "@/platform/ipc";
import { Icon, Popup, tooltipAttrs } from "@/ui";
import { AgentsBar } from "@/workbench/AgentsBar";
import { landsByPullRequest } from "../board/model";
import { useFactory } from "../store";
import { codeName } from "./proof-name";
import { inOneVoice } from "./voice";
import { ticketSummary, type SummaryPart } from "./ticketSummary";
import styles from "./ui.module.css";

const ROLES: readonly Role[] = ["lead", "builder", "tester", "designer", "architect", "reviewer", "specialist"];

/** "Builder-1" → builder; anyone else on the team is a specialist. */
function roleOf(name: string): Role {
  const word = name.toLowerCase().split(/[-\s]/)[0] as Role;
  return ROLES.includes(word) ? word : "specialist";
}

/** "Builder-1" → "Builder 1". */
export const personLabel = (name: string, member?: Member) => member?.label ?? name.replace(/-/g, " ");

/** Who speaks, as the person hears it: themself, the Lead or the team. A text to translate. */
export const voiceOf = (name: string, member?: Member) =>
  name === "You" || name === "Factory" ? name : (member?.role ?? roleOf(name)) === "lead" ? "Lead" : "The team";

/** "Builder-1" → "B1". */
const personShort = (name: string) => {
  const [word = "", number = ""] = name.split(/[-\s]/);
  return `${word.charAt(0).toUpperCase()}${/^\d+$/.test(number) ? number : ""}`;
};

export interface AvatarProps {
  /** A member's name, `You` or `Factory`. */
  name: string;
  member?: Member;
  size?: "small" | "normal";
  /** At work now: a small mark, no word. */
  active?: boolean;
}

/** A person's initials. The role is the colour: Lead blue, Testers green, specialists outlined. */
export function Avatar({ name, member, size = "normal", active }: AvatarProps) {
  const known = useFactory((s) => member ?? s.factory?.members.find((m) => m.name === name));
  const label = personLabel(name, known);
  const role = known?.role ?? roleOf(name);
  const look =
    name === "You"
      ? styles.you
      : name === "Factory"
        ? styles.outlined
        : role === "lead"
          ? styles.lead
          : role === "tester"
            ? styles.tester
            : role === "builder"
              ? undefined
              : styles.outlined;
  const text = active ? tx`${label}, at work` : tx(label);
  return (
    <span
      className={clsx(styles.avatar, look, size === "small" && styles.avatarSmall, active && styles.active)}
      role="img"
      aria-label={text}
      {...tooltipAttrs(text, undefined, true)}
    >
      {name === "Factory" ? <Icon name="hot-reload" size={11} /> : (known?.short ?? personShort(name))}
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
            <LinkedText>{line}</LinkedText>
          </del>
        </p>
      ))}
      {is.map((line, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- as above
        <p key={`is ${i}`} className={was.length ? styles.is : styles.plain}>
          {was.length > 0 && <span aria-hidden="true">+</span>}
          <ins aria-label={tx("After")}>
            <LinkedText>{line}</LinkedText>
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

export interface CheckBarProps {
  total: number;
  passed: number;
  failed: number;
  /** Checks a Tester runs now. */
  running?: number;
}

/** One segment per check and "4 of 6 so far"; nothing while no checks are written. */
export function CheckBar({ total, passed, failed, running = 0 }: CheckBarProps) {
  const tx = useTx();
  if (total === 0) return null;
  const answered = passed + failed;
  const label =
    answered + running === 0
      ? total === 1
        ? tx("1 check")
        : tx`${total} checks`
      : answered < total
        ? tx`${passed} of ${total} so far`
        : tx`${passed} of ${total}`;
  const look = (i: number) =>
    i < passed ? styles.passed : i < answered ? styles.failed : i < answered + running ? styles.running : undefined;
  return (
    <span className={styles.checks} role="img" aria-label={tx`${passed} of ${total} checks passed, ${failed} failed`}>
      {Array.from({ length: Math.min(total, 12) }, (_, i) => (
        // Past twelve checks a segment stands for more than one.
        <i key={i} className={look(total > 12 ? Math.floor((i * total) / 12) : i)} />
      ))}
      <span>{label}</span>
    </span>
  );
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

/** `#42`, or `#42 Finish mobile checkout`; opens the task. */
export function TaskRef({ id, title }: { id: number; title?: string }) {
  const known = useFactory((s) => s.factory?.cards.find((c) => c.id === id)?.title);
  return (
    <button
      type="button"
      className={styles.link}
      onClick={(e) => {
        e.stopPropagation();
        void executeAction("factory.task.open", { task: id });
      }}
      {...tooltipAttrs(title ? undefined : known, undefined, true)}
    >
      #{id}
      {title ? ` ${title}` : ""}
    </button>
  );
}

/** The tooltip of code that is shown by its name. */
export const codeInFull = (code: string) => (codeName(code) === code ? {} : tooltipAttrs(code, undefined, true));

/** Text with its `code` set as code: the agents write that way. */
export function CodeText({ children }: { children: string }) {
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

/** Text with its `code` set as code and its #42 turned into links. `names`: it is about the team's members. */
export function LinkedText({ children: text, names }: { children: string; names?: boolean }) {
  const children = names ? text : inOneVoice(text);
  if (!children.includes("`")) return <Links>{children}</Links>;
  return children.split(/(`[^`\n]+`)/).map((part, i) => {
    const Part = i % 2 === 0 ? Links : CodeText;
    // oxlint-disable-next-line react/no-array-index-key -- the same words can come twice in one text
    return <Part key={i}>{part}</Part>;
  });
}

/** A full stop or comma after a number stays on its line. */
function Links({ children }: { children: string }) {
  const cards = useFactory((s) => s.factory?.cards);
  const known = (id: number) => cards?.some((c) => c.id === id);
  return children.split(/(#\d+[.,;:!?)]*)/).map((part, i) => {
    const [, number = "", rest] = /^#(\d+)(.*)$/.exec(part) ?? [];
    if (i % 2 === 0 || !known(Number(number))) return part;
    const link = <TaskRef id={Number(number)} />;
    return rest ? (
      // oxlint-disable-next-line react/no-array-index-key -- a number can come twice in one text
      <span key={i} className={styles.whole}>
        {link}
        {rest}
      </span>
    ) : (
      // oxlint-disable-next-line react/no-array-index-key -- a number can come twice in one text
      <Fragment key={i}>{link}</Fragment>
    );
  });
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

/** Brings a board column into view and focuses its first card; the board may still be opening. */
export async function showLane(lane: SummaryPart["lane"]) {
  // Done is a strip until it is asked for.
  if (lane === "done") await executeAction("factory.board.done", { open: true });
  else await executeAction("factory.board.open");
  for (let frame = 0; frame < 20; frame++) {
    const column = document.querySelector<HTMLElement>(`[data-lane="${lane}"]`);
    if (column) {
      column.scrollIntoView({ block: "nearest", inline: "nearest" });
      column.querySelector<HTMLElement>("[data-card] > button")?.focus({ preventScroll: true });
      return;
    }
    // oxlint-disable-next-line no-await-in-loop -- waits for the board to draw its columns
    await new Promise(requestAnimationFrame);
  }
}

const PART_TIPS = {
  building: "Show Building",
  review: "Show In Review",
  done: "Show Done",
} as const;

/** The work of a factory that lands by pull request, by ticket; each part shows its column. */
function TicketSummary() {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  if (!factory) return null;
  const parts = ticketSummary(factory);
  if (parts.length === 0) return <span className={styles.summaryQuiet}>{tx("Nothing in progress")}</span>;
  return (
    <span className={styles.summary}>
      {parts.map((p, i) => (
        <Fragment key={p.lane}>
          {i > 0 && <span aria-hidden="true">·</span>}
          <button
            type="button"
            className={styles.summaryPart}
            onClick={() => void showLane(p.lane)}
            {...tooltipAttrs(PART_TIPS[p.lane])}
          >
            {p.lane === "building"
              ? tx`${p.count} building`
              : p.lane === "review"
                ? tx`${p.count} in review`
                : tx`${p.count} merged this week`}
          </button>
        </Fragment>
      ))}
    </span>
  );
}

/** At the end of the tabs: where the project is, or what its tickets do where work lands by pull request. */
export function Progress() {
  const pullRequests = useFactory((s) => !!s.factory && landsByPullRequest(s.factory));
  return pullRequests ? <TicketSummary /> : <StageMarker />;
}

const NO_STAGES: readonly Stage[] = [];

/** Where the project is between the idea and the live product. */
function StageMarker() {
  const tx = useTx();
  const stages = useFactory((s) => s.factory?.stages ?? NO_STAGES);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const at = stages.findIndex((s) => s.state === "now");
  if (at < 0) return null;
  const title = tx(stages[at]!.title);
  const place = tx`stage ${at + 1} of ${stages.length}`;
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={styles.stage}
        aria-label={tx`Stage ${at + 1} of ${stages.length}: ${title}. Show all stages`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
        {...tooltipAttrs("Show all stages")}
      >
        <span className={styles.stageDots} aria-hidden="true">
          {stages.map((s) => (
            <i
              key={s.id}
              className={s.state === "done" ? styles.stageDone : s.state === "now" ? styles.stageNow : undefined}
            />
          ))}
        </span>
        <b>{title}</b>
        <span className={styles.stagePlace}>· {place}</span>
        <Icon name="chevron-down" size={14} />
      </button>
      <Popup
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="bottom-end"
        role="dialog"
        aria-label={tx("Stages")}
        className={styles.stages}
      >
        <ol>
          {stages.map((s) => (
            <li key={s.id} aria-current={s.state === "now" ? "step" : undefined}>
              {s.state === "done" ? (
                <Icon name="check" size={14} />
              ) : (
                <i className={s.state === "now" ? styles.stageNow : undefined} />
              )}
              <span>{tx(s.title)}</span>
            </li>
          ))}
        </ol>
      </Popup>
    </>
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
