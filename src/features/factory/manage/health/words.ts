/** What differs between two wordings of a rule. */

export interface Words {
  text: string;
  changed: boolean;
}

/** More words than this on one side are not compared: the table grows with both. */
const MOST = 400;
/** Fewer shared words than this between two changes read as noise: they belong to the change. */
const ALONE = 3;

/** Code and addresses are one word each, with the marks that stand right beside them. */
const wordsOf = (text: string): string[] => text.match(/(?:`[^`\n]+`|[^\s`]|`)+/g) ?? [];

interface Run {
  same: boolean;
  before: string[];
  after: string[];
}

/** The words of both in order, in runs that are shared or not: the longest common run of words. */
function runsOf(a: readonly string[], b: readonly string[]): Run[] {
  const width = b.length + 1;
  // How many words `a` from i and `b` from j still share.
  const shared = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      shared[i * width + j] =
        a[i] === b[j]
          ? shared[(i + 1) * width + j + 1]! + 1
          : Math.max(shared[(i + 1) * width + j]!, shared[i * width + j + 1]!);
  const runs: Run[] = [];
  const run = (same: boolean): Run => {
    const last = runs.at(-1);
    if (last?.same === same) return last;
    const next = { same, before: [], after: [] };
    runs.push(next);
    return next;
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      const { before, after } = run(true);
      before.push(a[i++]!);
      after.push(b[j++]!);
    } else if (j < b.length && (i === a.length || shared[i * width + j + 1]! >= shared[(i + 1) * width + j]!))
      run(false).after.push(b[j++]!);
    else run(false).before.push(a[i++]!);
  }
  return runs;
}

/** Both wordings in parts, each part changed or not. A space stands between two parts. */
export function compare(before: string, after: string): { before: Words[]; after: Words[] } {
  const [a, b] = [wordsOf(before), wordsOf(after)];
  const whole = (words: readonly string[]): Words[] => (words.length ? [{ text: words.join(" "), changed: true }] : []);
  if (a.length > MOST || b.length > MOST) return { before: whole(a), after: whole(b) };
  const runs = runsOf(a, b);
  const partsOf = (side: "before" | "after"): Words[] => {
    const parts: Words[] = [];
    runs.forEach((run, i) => {
      const words = run[side];
      if (!words.length) return;
      const between = i > 0 && i < runs.length - 1;
      const changed = !run.same || (between && words.length < ALONE);
      const last = parts.at(-1);
      if (last?.changed === changed) last.text += ` ${words.join(" ")}`;
      else parts.push({ text: words.join(" "), changed });
    });
    return parts;
  };
  return { before: partsOf("before"), after: partsOf("after") };
}
