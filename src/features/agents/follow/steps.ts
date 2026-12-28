/**
 * What Follow turns through: the things a task did, one page each. A step is one call, or several
 * on the same page with nothing said between them, captioned with what the agent said just before.
 * Pure: the driver shows the steps, the step line and the chat list them.
 */
import type { AgentEntry } from "@/bindings";
import { isEditTool, removesFile, toolRunning, toolTarget, type ToolEntry } from "./model";

/** Where a step shows its work. */
export type StepPlace =
  | "code"
  | "page"
  | "find"
  | "database"
  | "build"
  | "run"
  | "terminal"
  | "api"
  | "browser"
  | "debug"
  | "commit"
  | "push";

export interface Step {
  /** Its first call's id. */
  id: string;
  /** Which of the user's messages it belongs to, counted from 0. */
  turn: number;
  place: StepPlace;
  /** What it does, in the agent's words when it said so. */
  title: string;
  /** Why; "" when the agent didn't say. */
  why: string;
  calls: ToolEntry[];
  /** The file it changes or shows. */
  path: string | null;
  running: boolean;
}

/** Text catalog keys: where a step happened, as the chat's list and the step line name it. */
export const PLACE_LABEL: Record<StepPlace, string> = {
  code: "Code",
  page: "Page",
  find: "Find",
  database: "Database",
  build: "Build",
  run: "Run",
  terminal: "Terminal",
  api: "API",
  browser: "Browser",
  debug: "Debug",
  commit: "Commit",
  push: "Push",
};

/** The IDE tool a call is of ("run_command"), when the agent says. */
const toolName = (e: ToolEntry) => e.attribution?.mcpTool ?? "";

/** Reads what an earlier call started or waits for it: part of that step. */
const WAITS = new Set(["wait_for_run", "send_run_input", "stop_run"]);

/** The IDE's answer to a call it kept from running for the user (`stage.rs`): the agent makes it again. */
const HELD_ANSWER = /^(?:\{"[^]*"note":\s*")?The user [^"]*did not run\b/;

/** The place a call opens a step at; null for one that shows nothing (reads, lists, branch switches). */
function placeOf(e: ToolEntry, said: boolean): StepPlace | null {
  if (e.status === "failed" || WAITS.has(toolName(e)) || HELD_ANSWER.test(e.output ?? "")) return null;
  if (e.kind === "edit" || e.kind === "move" || e.kind === "delete") return toolTarget(e) ? "code" : null;
  const name = toolName(e);
  if (e.surface === "preview" || name === "open_file_in_editor") return toolTarget(e) ? "page" : null;
  const acts = e.kind !== "read" && e.kind !== "search";
  switch (e.surface) {
    case "build":
    case "run":
    case "terminal":
    case "database":
    case "debug":
      return e.kind === "execute" ? e.surface : null;
    case "http":
      return acts ? "api" : null;
    case "browser":
      return (acts && name !== "browser_tab_close") || name === "browser_screenshot" ? "browser" : null;
    // Searches are how the agent works, not what it did, unless it says what one found.
    case "find":
      return said ? "find" : null;
    case "commit":
      return "commit";
    case "git":
      return name === "prepare_push" || e.title.startsWith("Prepare push") ? "push" : null;
    default:
      return null;
  }
}

/** Places whose calls belong together until the agent says something. */
const JOINED = new Set<StepPlace>(["find", "database", "api", "browser"]);

/** The number an agent gave a step; the step line counts them itself. */
const NUMBERED = /^\s*step \d+(?: of \d+)?\s*[:.–—-]\s*/i;

/** Text without the Markdown that would show as punctuation in one plain line. */
function plain(text: string): string {
  return text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*`]+/g, "")
    .replace(/^\s*(?:#+|[-•>]|\d+\.)\s+/, "")
    .replace(/\s+/g, " ")
    .replace(NUMBERED, "")
    .trim();
}

/** The caption in what the agent said: the first sentence of its last paragraph, and the rest as why. */
export function captionOf(text: string): { title: string; why: string } | null {
  const source = text.split(/\n\s*\n/).findLast((p) => plain(p));
  const paragraph = source && plain(source);
  if (!paragraph) return null;
  // A full stop inside a name (`TodoHandler.Create`, `v1.2`) has no space after it.
  const end = /[.!?](?=\s+\S)/.exec(paragraph);
  const cut = end ? end.index + 1 : paragraph.length;
  const title = paragraph.slice(0, cut).replace(/[.:]$/, "");
  // "Step 1: adding …" starts in the middle of a sentence. A name (`npm`, `todoList`) stays as written.
  const starts = NUMBERED.test(source.replace(/[*`]+/g, "")) && /^[a-z]+\s/.test(title);
  return { title: starts ? title[0]!.toUpperCase() + title.slice(1) : title, why: paragraph.slice(cut).trim() };
}

/** The steps of a conversation, oldest first. */
export function stepsOf(entries: readonly AgentEntry[]): Step[] {
  const out: Step[] = [];
  let turn = 0;
  let said = "";
  let caption: { title: string; why: string } | null = null;
  // Without words of the agent a step is called after its latest call.
  let named = false;
  for (const e of entries) {
    if (e.type === "user") {
      if (!e.steered) turn++;
      said = "";
      caption = null;
      continue;
    }
    if (e.type === "agent") {
      if (e.text.trim()) said = e.text;
      continue;
    }
    if (e.type !== "tool") continue;
    const last = out.at(-1);
    const own = said ? captionOf(said) : null;
    const place = placeOf(e, !!own);
    if (!place) {
      if (last?.turn === turn && (last.place === "run" || last.place === "build") && WAITS.has(toolName(e))) {
        last.calls.push(e);
        last.running ||= toolRunning(e);
      }
      continue;
    }
    const path = toolTarget(e)?.path ?? null;
    const same = place === "code" ? last?.path === path : JOINED.has(place);
    if (last && !own && last.turn === turn && last.place === place && same) {
      last.calls.push(e);
      if (!named) last.title = e.title;
      last.running ||= toolRunning(e);
      continue;
    }
    if (own) caption = own;
    named = !!own;
    out.push({
      id: e.id,
      turn,
      place,
      title: own?.title ?? e.title,
      // What was said before belongs to it too only while it goes on at the same kind of place.
      why: own ? own.why : last?.turn === turn && last.place === place ? (caption?.title ?? "") : "",
      calls: [e],
      path,
      running: toolRunning(e),
    });
    said = "";
  }
  return out;
}

/** Where `id` stands: its place among the steps of its turn. */
export function placeInTurn(steps: readonly Step[], id: string | null): { n: number; of: number } | null {
  const at = steps.find((s) => s.id === id);
  if (!at) return null;
  const turn = steps.filter((s) => s.turn === at.turn);
  return { n: turn.indexOf(at) + 1, of: turn.length };
}

/** The step that contains call `id`. */
export const stepOfCall = (steps: readonly Step[], id: string): Step | undefined =>
  steps.find((s) => s.calls.some((c) => c.id === id));

/** Whether a step only takes its file away: there is nothing left to show. */
export const removesOnly = (step: Step) => step.calls.every((c) => isEditTool(c) && removesFile(c));

const MIN_READ_MS = 4_000;
const MAX_READ_MS = 45_000;
/** A word of the caption, and a line of code or output. */
const WORD_MS = 280;
const LINE_MS = 750;
/** What a page without countable lines takes to look over. */
const LOOK_MS = 4_000;

const lineCount = (text: string) => (text ? text.split("\n").length : 0);

/** How long a finished step takes to read: its caption, then its changed lines or its output. */
export function readTime(step: Step): number {
  const words = `${step.title} ${step.why}`.split(/\s+/).filter(Boolean).length;
  let lines = 0;
  for (const c of step.calls) {
    if (step.place === "code") for (const d of c.diffs) lines += d.added + d.removed;
    // The end of a log is what gets read.
    else lines += Math.min(12, lineCount(c.output?.trim() ?? ""));
  }
  const body = lines ? lines * LINE_MS : LOOK_MS;
  return Math.round(Math.min(MAX_READ_MS, Math.max(MIN_READ_MS, words * WORD_MS + body)));
}

/** The text before `edits` were made to `after`: each one undone, last first; null when one can't be found. */
export function undoEdits(after: string, edits: readonly { oldText: string; newText: string }[]): string | null {
  let text = after;
  for (const { oldText, newText } of [...edits].reverse()) {
    if (!newText) return null; // A removal leaves nothing to find its place by.
    const at = text.indexOf(newText);
    if (at < 0 || text.indexOf(newText, at + 1) >= 0) return null;
    text = text.slice(0, at) + oldText + text.slice(at + newText.length);
  }
  return text;
}
