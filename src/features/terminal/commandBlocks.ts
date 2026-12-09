/**
 * Command blocks from shell integration (OSC 133): each command is a block from its prompt
 * through its output, with its exit status and how long it ran. The shell scripts send B at
 * the prompt's end, C when the command starts and D;<status> before the next prompt, so a
 * block starts where the previous one ended (D) and its command is the text between B and C.
 *
 * Markers keep each position on its line while the buffer scrolls; a block whose first line
 * has left the scrollback is dropped.
 */
import type { IMarker, Terminal } from "@xterm/xterm";
import { typedCommand, type PromptEnd } from "./smartCommands";

export type CommandBlockState = "prompt" | "running" | "done";

/** One typed command's row: cells `[start, end)`, `dy` rows below the block's command marker. */
export interface CommandRow {
  dy: number;
  start: number;
  end: number;
}

export interface CommandBlock {
  readonly id: number;
  /** The block's first row: where the prompt is drawn. */
  start: IMarker;
  /** Where the typed command starts (OSC 133 B), with its column. */
  command: PromptEnd | null;
  /** The command's text and cells, kept when it starts (C). */
  text: string;
  rows: CommandRow[];
  /** The first output row (C). */
  output: IMarker | null;
  /** The row after the output (D): the next block's start. */
  end: IMarker | null;
  state: CommandBlockState;
  exitCode: number | null;
  interrupted: boolean;
  startedAt: number | null;
  durationMs: number | null;
}

/** Blocks kept; older ones are dropped with their markers. */
const MAX_BLOCKS = 1000;

type MarkerSource = Pick<Terminal, "registerMarker" | "buffer" | "rows">;

export class CommandBlocks {
  private items: CommandBlock[] = [];
  private nextId = 1;
  /** Where the next prompt is drawn: the row of the last D. */
  private pendingStart: IMarker | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly term: MarkerSource) {}

  list(): readonly CommandBlock[] {
    this.prune();
    return this.items;
  }

  byId(id: number): CommandBlock | undefined {
    return this.items.find((b) => b.id === id);
  }

  /** The block holding buffer row `y` (0-based). */
  at(y: number): CommandBlock | undefined {
    const items = this.list();
    for (let i = items.length - 1; i >= 0; i--) if (items[i]!.start.line <= y) return items[i];
    return undefined;
  }

  /** The command that finished last. */
  lastDone(): CommandBlock | undefined {
    return this.list().findLast((b) => b.state === "done");
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** OSC 133 B: a prompt waits for a command at the cursor. */
  promptEnd() {
    const marker = this.term.registerMarker(0);
    if (!marker) return;
    const x = this.term.buffer.active.cursorX;
    const open = this.items.at(-1);
    if (open?.state === "prompt") {
      // The prompt was redrawn (a resize, a theme): keep the block, move its command start.
      open.command?.marker.dispose();
      open.command = { marker, x };
      return this.changed();
    }
    // A prompt more than a screen below the last D is not that D's prompt.
    const pending = this.pendingStart;
    const start =
      pending && !pending.isDisposed && marker.line - pending.line <= this.term.rows
        ? pending
        : (this.term.registerMarker(0) ?? marker);
    this.pendingStart = null;
    if (pending && start !== pending) pending.dispose();
    this.items.push({
      id: this.nextId++,
      start,
      command: { marker, x },
      text: "",
      rows: [],
      output: null,
      end: null,
      state: "prompt",
      exitCode: null,
      interrupted: false,
      startedAt: null,
      durationMs: null,
    });
    while (this.items.length > MAX_BLOCKS) this.disposeBlock(this.items.shift()!);
    this.changed();
  }

  /** OSC 133 C: the typed command starts; its text is read off the prompt now. */
  commandStart(now: number) {
    const block = this.items.at(-1);
    if (!block || block.state !== "prompt" || !block.command) return;
    const typed = typedCommand(this.term as Terminal, block.command);
    const line = block.command.marker.line;
    block.text = typed?.text ?? "";
    block.rows = (typed?.rows ?? []).map((r) => ({ dy: r.y - line, start: r.start, end: r.end }));
    block.output = this.term.registerMarker(0) ?? null;
    block.state = "running";
    block.startedAt = now;
    this.changed();
  }

  /** OSC 133 D: the command finished (or the prompt was left without one: Enter on an empty line, Ctrl-C). */
  commandEnd(exitCode: number | null, now: number, interrupted = false) {
    const end = this.term.registerMarker(0) ?? null;
    const block = this.items.at(-1);
    if (block?.state === "running") {
      block.state = "done";
      block.end = end;
      block.exitCode = exitCode;
      block.interrupted = interrupted;
      block.durationMs = block.startedAt === null ? null : now - block.startedAt;
      this.pendingStart?.dispose();
      this.pendingStart = end ? (this.term.registerMarker(0) ?? null) : null;
    } else {
      // No command ran: the prompt's block is not a command, and the next prompt starts here.
      if (block?.state === "prompt") {
        this.items.pop();
        this.disposeBlock(block);
      }
      this.pendingStart?.dispose();
      this.pendingStart = end;
      return this.changed();
    }
    this.changed();
  }

  /** The buffer was cleared: every block is gone. */
  clear() {
    this.items.forEach((b) => this.disposeBlock(b));
    this.items = [];
    this.pendingStart?.dispose();
    this.pendingStart = null;
    this.changed();
  }

  dispose() {
    this.clear();
    this.listeners.clear();
  }

  /** The block's output as text: its rows from C up to D (or the cursor), wrapped rows joined. */
  outputText(block: CommandBlock): string {
    const buf = this.term.buffer.normal;
    if (!block.output || block.output.line < 0) return "";
    const last = block.end && block.end.line >= 0 ? block.end.line - 1 : buf.baseY + buf.cursorY;
    const lines: string[] = [];
    for (let y = block.output.line; y <= last; y++) {
      const line = buf.getLine(y);
      if (!line) continue;
      const text = line.translateToString(true);
      if (line.isWrapped && lines.length) lines[lines.length - 1] += text;
      else lines.push(text);
    }
    while (lines.length && !lines.at(-1)!.trim()) lines.pop();
    return lines.join("\n");
  }

  private prune() {
    const gone = this.items.filter((b) => b.start.isDisposed || b.start.line < 0);
    if (gone.length === 0) return;
    gone.forEach((b) => this.disposeBlock(b));
    this.items = this.items.filter((b) => !gone.includes(b));
  }

  private disposeBlock(b: CommandBlock) {
    if (b.start !== this.pendingStart) b.start.dispose();
    b.command?.marker.dispose();
    b.output?.dispose();
    // A finished block's end marker is its own; the next block starts on a separate one.
    b.end?.dispose();
  }

  private changed() {
    this.listeners.forEach((l) => l());
  }
}

/** A block's status for its gutter bar and badge. */
export function blockStatus(
  b: Pick<CommandBlock, "state" | "exitCode" | "interrupted">,
): "running" | "ok" | "failed" | "prompt" {
  if (b.state === "prompt") return "prompt";
  if (b.state === "running") return "running";
  return b.exitCode === 0 || (b.exitCode === null && !b.interrupted) ? "ok" : "failed";
}

/** `850 ms`, `10.4 s`, `3 min 5 s`. */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)} min ${s % 60} s`;
}
