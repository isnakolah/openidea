// @vitest-environment jsdom
import { Terminal, type IDecoration, type IDecorationOptions } from "@xterm/xterm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandBlocks, blockStatus, formatDuration } from "./commandBlocks";
import { badgeLabel, BLOCK_BAR_CLASS, cellWidth, installTerminalColors } from "./terminalColors";

const settings = vi.hoisted(() => ({
  terminal: {
    commandBlocks: true,
    commandColors: true,
    outputColors: true,
    runCommandsUsingIde: false,
    highlightHyperlinks: true,
  },
}));
vi.mock("@/platform/workflowSettings", () => ({ workflowSettings: () => settings }));
vi.mock("@/workbench/contributions", () => ({ runAnythingProviderList: () => [] }));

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

describe("command blocks", () => {
  const terms: Terminal[] = [];
  const created: Array<{ options: IDecorationOptions; decoration: IDecoration }> = [];

  const createTerm = (cols = 60, rows = 10) => {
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
    const term = new Terminal({ allowProposedApi: true, cols, rows, scrollback: 500, theme: THEME });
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

  const live = () =>
    created
      .filter((d) => !d.decoration.isDisposed)
      .map(({ options: o }) => ({ line: o.marker.line, x: o.x, width: o.width, fg: o.foregroundColor }));

  /** A prompt, a typed command, its output and the exit status, as the shell scripts report them. */
  const run = async (
    term: Terminal,
    blocks: CommandBlocks,
    command: string,
    output: string,
    status: number,
    at = 0,
  ) => {
    await write(term, "~ % ");
    blocks.promptEnd();
    await write(term, `${command}\r\n`);
    blocks.commandStart(at);
    await write(term, output);
    blocks.commandEnd(status, at + 1500);
  };

  beforeEach(() => {
    created.length = 0;
    Object.assign(settings.terminal, { commandBlocks: true, commandColors: true, outputColors: true });
  });
  afterEach(() => {
    while (terms.length) terms.pop()!.dispose();
    document.body.replaceChildren();
  });

  it("records each command's text, output, exit code and duration", async () => {
    const term = createTerm();
    const blocks = new CommandBlocks(term);
    await run(term, blocks, "echo hi", "hi\r\n", 0);
    await run(term, blocks, "false --x", "boom\r\nmore\r\n", 2, 10_000);
    const [ok, failed] = blocks.list();
    expect(ok).toMatchObject({ text: "echo hi", state: "done", exitCode: 0, durationMs: 1500 });
    expect(failed).toMatchObject({ text: "false --x", exitCode: 2 });
    expect(blocks.outputText(failed!)).toBe("boom\nmore");
    expect(blockStatus(ok!)).toBe("ok");
    expect(blockStatus(failed!)).toBe("failed");
    expect(blocks.lastDone()).toBe(failed);
    expect(blocks.at(failed!.start.line)).toBe(failed);
    expect(failed!.start.line).toBe(ok!.end!.line);
  });

  it("drops a prompt left without a command, and starts over on clear", async () => {
    const term = createTerm();
    const blocks = new CommandBlocks(term);
    await write(term, "~ % ");
    blocks.promptEnd();
    await write(term, "\r\n");
    blocks.commandEnd(0, 0);
    expect(blocks.list()).toEqual([]);
    await run(term, blocks, "ls", "a\r\n", 0);
    expect(blocks.list()).toHaveLength(1);
    blocks.clear();
    expect(blocks.list()).toEqual([]);
  });

  it("colours the typed command and plain output, and draws bars and a badge", async () => {
    const term = createTerm();
    const blocks = new CommandBlocks(term);
    const colors = installTerminalColors(term, { blocks });
    await run(term, blocks, "psql -c 'x'", "psql: error: port 5432 failed\r\n", 2);
    colors.update();
    const fgs = live().filter((d) => d.fg);
    expect(fgs).toEqual(
      expect.arrayContaining([
        { line: 0, x: 4, width: 4, fg: THEME.yellow },
        { line: 0, x: 9, width: 2, fg: THEME.blue },
        { line: 0, x: 12, width: 3, fg: THEME.green },
        { line: 1, x: 0, width: 12, fg: THEME.red },
        { line: 1, x: 18, width: 4, fg: THEME.cyan },
        { line: 1, x: 23, width: 6, fg: THEME.red },
      ]),
    );
    // A bar on each row of the block, and the badge on its command row.
    const bars = created.filter((d) => !d.decoration.isDisposed && d.options.width === 1 && !d.options.foregroundColor);
    expect(bars.map((d) => d.options.marker.line)).toEqual([0, 1]);
    expect(created.some((d) => !d.decoration.isDisposed && d.options.anchor === "right")).toBe(true);
    colors.dispose();
    expect(live()).toEqual([]);
  });

  it("leaves output with its own colours alone, and follows the toggles", async () => {
    const term = createTerm();
    const colors = installTerminalColors(term);
    await write(term, "\x1b[35merror\x1b[0m 42\r\nplain error 42\r\n");
    colors.update();
    expect(live().map((d) => d.line)).toEqual([1, 1]);
    settings.terminal.outputColors = false;
    colors.refresh();
    colors.update();
    expect(live()).toEqual([]);
    colors.dispose();
  });

  it("does nothing in the alternate buffer", async () => {
    const term = createTerm();
    const colors = installTerminalColors(term);
    await write(term, "\x1b[?1049herror 42");
    colors.update();
    expect(live()).toEqual([]);
    colors.dispose();
  });
});

describe("badge text", () => {
  it("shows the status, exit code and duration", () => {
    expect(badgeLabel({ state: "done", exitCode: 0, interrupted: false, durationMs: 800 })).toBe("✓ 800 ms");
    expect(badgeLabel({ state: "done", exitCode: 2, interrupted: false, durationMs: 10_400 })).toBe("✗ exit 2 · 10 s");
    expect(formatDuration(1234)).toBe("1.2 s");
    expect(formatDuration(125_000)).toBe("2 min 5 s");
    expect(cellWidth("退出 a")).toBe(6);
    expect(BLOCK_BAR_CLASS).toBe("openidea-terminal-block-bar");
  });
});
