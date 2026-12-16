// @vitest-environment jsdom
import { Terminal, type IDecoration, type IDecorationOptions } from "@xterm/xterm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandBlocks } from "./commandBlocks";
import { badgeLabel, cellWidth, installTerminalColors } from "./terminalColors";

const mock = vi.hoisted(() => ({ commandBlocks: true, commandColors: true, outputColors: true }));
vi.mock("@/platform/workflowSettings", () => ({
  workflowSettings: () => ({ terminal: { ...mock, runCommandsUsingIde: false } }),
}));

const write = (term: Terminal, data: string) => new Promise<void>((resolve) => term.write(data, resolve));

const THEME = {
  red: "#aa0000",
  green: "#00aa00",
  yellow: "#aaaa00",
  blue: "#0000aa",
  magenta: "#aa00aa",
  cyan: "#00aaaa",
  brightBlack: "#555555",
};

const B = "\x1b]133;B\x07";
const C = "\x1b]133;C\x07";
const D = (status: number) => `\x1b]133;D;${status}\x07`;

describe("terminal colours", () => {
  const terms: Terminal[] = [];
  const created: Array<{ options: IDecorationOptions; decoration: IDecoration }> = [];

  const createTerm = (cols = 60, rows = 8) => {
    window.matchMedia ??= (() =>
      ({
        matches: false,
        addListener() {},
        removeListener() {},
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList) as typeof window.matchMedia;
    const host = document.createElement("div");
    document.body.appendChild(host);
    const term = new Terminal({ allowProposedApi: true, cols, rows, scrollback: 200, theme: THEME });
    term.open(host);
    const register = term.registerDecoration.bind(term);
    term.registerDecoration = (options) => {
      const decoration = register(options);
      if (decoration) created.push({ options, decoration });
      return decoration;
    };
    terms.push(term);
    return term;
  };

  const blocksOf = (term: Terminal) => {
    const blocks = new CommandBlocks(term);
    let clock = 0;
    term.parser.registerOscHandler(133, (data) => {
      clock += 500;
      if (data === "B") blocks.promptEnd();
      else if (data === "C") blocks.commandStart(clock);
      else if (data.startsWith("D")) blocks.commandEnd(Number.parseInt(data.slice(2), 10), clock);
      return true;
    });
    return blocks;
  };

  /** Live decorations as `[line, text under them, colour]`, or their class for structure. */
  const live = (term: Terminal) =>
    created
      .filter((d) => !d.decoration.isDisposed)
      .map(({ options: o }) => {
        const line = o.marker.line;
        const text = term.buffer.active.getLine(line)!.translateToString(false, o.x ?? 0, (o.x ?? 0) + (o.width ?? 1));
        return o.foregroundColor ? [line, text, o.foregroundColor] : [line, o.anchor ?? "left", o.width];
      })
      .sort((a, b) => (a[0] as number) - (b[0] as number));

  beforeEach(() => {
    Object.assign(mock, { commandBlocks: true, commandColors: true, outputColors: true });
    created.length = 0;
  });
  afterEach(() => {
    while (terms.length) terms.pop()!.dispose();
    document.body.replaceChildren();
  });

  it("colours plain output and leaves coloured lines alone", async () => {
    const term = createTerm();
    const colors = installTerminalColors(term);
    await write(term, "error: port 5432 refused\r\n\x1b[35merror: port 80\x1b[0m\r\nall good");
    colors.update();
    expect(live(term)).toEqual([
      [0, "error:", "#aa0000"],
      [0, "5432", "#00aaaa"],
      [0, "refused", "#aa0000"],
    ]);
    mock.outputColors = false;
    colors.update();
    expect(live(term)).toEqual([]);
    colors.dispose();
  });

  it("colours SQL with the scheme's colours, over the lines of a query", async () => {
    const root = document.documentElement.style;
    for (const [name, color] of [
      ["keyword", "#cc7700"],
      ["table", "#cccccc"],
      ["column", "#cc77bb"],
      ["parameter", "#2299bb"],
    ])
      root.setProperty(`--syn-sql-${name}`, color!);
    const term = createTerm();
    const colors = installTerminalColors(term);
    await write(term, 'SELECT t."Id"\r\nFROM "Todo" AS t\r\nWHERE t."Id" = @id\r\n\r\nselect a file from the list');
    colors.update();
    expect(live(term)).toEqual([
      [0, "SELECT", "#cc7700"],
      [0, '"Id"', "#cc77bb"],
      [1, "FROM", "#cc7700"],
      [1, '"Todo"', "#cccccc"],
      [1, "AS", "#cc7700"],
      [2, "WHERE", "#cc7700"],
      [2, '"Id"', "#cc77bb"],
      [2, "@id", "#2299bb"],
    ]);
    // The scheme changed while the terminal is open.
    root.setProperty("--syn-sql-keyword", "#1177ff");
    colors.refresh();
    colors.update();
    expect(live(term)[0]).toEqual([0, "SELECT", "#1177ff"]);
    colors.dispose();
    root.cssText = "";
  });

  it("draws command blocks and colours the typed command", async () => {
    const term = createTerm();
    const blocks = blocksOf(term);
    const colors = installTerminalColors(term, { blocks });
    await write(term, `% ${B}ls -l "a b"\r\n${C}warning: 3 files\r\n${D(2)}% ${B}`);
    colors.update();
    const failed = blocks.list()[0]!;
    expect(failed.exitCode).toBe(2);
    expect(live(term)).toEqual([
      [0, "left", 1],
      [0, "right", cellWidth(badgeLabel(failed)) + cellWidth("Ask the agent") + 6],
      [0, "ls", "#aaaa00"],
      [0, "-l", "#0000aa"],
      [0, '"a b"', "#00aa00"],
      [1, "left", 1],
      [1, "warning:", "#aaaa00"],
      [1, "3", "#00aaaa"],
      [2, "left", 1],
      [2, "left", 60],
    ]);
    colors.dispose();
  });

  it("does nothing in the alternate buffer", async () => {
    const term = createTerm();
    const colors = installTerminalColors(term);
    await write(term, "\x1b[?1049herror: in vim");
    colors.update();
    expect(live(term)).toEqual([]);
    colors.dispose();
  });
});

describe("badgeLabel", () => {
  it("shows the duration, and the exit code of a failure", () => {
    expect(badgeLabel({ state: "done", exitCode: 0, interrupted: false, durationMs: 800 })).toBe("✓ 800 ms");
    expect(badgeLabel({ state: "done", exitCode: 2, interrupted: false, durationMs: 10_400 })).toBe("✗ exit 2 · 10 s");
  });
});
