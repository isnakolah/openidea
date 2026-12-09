/**
 * Shell code blocks in agent replies that the user can run in a terminal of their own:
 * whether a block is one, and the commands it holds, each as the user would type it.
 */

const SHELL = new Set(["sh", "bash", "zsh", "fish", "shell", "shellscript", "shell-script", "shellsession"]);
/** Blocks that quote a session: prompt lines are commands, the rest is their output. */
const SESSION = new Set(["console", "terminal", "shell-session"]);
const POWERSHELL = new Set(["powershell", "pwsh", "ps1"]);

/** Commands an untagged block may start with to count as a shell block. */
const COMMON_COMMANDS = new Set([
  "az",
  "brew",
  "bun",
  "cargo",
  "cat",
  "cd",
  "chmod",
  "cp",
  "curl",
  "deno",
  "docker",
  "dotnet",
  "echo",
  "export",
  "gh",
  "git",
  "go",
  "gradle",
  "helm",
  "kubectl",
  "ln",
  "ls",
  "make",
  "mise",
  "mkdir",
  "mv",
  "mvn",
  "node",
  "npm",
  "npx",
  "pip",
  "pip3",
  "pnpm",
  "python",
  "python3",
  "rm",
  "rustup",
  "source",
  "ssh",
  "sudo",
  "touch",
  "uv",
  "wget",
  "yarn",
]);

/** A `$ ` / `% ` prompt (or PowerShell's `PS C:\> `) before a command. */
const PROMPT = /^\s*(?:[$%]|PS(?: [^>]*)?>)\s+/;
/** `<<WORD`, `<<-WORD`, `<<'WORD'`, `<< "WORD"` (not the `<<<` here-string). */
const HEREDOC = /(?:^|[^<])<<(-?)\s*(['"]?)([A-Za-z_][\w-]*)\2/;
/** Lines that go on in the next line: a trailing backslash (unescaped), `|`, `&&` or `||`. */
const CONTINUED = /(?:(?:^|[^\\])(?:\\\\)*\\|\||&&)\s*$/;
const UNTAGGED_MAX_LINES = 20;

export type BlockKind = "posix" | "powershell";

export interface ShellBlock {
  kind: BlockKind;
  /** The commands in order; one with a heredoc or continuation lines keeps them, joined by `\n`. */
  commands: string[];
}

function languageOf(lang: string | null | undefined): string {
  return (lang ?? "").trim().split(/\s+/)[0]!.toLowerCase();
}

function firstWord(line: string): string {
  return line.trim().split(/\s+/)[0] ?? "";
}

/** Whether `line` starts like a command a user types (for untagged blocks). */
function commandLike(line: string): boolean {
  const word = firstWord(line);
  return COMMON_COMMANDS.has(word) || /^\.{1,2}\/[\w.-]+$/.test(word);
}

/**
 * Groups `lines` into commands: a heredoc runs to its delimiter, a continued line takes the
 * next one. Blank lines and whole-line comments between commands are dropped, since an
 * interactive shell may not take them.
 */
function group(lines: readonly string[], kind: BlockKind): string[] {
  const out: string[] = [];
  let current: string[] = [];
  let heredoc: { word: string; tabs: boolean } | null = null;
  const flush = () => {
    if (current.length) out.push(current.join("\n"));
    current = [];
  };
  for (const line of lines) {
    if (heredoc) {
      current.push(line);
      if ((heredoc.tabs ? line.replace(/^\t+/, "") : line).trimEnd() === heredoc.word) {
        heredoc = null;
        flush();
      }
      continue;
    }
    if (!current.length && (!line.trim() || /^\s*#/.test(line))) continue;
    current.push(line);
    const doc = kind === "posix" ? HEREDOC.exec(line) : null;
    if (doc) {
      heredoc = { word: doc[3]!, tabs: doc[1] === "-" };
      continue;
    }
    const continued = kind === "powershell" ? /`\s*$/.test(line) : CONTINUED.test(line);
    if (!continued) flush();
  }
  flush();
  return out;
}

/**
 * Lines of a block that quotes a session (some lines start with a prompt): the prompt lines
 * without their prompt, with the lines that continue them; the others are output.
 */
function promptedLines(lines: readonly string[], kind: BlockKind): string[] {
  const out: string[] = [];
  let heredoc: { word: string; tabs: boolean } | null = null;
  let continued = false;
  for (const line of lines) {
    if (heredoc) {
      out.push(line);
      if ((heredoc.tabs ? line.replace(/^\t+/, "") : line).trimEnd() === heredoc.word) heredoc = null;
      continue;
    }
    const prompt = PROMPT.exec(line);
    if (!prompt && !continued) continue;
    const text = prompt ? line.slice(prompt[0].length) : line;
    out.push(text);
    const doc = kind === "posix" ? HEREDOC.exec(text) : null;
    if (doc) heredoc = { word: doc[3]!, tabs: doc[1] === "-" };
    continued = !doc && (kind === "powershell" ? /`\s*$/.test(text) : CONTINUED.test(text));
  }
  return out;
}

/**
 * The commands of a fenced code block tagged `lang` (null: untagged), or null when it is no
 * shell block. Untagged blocks count when every command starts like a common command.
 */
export function shellBlock(lang: string | null | undefined, code: string): ShellBlock | null {
  const language = languageOf(lang);
  const session = SESSION.has(language);
  const kind: BlockKind = POWERSHELL.has(language) ? "powershell" : "posix";
  if (language && !session && !SHELL.has(language) && kind !== "powershell") return null;
  const lines = code.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  const prompted = lines.some((line) => PROMPT.test(line));
  if (session && !prompted) {
    // A session block without prompts: commands only when it reads like them.
    if (!lines.filter((l) => l.trim()).every(commandLike)) return null;
  }
  const commands = group(prompted ? promptedLines(lines, kind) : lines, kind);
  if (!commands.length) return null;
  if (!language) {
    if (lines.length > UNTAGGED_MAX_LINES) return null;
    if (!prompted && !commands.every((command) => commandLike(command.split("\n")[0]!))) return null;
  }
  return { kind, commands };
}

const TITLE_MAX = 32;

/** A terminal tab title for running `block`: its first command's first line, shortened. */
export function shellBlockTitle(block: ShellBlock): string {
  const line = block.commands[0]!.split("\n")[0]!
    .trim()
    .replace(/\s*\\$/, "");
  return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1).trimEnd()}…` : line;
}

/** The lines to type for `block`, one per terminal line, in order. */
export function shellBlockLines(block: ShellBlock): string[] {
  return block.commands.flatMap((command) => command.split("\n"));
}
