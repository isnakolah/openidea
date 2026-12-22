/** What a recorded run says: the lines the factory wrote above its output, and the results in it. */

export interface RunLog {
  command: string;
  commit: string;
  /** "exit code 0". */
  result: string;
  time: string;
  output: string;
}

/** `null` for a log that is not a run the factory recorded. */
export function runOf(text: string): RunLog | null {
  const m = /^Command: ([\s\S]*?)\nCommit: (.*)\nResult: (.*)\nTime: (.*)\n\n?([\s\S]*)$/.exec(text);
  return m && { command: m[1]!, commit: m[2]!, result: m[3]!, time: m[4]!, output: m[5]!.trimEnd() };
}

export interface RunResult {
  ok: boolean;
  text: string;
  /** What was measured. */
  note: string | null;
  /** How often the same line came. */
  times: number;
}

/** `PASS …`, `ok 3 - …`, `✓ …`: the word comes first. */
const FIRST =
  /^(?:CHECK:?\s+)?(PASS(?:ED)?|FAIL(?:ED)?|OK|(?:not )?ok(?=\s+\d+)|[✓✔✗✘])(?=[\s:])[\s:]*(?:\d+\s+-\s+)?(\S.*)$/;
/** `test cart::total ... ok`, `tests/a.py::total PASSED`, `HOLD key=65 PASS`: the word comes last. */
const LAST = /^(\S.*?)(?:\s+\.\.\.)?\s+(PASS(?:ED)?|FAIL(?:ED)?|ok)$/;
const MEASURED = /\s*(?:\((?:got|value=?)\s*([^()]*)\)|\bvalue=([^=]+))$/;

/** `133.333435058594` as `133.33`: the output has all of it. */
const rounded = (note: string) => note.replace(/\d+\.\d{4,}/g, (n) => String(Number(Number(n).toFixed(2))));

const isGood = (word: string) => /^(?:pass|ok|[✓✔])/i.test(word);

/** The results in `output`, what failed first; the same line of a repeated run counts once. */
export function resultsOf(output: string): RunResult[] {
  const found = new Map<string, RunResult>();
  for (const raw of output.split("\n")) {
    const line = raw.trim();
    const first = FIRST.exec(line);
    const last = first ? null : LAST.exec(line);
    if (!first && !last) continue;
    const ok = isGood(first ? first[1]! : last![2]!);
    // A play test names the moment it looked at.
    const said = (first ? first[2]! : last![1]!).replace(/^@\d+\s+/, "");
    const measured = MEASURED.exec(said);
    const text = measured ? said.slice(0, measured.index) : said;
    const note = measured
      ? rounded(measured[1] ?? measured[2] ?? "")
          .replace(/\s+/g, " ")
          .trim() || null
      : null;
    const key = `${ok} ${text} ${note}`;
    const same = found.get(key);
    if (same) same.times++;
    else found.set(key, { ok, text, note, times: 1 });
  }
  return [...found.values()].sort((a, b) => Number(a.ok) - Number(b.ok));
}

/** A command with each of its steps on a line of its own; what is quoted or nested stays together. */
export function stepsOf(command: string): string {
  let out = "";
  let quote = "";
  let depth = 0;
  for (let i = 0; i < command.length; i++) {
    const c = command[i]!;
    out += c;
    if (c === "\\" && quote !== "'") {
      out += command[++i] ?? "";
    } else if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "{") depth++;
    else if (c === ")" || c === "}") depth--;
    else if (depth === 0 && (c === ";" || out.endsWith("&&") || out.endsWith("||"))) {
      out += "\n";
      while (command[i + 1] === " ") i++;
    }
  }
  return out.trimEnd();
}
