/** What a file with a secret looks like when it is shown: the lines are there, the values are not. */
import type { SecretFound } from "@/platform/ipc";

const HIDDEN = "••••••••";
/** The host lists no more than this many: the last one stands for the rest of the file. */
const LISTED = 50;
/** Shorter words are too common to be looked for in the whole file. */
const WORTH_FINDING = 8;

/** `export NAME=`, `"name": `, `const name = `: what may stay in front of a hidden value. */
const NAMED =
  /^(\s*(?:[-{,]\s*)?(?:(?:export|const|let|var|set)\s+)?["']?([A-Za-z_][\w.-]{0,39})["']?\s*(?:=|:(?!\/\/))\s*)(.*)$/;
const KEY_BEGINS = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY/;
const KEY_ENDS = /-----END [A-Z0-9 ]*PRIVATE KEY/;

interface Sides {
  before: string | null;
  after: string | null;
}

/** A line without its value. Base64 ends in `=` too, so a name with nothing after it is no name. */
function withoutValue(line: string): string {
  if (!line.trim()) return line;
  const named = NAMED.exec(line);
  return named && /[^\s=]/.test(named[3]!) ? named[1]! + HIDDEN : HIDDEN;
}

const all = (text: string | null) => text?.split("\n").map(withoutValue).join("\n") ?? null;

const nameOf = (line: string) => NAMED.exec(line)?.[2]?.toLowerCase() ?? null;

/** The first characters the host let through. */
const visibleOf = (found: SecretFound) => found.masked.replace(/[•*.…]+$/, "");

/** The words a value may be written as again elsewhere: up to its quote, and up to the next space. */
function wordsAt(line: string, at: number): string[] {
  const rest = line.slice(at);
  const quote = line[at - 1];
  const quoted = quote === '"' || quote === "'" || quote === "`" ? rest.split(quote)[0]! : "";
  const plain = /^[^\s"'`,;<>]+/.exec(rest)?.[0] ?? "";
  return [quoted, plain].filter((word) => word.length >= WORTH_FINDING);
}

function placesOf(line: string, part: string): number[] {
  const places: number[] = [];
  for (let at = line.indexOf(part); at >= 0; at = line.indexOf(part, at + 1)) places.push(at);
  return places;
}

function hidePrivateKeys(lines: string[]) {
  let inside = false;
  for (const [i, line] of lines.entries()) {
    if (KEY_BEGINS.test(line)) inside = true;
    if (!inside) continue;
    lines[i] = HIDDEN;
    if (KEY_ENDS.test(line)) inside = false;
  }
}

/**
 * Both sides of a file's change with every found secret hidden, and what stood in its place before.
 * `sure` is false when the file may no longer be the one that was read: then no value is shown.
 */
export function hideSecrets({ before, after }: Sides, found: readonly SecretFound[], sure = true): Sides {
  const lines = after?.split("\n") ?? [];
  const unclear = found.some((f) => {
    if (f.kind === "fileName") return true;
    const line = lines[f.line];
    return line === undefined || !line.includes(visibleOf(f));
  });
  if (!sure || !found.length || unclear) return { before: all(before), after: all(after) };

  const words = new Set<string>();
  const names = new Set<string>();
  const shown = [...lines];
  for (const f of found) {
    const line = lines[f.line]!;
    const visible = visibleOf(f);
    if (f.kind === "privateKey") {
      const end = lines.findIndex((l, i) => i >= f.line && KEY_ENDS.test(l));
      const last = end < 0 ? lines.length - 1 : end;
      for (let i = f.line; i <= last; i++) shown[i] = HIDDEN;
      continue;
    }
    const name = nameOf(line);
    if (name) names.add(name);
    const places = visible ? placesOf(line, visible) : [];
    for (const at of places) for (const word of wordsAt(line, at)) words.add(word);
    const value = NAMED.exec(line)?.[3]?.trim() ?? "";
    if (!visible) for (const word of wordsAt(value, /^["'`]/.test(value) ? 1 : 0)) words.add(word);
    const cut = places.length ? line.slice(0, places[0]) + HIDDEN : withoutValue(line);
    // Two on one line: the shorter rest hides both.
    if (cut.length < shown[f.line]!.length || shown[f.line] === line) shown[f.line] = cut;
  }
  if (found.length >= LISTED) {
    const last = Math.max(...found.map((f) => f.line));
    for (let i = last + 1; i < shown.length; i++) shown[i] = withoutValue(shown[i]!);
  }

  const longest = [...words].sort((a, b) => b.length - a.length);
  const rest = (side: string[]) => {
    hidePrivateKeys(side);
    return side
      .map((line) => {
        const name = nameOf(line);
        if (name && names.has(name)) return withoutValue(line);
        return longest.reduce((text, word) => text.split(word).join(HIDDEN), line);
      })
      .join("\n");
  };
  return {
    before: found.length >= LISTED ? all(before) : before === null ? null : rest(before.split("\n")),
    after: after === null ? null : rest(shown),
  };
}
