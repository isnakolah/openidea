/**
 * The context menus' ask box and `agents.enqueue`: a question about what was right-clicked,
 * sent into the chat the user is in, queued while the agent works.
 */
import type { AgentChange, AgentEntry, AgentTask } from "@/bindings";
import { tx } from "@/platform/i18n";
import type { ContextMenuTarget, EnqueueProgress } from "@/workbench/contributions";
import { failureDetails } from "../testFailure";

/** Something the message is about: shown as `label` in the chat, sent as a reference and details. */
export interface EnqueueContext {
  label: string;
  path?: string;
  /** 1-based, inclusive, as in `label`. */
  startLine?: number;
  endLine?: number;
  /** Details sent after the question (a test's failure and output). */
  body?: string;
}

/** The `arg` of `agents.enqueue`. */
export interface EnqueueArg {
  text: string;
  context?: EnqueueContext[];
  /** The open session that wrote this file gets the message, when there is one. */
  preferSessionForPath?: string;
  /** The chat to go on in, when it is still there. */
  task?: string;
  origin: "askBox" | "comment";
  /** Told where the message stands, up to the agent's answer. */
  onProgress?: (p: EnqueueProgress) => void;
}

export interface EnqueueResult {
  /** The task the message went to; null when it waits on the New Task page. */
  taskId: string | null;
  /** It waits in the task's queue until the agent finishes its step. */
  queued: boolean;
}

export function isEnqueueArg(arg: unknown): arg is EnqueueArg {
  const a = arg as Partial<EnqueueArg> | null;
  return (
    !!a &&
    typeof a.text === "string" &&
    (a.origin === "askBox" || a.origin === "comment") &&
    (a.context === undefined ||
      (Array.isArray(a.context) && a.context.every((c) => !!c && typeof c.label === "string")))
  );
}

const baseName = (path: string) => path.slice(path.replace(/\\/g, "/").lastIndexOf("/") + 1);

/** The ask box's placeholder: what the question will be about, as the menu's place says it. */
export function askPlaceholder(target: ContextMenuTarget, agent: string): string {
  switch (target.place) {
    case "editor": {
      const { from, to } = target.lines;
      const count = to - from + 1;
      return target.selection && count > 1
        ? tx`Ask ${agent} about these ${count} lines…`
        : tx`Ask ${agent} about line ${from}…`;
    }
    case "projectFile": {
      const file = baseName(target.path);
      return tx`Ask ${agent} about ${file}…`;
    }
    case "failedTest":
      return tx`Ask ${agent} why this failed…`;
    case "output":
      return target.selection ? tx`Ask ${agent} about the selected output…` : tx`Ask ${agent} about this output…`;
  }
}

/** Output sent with a question: its end, when it is long. */
const OUTPUT_LINES = 200;

/** `ApplicationUser.cs:30–33`, `ApplicationUser.cs:39`, `ApplicationUser.cs`. */
export function contextLabel(path: string, lines?: { from: number; to: number }): string {
  const name = baseName(path);
  if (!lines) return name;
  return lines.from === lines.to ? `${name}:${lines.from}` : `${name}:${lines.from}–${lines.to}`;
}

/** What goes with a question asked from the menu opened on `target`. */
export async function askContexts(target: ContextMenuTarget): Promise<EnqueueContext[]> {
  switch (target.place) {
    case "editor":
      return [
        {
          label: contextLabel(target.path, target.lines),
          path: target.path,
          startLine: target.lines.from,
          endLine: target.lines.to,
        },
      ];
    case "projectFile":
      return [{ label: contextLabel(target.path), path: target.path }];
    case "failedTest": {
      const failure = await target.failure();
      const name = failure.name;
      return [
        {
          label: name,
          ...(failure.path ? { path: failure.path } : {}),
          ...(failure.path && failure.line ? { startLine: failure.line, endLine: failure.line } : {}),
          body: [tx`The test ${name} failed.`, ...failureDetails(failure)].join("\n\n"),
        },
      ];
    }
    case "output": {
      const name = target.source;
      const lines = target.text.replace(/\s+$/, "").split("\n");
      const shown = lines.slice(-OUTPUT_LINES).join("\n");
      const fence = shown.includes("```") ? "````" : "```";
      return [
        {
          label: tx`${name} output`,
          body: [tx`Output of ${name}:`, `${fence}\n${shown}\n${fence}`].join("\n"),
        },
      ];
    }
  }
}

/**
 * The message the agent gets: the references first (as Send to Agent's attachments lead a
 * message), then the question, then each context's details. `mention` writes a context's
 * `@path:lines` reference, or null when it has none.
 */
export function enqueueMessage(
  text: string,
  context: readonly EnqueueContext[],
  mention: (c: EnqueueContext) => string | null,
): string {
  const refs = [...new Set(context.map(mention).filter((m): m is string => !!m))];
  const bodies = context.flatMap((c) => {
    const body = c.body?.trim();
    if (!body) return [];
    return body.length > SHOWN_WHOLE ? `<context label="${c.label.replaceAll('"', "'")}">\n${body}\n</context>` : body;
  });
  return [refs.join(" "), text.trim(), ...bodies].filter(Boolean).join("\n\n");
}

/** Details longer than this are for the agent: the chat folds them into a line. */
const SHOWN_WHOLE = 600;

export interface AttachedBody {
  label: string;
  body: string;
}

/** A message as it is shown: what was written, and what `enqueueMessage` attached to it. */
export function readMessage(message: string): { text: string; attached: AttachedBody[] } {
  const start = message.search(/\n\n<context label="[^"\n]*">\n/);
  if (start < 0 || !message.endsWith("\n</context>")) return { text: message, attached: [] };
  const attached = message
    .slice(start + 2, -"\n</context>".length)
    .split(/\n<\/context>\n\n(?=<context label="[^"\n]*">\n)/)
    .flatMap((part) => {
      const m = /^<context label="([^"\n]*)">\n([^]*)$/.exec(part);
      return m ? [{ label: m[1]!, body: m[2]! }] : [];
    });
  return { text: message.slice(0, start), attached };
}

const samePath = (a: string, b: string) => a.replace(/\\/g, "/") === b.replace(/\\/g, "/");

/** What `pickSession` reads from the agents store. */
export interface SessionPick {
  tasks: ReadonlyMap<string, AgentTask>;
  /** The chat the user is in: a task id, or null for the New Task page. */
  active: string | null;
  /** Tasks shown in a tab or the Agent panel. */
  open: ReadonlySet<string>;
  changes: ReadonlyMap<string, readonly AgentChange[]>;
  turnChanges: ReadonlyMap<string, readonly AgentChange[]>;
  entries: ReadonlyMap<string, readonly AgentEntry[]>;
  /** The task recorded as having written a path (`documentAuthor`), whether or not it is open. */
  author?: (path: string) => string | null;
}

/** Whether task `id` changed `path`: its changed files, or an edit in its conversation. */
export function wrotePath(s: SessionPick, id: string, path: string): boolean {
  const changed = (list: readonly AgentChange[] | undefined) => !!list?.some((c) => samePath(c.path, path));
  if (changed(s.changes.get(id)) || changed(s.turnChanges.get(id))) return true;
  return !!s.entries
    .get(id)
    ?.some((e) => e.type === "tool" && e.kind === "edit" && e.locations.some((l) => samePath(l, path)));
}

/**
 * The task a message goes to: with `preferPath`, the task recorded as its author, else the open
 * session that wrote that file (the one updated last); otherwise, or when none did, the chat the
 * user is in. Null: start a new one.
 */
export function pickSession(s: SessionPick, preferPath?: string): string | null {
  const usable = (id: string | null | undefined): id is string => {
    const task = id ? s.tasks.get(id) : undefined;
    return !!task && task.status !== "archived";
  };
  if (preferPath) {
    const author = s.author?.(preferPath);
    if (usable(author)) return author;
    const writers = [...s.open]
      .filter((id) => usable(id) && wrotePath(s, id, preferPath))
      .sort((a, b) => (s.tasks.get(b)!.updatedMs ?? 0) - (s.tasks.get(a)!.updatedMs ?? 0));
    if (writers[0]) return writers[0];
  }
  return usable(s.active) ? s.active : null;
}
