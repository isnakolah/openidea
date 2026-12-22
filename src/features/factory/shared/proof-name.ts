/** Short names for recorded evidence. A run is recorded under the whole command that was run. */
import type { Proof } from "@/platform/ipc";

const LONG = 40;
const baseOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** What runs before the program: folders, variables, limits. */
const LEAD_IN =
  /^(?:\s*(?:mkdir|cd|export|set|rm|test)\b[^;&|]*(?:&&|;)|\s*[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\$\([^)]*\)|[^\s;&|]*)\s*;?|\s*(?:timeout|time|env|nice)\s+(?:\d+\w?\s+)?)/;
/** A file that says what is tested. */
const TESTED = /[\w./-]+\.(?:play\.json|(?:test|spec)\.\w+)\b/g;
const SCRIPT = /[\w./-]+\.(?:sh|py|gd|m?[jt]s|rb|php)\b/g;

/** A command by what it is about: a short one as it is, a long one by the tests or the script it runs, else its program. */
export function commandName(command: string): string {
  const line = command.trim().replace(/\s+/g, " ");
  if (line.length <= LONG && !/[;|]|&&/.test(line)) return line;
  for (const files of [TESTED, SCRIPT]) {
    const found = [...new Set((line.match(files) ?? []).map(baseOf))];
    if (found.length > 2) return `${found[0]} +${found.length - 1}`;
    if (found.length) return found.join(", ");
  }
  let rest = line;
  for (let cut = LEAD_IN.exec(rest); cut?.[0]; cut = LEAD_IN.exec(rest)) rest = rest.slice(cut[0].length).trimStart();
  const words = (rest || line).split(" ").slice(0, 3);
  const plain = words.filter((w, i) => i === 0 || (/^[\w:.@/-]+$/.test(w) && !w.startsWith("-")));
  return [baseOf(plain[0]!), ...plain.slice(1)].join(" ").slice(0, LONG);
}

const isCommand = (p: Proof) => p.kind === "log" && (p.title.length > LONG || /&&|\|\||[;|$]/.test(p.title));

export const proofName = (p: Proof): string =>
  isCommand(p) ? commandName(p.title) : p.kind === "screenshot" && !p.title.includes(" ") ? baseOf(p.title) : p.title;

/** How it went, in short: the commit is the candidate's and is said there. */
export const proofResult = (p: Proof): string =>
  (p.detail ?? "")
    .split(", ")
    .filter((part) => !/^commit [0-9a-f]{7,}$/.test(part))
    .join(" · ");

export const proofFailed = (p: Proof): boolean => /^(?:failed|exit code [1-9])/.test(p.detail ?? "");

/** All of it, for the tooltip of a shortened one. */
export const proofInFull = (p: Proof): string | undefined => (proofName(p) === p.title ? undefined : p.title);

/** Code inside a sentence: a whole script there is its name, the rest as it is. */
export const codeName = (code: string): string =>
  code.length > 90 && /&&|\|\||[;|]/.test(code) ? commandName(code) : code;
