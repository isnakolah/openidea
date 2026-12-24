/** Another value written into JSON text: what stays the same keeps its text, blanks included. Pure. */

type Print = (value: unknown, space?: number) => string;
interface Member {
  key: string;
  /** Where its key starts; its value in a list. */
  at: number;
  from: number;
  to: number;
}

const blank = (text: string, i: number): number => {
  while (/\s/.test(text[i] ?? "")) i++;
  return i;
};

/** Where the value or key that starts at `i` ends. `{{variables}}` are values too. */
function endOf(text: string, i: number): number {
  if (text.startsWith("{{", i)) return text.indexOf("}}", i) + 2;
  if (text[i] === '"') {
    for (i++; text[i] !== '"'; i++) if (text[i] === "\\") i++;
    return i + 1;
  }
  if (text[i] !== "{" && text[i] !== "[") {
    while (i < text.length && !/[\s,\]}]/.test(text[i]!)) i++;
    return i;
  }
  return blank(text, membersOf(text, i).at(-1)?.to ?? i + 1) + 1;
}

/** What the object or list that starts at `start` holds. */
function membersOf(text: string, start: number): Member[] {
  const list = text[start] === "[";
  const out: Member[] = [];
  let i = blank(text, start + 1);
  while (i < text.length && text[i] !== "}" && text[i] !== "]") {
    const at = i;
    let key = String(out.length);
    if (!list) {
      const end = endOf(text, at);
      key = JSON.parse(text.slice(at, end)) as string;
      i = blank(text, blank(text, end) + 1);
    }
    const to = endOf(text, i);
    out.push({ key, at, from: i, to });
    i = blank(text, to);
    if (text[i] === ",") i = blank(text, i + 1);
  }
  return out;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const holds = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** `text`, valid JSON of `was`, as JSON of `next`. */
export function patchJson(text: string, was: unknown, next: unknown, print: Print): string {
  /** In one line when all of it is; else with the indent of the line it starts in. */
  const written = (value: unknown, at: number) => {
    if (!text.includes("\n")) return print(value);
    const indent = /^[ \t]*/.exec(text.slice(text.lastIndexOf("\n", at - 1) + 1))![0];
    return print(value, 2).replace(/\n/g, `\n${indent}`);
  };
  const cuts: { from: number; to: number; text: string }[] = [];
  const walk = (from: number, to: number, a: unknown, b: unknown): void => {
    if (same(a, b)) return;
    const whole = () => void cuts.push({ from, to, text: written(b, from) });
    if (!holds(a) || !holds(b) || Array.isArray(a) !== Array.isArray(b)) return whole();
    const members = membersOf(text, from);
    const names = new Set(members.map((m) => m.key));
    const added = Object.keys(b).filter((k) => !names.has(k));
    const gone = members.filter((m) => !(m.key in b));
    // Twice the same key, or nothing left to go by.
    if (names.size !== Object.keys(a).length || names.size !== members.length) return whole();
    if (gone.length === members.length || (gone.length && (added.length || Array.isArray(a)))) return whole();
    members.forEach((m, i) => {
      if (m.key in b) walk(m.from, m.to, a[m.key], b[m.key]);
      else if (members.slice(0, i).every((other) => gone.includes(other)))
        cuts.push({ from: m.at, to: members[i + 1]!.at, text: "" });
      else cuts.push({ from: members[i - 1]!.to, to: m.to, text: "" });
    });
    const last = members.at(-1)!;
    const before = /\s*$/.exec(text.slice(from + 1, last.at))![0] || (members.length > 1 ? "" : " ");
    for (const key of added) {
      const name = Array.isArray(b) ? "" : `${JSON.stringify(key)}: `;
      cuts.push({ from: last.to, to: last.to, text: `,${before}${name}${written(b[key], last.at)}` });
    }
  };
  const start = blank(text, 0);
  walk(start, endOf(text, start), was, next);
  let out = "";
  let at = 0;
  for (const cut of cuts) {
    out += text.slice(at, cut.from) + cut.text;
    at = cut.to;
  }
  return out + text.slice(at);
}
