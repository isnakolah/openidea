/**
 * Colour and structure in the terminal (Settings › Tools › Terminal):
 * - Show command blocks: a separator above each command, a gutter bar coloured by its exit
 *   status (running, succeeded, failed) and an exit code and duration badge on its command row.
 * - Colour typed commands: the command between OSC 133 B and C, by `tokenizeCommand`.
 * - Colour plain output: meaning colours (`classifyOutputLine`) for lines without colours of their own,
 *   and the Color Scheme's SQL colours for SQL in them (a log's queries, what is typed at `psql`).
 *
 * Like the link highlights, only the viewport is decorated, once per animation frame, and
 * nothing in the alternate buffer. Colours are the terminal theme's ANSI palette; cells that
 * already have a colour of their own (zsh-syntax-highlighting, a program's SGR) are left alone.
 */
import type {
  IBuffer,
  IBufferCell,
  IBufferLine,
  IDecoration,
  IDisposable,
  IMarker,
  ITheme,
  Terminal,
} from "@xterm/xterm";
import { tx } from "@/platform/i18n";
import { workflowSettings } from "@/platform/workflowSettings";
import { classifyOutputLine, OUTPUT_COLOR_ANSI, type OutputColorRange } from "@/ui/outputColors";
import { sqlInOutput, type SqlTokenKind, type SqlTokenRange } from "@/ui/sqlTokens";
import { blockStatus, formatDuration, type CommandBlock, type CommandBlocks } from "./commandBlocks";
import { tokenizeCommand, type CommandTokenKind } from "./commandSyntax";
import { linkCells, rangeSegments, wrappedLine, type WrappedLine } from "./linkHighlights";
import { typedCommand } from "./smartCommands";
import { readSqlColors } from "./theme";

export const BLOCK_BAR_CLASS = "openidea-terminal-block-bar";
export const BLOCK_SEPARATOR_CLASS = "openidea-terminal-block-separator";
export const BLOCK_BADGE_CLASS = "openidea-terminal-block-badge";

const COMMAND_COLORS: Record<CommandTokenKind, keyof ITheme> = {
  command: "yellow",
  flag: "blue",
  string: "green",
  operator: "cyan",
  variable: "magenta",
  comment: "brightBlack",
};

/** One decoration wanted on a row. */
interface Spec {
  x: number;
  width: number;
  fg?: string;
  cls?: string;
  anchor?: "right";
  /** A badge: the block it belongs to. */
  block?: CommandBlock;
}

interface Row {
  key: string;
  marker: IMarker;
  decorations: IDecoration[];
}

export interface TerminalColorsOptions {
  /** Shell integration's command blocks; none for a terminal without a shell (a Run console). */
  blocks?: CommandBlocks;
  /** Renders a block's badge into its element (actions, menu). */
  renderBadge?: (el: HTMLElement, block: CommandBlock) => void;
}

export interface TerminalColorsController extends IDisposable {
  /** Drops every decoration and redraws, e.g. after a theme or setting change. */
  refresh(): void;
  /** Runs the pending viewport pass now. */
  update(): void;
}

/** Cells a string takes: wide (CJK) characters take two. */
export function cellWidth(text: string): number {
  let n = 0;
  for (const ch of text) n += /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/.test(ch) ? 2 : 1;
  return n;
}

/** The badge text: `✓ 0.8 s`, `✗ exit 2 · 10.4 s`. */
export function badgeLabel(block: Pick<CommandBlock, "state" | "exitCode" | "interrupted" | "durationMs">): string {
  const duration = block.durationMs === null ? "" : formatDuration(block.durationMs);
  if (blockStatus(block) === "ok") return `✓ ${duration}`.trim();
  const exit = block.exitCode === null ? tx("failed") : tx`exit ${block.exitCode}`;
  return duration ? `✗ ${exit} · ${duration}` : `✗ ${exit}`;
}

/** Cells reserved for a block's badge (its label, the failure action, padding). */
export function badgeCells(block: CommandBlock): number {
  const failed = blockStatus(block) === "failed";
  return cellWidth(badgeLabel(block)) + (failed ? cellWidth(tx("Ask the agent")) + 3 : 0) + 3;
}

/** Whether every cell in `[start, end)` of `line` has the default foreground and background. */
function plainCells(line: IBufferLine, start: number, end: number, cell: IBufferCell): boolean {
  for (let x = start; x < end; x++) {
    const c = line.getCell(x, cell);
    if (!c) break;
    if (!c.isFgDefault() || !c.isBgDefault()) return false;
  }
  return true;
}

/** A typed command's tokens as cells, by buffer row. */
function commandCells(
  term: Terminal,
  rows: readonly { y: number; start: number; end: number }[],
  theme: ITheme,
  cell: IBufferCell,
): Map<number, Spec[]> {
  const buf = term.buffer.active;
  const parts = rows.map((r) => {
    const line = buf.getLine(r.y);
    const text = line?.translateToString(false, r.start, r.end) ?? "";
    const base = line?.translateToString(false, 0, r.start).length ?? 0;
    return { ...r, line, text, base };
  });
  const out = new Map<number, Spec[]>();
  const tokens = tokenizeCommand(parts.map((p) => p.text).join(""));
  let offset = 0;
  for (const part of parts) {
    const from = offset;
    offset += part.text.length;
    if (!part.line) continue;
    for (const t of tokens) {
      const a = Math.max(t.start, from);
      const b = Math.min(t.end, offset);
      if (a >= b) continue;
      const cells = linkCells(part.line, { start: part.base + a - from, end: part.base + b - from });
      const fg = theme[COMMAND_COLORS[t.kind]];
      if (cells.end <= cells.start || typeof fg !== "string" || !plainCells(part.line, cells.start, cells.end, cell))
        continue;
      out.set(part.y, [...(out.get(part.y) ?? []), { x: cells.start, width: cells.end - cells.start, fg }]);
    }
  }
  return out;
}

/** Lines a statement can have above the one that is drawn (`sqlInOutput` looks no further). */
const ABOVE = 250;

/** The program's lines around `wrapped`, numbered from it: `ABOVE` is `wrapped` itself. */
function linesAround(
  buf: IBuffer,
  wrapped: WrappedLine,
  isOutput: (row: number) => boolean,
): (index: number) => string | undefined {
  const known = new Map<number, WrappedLine | null>([[ABOVE, wrapped]]);
  const at = (index: number): WrappedLine | null => {
    const have = known.get(index);
    if (have !== undefined) return have;
    const near = at(index < ABOVE ? index + 1 : index - 1);
    const row = near ? (index < ABOVE ? near.first - 1 : near.rows.at(-1)!.row + 1) : -1;
    const line = row >= 0 && isOutput(row) ? wrappedLine(buf, row) : null;
    known.set(index, line);
    return line;
  };
  return (index) => at(index)?.text;
}

/** Recently classified lines: a screen redrawn while nothing changed classifies nothing again. */
const CLASSIFIED_CACHE = 512;

type ColoredRange = OutputColorRange | (SqlTokenRange & { sql: SqlTokenKind });

export function installTerminalColors(term: Terminal, opts: TerminalColorsOptions = {}): TerminalColorsController {
  const rows = new Set<Row>();
  const classified = new Map<string, OutputColorRange[]>();
  /** Read from the page once per theme or scheme change (`refresh`). */
  let sqlColors: Partial<Record<SqlTokenKind, string>> | null = null;
  let rafId = 0;
  let disposed = false;

  const drop = (r: Row) => {
    rows.delete(r);
    r.decorations.forEach((d) => d.dispose());
    r.marker.dispose();
  };
  const clear = () => rows.forEach(drop);

  const classify = (text: string) => {
    let ranges = classified.get(text);
    if (!ranges) {
      ranges = classifyOutputLine(text);
      if (classified.size >= CLASSIFIED_CACHE) classified.delete(classified.keys().next().value!);
      classified.set(text, ranges);
    }
    return ranges;
  };

  const update = () => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    if (disposed) return;
    const settings = workflowSettings().terminal;
    const buf = term.buffer.active;
    const wantBlocks = settings.commandBlocks && !!opts.blocks;
    if (buf.type !== "normal" || (!wantBlocks && !settings.commandColors && !settings.outputColors)) return clear();
    const theme = term.options.theme ?? {};
    const cell = buf.getNullCell();
    const top = buf.viewportY;
    const bottom = top + term.rows;
    const cursorRow = buf.baseY + buf.cursorY;
    const blocks = opts.blocks?.list() ?? [];

    const want = new Map<number, Spec[]>();
    const add = (y: number, spec: Spec) => want.set(y, [...(want.get(y) ?? []), spec]);

    // Blocks in view: their bars, separators, badges and typed commands.
    const commandRows = new Set<number>();
    const promptRows = new Set<number>();
    blocks.forEach((block, i) => {
      const start = block.start.line;
      const next = blocks[i + 1]?.start.line ?? Number.POSITIVE_INFINITY;
      const last =
        block.state === "done" && block.end ? Math.min(block.end.line, next) - 1 : Math.min(cursorRow, next - 1);
      if (last < top || start >= bottom) return;
      const status = blockStatus(block);
      const commandLine = block.command?.marker.line ?? start;
      const outputLine = block.output?.line ?? Number.POSITIVE_INFINITY;
      for (let y = Math.max(start, top); y <= Math.min(last, bottom - 1); y++) {
        if (y < commandLine) promptRows.add(y);
        else if (y < outputLine) commandRows.add(y);
        if (wantBlocks) add(y, { x: 0, width: 1, cls: `${BLOCK_BAR_CLASS} ${status}` });
      }
      // Rows after the block's output and before the next prompt: the next prompt's.
      for (let y = Math.max(last + 1, top); y < Math.min(next, bottom); y++) promptRows.add(y);
      if (wantBlocks && start > 0 && start >= top && start < bottom)
        add(start, { x: 0, width: term.cols, cls: BLOCK_SEPARATOR_CLASS });
      if (wantBlocks && block.state === "done" && commandLine >= top && commandLine < bottom) {
        const width = Math.min(term.cols, badgeCells(block));
        add(commandLine, { x: 0, width, anchor: "right", cls: `${BLOCK_BADGE_CLASS} ${status}`, block });
      }
      if (!settings.commandColors || !block.command) return;
      const line = block.command.marker.line;
      const typed =
        block.state === "prompt"
          ? (typedCommand(term, block.command)?.rows ?? [])
          : block.rows.map((r) => ({ y: line + r.dy, start: r.start, end: r.end }));
      for (const [y, specs] of commandCells(term, typed, theme, cell))
        if (y >= top && y < bottom) specs.forEach((s) => add(y, s));
    });

    // Output rows: everything that is neither a prompt nor a typed command.
    if (settings.outputColors) {
      const seen = new Map<number, ReturnType<typeof rangeSegments<ColoredRange>>>();
      const isOutput = (row: number) => !commandRows.has(row) && !promptRows.has(row);
      for (let y = top; y < bottom; y++) {
        if (commandRows.has(y) || promptRows.has(y)) continue;
        const wrapped = wrappedLine(buf, y);
        if (!wrapped) continue;
        let found = seen.get(wrapped.first);
        if (!found) {
          const sql = sqlInOutput(ABOVE, linesAround(buf, wrapped, isOutput));
          const ranges: ColoredRange[] = sql
            ? [
                ...classify(wrapped.text.slice(0, sql.from)),
                ...sql.ranges.map((r) => ({ ...r, sql: r.kind })),
                ...classify(wrapped.text.slice(sql.to)).map((r) => ({
                  ...r,
                  start: r.start + sql.to,
                  end: r.end + sql.to,
                })),
              ]
            : classify(wrapped.text);
          const plain = ranges.length > 0 && wrapped.rows.every((r) => plainCells(r.line, 0, r.line.length, cell));
          found = plain ? rangeSegments(wrapped, ranges) : [];
          seen.set(wrapped.first, found);
        }
        for (const { range, segments } of found) {
          const fg = "sql" in range ? (sqlColors ??= readSqlColors())[range.sql] : theme[OUTPUT_COLOR_ANSI[range.kind]];
          if (typeof fg !== "string") continue;
          for (const s of segments) if (s.row === y) add(y, { x: s.start, width: s.end - s.start, fg });
        }
      }
    }

    // Keep rows whose decorations are unchanged; redo the others.
    const have = new Map<number, Row>();
    for (const r of rows) {
      const y = r.marker.line;
      if (r.marker.isDisposed || y < top || y >= bottom || have.has(y)) drop(r);
      else have.set(y, r);
    }
    for (let y = top; y < bottom; y++) {
      const specs = want.get(y) ?? [];
      const key = JSON.stringify(
        specs.map(({ block, ...s }) => (block ? { ...s, badge: `${block.id} ${badgeLabel(block)}` } : s)),
      );
      const row = have.get(y);
      if (row?.key === key) continue;
      if (row) drop(row);
      if (specs.length === 0) continue;
      const marker = term.registerMarker(y - cursorRow);
      if (!marker) continue;
      const decorations: IDecoration[] = [];
      for (const spec of specs) {
        const decoration = term.registerDecoration({
          marker,
          x: spec.x,
          width: spec.width,
          anchor: spec.anchor,
          foregroundColor: spec.fg,
        });
        if (!decoration) continue;
        const { cls, block } = spec;
        if (cls)
          decoration.onRender((el) => {
            el.classList.add(...cls.split(" "));
            if (block && opts.renderBadge && !el.childElementCount) opts.renderBadge(el, block);
          });
        decorations.push(decoration);
      }
      rows.add({ key, marker, decorations });
    }
  };

  const schedule = () => {
    if (!rafId && !disposed) rafId = requestAnimationFrame(update);
  };
  const subs = [
    term.onRender(schedule),
    term.onScroll(schedule),
    term.buffer.onBufferChange(schedule),
    { dispose: opts.blocks?.onChange(schedule) ?? (() => {}) },
  ];

  return {
    refresh() {
      clear();
      classified.clear();
      sqlColors = null;
      schedule();
    },
    update,
    dispose() {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      subs.forEach((s) => s.dispose());
      clear();
    },
  };
}
