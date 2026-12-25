/** The standup: what of it is shown, how it reads, and what is asked about it. */
import { create } from "zustand";
import { t, tx, useI18n } from "@/platform/i18n";
import type { Standup, StandupItem, StandupNote, StandupRange, StandupSection, StandupSectionId } from "@/platform/ipc";
import { copyText, type IconName, type StatusKind } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { clock, day as shortDay, now, when } from "../shared/format";
import { worded } from "../shared/hostWords";
import { memberWord } from "../shared/mentions";
import { taskName, withNames, withoutName } from "../shared/names";
import { kindOf } from "../shared/TaskStatus";
import { stateWord } from "../shared/ui";
import { act, refused, useFactory } from "../store";
import { landsByPullRequest } from "./model";

export const SECTIONS: readonly StandupSectionId[] = ["done", "moving", "held", "next"];
export const RANGES: readonly StandupRange[] = ["lastWorkday", "today", "monday", "twoWeeks"];

/** What a question is about; `null` is the whole standup. */
export type Scope = { task: number } | { section: StandupSectionId } | null;

interface StandupView {
  /** The factory it was read from. */
  project: string | null;
  range: StandupRange;
  /** An earlier day; `null` is today. */
  day: string | null;
  standup: Standup | null;
  /** Why the last reading failed. */
  unread: string | null;
  scope: Scope;
  draft: string;
  /** Something was just asked: its line, or its answer, is brought into view when it appears. */
  awaited: boolean;
}

const FRESH: Omit<StandupView, "project"> = {
  range: "lastWorkday",
  day: null,
  standup: null,
  unread: null,
  scope: null,
  draft: "",
  awaited: false,
};

export const useStandup = create<StandupView>(() => ({ project: null, ...FRESH }));

const itemsOf = (standup: Standup) => standup.sections.flatMap((s) => s.items);

export const itemOf = (standup: Standup, task: number) => itemsOf(standup).find((i) => i.task === task);

/** What the task of a row is called. A card that is gone has the ticket the standup kept. */
export function nameOfItem({ task, ticket }: Pick<StandupItem, "task" | "ticket">): string {
  const name = taskName(task);
  return name === `#${task}` && ticket ? ticket : name;
}

/** What it is about; its name stands beside it. */
export const titleOfItem = (item: Pick<StandupItem, "task" | "ticket" | "title">): string =>
  withoutName(nameOfItem(item), item.title) || item.title;

/** Where a note or a question stands: under its task or section, or on top when that is not shown. */
export function placeOf(standup: Standup, { task, section }: Pick<StandupNote, "task" | "section">): Scope {
  if (task !== null) return itemOf(standup, task) ? { task } : null;
  return section !== null && standup.sections.some((s) => s.id === section && s.items.length > 0) ? { section } : null;
}

let turn = 0;
let latest: Promise<void> = Promise.resolve();

/** Reads it as the page is set now. Done when nothing newer is being read either. */
export async function loadStandup(project: string): Promise<void> {
  const mine = read(project);
  latest = mine;
  await settled(mine);
}

async function settled(reading: Promise<void>): Promise<void> {
  await reading;
  if (reading !== latest) await settled(latest);
}

async function read(project: string): Promise<void> {
  const mine = ++turn;
  if (useStandup.getState().project !== project) useStandup.setState({ project, ...FRESH });
  const { range, day } = useStandup.getState();
  try {
    const standup = await factoryClient().standup(range, day);
    // An answer that was overtaken shows an older standup.
    if (mine !== turn) return;
    useStandup.setState(({ scope }) => ({
      standup,
      unread: null,
      scope: scope && "task" in scope && !itemOf(standup, scope.task) ? null : scope,
    }));
  } catch (e) {
    if (mine === turn) useStandup.setState({ unread: worded(e instanceof Error ? e.message : String(e)) });
  }
}

// ---------------------------------------------------------------------------------------------
// Words

const NAMES: Record<StandupSectionId, string> = {
  done: "factory.standup.done",
  moving: "factory.standup.moving",
  held: "factory.standup.held",
  next: "factory.standup.next",
};

export const sectionName = (id: StandupSectionId) => t(NAMES[id]);

const dateOf = (day: string) => {
  const [year = 1970, month = 1, date = 1] = day.split("-").map(Number);
  return new Date(year, month - 1, date);
};

const format = (at: Date | number, options: Intl.DateTimeFormatOptions) => {
  const { locale } = useI18n.getState();
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, options).format(at);
};

/** "Tuesday, 22 December". */
export function dayText(day: string): string {
  const at = dateOf(day);
  // Whether English has the comma differs between browsers.
  if (useI18n.getState().locale === "en")
    return `${format(at, { weekday: "long" })}, ${format(at, { day: "numeric", month: "long" })}`;
  return format(at, { weekday: "long", day: "numeric", month: "long" });
}

const HOUR = 3_600_000;
const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
const daysBefore = (ms: number, from: number) => Math.round((midnight(from) - midnight(ms)) / (24 * HOUR));

/**
 * "Since yesterday, 09:15"; without a time when it tells from the start of that day. An earlier
 * standup is read today, so its days are named as they are seen from today.
 */
export function rangeText({ today, range, sinceMs }: Pick<Standup, "today" | "range" | "sinceMs">): string {
  if (range === "today") return today ? tx("Today") : tx("That day");
  if (today && range === "monday") return tx("Since Monday");
  if (today && range === "twoWeeks") return tx("The last two weeks");
  const whole = midnight(sinceMs) === sinceMs;
  const ago = daysBefore(sinceMs, now());
  if (ago === 1) return whole ? tx("Since yesterday") : tx`Since yesterday, ${clock(sinceMs)}`;
  const weekday = ago < 7 ? format(sinceMs, { weekday: "long" }) : shortDay(sinceMs);
  return whole ? tx`Since ${weekday}` : tx`Since ${weekday}, ${clock(sinceMs)}`;
}

/**
 * "up to 15:06": how far it reaches. Every change of the board is read at once, so today's reaches
 * the present for as long as it can be read (`live`).
 */
export const untilText = ({ today, atMs }: Pick<Standup, "today" | "atMs">, live = false): string =>
  tx`up to ${clock(today && live ? Math.max(atMs, now()) : atMs)}`;

export const rangeName = (range: StandupRange) =>
  ({
    lastWorkday: tx("Since the last workday"),
    today: tx("Today"),
    monday: tx("Since Monday"),
    twoWeeks: tx("The last two weeks"),
  })[range];

/** The time alone on the present day. */
export const timeText = (ms: number) => (daysBefore(ms, now()) === 0 ? clock(ms) : when(ms));

export function writtenText({ writtenMs, writing, outdated }: Standup): string {
  if (writing) return tx("The Lead is writing it…");
  if (writtenMs === null) return tx("From the record");
  const time = timeText(writtenMs);
  return outdated ? tx`Written by the Lead, ${time}, before some tasks moved` : tx`Written by the Lead, ${time}`;
}

function finished({ place, placeMs, version }: StandupItem): string {
  const ago = daysBefore(placeMs, now());
  if (place === "released" && version !== null) {
    if (ago === 0) return tx`Released today, Version ${version}`;
    if (ago === 1) return tx`Released yesterday, Version ${version}`;
    return tx`Released ${shortDay(placeMs)}, Version ${version}`;
  }
  if (place === "answered") return tx("Answered");
  if (ago === 0) return tx("Finished today");
  return ago === 1 ? tx("Finished yesterday") : tx`Finished ${shortDay(placeMs)}`;
}

/** The mark of a row: the one its card has. */
export const markOf = ({ place, state }: Pick<StandupItem, "place" | "state">): StatusKind =>
  place === "question" ? "needsYou" : place === "stopped" ? "stuck" : place === "sentBack" ? "failed" : kindOf(state);

/** Where a task is, for the right end of its row, in the words of its column and its card. */
export function whereText(item: StandupItem): string {
  const word = tx(stateWord(item.state));
  switch (item.place) {
    case "released":
    case "answered":
    case "finished":
      return finished(item);
    case "review":
    case "testing":
    case "building":
      return word;
    case "changesAsked":
      return tx`${word}, changes asked`;
    case "question":
      return tx(stateWord("needsYou"));
    case "sentBack":
      return item.returns <= 1 ? tx`${word}, sent back once` : tx`${word}, sent back ${item.returns} times`;
    case "stopped":
      return tx("Stuck");
    case "noBuilder":
      return tx("Waits for a free Builder");
    case "after":
      return tx`After ${item.after.map((id) => taskName(id)).join(", ")}`;
    case "waits":
      return tx("Waits");
    case "ready":
      return tx("Starts next");
    case "planned":
      return tx("Planned");
  }
}

type Tone = "ok" | "bad" | "request" | "muted";

interface Fact {
  kind: "request" | "checks" | "diff" | "worktree";
  icon: IconName;
  tone: Tone;
  text: string;
}

function requestText({ id, state, threads, approvals, rejections }: NonNullable<StandupItem["pullRequest"]>): string {
  if (state === "merged") return tx`${id} merged`;
  if (state === "abandoned") return tx`${id} abandoned`;
  if (threads > 0) return threads === 1 ? tx`${id}, 1 comment open` : tx`${id}, ${threads} comments open`;
  if (rejections > 0) return tx`${id}, changes asked`;
  if (approvals > 0) return approvals === 1 ? tx`${id}, 1 approval` : tx`${id}, ${approvals} approvals`;
  return tx`${id}, waits for a reviewer`;
}

function checksText({ checksTotal, checksPassed, flows }: StandupItem): string {
  if (flows === 0) return tx`${checksPassed} of ${checksTotal} checks`;
  return flows === 1 ? tx("1 API flow passes") : tx`${flows} API flows pass`;
}

/** The row of facts under a task. */
export function factsOf(item: StandupItem, byPullRequest: boolean): Fact[] {
  const { pullRequest, checksTotal: total, checksPassed: passed, checksFailed: failed, diff, worktree, place } = item;
  const out: Fact[] = [];
  if (pullRequest)
    out.push({
      kind: "request",
      icon: "toolwindow-pull-requests",
      tone: "request",
      text: requestText(pullRequest),
    });
  if (total > 0)
    out.push(
      failed > 0
        ? { kind: "checks", icon: "error", tone: "bad", text: tx`${failed} of ${total} checks failed` }
        : { kind: "checks", icon: "check", tone: "ok", text: checksText(item) },
    );
  if (diff)
    out.push({
      kind: "diff",
      icon: "diff",
      tone: "muted",
      text:
        diff.files === 1
          ? tx`1 file, +${diff.added} −${diff.removed}`
          : tx`${diff.files} files, +${diff.added} −${diff.removed}`,
    });
  if (worktree && !pullRequest)
    out.push({
      kind: "worktree",
      icon: "branch",
      tone: "muted",
      text:
        place === "stopped" || (place === "question" && passed < total)
          ? tx`stopped in worktree ${worktree}`
          : byPullRequest && place !== "sentBack"
            ? tx`worktree ${worktree}, no pull request yet`
            : tx`worktree ${worktree}`,
    });
  return out;
}

export const isShort = ({ form }: Standup, id: StandupSectionId) => form.short.includes(id);
export const namesPeople = ({ form }: Standup, id: StandupSectionId) => form.people.includes(id);

/** The scope as the question's button names it. */
export function scopeText(scope: Scope): string {
  if (scope === null) return tx("Whole standup");
  if ("section" in scope) return sectionName(scope.section);
  const { standup } = useStandup.getState();
  const item = standup && itemOf(standup, scope.task);
  return item ? nameOfItem(item) : taskName(scope.task);
}

export const isScope = (a: Scope, b: Scope) => JSON.stringify(a) === JSON.stringify(b);

// ---------------------------------------------------------------------------------------------
// Asking

const setForm = async (section: StandupSectionId | null, change: { short: boolean } | { people: boolean }) =>
  void (await act({ type: "standupForm", section, short: null, people: null, ...change }));

/** Sends a question or a wish to the Lead. Returns whether it was taken. */
async function ask(scope: Scope, text: string): Promise<boolean> {
  const { range } = useStandup.getState();
  const task = scope && "task" in scope ? scope.task : null;
  const section = scope && "section" in scope ? scope.section : null;
  // The line that waits for the answer can be there before the receipt.
  useStandup.setState({ awaited: true });
  const receipt = await act({ type: "standupAsk", range, task, section, text });
  if (!receipt) useStandup.setState({ awaited: false });
  return receipt !== null;
}

interface Chip {
  id: "ask" | "short" | "people";
  label: string;
  run: () => Promise<unknown>;
}

/** The first task something is still open on that nobody has asked about. */
function openOne({ sections, notes, pending }: Standup, scope: Scope): number | null {
  const settled = new Set([...notes, ...pending].map((n) => n.task));
  const task = sections
    .filter((s) => s.id === "moving" || s.id === "held")
    .filter((s) => !scope || !("section" in scope) || scope.section === s.id)
    .flatMap((s) => s.items)
    .filter((i) => !scope || !("task" in scope) || scope.task === i.task)
    .filter((i) => !settled.has(i.task))
    .find((i) => i.place === "changesAsked" || i.place === "sentBack" || (i.pullRequest?.threads ?? 0) > 0);
  return task?.task ?? null;
}

/** As the record keeps it, with the number; it is drawn with the name. */
const openQuestion = (task: number) => tx`What is still open on ${`#${task}`}?`;

/** What was asked, as it reads in front of the answer. */
export const askedText = ({ task, question }: Pick<StandupNote, "task" | "question">) =>
  task !== null && question === openQuestion(task) ? tx("You asked what is still open.") : withNames(question);

/** What can be asked with one press, made from the standup itself. */
export function chipsOf(standup: Standup, scope: Scope): Chip[] {
  const out: Chip[] = [];
  const open = openOne(standup, scope);
  if (open !== null) {
    const question = openQuestion(open);
    out.push({ id: "ask", label: withNames(question), run: () => ask({ task: open }, question) });
  }
  // How it reads is settled for a section or the whole, not for one task.
  if (scope && "task" in scope) return out;
  const section = scope?.section ?? null;
  const all = section ? [section] : SECTIONS;
  const short = all.every((id) => isShort(standup, id));
  const people = all.every((id) => namesPeople(standup, id));
  out.push({
    id: "short",
    label: short ? tx("Show the Detail Again") : tx("Make It Shorter"),
    run: () => setForm(section, { short: !short }),
  });
  out.push({
    id: "people",
    label: people ? tx("Leave Out Who Worked on It") : tx("Add Who Worked on Each"),
    run: () => setForm(section, { people: !people }),
  });
  return out;
}

/** Sends what is in the box. A wish the standup can carry out itself needs no Lead. */
export async function sendDraft(): Promise<void> {
  const { standup, scope, draft } = useStandup.getState();
  const text = draft.trim();
  if (!standup || !text) return;
  useStandup.setState({ draft: "" });
  const known = chipsOf(standup, scope).find((c) => c.id !== "ask" && c.label.toLowerCase() === text.toLowerCase());
  if (known) return void (await known.run());
  // What was refused is not lost, unless something else was typed meanwhile.
  if (!(await ask(scope, text))) useStandup.setState((s) => (s.draft ? {} : { draft }));
}

export const writeAgain = async () => void (await act({ type: "standupRefresh", range: useStandup.getState().range }));

// ---------------------------------------------------------------------------------------------
// Copying

/** Colleagues read the copy: what needs the person waits for an answer. */
const told = (item: StandupItem) => (item.place === "question" ? tx("Waits for an answer") : whereText(item));

const escaped = (text: string) => text.replace(/[\\*_[\]`<>]/g, "\\$&");

/** The standup as text, for a chat (`text`) or a ticket (`markdown`). It says what the page shows. */
export function standupText(standup: Standup, as: "text" | "markdown", byPullRequest: boolean): string {
  const md = as === "markdown";
  const plain = (text: string) => (md ? escaped(text) : text);
  const said = (text: string) => plain(withNames(worded(text)));
  const title = tx`Standup, ${dayText(standup.day)}`;
  const notesAt = (at: Scope) =>
    standup.notes.filter((n) => isScope(placeOf(standup, n), at)).map((n) => `${said(n.question)} ${said(n.text)}`);

  const item = (section: StandupSection, i: StandupItem): string[] => {
    const name = nameOfItem(i);
    const linked = md && i.ticket && i.ticketUrl && name.startsWith(i.ticket);
    const ref = linked ? `[${plain(name)}](${i.ticketUrl})` : plain(name);
    const title = md ? `**${plain(titleOfItem(i))}**` : titleOfItem(i);
    const head = `${ref} ${title} (${plain(told(i))})`;
    const detail = isShort(standup, section.id)
      ? []
      : [
          i.detail && said(i.detail),
          factsOf(i, byPullRequest)
            .map((f) => plain(f.kind === "request" ? tx`PR ${f.text}` : f.text))
            .join(" · "),
        ];
    const people = namesPeople(standup, section.id) ? i.people.map((p) => plain(memberWord(p.label))).join(", ") : "";
    const question = i.ask && `${plain(tx`Ask ${i.ask.who}`)}: ${said(i.ask.text)}`;
    const under = [...detail, people, question, ...notesAt({ task: i.task })].filter(Boolean);
    return [`- ${head}`, ...under.map((line) => `  ${line}`)];
  };

  const blocks = [
    // It is read later and elsewhere: how far it reaches counts there even more.
    [md ? `## ${plain(title)}` : title, ...(md ? [""] : []), plain(`${rangeText(standup)} · ${untilText(standup)}`)],
    [said(standup.summary), ...notesAt(null)],
    ...standup.sections
      .filter((s) => s.items.length > 0)
      .map((s) => {
        const more = s.total - s.items.length;
        return [
          md ? `### ${sectionName(s.id)}` : sectionName(s.id),
          // A list right under its heading or a paragraph is not one everywhere.
          ...(md ? [""] : []),
          ...notesAt({ section: s.id }),
          ...s.items.flatMap((i) => item(s, i)),
          ...(more > 0 ? [`- ${tx`${more} more`}`] : []),
        ];
      }),
  ];
  // Two spaces break a line inside a list item in Markdown.
  const end = md ? "  \n" : "\n";
  return `${blocks.map((lines) => lines.join(end).replace(/^ +$/gm, "")).join("\n\n")}\n`;
}

/** Copies the standup as it stands now, also when its page is not open. */
export async function copyStandup(as: "text" | "markdown"): Promise<void> {
  const { factory } = useFactory.getState();
  if (!factory) return;
  await loadStandup(factory.projectId);
  const { standup, unread } = useStandup.getState();
  // The one on the page is then an older one.
  if (!standup || unread !== null) return refused("The standup could not be read.", unread ?? "");
  await copyText(standupText(standup, as, landsByPullRequest(factory)));
  notifications().notify({
    level: "info",
    title: as === "text" ? tx("The standup is copied as text.") : tx("The standup is copied as Markdown."),
  });
}
